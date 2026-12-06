/* VMMS presentation only: existing feature controls are moved and never invoked. */
(() => {
  'use strict';
  const groupNames=['Stuurhut','Onderhoud','Scheepsdossier','Beheer'];
  const actionGroups=[
    ['dashboard','plotter','agenda','victron','homey','music','assistant'],
    ['workorder','maintenance','logbook','inspections','objects'],
    ['ship','photos','inspiration','restoration','paintplan','manuals','projects','documents'],
    ['ballast','costs','parts','settings']
  ];
  const expanded=new Map();
  const mobilePrimary=[['dashboard','⌂','Start'],['plotter','⌖','Varen'],['agenda','▦','Agenda'],['workorder','＋','Werkbon'],['maintenance','⚙','Onderhoud']];
  const mobileExtra={
    objects:['◫','Objecten','Inventaris en gegevens per object'],
    logbook:['≡','Logboek','Werkbonnen en historie'],
    assistant:['✦','Jarvis','Zoeken in je scheepsdossier'],
    homey:['⌂','Homey','Apparaten aan boord']
  };
  const make=(tag,cls)=>Object.assign(document.createElement(tag),{className:cls});
  const groupIndex=name=>{const index=actionGroups.findIndex(list=>list.includes(name));return index<0?3:index;};
  function disclosure(key,title,description,cls='vmms-layout-disclosure'){
    const details=make('details',cls);
    details.dataset.layoutGroup=key;
    details.open=expanded.get(key)??false;
    details.addEventListener('toggle',()=>{if(details.isConnected)expanded.set(key,details.open);});
    const label=make('summary','vmms-layout-summary');
    const words=make('span','vmms-layout-summary-label');
    const heading=make('span','vmms-layout-summary-title');
    heading.textContent=title;
    words.append(heading);
    if(description){
      const hint=make('small','vmms-layout-summary-description');
      hint.textContent=description;
      words.append(hint);
    }
    const chevron=make('span','vmms-layout-chevron');
    chevron.setAttribute('aria-hidden','true');
    label.append(words,chevron);
    details.append(label);
    return details;
  }
  function sectionOf(nodes,title,description,key,cls=''){
    const available=nodes.filter(Boolean);
    if(!available.length)return null;
    const details=disclosure(key,title,description,'vmms-layout-disclosure '+cls);
    const host=make('div','vmms-layout-disclosure-content');
    available[0].before(details);
    host.append(...available);
    details.append(host);
    return details;
  }
  function desktopNav(nav){
    if(!nav || nav.dataset.layoutReady)return;
    const buttons=[...nav.querySelectorAll(':scope > button[data-view]')];
    if(!buttons.length)return;
    nav.dataset.layoutReady='1';
    const blocks=groupNames.map((name,i)=>{
      const key='nav-'+i;
      if(i===0&&!expanded.has(key))expanded.set(key,true);
      const group=disclosure(key,name,'','vmms-layout-nav-group');
      const list=make('div','vmms-layout-nav-list');
      for(const view of actionGroups[i]){
        const item=buttons.find(button=>button.dataset.view===view);
        if(item)list.append(item);
      }
      group.append(list);
      return group;
    });
    for(const button of buttons){
      const group=blocks[groupIndex(button.dataset.view)];
      if(!group.contains(button))group.lastElementChild.append(button);
    }
    nav.replaceChildren(...blocks);
    nav.setAttribute('aria-label','VMMS hoofdnavigatie');
  }
  function mobileNav(nav,desktop){
    if(!nav || nav.dataset.layoutReady)return;
    const more=nav.querySelector('#mobileMoreBtn');
    if(!more)return;
    const existing=[...nav.querySelectorAll('button[data-view]')];
    const validViews=new Set([...desktop.querySelectorAll('[data-view]')].map(button=>button.dataset.view));
    const actions=mobilePrimary.filter(([view])=>validViews.has(view)).map(([view,icon,name])=>{
      const button=existing.find(item=>item.dataset.view===view)||make('button','');
      button.type='button';button.dataset.view=view;
      const symbol=make('b','');symbol.textContent=icon;symbol.setAttribute('aria-hidden','true');
      button.replaceChildren(symbol,document.createTextNode(name));
      return button;
    });
    nav.replaceChildren(...actions,more);
    nav.dataset.layoutReady='1';
    nav.setAttribute('aria-label','VMMS mobiele hoofdnavigatie');
    nav.style.setProperty('--layout-mobile-slots',String(actions.length+1));
  }
  function activeNavigation(view,desktop,mobile){
    const name=view.id.slice('view-'.length);
    const current=desktop?.querySelector('[data-view].active');
    if(current)current.closest('details').open=true;
    for(const item of [...desktop.querySelectorAll('[data-view]'),...mobile.querySelectorAll('[data-view]')]){
      if(item.dataset.view===name)item.setAttribute('aria-current','page');
      else item.removeAttribute('aria-current');
    }
    const more=mobile.querySelector('#mobileMoreBtn');
    const isInMobile=[...mobile.querySelectorAll('[data-view]')].some(item=>item.dataset.view===name);
    more?.classList.toggle('active',!isInMobile);
    if(!isInMobile)more?.setAttribute('aria-current','page');else more?.removeAttribute('aria-current');
  }
  function organizeMore(dialogBody,desktop){
    const grid=dialogBody.querySelector('.mobile-more-grid');
    if(!grid || grid.dataset.layoutReady)return;
    grid.dataset.layoutReady='1';
    const items=[...grid.querySelectorAll(':scope > button[data-view]')];
    for(const [view,[icon,label,desc]] of Object.entries(mobileExtra)){
      if(!desktop.querySelector('[data-view="'+view+'"]')||items.some(item=>item.dataset.view===view))continue;
      const button=make('button','mobile-more-item');button.type='button';button.dataset.view=view;
      const badge=make('b','');badge.textContent=icon;badge.setAttribute('aria-hidden','true');
      const title=make('span','');title.textContent=label;
      const hint=make('small','');hint.textContent=desc;
      button.append(badge,title,hint);items.push(button);
    }
    groupNames.forEach((name,index)=>{
      const group=make('section','vmms-layout-mobile-group');
      const head=make('h4','');head.textContent=name;
      const list=make('div','vmms-layout-mobile-group-list');
      for(const view of actionGroups[index]){
        const item=items.find(entry=>entry.dataset.view===view);
        if(item)list.append(item);
      }
      for(const item of items.filter(entry=>!actionGroups.flat().includes(entry.dataset.view)&&index===3))list.append(item);
      if(list.children.length){group.append(head,list);grid.append(group);}
    });
  }
  function enhanceWeather(weather){
    if(weather.querySelector('[data-layout-group="weather-details"]'))return;
    const advice=weather.querySelector('.weather-advice-grid');
    const task=weather.querySelector('.weather-task-advice');
    const days=weather.querySelector('.weather-days');
    const fine=weather.querySelector('.weather-disclaimer');
    const sailing=advice?.querySelector('.weather-vaarweer-card');
    if(!task && !days)return;  // Loading, or offline with just the separate Vaarweer disclosure.
    const options=[...advice?.querySelectorAll(':scope > .weather-advice')||[]];
    let compact;
    if(options.length){
      compact=make('div','weather-advice-grid');
      advice.before(compact);
      compact.append(...options);
    }
    if(sailing)(compact||advice).before(sailing);
    if(advice&&!advice.children.length)advice.remove();
    const actions=weather.querySelector('.weather-title .section-actions');
    const details=sectionOf([compact,task,days,fine],'Weerdetails en klusadvies','Komende dagen, werkweer en taken','weather-details','vmms-layout-weather-details');
    if(actions&&details)details.lastElementChild.prepend(actions);
  }
  let weatherHost;
  const weatherWatcher=new MutationObserver(()=>{if(weatherHost?.isConnected)enhanceWeather(weatherHost);});
  function enhanceDashboard(dashboard){
    const launch=dashboard.querySelector(':scope > .vmms-launchpad');
    if(!launch || launch.dataset.layoutReady)return;
    launch.dataset.layoutReady='1';
    const weather=dashboard.querySelector('#weatherAdvicePanel');
    const agenda=dashboard.querySelector('#wheelhouseAgenda')?.closest('.card');
    const today=dashboard.querySelector(':scope > .today-panel');
    const homey=dashboard.querySelector('#wheelhouseHomey');
    if(weather||agenda||homey){
      const atGlance=make('div','vmms-layout-glance');
      atGlance.setAttribute('aria-label','Weer, agenda en boordsystemen');
      launch.after(atGlance);
      if(weather)atGlance.append(weather);
      if(agenda){agenda.classList.add('vmms-layout-agenda-card');atGlance.append(agenda);}
      if(homey)atGlance.append(homey);
    }
    if(weather){
      weatherWatcher.disconnect();
      weatherHost=weather;
      weatherWatcher.observe(weather,{childList:true});
      enhanceWeather(weather);
    }
    if(today){
      const grid=today.querySelector('.today-grid');
      const columns=grid?.querySelectorAll(':scope > .today-column');
      if(columns?.length>=3){
        const maintenance=columns[0];
        const urgent=[...maintenance.querySelectorAll('button.today-item')];
        if(urgent.length>3)sectionOf(urgent.slice(3),'Alle urgente taken ('+urgent.length+')','','today-maintenance','vmms-layout-urgent-more');
        const extra=[...columns].slice(1);
        const count=extra.reduce((n,column)=>n+column.querySelectorAll('.today-item').length,0);
        sectionOf(extra,'Inkoop en certificaten',count?count+' items in beeld':'Geen items die nu aandacht vragen','today-extra','vmms-layout-today-extra');
      }
    }
    const plan=dashboard.querySelector(':scope > .smart-day-plan');
    const meters=dashboard.querySelector(':scope > .meter-panel');
    const analytics=[...dashboard.querySelectorAll(':scope > .kpis, :scope > .dashboard-photo-banner, :scope > .dashboard-grid')];
    const costs=[...dashboard.querySelectorAll(':scope > .card')].find(card=>card.querySelector('.bars'));
    sectionOf([plan,meters],'Klusdag en motoruren','Plan klussen en werk tellerstanden bij','dashboard-tools','vmms-layout-dashboard-details');
    const info=sectionOf([...analytics,costs],'Dossieroverzicht en cijfers','Komend onderhoud, kosten, fotoarchief en statistieken','dashboard-info','vmms-layout-dashboard-details');
    if(info)dashboard.append(info);
    const tools=dashboard.querySelector('[data-layout-group="dashboard-tools"]');
    if(tools&&info)info.before(tools);
  }
  function init(){
    const desktop=document.querySelector('#desktopNav'),mobile=document.querySelector('#mobileNav');
    const dashboard=document.querySelector('#view-dashboard'),dialogBody=document.querySelector('#dialogBody');
    if(!desktop || !mobile || !dashboard)return;
    document.body.classList.add('vmms-modern');
    desktopNav(desktop);mobileNav(mobile,desktop);
    const views=[...document.querySelectorAll('.content > .view')];
    const sync=()=>{const active=views.find(view=>view.classList.contains('active'));if(active)activeNavigation(active,desktop,mobile);};
    const navWatcher=new MutationObserver(sync);
    views.forEach(view=>navWatcher.observe(view,{attributeFilter:['class']}));
    new MutationObserver(()=>enhanceDashboard(dashboard)).observe(dashboard,{childList:true});
    if(dialogBody)new MutationObserver(()=>organizeMore(dialogBody,desktop)).observe(dialogBody,{childList:true});
    enhanceDashboard(dashboard);
    if(dialogBody)organizeMore(dialogBody,desktop);
    sync();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
