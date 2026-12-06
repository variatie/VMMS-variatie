(() => {
  'use strict';
  const base='https://www.googleapis.com/calendar/v3';
  const scopes=['https://www.googleapis.com/auth/calendar.events.readonly','https://www.googleapis.com/auth/calendar.calendarlist.readonly'];
  const zone='Europe/Amsterdam';
  const core=()=>window.VMMS_AGENDA_CORE;
  let token='', expires=0, revision=0, pending, expiryTimer;
  const fullDate=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const offsetFmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,timeZoneName:'longOffset',hour:'2-digit',hourCycle:'h23'});
  function localParts(timestamp) {
    if(!Number.isFinite(timestamp))return null;
    const p=Object.fromEntries(fullDate.formatToParts(new Date(timestamp)).map(x=>[x.type,x.value]));
    return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute};
  }
  function offsetAt(timestamp) {
    const name=offsetFmt.formatToParts(new Date(timestamp)).find(p=>p.type==='timeZoneName')?.value;
    const m=/^GMT([+-])(\d{2}):(\d{2})$/.exec(name);
    return m?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3]))*60000:0;
  }
  function midnight(date) {
    if(!core().isDate(date))return null;
    const n=Date.parse(date+'T00:00:00Z');
    const provisional=n-offsetAt(n);
    return new Date(n-offsetAt(provisional)).toISOString();
  }
  function mapEvent(item,calendarId='') {
    if(!item||item.status==='cancelled')return null;
    const title=typeof item.summary==='string'&&item.summary.trim()?item.summary.trim().slice(0,160):'Afspraak zonder titel';
    const id=typeof item.id==='string'&&item.id ? 'google:'+calendarId+':'+item.id : '';
    if(!id)return null;
    if(core().isDate(item.start?.date)) {
      const date=item.start.date, last=core().isDate(item.end?.date)?core().addDays(item.end.date,-1):date;
      return {id,title,date,endDate:last>=date?last:date,time:'',category:'google'};
    }
    const start=Date.parse(item.start?.dateTime||''), end=Date.parse(item.end?.dateTime||'');
    const from=localParts(start), to=localParts(end>start?end-1:start);
    return from?{id,title,date:from.date,endDate:to?.date||from.date,time:from.time,category:'google'}:null;
  }
  function disconnect() {
    revision++;
    token=''; expires=0; clearTimeout(expiryTimer);
    pending?.abort();pending=null;
  }
  function connected(){return Boolean(token && expires>Date.now()+3000);}
  function connect(onExpiry) {
    disconnect();
    const id=window.VMMS_DRIVE_CONFIG?.clientId;
    if(!id||!window.google?.accounts?.oauth2) return Promise.reject(new Error('Google aanmelden is nog niet geladen. Probeer opnieuw wanneer je online bent.'));
    const current=revision;
    return new Promise((resolve,reject)=>{
      const client=window.google.accounts.oauth2.initTokenClient({
        client_id:id,scope:scopes.join(' '),include_granted_scopes:false,prompt:'consent',
        callback:response=>{
          const granted=typeof response.scope==='string'?response.scope.split(/\s+/):[];
          const valid=response.access_token && Number.isFinite(Number(response.expires_in)) && Number(response.expires_in)>0
            && scopes.every(scope=>granted.includes(scope));
          if(current!==revision||!valid){reject(new Error('Google Agenda is niet verbonden. Controleer of je beide leesrechten hebt toegestaan.'));return;}
          token=response.access_token;
          expires=Date.now()+Number(response.expires_in)*1000;
          expiryTimer=setTimeout(()=>{if(current===revision){disconnect();onExpiry?.();}},Math.max(0,expires-Date.now()-3000));
          resolve();
        },
        error_callback:()=>reject(new Error('Google-aanmelding is gesloten of kon niet worden geopend.'))
      });
      client.requestAccessToken();
    });
  }
  async function get(path,params,controller,expected) {
    if(!connected()||expected!==revision)throw new Error('Verbind Google Agenda opnieuw.');
    const u=new URL(base+path);
    u.search=new URLSearchParams(params);
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]);
    const response=await fetch(u,{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error',signal});
    if(expected!==revision)throw new Error('Google Agenda is niet verbonden.');
    if(response.status===401){disconnect();throw new Error('Google-sessie verlopen. Verbind opnieuw.');}
    if(response.status===403)throw new Error('Google geeft VMMS geen toegang. Controleer de verleende rechten of laat de Google Calendar API inschakelen.');
    if(!response.ok)throw new Error('Google Agenda kon niet worden opgehaald.');
    return response.json();
  }
  async function calendars() {
    pending?.abort();pending=new AbortController();
    const holder=pending, expected=revision, items=[];
    let pageToken='';
    for(let i=0;i<5;i++){
      const data=await get('/users/me/calendarList',{maxResults:'100',fields:'nextPageToken,items(id,summary,summaryOverride,primary,accessRole)',...(pageToken?{pageToken}:{})},holder,expected);
      if(Array.isArray(data.items))items.push(...data.items);
      pageToken=data.nextPageToken || '';
      if(!pageToken)break;
    }
    return items.filter(x=>typeof x.id==='string'&&x.id&&x.id.length<300).map(x=>({id:x.id,title:String(x.summaryOverride||x.summary||'Naamloze agenda').slice(0,120),primary:x.primary===true}));
  }
  async function events(calendarId,start,end) {
    if(typeof calendarId!=='string'||!calendarId)throw new Error('Kies een Google-agenda.');
    const timeMin=midnight(start), timeMax=midnight(core().addDays(end,1));
    if(!timeMin||!timeMax||timeMin>=timeMax)throw new Error('De gekozen maand is ongeldig.');
    pending?.abort();pending=new AbortController();
    const holder=pending, expected=revision, items=[];
    let pageToken='';
    for(let i=0;i<5;i++){
      const data=await get('/calendars/'+encodeURIComponent(calendarId)+'/events',{
        timeMin,timeMax,timeZone:zone,singleEvents:'true',orderBy:'startTime',showDeleted:'false',maxResults:'250',
        fields:'nextPageToken,items(id,summary,status,start(date,dateTime),end(date,dateTime))',...(pageToken?{pageToken}:{})
      },holder,expected);
      if(Array.isArray(data.items))items.push(...data.items.map(item=>mapEvent(item,calendarId)).filter(Boolean));
      pageToken=data.nextPageToken || '';
      if(!pageToken)break;
    }
    return {items,truncated:Boolean(pageToken)};
  }
  window.VMMS_AGENDA_GOOGLE={connect,disconnect,connected,calendars,events,midnight,mapEvent};
})();
