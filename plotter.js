(() => {
  'use strict';
  const HOME=[53.201,5.799], MAX_AGE=20000;
  const BASE='https://service.pdok.nl/kadaster/brt-achtergrondkaart/wmts/v2_0/standaard/EPSG%3A3857/{matrix}/{x}/{y}.png';
  const WATER='https://service.pdok.nl/rws/nationaal-wegenbestand-vaarwegen/wms/v1_0';
  let dispose=()=>{};

  function mount(root){
    dispose();
    if(!root)return;
    root.innerHTML=`
      <section class="card">
        <h3>Kaartplotter · proefversie</h3>
        <p>Online overzichtskaart met Nederlandse vaarwegen. Geen nautische ENC, dieptes of AIS-doelen van andere schepen. Gebruik OpenCPN en actuele vaarweginformatie voor navigatie.</p>
        <div class="vmms-plotter-actions">
          <button type="button" class="btn" data-gps>Toon mijn locatie</button>
          <button type="button" class="btn secondary" data-center>Centreer kaart</button>
          <button type="button" class="btn secondary" data-home>Leeuwarden</button>
          <button type="button" class="btn secondary" data-zoom-in>Zoom +</button>
          <button type="button" class="btn secondary" data-zoom-out>Zoom −</button>
          <label><input type="checkbox" data-water checked> Vaarwegen</label>
        </div>
        <p data-gps-status role="status">Locatie staat uit.</p>
        <div data-chart class="vmms-chart" role="region" aria-label="Overzichtskaart van Nederland"></div>
        <p data-map-status role="status">Online kaart laden…</p>
        <section class="vmms-route-panel" data-route-panel aria-label="Vaarroute plannen"></section>
        <p class="muted">De positie komt van je browser en is niet automatisch die van je USB-gps. VMMS bewaart geen route of positie. De online kaartleverancier ontvangt aanvragen voor het gebied dat je bekijkt.</p>
        <a href="https://www.vaarweginformatie.nl/" target="_blank" rel="noopener noreferrer">Open officiële vaarweginformatie</a>
      </section>`;
    const el=key=>root.querySelector('[data-'+key+']');
    const gps=el('gps'),center=el('center'),home=el('home'),waterToggle=el('water');
    const gpsStatus=el('gps-status'),mapStatus=el('map-status');
    if(!window.L){
      mapStatus.textContent='Kaartmodule niet beschikbaar. Open het portaal opnieuw zodra je online bent.';
      gps.disabled=center.disabled=home.disabled=waterToggle.disabled=el('zoom-in').disabled=el('zoom-out').disabled=true;
      return;
    }
    const bounds=L.latLngBounds([50.4,2.7],[54.1,7.7]);
    const map=L.map(el('chart'),{maxBounds:bounds,maxBoundsViscosity:1,minZoom:7,maxZoom:21}).setView(HOME,13);
    const base=L.tileLayer(BASE,{bounds,noWrap:true,maxNativeZoom:19,maxZoom:21,matrix:data=>String(data.z).padStart(2,'0'),
      attribution:'<a href="https://www.pdok.nl/" target="_blank" rel="noopener">PDOK / Kadaster (BRT)</a>'});
    const water=L.tileLayer.wms(WATER,{layers:'vaarwegvakken',version:'1.3.0',format:'image/png',
      transparent:true,bounds,noWrap:true,maxZoom:21,opacity:.8,attribution:'Rijkswaterstaat / PDOK (NWB Vaarwegen)'});
    const failed={base:false,water:false};
    function setMapStatus(){
      mapStatus.textContent=!navigator.onLine?'Offline: kaartbeelden zijn niet gegarandeerd. Gebruik OpenCPN.':
        failed.base?'Achtergrondkaart niet volledig geladen. Gebruik OpenCPN.':
        waterToggle.checked&&failed.water?'Vaarweglaag niet volledig geladen. Ontbrekende lijnen betekenen niet dat het water vrij is.':
        'Online overzichtskaart · geen vervanging van OpenCPN.';
    }
    const monitor=(layer,key)=>{
      layer.on('loading',()=>{failed[key]=false;});
      layer.on('tileerror',()=>{failed[key]=true;setMapStatus();});
      layer.on('load',setMapStatus);
    };
    monitor(base,'base');monitor(water,'water');
    base.addTo(map);water.addTo(map);
    waterToggle.onchange=()=>{if(waterToggle.checked)water.addTo(map);else map.removeLayer(water);setMapStatus();};
    home.onclick=()=>map.setView(HOME,13);
    el('zoom-in').onclick=()=>map.zoomIn();
    el('zoom-out').onclick=()=>map.zoomOut();
    const disposeRoutes=window.VMMS_ROUTE_PANEL?.mount(root,map)||(()=>{});
    window.addEventListener('online',setMapStatus);
    window.addEventListener('offline',setMapStatus);
    setMapStatus();

    let watch=null,timer=null,marker=null,circle=null,latest=null,request=0,centerPending=false;
    function clearFix(){
      if(marker)map.removeLayer(marker);
      if(circle)map.removeLayer(circle);
      marker=circle=latest=null;
      root.dispatchEvent(new CustomEvent('vmms-browser-fix',{detail:null}));
      clearTimeout(timer);
    }
    function stopLocation(message='Locatie staat uit.'){
      request++;centerPending=false;
      if(watch!==null)navigator.geolocation.clearWatch(watch);
      watch=null;
      clearFix();
      gps.textContent='Toon mijn locatie';
      gpsStatus.textContent=message;
    }
    center.onclick=()=>{
      const point=root.vmmsRouteCenter?.();
      if(point){
        map.setView(point.point,Math.max(map.getZoom(),16));gpsStatus.textContent='Kaart gecentreerd op '+point.label+'.';return;
      }
      if(latest&&Date.now()-latest.timestamp<MAX_AGE){
        map.setView(latest.coordinates,Math.max(map.getZoom(),16));return;
      }
      centerPending=true;
      if(watch===null)gps.click();
      if(watch!==null)gpsStatus.textContent='Kaart centreert zodra je browser een geldige positie heeft. Je kunt ook zelf een vertrekpunt kiezen.';
    };
    gps.onclick=()=>{
      if(watch!==null){stopLocation();return;}
      if(!navigator.geolocation){stopLocation('Deze browser kan geen locatie leveren.');return;}
      const thisRequest=++request;
      gps.textContent='Stop locatie';
      gpsStatus.textContent='Wachten op een verse positie van je browser…';
      watch=navigator.geolocation.watchPosition(position=>{
        if(thisRequest!==request)return;
        const {latitude,longitude,accuracy}=position.coords;
        const age=Date.now()-position.timestamp;
        const coordinates=[latitude,longitude];
        if(!coordinates.every(Number.isFinite)||!Number.isFinite(accuracy)||accuracy<0||
           !Number.isFinite(age)||age>=MAX_AGE||age < -5000){
          clearFix();gpsStatus.textContent='Geen geldige, recente browserpositie.';return;
        }
        if(!bounds.contains(coordinates)){
          clearFix();gpsStatus.textContent='Je browserpositie ligt buiten deze overzichtskaart.';return;
        }
        if(accuracy>100){
          clearFix();gpsStatus.textContent='Browserpositie te onnauwkeurig (± '+Math.ceil(accuracy)+' m). Geen positieteken.';return;
        }
        if(!marker){
          circle=L.circle(coordinates,{radius:accuracy,weight:1,color:'#1561a8',fillOpacity:.14,interactive:false}).addTo(map);
          marker=L.circleMarker(coordinates,{radius:7,color:'#fff',weight:2,fillColor:'#147fe9',fillOpacity:1,interactive:false}).addTo(map);
        }else{marker.setLatLng(coordinates);circle.setLatLng(coordinates).setRadius(accuracy);}
        latest={coordinates,timestamp:position.timestamp};
        root.dispatchEvent(new CustomEvent('vmms-browser-fix',{detail:{point:coordinates,timestamp:position.timestamp}}));
        if(centerPending){centerPending=false;map.setView(coordinates,Math.max(map.getZoom(),16));}
        gpsStatus.textContent='Browserpositie · ± '+Math.ceil(accuracy)+' m · '+new Date(position.timestamp).toLocaleTimeString('nl-NL');
        clearTimeout(timer);
        timer=setTimeout(()=>{clearFix();gpsStatus.textContent='Geen actuele positie. Laatste fix is niet meer zichtbaar.';},MAX_AGE-Math.max(0,age));
      },error=>{
        if(thisRequest!==request)return;
        if(error.code===1){stopLocation('Locatietoegang is geweigerd.');return;}
        clearFix();gpsStatus.textContent='Geen betrouwbare browserpositie beschikbaar.';
      },{enableHighAccuracy:true,maximumAge:0,timeout:12000});
    };
    dispose=()=>{
      disposeRoutes();
      stopLocation();
      window.removeEventListener('online',setMapStatus);
      window.removeEventListener('offline',setMapStatus);
      map.remove();
      dispose=()=>{};
    };
  }
  window.VMMS_PLOTTER={mount,unmount:()=>dispose()};
})();
