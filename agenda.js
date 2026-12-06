(() => {
  'use strict';
  const core=()=>window.VMMS_AGENDA_CORE;
  const google=()=>window.VMMS_AGENDA_GOOGLE;
  const storageKey='vmms_agenda_local_v1';
  const labels={private:'Privé',voyage:'Varen',other:'Overig',maintenance:'Onderhoud',google:'Google Agenda'};
  const days=['ma','di','wo','do','vr','za','zo'];
  const dateTO=(date,opts)=>new Date(date+'T12:00:00Z').toLocaleDateString('nl-NL',{timeZone:'Europe/Amsterdam',...opts});
  let root, upcomingRoot, bridge, month, day, googleRows=[], calendars=[], selectedCalendar='', selectionCount=0, googleStatus='', notice='';
  let local = [];
  try {
    const raw=JSON.parse(localStorage.getItem(storageKey)||'[]');
    if(Array.isArray(raw)) local=raw.slice(0,1000).map(core().normalizeEvent).filter(Boolean);
  }catch{}
  const elem=(tag,text,className)=>{
    const e=document.createElement(tag); if(text!==undefined)e.textContent=text; if(className)e.className=className;return e;
  };
  const button=(label,fn,primary=false)=>{
    const b=elem('button',label,primary?'btn':'btn secondary');b.type='button';b.onclick=fn;return b;
  };
  function maintenance() {
    try{return (bridge?.maintenance?.()||[]).filter(row=>core().isDate(row?.date)&&typeof row.title==='string');}catch{return [];}
  }
  function all() { return [...local,...maintenance(),...googleRows]; }
  function save(list) {
    try { localStorage.setItem(storageKey,JSON.stringify(list)); } catch { notify('Deze browser kan je afspraak niet opslaan.');return false; }
    local=list;return true;
  }
  function notify(message) {
    notice=message;
    if(root?.querySelector('[data-agenda-notice]'))root.querySelector('[data-agenda-notice]').textContent=message;
  }
  function disconnect() {
    google()?.disconnect();
    selectionCount++;
    googleRows=[]; calendars=[]; selectedCalendar='';googleStatus='';
    if(root) {
      root.replaceChildren();
      root=null;
    }
    if(upcomingRoot) {
      upcomingRoot.replaceChildren();
      upcomingRoot=null;
    }
  }
  function renderEvent(e, editable) {
    const li=elem('li',undefined,'agenda-event '+e.category);
    const body=elem('div',undefined,'agenda-event-body');
    body.append(elem('b',e.title),elem('small',[labels[e.category],e.time,e.status].filter(Boolean).join(' · ')));
    if (e.endDate&&e.endDate!==e.date) body.append(elem('small',dateTO(e.date,{day:'numeric',month:'short'})+' t/m '+dateTO(e.endDate,{day:'numeric',month:'short'})));
    if(e.note&&editable)body.append(elem('small',e.note));
    li.append(body);
    if(editable)li.append(button('Bewerk',()=>populateForm(e)));
    return li;
  }
  function renderUpcoming() {
    if(!upcomingRoot) return;
    const start=core().today();
    const rows=core().eventsInRange(all(),start,core().addDays(start,14)).slice(0,5);
    const list=elem('ul',undefined,'agenda-list');
    for (const e of rows) {
      const row=renderEvent(e,false);
      row.querySelector('.agenda-event-body')?.append(elem('small',dateTO(e.date<start?start:e.date,{weekday:'short',day:'numeric',month:'short'})));
      list.append(row);
    }
    upcomingRoot.replaceChildren(rows.length?list:elem('p','Geen afspraken of gedateerd onderhoud voor de komende twee weken.'));
  }
  function mountUpcoming(node,adapter) { if(!node)return;upcomingRoot=node;bridge=adapter;renderUpcoming(); }
  function renderDays() {
    const grid=root?.querySelector('[data-agenda-grid]'), pane=root?.querySelector('[data-agenda-day]'); if(!grid||!pane)return;
    const weekHeaders=days.map(label=>elem('b',label,'agenda-weekday'));
    grid.replaceChildren(...weekHeaders);
    const a=all();
    const today=core().today();
    for(const cell of core().monthGrid(month)){
      const matches=core().eventsInRange(a,cell.date,cell.date);
      const b=button(cell.date.slice(-2).replace(/^0/,''),()=>select(cell.date));
      b.className='agenda-date'+(cell.inMonth?'':' outside')+(cell.date===today?' today':'');
      b.setAttribute('aria-pressed',String(cell.date===day));
      b.setAttribute('aria-label',dateTO(cell.date,{weekday:'long',day:'numeric',month:'long'})+(matches.length?', '+matches.length+' afspraak of taak':''));
      if(matches.length){
        const dots=elem('span',undefined,'agenda-dots');dots.setAttribute('aria-hidden','true');
        for(const kind of new Set(matches.map(e=>e.category)))dots.append(elem('i',undefined,kind));
        b.append(dots);
      }
      grid.append(b);
    }
    root.querySelector('[data-agenda-month]').textContent=dateTO(month,{month:'long',year:'numeric'});
    const title=elem('h3',dateTO(day,{weekday:'long',day:'numeric',month:'long'}));
    const list=elem('ul',undefined,'agenda-list');
    const chosen=core().eventsInRange(a,day,day);
    for(const e of chosen)list.append(renderEvent(e,['private','voyage','other'].includes(e.category)));
    pane.replaceChildren(title,chosen.length?list:elem('p','Geen afspraken of onderhoud voor deze dag.'));
  }
  function select(date) {
    const next=core().shiftMonth(date,0); if(!next)return;
    const changed=next!==month;month=next;day=date;
    populateForm(null,false);
    if(changed){googleRows=[];refreshGoogle();}
    renderDays();
  }
  function populateForm(event,open=true) {
    const form=root?.querySelector('[data-agenda-form]'); if(!form)return;
    const f=form.elements;
    f.eventId.value=event?.id||''; f.eventTitle.value=event?.title||'';
    f.eventDate.value=event?.date||day; f.eventEnd.value=event?.endDate||'';
    f.eventTime.value=event?.time||''; f.eventNote.value=event?.note||'';
    f.eventCategory.value=event?.category||'private';
    form.querySelector('[data-agenda-remove]').hidden=!event;
    root.querySelector('[data-agenda-new]').open=open;
    if(open)f.eventTitle.focus();
    notify('');
  }
  function renderGoogle() {
    if(!root)return;
    root.querySelector('[data-agenda-google-status]').textContent=googleStatus||'Niet verbonden. Google leest alleen mee en wordt niet gewijzigd.';
    const selection=root.querySelector('[data-agenda-google-select]');
    selection.replaceChildren();
    for(const entry of calendars) {
      const op=elem('option',entry.title);op.value=entry.id;op.selected=entry.id===selectedCalendar;selection.append(op);
    }
    root.querySelector('[data-agenda-google-picker]').hidden=!calendars.length;
    root.querySelector('[data-agenda-google-disconnect]').hidden=!google()?.connected()&&!calendars.length;
    root.querySelector('[data-agenda-google-connect]').disabled=Boolean(google()?.connected());
  }
  async function connectGoogle() {
    const g=google();if(!g)return;
    const n=++selectionCount;
    googleStatus='Rond je toestemming af bij Google…';renderGoogle();
    root.querySelector('[data-agenda-google-connect]').disabled=true;
    try {
      await g.connect(()=>{
        selectionCount++;googleRows=[];calendars=[];selectedCalendar='';
        googleStatus='Google-sessie verlopen. Verbind opnieuw.';renderGoogle();renderDays();renderUpcoming();
      });
      if(n!==selectionCount)return;
      calendars=await g.calendars();
      if(n!==selectionCount)return;
      selectedCalendar=calendars.find(x=>x.primary)?.id||calendars[0]?.id||'';
      if(!selectedCalendar)googleStatus='Er is geen Google-agenda gevonden.';
      renderGoogle();
      await refreshGoogle();
    }catch(error){
      if(n===selectionCount){g.disconnect();googleStatus=error.message||'Koppelen met Google Agenda is niet gelukt.';renderGoogle();}
    }
  }
  async function refreshGoogle() {
    const g=google(); if(!g?.connected()||!selectedCalendar||!root)return;
    const n=++selectionCount, dates=core().monthGrid(month);
    googleStatus='Google Agenda ophalen…';renderGoogle();
    try{
      const data=await g.events(selectedCalendar,dates[0].date,dates.at(-1).date);
      if(n!==selectionCount)return;
      googleRows=data.items;googleStatus=data.truncated?'Verbonden. Deze agenda bevat meer afspraken dan hier worden getoond.':'Verbonden · alleen-lezen.';
    }catch(error){
      if(n!==selectionCount)return;
      googleRows=[];googleStatus=error.message||'Google Agenda kan niet worden opgehaald.';
      if(!g.connected()){calendars=[];selectedCalendar='';}
    }
    if(n===selectionCount){renderGoogle();renderDays();renderUpcoming();}
  }
  function mount(node,adapter) {
    if(!node)return;
    bridge=adapter;
    if(root===node&&node.querySelector('[data-agenda-grid]')){renderDays();return;}
    root=node;
    day=core().today();month=core().shiftMonth(day,0);
    root.innerHTML=`<section class="card vmms-agenda">
      <div class="section-title"><h3>Agenda Variatie</h3><button type="button" class="btn" data-agenda-add>Nieuwe afspraak</button></div>
      <p>Onderhoud met een bekende datum, vaarplannen en afspraken. Taken op draaiuren blijven onder Onderhoud.</p>
      <div class="agenda-legend"><span class="maintenance">Onderhoud</span><span class="voyage">Varen</span><span class="private">Privé</span><span class="other">Overig</span><span class="google">Google</span></div>
      <div class="agenda-month"><button type="button" class="btn secondary" data-agenda-prev aria-label="Vorige maand">‹</button><b data-agenda-month></b><button type="button" class="btn secondary" data-agenda-next aria-label="Volgende maand">›</button><button type="button" class="btn secondary" data-agenda-today>Vandaag</button></div>
      <div class="agenda-grid" data-agenda-grid aria-label="Maandoverzicht"></div>
      <div data-agenda-day></div>
      <details data-agenda-new>
        <summary>Afspraak toevoegen of bewerken</summary>
        <p>Je eigen invoer blijft in deze browser. Voor afspraken op meerdere apparaten gebruik je je Google Agenda.</p>
        <form data-agenda-form class="agenda-form">
          <input type="hidden" name="eventId">
          <label>Titel<input name="eventTitle" maxlength="160" required></label>
          <label>Soort<select name="eventCategory" aria-label="Soort"><option value="private">Privé</option><option value="voyage">Varen</option><option value="other">Overig</option></select></label>
          <label>Begindatum<input type="date" name="eventDate" required></label>
          <label>Einddatum (optioneel)<input type="date" name="eventEnd"></label>
          <label>Tijd (optioneel)<input type="time" name="eventTime"></label>
          <label>Notitie <textarea name="eventNote" maxlength="2000" rows="2"></textarea></label>
          <div class="agenda-actions"><button class="btn" type="submit">Bewaar afspraak</button><button class="btn secondary" type="button" data-agenda-remove hidden>Verwijder afspraak</button></div>
        </form>
      </details>
      <p data-agenda-notice role="status"></p>
      <details data-agenda-google>
        <summary>Google Agenda (alleen-lezen)</summary>
        <p>Je geeft bij Google zelf toestemming. Afspraken worden alleen voor de getoonde periode opgehaald en niet bewaard in VMMS of Drive. Vergrendelen, herladen of sluiten verbreekt de verbinding.</p>
        <div class="agenda-actions"><button type="button" class="btn secondary" data-agenda-google-connect>Verbind Google Agenda</button><button type="button" class="btn secondary" data-agenda-google-disconnect hidden>Verbreek Google-verbinding</button></div>
        <label data-agenda-google-picker hidden>Agenda <select data-agenda-google-select aria-label="Agenda"></select></label>
        <p data-agenda-google-status role="status"></p>
      </details>
    </section>`;
    root.querySelector('[data-agenda-prev]').onclick=()=>select(core().shiftMonth(month,-1));
    root.querySelector('[data-agenda-next]').onclick=()=>select(core().shiftMonth(month,1));
    root.querySelector('[data-agenda-today]').onclick=()=>select(core().today());
    root.querySelector('[data-agenda-add]').onclick=()=>populateForm(null);
    const form=root.querySelector('[data-agenda-form]'),f=form.elements;
    f.eventDate.value=day;
    form.onsubmit=event=>{
      event.preventDefault();
      const id=f.eventId.value||crypto.randomUUID();
      const item=core().normalizeEvent({id,title:f.eventTitle.value,date:f.eventDate.value,endDate:f.eventEnd.value,time:f.eventTime.value,category:f.eventCategory.value,note:f.eventNote.value});
      if(!item){notify('Controleer de titel, datum en einddatum. De einddatum mag niet vóór de begindatum liggen.');return;}
      if(local.length>=1000&&!local.some(e=>e.id===id)){notify('Verwijder eerst een oude afspraak.');return;}
      if(save([...local.filter(e=>e.id!==id),item])){
        select(item.date);notify('Afspraak bewaard in deze browser.');renderUpcoming();
      }
    };
    form.querySelector('[data-agenda-remove]').onclick=()=>{
      if(f.eventId.value&&window.confirm('Deze afspraak verwijderen uit VMMS?')&&save(local.filter(e=>e.id!==f.eventId.value))){
        populateForm(null,false);notify('Afspraak verwijderd.');renderDays();renderUpcoming();
      }
    };
    root.querySelector('[data-agenda-google-connect]').onclick=connectGoogle;
    root.querySelector('[data-agenda-google-disconnect]').onclick=()=>{
      google()?.disconnect();selectionCount++;googleRows=[];calendars=[];selectedCalendar='';googleStatus='Google Agenda is niet verbonden.';
      renderGoogle();renderDays();renderUpcoming();
    };
    root.querySelector('[data-agenda-google-select]').onchange=event=>{
      selectedCalendar=event.target.value;googleRows=[];renderDays();renderUpcoming();refreshGoogle();
    };
    renderDays();renderGoogle();notify(notice);
  }
  window.VMMS_AGENDA={mount,mountUpcoming,disconnect};
})();
