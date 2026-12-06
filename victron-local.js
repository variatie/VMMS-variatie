(() => {
  'use strict';
  const ADDRESS='http://127.0.0.1:8767/vmms/victron/v1/summary';
  const PAIR_KEY='vmms_victron_pair_session_v1';
  const fields={
    soc:{label:'Acculading',unit:'%',digits:1,max:100},
    voltage:{label:'Accuspanning',unit:'V',digits:2,max:250},
    solar:{label:'PV-vermogen',unit:'W',digits:0,max:100000000},
  };
  let closeView=()=>{};
  function validPair(value){
    return typeof value==='string' && /^[A-Za-z0-9_-]{32}$/.test(value);
  }
  function metric(values,key,now){
    const row=values?.[key], config=fields[key];
    if(!config||!row||!Number.isFinite(row.value)||!Number.isFinite(row.sampledAt)||row.value<0||
       row.value>config.max||row.sampledAt<now-10800||row.sampledAt>now+60)return null;
    return row;
  }
  async function getSummary(pair,signal,request=fetch){
    if(!validPair(pair))throw new Error('Gebruik de tijdelijke koppelcode uit het lokale programma, niet je VRM-token.');
    let response;
    try{
      response=await request(ADDRESS,{
        method:'GET',headers:{'X-VMMS-Pair':pair},mode:'cors',credentials:'omit',
        cache:'no-store',redirect:'error',targetAddressSpace:'loopback',signal
      });
    }catch(error){
      if(signal?.aborted)throw new Error('De lokale koppeling reageert niet op tijd.');
      throw new Error('Geen lokale koppeling gevonden. Laat het programma open en geef deze site in Chrome toegang tot het lokale netwerk als daarom wordt gevraagd.');
    }
    let body;
    try{body=await response.json();}catch{throw new Error('Het lokale programma gaf geen leesbare gegevens terug.');}
    if(!response.ok)throw new Error(typeof body?.error==='string'?body.error.slice(0,240):'De lokale koppeling weigert de aanvraag.');
    if(body?.version!==1||body.intervalMinutes!==15||!body.metrics||typeof body.metrics!=='object'){
      throw new Error('Deze lokale koppeling hoort niet bij deze versie van VMMS.');
    }
    return body;
  }
  function mount(root){
    closeView();
    if(!root)return;
    const oldKeys=['vmms_vrm_token_v1','vmms_vrm_site_v1'];
    const nowSec=()=>Date.now()/1000;
    let active=true,job=null,timer=null,pair=sessionStorage.getItem(PAIR_KEY)||'';
    const old=oldKeys.some(k=>Boolean(localStorage.getItem(k)));
    root.innerHTML=`
      <section class="card">
        <h3>Victron op deze computer</h3>
        <p>Start het lokale programma en vul je VRM-installatie-ID en token daar in. Plak hieronder alleen de tijdelijke koppelcode. Deze verbinding kan niets aansturen.</p>
        <form data-vrm-form class="form-grid">
          <label>Tijdelijke koppelcode<input name="pair" type="password" maxlength="32" autocomplete="off" placeholder="Koppelcode uit het lokale programma"></label>
          <div class="span-2 form-actions"><button type="submit" class="btn">Verbinden</button>
            <button type="button" class="btn secondary" data-vrm-refresh>Vernieuwen</button>
            <button type="button" class="btn secondary" data-vrm-disconnect>Loskoppelen</button></div>
        </form>
        <p data-vrm-status role="status">Niet gekoppeld.</p>
        <div class="form-actions"><a class="btn secondary" href="https://vrm.victronenergy.com/" target="_blank" rel="noopener noreferrer">Open VRM</a>
        <a class="btn secondary" href="victron-koppeling/VMMS-Victron.zip" download>Download lokale koppeling</a>
        <a class="btn secondary" href="victron-koppeling/LEESMIJ.txt" target="_blank" rel="noopener">Uitleg lokale koppeling</a>
        ${old?'<button type="button" class="btn secondary" data-vrm-old>Wis eerder opgeslagen VRM-token</button>':''}</div>
      </section>
      <div class="grid kpis" style="margin-top:16px">${Object.entries(fields).map(([key,f])=>
        '<section class="card kpi info"><h3>'+f.label+'</h3><strong data-vrm-value="'+key+'">—</strong><small data-vrm-time="'+key+'">Geen meting</small></section>').join('')}</div>
      <p class="muted">Laatste VRM-meetblok (15 minuten), geen realtime weergave. Draaiurentellers zijn nog niet aangesloten.</p>`;
    const el=key=>root.querySelector('[data-vrm-'+key+']');
    const status=el('status'),form=el('form');
    function clear(){
      for(const key of Object.keys(fields)){
        root.querySelector('[data-vrm-value="'+key+'"]').textContent='—';
        root.querySelector('[data-vrm-time="'+key+'"]').textContent='Geen meting';
      }
    }
    function show(body){
      let present=0;
      const now=nowSec();
      for(const [key,f] of Object.entries(fields)){
        const value=metric(body.metrics,key,now), cell=root.querySelector('[data-vrm-value="'+key+'"]'), time=root.querySelector('[data-vrm-time="'+key+'"]');
        if(!value){cell.textContent='—';time.textContent='Geen recente meting';continue;}
        present++;
        cell.textContent=value.value.toLocaleString('nl-NL',{maximumFractionDigits:f.digits})+' '+f.unit;
        const old=now-value.sampledAt>1800;
        time.textContent=new Date(value.sampledAt*1000).toLocaleString('nl-NL')+(old?' · oudere meting':'');
      }
      status.textContent=present?'Verbonden met VRM via deze computer.':'Verbonden, maar VRM gaf geen recente metingen terug.';
    }
    async function refresh(){
      if(!active||document.body.classList.contains('security-locked'))return;
      if(!validPair(pair)){status.textContent='Plak eerst de tijdelijke koppelcode.';return;}
      if(job)return;
      const controller=new AbortController();job=controller;
      const max=setTimeout(()=>controller.abort(),11000);
      status.textContent='Victron-gegevens laden…';
      try{
        const data=await getSummary(pair,controller.signal);
        if(active&&job===controller)show(data);
      }catch(error){
        if(active&&job===controller){clear();status.textContent=error.message;}
      }finally{clearTimeout(max);if(job===controller)job=null;}
    }
    function stopJob(){job?.abort();job=null;clearInterval(timer);timer=null;}
    function connect(){
      refresh();
      timer=setInterval(()=>{if(!document.hidden)refresh();},60000);
    }
    form.onsubmit=event=>{
      event.preventDefault();
      const p=form.elements.pair.value.trim();
      if(!validPair(p)){status.textContent='Plak de tijdelijke koppelcode van 32 tekens, niet je VRM-token.';return;}
      stopJob();clear();pair=p;sessionStorage.setItem(PAIR_KEY,pair);form.reset();connect();
    };
    el('refresh').onclick=refresh;
    el('disconnect').onclick=()=>{stopJob();pair='';clear();sessionStorage.removeItem(PAIR_KEY);status.textContent='Losgekoppeld.';};
    const oldButton=el('old');
    if(oldButton)oldButton.onclick=()=>{oldKeys.forEach(k=>localStorage.removeItem(k));oldButton.remove();status.textContent='Eerder opgeslagen VRM-token verwijderd.';};
    if(validPair(pair))connect();
    closeView=()=>{active=false;stopJob();clear();closeView=()=>{};};
  }
  function stop({forget=false}={}){
    closeView();
    if(forget)sessionStorage.removeItem(PAIR_KEY);
  }
  window.VMMS_VICTRON_LOCAL={mount,stop};
  if(window.__VMMS_TEST__)window.VMMS_VICTRON_TEST={validPair,metric,getSummary};
})();
