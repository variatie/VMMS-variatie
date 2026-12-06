import {readNavigationProfile} from './navigation-profile.mjs';
import {KAART_OBJECTEN} from './kaart-objecten.mjs';
import {fetchAisTargets} from './ais-targets.mjs';
import {destinationPresets} from './route-destinations.mjs';
import {DATA_DATE,isDutchPoint,normalizeVessel,routeWith,wadPreview,loadRouter} from './route-engine.mjs';
import {estimateTrip} from './route-time.mjs';
import {MAX_AIS_AGE,signalKEndpoint,readOwnAis} from './ais-source.mjs';

const KEY='vmms_route_departure_v1',AIS='vmms_ais_source_v1';
const read=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
const coords=point=>point.map(n=>n.toFixed(5)).join(', ');
function getPrivateDeparture(){
  const m=location.hash.match(/^#vertrek=([0-9.]+),([0-9.]+)$/);
  if(!m)return null;
  const point=m.slice(1).map(Number);
  if(!isDutchPoint(point))return null;
  history.replaceState(history.state,'',location.pathname+location.search);
  return point;
}
function mount(root,map){
  const node=root.querySelector('[data-route-panel]');
  if(!node)return ()=>{};
  node.innerHTML=`
    <h4>Vaarroute plannen</h4>
    <div class="vmms-plotter-actions"><label>Vertrek
      <select data-origin><option value="live">Mijn huidige positie</option><option value="manual">Zelf vertrekpunt kiezen</option></select>
    </label>
      <button type="button" class="btn secondary" data-pick-start>Kies vertrek op kaart</button>
      <button type="button" class="btn secondary" data-pick-end>Kies bestemming op kaart</button>
      <button type="button" class="btn secondary" data-save-start>Onthoud vertrek op dit apparaat</button>
    </div>
    <p data-selections role="status"></p>
    <form class="vmms-plotter-actions" data-place-search>
      <label>Zoek bestemming <input name="place" type="search" maxlength="100" required placeholder="Bijv. Harlingen"></label>
      <button type="submit" class="btn secondary">Zoek plaats</button>
    </form>
    <div data-place-results role="status"></div>
    <details open><summary>Scheepsmaten</summary>
      <div class="vmms-route-dims">
        <label>Lengte (m) <input data-length inputmode="decimal"></label>
        <label>Breedte (m) <input data-beam inputmode="decimal"></label>
        <label>Diepgang (m) <input data-draught inputmode="decimal"></label>
        <label>Hoogte boven water (m) <input data-air-draught inputmode="decimal"></label>
      </div>
      <div class="vmms-plotter-actions"><button type="button" class="btn secondary" data-use-ship-profile>Herstel maten van de Variatie</button>
        <button type="button" class="btn secondary" data-use-reference hidden>Neem advertentiematen voorlopig over</button>
        <button type="button" class="btn secondary" data-view="ship">Bewerk standaardmaten</button>
      </div>
      <p data-measure-status role="status"></p>
      <small>Alleen ter voorbereiding. Pas de maten aan voor deze tocht als belading of de stand van het mastje verandert. Een leeg veld wordt niet gecontroleerd.</small>
    </details>
    <div class="vmms-plotter-actions">
      <button type="button" class="btn" data-calculate>Bereken routeschets</button>
      <button type="button" class="btn secondary" data-clear-route>Wis route</button>
    </div>
    <details>
      <summary>Waddenzee: Harlingen ↔ West-Terschelling</summary>
      <p>De routeschets gebruikt de geregistreerde geulen via de Slenk. Deze losse schets begint buitengaats bij Harlingen en controleert geen scheepsmaten. Gebruik haar niet als vaarinstructie.</p>
      <button type="button" class="btn secondary" data-wad-preview>Toon losse Wad-schets</button>
    </details>
    <p data-route-result role="status"></p>
    <p data-wad-note hidden>Oranje stippellijn: Wad-schets via de Slenk. VMMS controleert geen actuele diepte, betonning, stremmingen, getij of stroming. Controleer je actuele Waddenkaart in OpenCPN en <a href="https://www.vaarweginformatie.nl/" target="_blank" rel="noopener noreferrer">Vaarweginformatie</a>. <a href="https://waddenzee.nl/publish/pages/319/rapport_duurzame_vaargeuldimensies_waddenzee.pdf#page=16" target="_blank" rel="noopener noreferrer">Bron vaargeulen</a>.</p>
    <details open><summary>Vaartijd schatten</summary>
      <p>Na een routeschets vult VMMS afstand en geschatte aantallen in. Zonder route kun je ze ook zelf invullen. Tel alleen de bruggen mee die je moet laten openen.</p>
      <form data-eta>
        <div class="vmms-route-dims">
          <label>Vaarafstand (km) <input name="distance" inputmode="decimal" required></label>
          <label>Gemiddeld varend (km/u) <input name="speed" inputmode="decimal" required placeholder="Bijv. 8"></label>
          <label>Brugopeningen (aantal) <input name="bridges" inputmode="numeric" required></label>
          <label>Wachten per brug (min) <input name="bridgeMinutes" inputmode="decimal" placeholder="Bijv. 10"></label>
          <label>Schuttingen (aantal) <input name="locks" inputmode="numeric" required></label>
          <label>Per schutting incl. wachten (min) <input name="lockMinutes" inputmode="decimal" placeholder="Bijv. 25"></label>
          <label>Extra wachttijd (min) <input name="extra" inputmode="decimal"></label>
        </div>
        <button type="submit" class="btn secondary">Bereken vaartijd</button>
      </form>
      <p data-eta-result role="status"></p>
      <small>Een raming op jouw aannames. Brugbediening, stremmingen, waterstand en getij worden niet live gecontroleerd. Zonder bediening kan wachten veel langer duren.</small>
    </details>
    <small>Alleen ter voorbereiding. Vaarwegnet: FIS/Rijkswaterstaat, momentopname ${DATA_DATE}. Lees de actuele brug- en sluisinformatie en gebruik OpenCPN voor navigatie.</small>
    <details><summary>Scheeps-AIS verbinden via Signal K</summary>
      <p>Gebruik het lokale Signal K-adres (bijv. http://localhost:3000) voor de AIS-kaartlaag. Vul ook de exacte bronnaam uit de Signal K Data Browser ($source) in als je jouw eigen schip als vertrekpunt wilt gebruiken. Alles wordt alleen gelezen.</p>
      <form class="vmms-route-dims" data-ais-form>
        <label>Lokale Signal K-server <input name="server" type="url" required placeholder="http://localhost:3000"></label>
        <label>Bronnaam eigen AIS (optioneel) <input name="source" maxlength="100" placeholder="Bronnaam uit Signal K"></label>
        <button type="submit" class="btn secondary">Gebruik deze AIS-bron</button>
        <button type="button" class="btn secondary" data-disconnect-ais>Wis AIS-koppeling</button>
      </form>
    </details>
    <p data-ais-status role="status">AIS niet ingesteld.</p>`;
  const el=k=>node.querySelector('[data-'+k+']'), origin=el('origin'), selections=el('selections'), result=el('route-result');
  const eta=el('eta'),etaStatus=el('eta-result');
  const duration=(minutes)=>{const rounded=Math.round(minutes),hours=Math.floor(rounded/60),rest=rounded%60;return hours?hours+' u'+(rest?' '+rest+' min':''):rest+' min';};
  const etaFields=['distance','bridges','locks'];
  let etaAuto={};
  eta.onsubmit=event=>{
    event.preventDefault();
    try{
      const trip=estimateTrip(Object.fromEntries(new FormData(eta)));
      etaStatus.textContent='Totaal circa '+duration(trip.total)+' · varen '+duration(trip.underway)+
        ' · bruggen '+duration(trip.bridgeWait)+' · schutten '+duration(trip.lockWait)+(trip.extra?' · extra '+duration(trip.extra):'')+'.';
    }catch(error){etaStatus.textContent=error.message;}
  };
  eta.oninput=()=>{etaStatus.textContent='';};
  const cover=L.latLngBounds([50.4,2.7],[54.1,7.7]);
  const privateStart=getPrivateDeparture();
  const prior=read(KEY,null);
  let manual=privateStart||(isDutchPoint(prior)?prior:null),destination=null,mode='',alive=true,
      browser=null,ais=null,aisConfig=read(AIS,null),aisJob=null,aisTimer=null,serial=0,searchSerial=0,pendingSearch=null;
  let startMarker=null,endMarker=null,line=null;
  if(privateStart){origin.value='manual';map.setView(privateStart,16);}
  else if(manual)origin.value='manual';
  const dimensions={length:el('length'),beam:el('beam'),draught:el('draught'),airDraught:el('air-draught')};
  function showDimensions(values,mode,clear){
    const missing=[];
    for(const [key,field] of Object.entries(dimensions)){
      field.value=Number.isFinite(values[key])?String(values[key]).replace('.',','):'';
      if(!field.value)missing.push({length:'lengte',beam:'breedte',draught:'diepgang',airDraught:'hoogte'}[key]);
    }
    const note={saved:'Standaardmaten uit Scheepsgegevens.',reference:'Advertentiematen voor een voorlopige schets; nog niet bevestigd.',empty:'Nog geen bevestigde standaardmaten. Je kunt ze hier voor deze tocht invullen.'};
    el('measure-status').textContent=note[mode]+(missing.length?' Niet ingevuld: '+missing.join(', ')+'.':'');
    if(clear)invalidate();
  }
  function applyShipDefaults(clear=false){
    const profile=readNavigationProfile(window.VMMS_ROUTE_SHIP?.read?.());
    const present=Object.keys(profile.saved).length>0;
    el('use-reference').hidden=!Object.keys(profile.reference).length;
    el('use-reference').onclick=()=>showDimensions(profile.reference,'reference',true);
    showDimensions(profile.saved,present?'saved':'empty',clear);
  }
  el('use-ship-profile').onclick=()=>applyShipDefaults(true);
  for(const field of Object.values(dimensions))field.oninput=()=>{
    el('measure-status').textContent='Maten tijdelijk aangepast. Dit wijzigt je Scheepsgegevens niet.';
    invalidate();
  };
  applyShipDefaults();
  const aisForm=el('ais-form'), aisStatus=el('ais-status');
  const validServer=cfg=>cfg&&typeof cfg.server==='string'&&signalKEndpoint(cfg.server);
  const validConfig=cfg=>validServer(cfg)&&typeof cfg.source==='string'&&cfg.source.trim();
  const targetsToggle=root.querySelector('[data-ais-targets]');
  const targetsStatus=root.querySelector('[data-ais-target-status]');
  const targetLayer=L.layerGroup().addTo(map);
  const targetMarkers=new Map();
  function clearTargets(){targetLayer.clearLayers();targetMarkers.clear();}
  let targetTimer,targetJob,targetVersion=0;
  function stopTargets(){
    targetVersion++;clearTimeout(targetTimer);targetJob?.abort();targetJob=null;
    clearTargets();
  }
  function restartTargets(){
    stopTargets();
    if(!targetsStatus||!targetsToggle?.checked){if(targetsStatus)targetsStatus.textContent='';return;}
    if(!validServer(aisConfig)){targetsStatus.textContent='Stel hieronder eerst je lokale Signal K-server in.';return;}
    const ver=targetVersion,cfg=aisConfig;
    const pollTargets=async()=>{
      if(!alive||targetVersion!==ver||!targetsToggle.checked)return;
      const controller=new AbortController();targetJob=controller;
      const deadline=setTimeout(()=>controller.abort(),4500);
      try{
        const list=await fetchAisTargets(cfg.server,{signal:controller.signal});
        if(!alive||targetVersion!==ver)return;
        const onChart=list.filter(x=>isDutchPoint([x.latitude,x.longitude]));
        const currentIds=new Set(onChart.map(x=>x.id));
        for(const [id,entry] of targetMarkers)if(!currentIds.has(id)){targetLayer.removeLayer(entry.marker);targetMarkers.delete(id);}
        for(const target of onChart){
          const point=[target.latitude,target.longitude];
          let entry=targetMarkers.get(target.id);
          if(!entry){
            const marker=L.circleMarker(point,{radius:6,color:'#fff',weight:2,fillColor:'#906024',fillOpacity:1,interactive:true,bubblingMouseEvents:false});
            const label=document.createElement('span'),popup=document.createElement('div'),title=document.createElement('b'),update=document.createElement('p');
            popup.append(title,update);
            marker.bindTooltip(label);marker.bindPopup(popup);targetLayer.addLayer(marker);
            entry={marker,label,title,update};targetMarkers.set(target.id,entry);
          }else entry.marker.setLatLng(point);
          entry.label.textContent=target.name;entry.title.textContent=target.name;
          entry.update.textContent='Laatste AIS-bericht: '+new Date(target.timestamp).toLocaleTimeString('nl-NL');
        }
        targetsStatus.textContent=onChart.length?onChart.length+(onChart.length===1?' recent AIS-doel':' recente AIS-doelen')+' op de kaart.':'Geen recente AIS-doelen op de overzichtskaart. Dat betekent niet dat het water vrij is.';
      }catch{
        if(!alive||targetVersion!==ver)return;
        clearTargets();targetsStatus.textContent='AIS-doelen niet beschikbaar. Controleer je lokale Signal K-verbinding en of Signal K je eigen schip herkent.';
      }finally{
        clearTimeout(deadline);
        if(alive&&targetVersion===ver){targetJob=null;targetTimer=setTimeout(pollTargets,5500);}
      }
    };
    targetsStatus.textContent='Andere AIS-schepen opvragen via je lokale Signal K-server…';
    pollTargets();
  }
  if(targetsToggle)targetsToggle.onchange=restartTargets;
  const live=()=>{
    if(ais&&Date.now()-ais.timestamp<MAX_AIS_AGE)return {point:ais.point,label:'eigen AIS'};
    if(browser&&Date.now()-browser.timestamp<20000)return {point:browser.point,label:'browserlocatie'};
    return null;
  };
  function displayMarkers(){
    if(!alive)return;
    const start=origin.value==='manual'?(manual?{point:manual,label:'handmatig'}:null):live();
    startMarker?.remove();endMarker?.remove();
    startMarker=start?L.circleMarker(start.point,{radius:8,color:'#124579',fillColor:'#ffffff',fillOpacity:1,weight:3}).addTo(map).bindTooltip('Vertrek'):null;
    endMarker=destination?L.circleMarker(destination,{radius:8,color:'#7f2558',fillColor:'#ffffff',fillOpacity:1,weight:3}).addTo(map).bindTooltip('Bestemming'):null;
    const where=start?'Vertrek ('+start.label+'): '+coords(start.point):origin.value==='manual'?'Vertrek nog niet gekozen.':'Geen actuele positie. Kies handmatig of zet browserlocatie aan.';
    selections.textContent=(mode==='start'?'Tik op de kaart voor vertrek. ':mode==='end'?'Tik op de kaart voor bestemming. ':'')+
      where+' '+(destination?'Bestemming: '+coords(destination)+'.':'Bestemming nog niet gekozen.');
    el('save-start').disabled=!manual;
  }
  function invalidate(clearText=true){
    el('wad-note').hidden=true;
    serial++;
    line?.remove();line=null;
    for(const key of etaFields)if(etaAuto[key]!==undefined&&eta.elements[key].value===etaAuto[key])eta.elements[key].value='';
    etaAuto={};etaStatus.textContent='';
    el('calculate').disabled=false;
    if(clearText)result.textContent='';
  }
  const picked=ev=>{
    if(!mode)return;
    const point=[ev.latlng.lat,ev.latlng.lng];
    if(!isDutchPoint(point))return;
    if(mode==='start'){manual=point;origin.value='manual';}else destination=point;
    mode='';invalidate();displayMarkers();
  };
  map.on('click',picked);
  origin.onchange=()=>{mode=''; invalidate();displayMarkers();};
  el('pick-start').onclick=()=>{mode='start';origin.value='manual';invalidate();displayMarkers();};
  el('pick-end').onclick=()=>{mode='end';displayMarkers();};
  el('save-start').onclick=()=>{
    if(manual)result.textContent=save(KEY,manual)?'Vertrek alleen op dit apparaat onthouden.':'Vertrek kon niet lokaal worden onthouden.';
  };
  el('clear-route').onclick=()=>{destination=null;mode='';invalidate();displayMarkers();};
  const fromBrowser=event=>{
    browser=event.detail&&isDutchPoint(event.detail.point)?event.detail:null;
    if(origin.value==='live'&&!ais)displayMarkers();
  };
  root.addEventListener('vmms-browser-fix',fromBrowser);
  function restartAIS(){
    clearTimeout(aisTimer);aisJob?.abort();aisJob=null;ais=null;displayMarkers();
    if(!validConfig(aisConfig)){aisStatus.textContent=validServer(aisConfig)?'Signal K ingesteld. Voor je eigen positie kun je een bron invullen.':'AIS niet ingesteld.';return;}
    aisStatus.textContent='Lokale AIS-positie opvragen…';
    const cfg=aisConfig;
    const poll=async()=>{
      if(!alive||aisConfig!==cfg)return;
      const before=ais;
      const controller=new AbortController();aisJob=controller;
      const timeout=setTimeout(()=>controller.abort(),3500);
      try{
        const data=await fetch(signalKEndpoint(cfg.server),{signal:controller.signal,credentials:'omit',cache:'no-store',redirect:'error'}).then(response=>{
          if(!response.ok)throw new Error('Lokale bron niet leesbaar');
          return response.json();
        });
        if(!alive||aisConfig!==cfg)return;
        ais=readOwnAis(data,cfg.source);
        if(ais&&!isDutchPoint(ais.point))ais=null;
        aisStatus.textContent=ais?'Eigen AIS-positie · laatste bericht '+new Date(ais.timestamp).toLocaleTimeString('nl-NL')+'.':
          'Geen recente positie van de ingestelde eigen AIS-bron. Staat de AIS uit, kies dan handmatig of gebruik browserlocatie.';
      }catch{
        if(!alive||aisConfig!==cfg)return;
        ais=null;
        aisStatus.textContent='Lokale AIS-bron niet bereikbaar. Controleer Signal K en toegang in de browser.';
      }finally{
        clearTimeout(timeout);
        if(alive&&aisConfig===cfg){
          if(origin.value==='live'&&(!ais||!before||ais.timestamp!==before.timestamp))displayMarkers();
          aisTimer=setTimeout(poll,5000);
        }
      }
    };
    poll();
  }
  if(validServer(aisConfig)){
    aisForm.elements.server.value=aisConfig.server;aisForm.elements.source.value=aisConfig.source||'';restartAIS();restartTargets();
  }
  aisForm.onsubmit=event=>{
    event.preventDefault();
    const next={server:aisForm.elements.server.value.trim(),source:aisForm.elements.source.value.trim()};
    if(!validServer(next)){aisStatus.textContent='Gebruik localhost, of een lokaal HTTPS-adres van Signal K.';return;}
    aisConfig=next;save(AIS,next);restartAIS();restartTargets();
  };
  el('disconnect-ais').onclick=()=>{aisConfig=null;save(AIS,null);aisForm.reset();restartAIS();restartTargets();};
  el('place-search').onsubmit=async event=>{
    event.preventDefault();
    const query=event.currentTarget.elements.place.value.trim();
    const target=el('place-results');
    pendingSearch?.abort();
    const local=++searchSerial;
    const presets=destinationPresets(query);
    if(presets.length){
      target.replaceChildren();
      for(const {label,point} of presets){
        const option=document.createElement('button');option.type='button';option.className='btn secondary';option.textContent=label;
        option.onclick=()=>{
          destination=point;mode='';invalidate();displayMarkers();map.setView(destination,16);
          target.textContent='Bestemming: '+label+'. Punt op de vaarweg, geen ligplaats of bevestiging van doorvaart.';
        };
        target.append(option);
      }
      return;
    }
    const request=new AbortController();pendingSearch=request;
    const timeout=setTimeout(()=>request.abort(),6000);
    target.textContent='Plaatsen zoeken…';
    try{
      const p=new URLSearchParams({q:query,rows:'5',fl:'weergavenaam,centroide_ll',fq:'type:(woonplaats OR adres)'});
      const data=await fetch('https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?'+p,{signal:request.signal,credentials:'omit'}).then(r=>{if(!r.ok)throw Error();return r.json();});
      if(!alive||local!==searchSerial)return;
      target.replaceChildren();
      for(const row of data.response?.docs||[]){
        const m=row.centroide_ll?.match(/^POINT\(([-.\d]+) ([-.\d]+)\)$/);
        if(!m||typeof row.weergavenaam!=='string')continue;
        const point=[Number(m[2]),Number(m[1])];
        if(!cover.contains(point))continue;
        const option=document.createElement('button');option.type='button';option.className='btn secondary';option.textContent=row.weergavenaam+' · toon op kaart';
        option.onclick=()=>{
          destination=null;mode='end';invalidate();displayMarkers();map.setView(point,16);
          target.textContent='Dit is een plaats- of adrespunt, geen vaarpunt. Tik op de kaart in het water bij je bestemming.';
        };
        target.append(option);
      }
      if(!target.children.length)target.textContent='Geen bestemming gevonden. Kies een punt op de kaart.';
    }catch{if(alive&&local===searchSerial)target.textContent='Zoeken lukt nu niet. Kies een punt op de kaart.';}
    finally{clearTimeout(timeout);}
  };
  const showLine=route=>{
    line=L.featureGroup(route.sections.map(part=>L.polyline(part.coordinates,{color:part.onWad?'#bc520f':'#832ff1',weight:5,dashArray:part.onWad?'3 9':'10 8'}))).addTo(map);
    map.fitBounds(line.getBounds(),{padding:[24,24],maxZoom:17});
    el('wad-note').hidden=!route.wadM;
  };
  const kilometres=m=>(m/1000).toLocaleString('nl-NL',{maximumFractionDigits:1});
  el('wad-preview').onclick=async()=>{
    mode=''; invalidate(); displayMarkers();
    const job=serial;
    el('wad-preview').disabled=true;
    result.textContent='Waddenzeeschets laden…';
    try{
      const router=await loadRouter();
      if(!alive||job!==serial)return;
      const preview=wadPreview(router,window.proj4);
      showLine(preview);
      result.textContent='Losse Wad-schets Harlingen – West-Terschelling: '+kilometres(preview.lengthM)+' km via de Slenk. Zonder maatcontrole; geen route vanaf je gekozen vertrekpunt.';
    }catch(error){if(alive&&job===serial)result.textContent=error.message||'Waddenzeeschets niet beschikbaar.';}
    finally{if(alive)el('wad-preview').disabled=false;}
  };
  el('calculate').onclick=async()=>{
    mode='';displayMarkers();
    const start=origin.value==='manual'?(manual?{point:manual,label:'handmatig'}:null):live();
    if(!start||!destination){result.textContent='Kies een vertrekpunt en bestemming. Voor ‘Mijn huidige positie’ heb je een actuele positie nodig.';return;}
    let vessel;
    try{vessel=normalizeVessel({length:el('length').value,beam:el('beam').value,draught:el('draught').value,airDraught:el('air-draught').value});}
    catch(error){result.textContent=error.message;return;}
    invalidate();
    const job=serial,end=destination;
    el('calculate').disabled=true;result.textContent='Vaarwegnet laden en routeschets berekenen…';
    try{
      const router=await loadRouter();
      if(!alive||job!==serial)return;
      if(origin.value==='live'&&!live()){result.textContent='De actuele positie is weggevallen. Probeer opnieuw of kies vertrek handmatig.';return;}
      const route=routeWith(router,window.proj4,start.point,end,vessel);
      showLine(route);
      etaAuto={distance:(route.lengthM/1000).toFixed(2),bridges:String(route.delay.bridges),locks:String(route.delay.locks)};
      for(const key of etaFields)eta.elements[key].value=etaAuto[key];
      etaStatus.textContent='Voorstel uit kaartdata: '+etaAuto.bridges+' beweegbare bruggen buiten sluizen en '+etaAuto.locks+' sluizen. Pas de aantallen aan op je planning.';

      result.textContent='Routeschets: '+kilometres(route.lengthM)+(route.wadM?' km totaal, waarvan '+kilometres(route.wadM)+' km Wad via de Slenk':'')+
        (route.wadM?'.':' km.')+' In deze data: '+route.bridges+' brug(gen), '+route.locks+' sluis/sluizen. Afstand van gekozen punten tot de vaarlijn: '+
        route.offsets.map(n=>Math.round(n)+' m').join(' / ')+'. Vertrek: '+start.label+'. '+
        (route.dimensionCount?route.dimensionCount+' ingevulde maat/maten gefilterd met kaartdata; controleer ontbrekende maten en onbekende grenzen zelf.':'Scheepsmaten niet gecontroleerd.');
    }catch(error){if(alive&&job===serial)result.textContent=error.message||'Routeschets niet beschikbaar.';}
    finally{if(alive&&job===serial)el('calculate').disabled=false;}
  };
  root.vmmsRouteCenter=()=>{
    const position=live();
    if(position)return position;
    return origin.value==='manual'&&manual?{point:manual,label:'handmatig vertrekpunt'}:null;
  };
  displayMarkers();
  return ()=>{
    delete root.vmmsRouteCenter;
    alive=false;clearTimeout(aisTimer);aisJob?.abort();pendingSearch?.abort();stopTargets();targetLayer.remove();
    root.removeEventListener('vmms-browser-fix',fromBrowser);map.off('click',picked);
  };
}
window.VMMS_ROUTE_PANEL={mount};
window.VMMS_MAP_OBJECTS=KAART_OBJECTEN;
window.VMMS_ROUTE_PROFILE_TOOLS={readNavigationProfile,normalizeVessel};
