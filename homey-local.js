(() => {
  'use strict';
  const endpoint='http://127.0.0.1:8768/api/homey/snapshot';
  const isPair=value=>/^[a-f0-9]{64}$/.test(String(value||'').trim());
  const isTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(value)&&Number.isFinite(Date.parse(value));
  let view, deck, code='', seconds, request, version=0, snapshot=null;
  function normalize(payload) {
    if(payload?.ok!==true||!Array.isArray(payload.devices)||!isTime(payload.fetchedAt))return null;
    const items=[];
    for(const device of payload.devices.slice(0,30)){
      const name=typeof device?.name==='string'?device.name.trim().slice(0,120):'';
      if(!name)continue;
      const t=device.temperatureC;
      const temperature=typeof t==='number'&&Number.isFinite(t)&&t>=-40&&t<=100?t:null;
      const light=typeof device.lightOn==='boolean'?device.lightOn:null;
      items.push({name,temperature,light,
        temperatureAt:isTime(device.temperatureUpdatedAt)?device.temperatureUpdatedAt:'',
        lightAt:isTime(device.lightUpdatedAt)?device.lightUpdatedAt:''});
    }
    return {items,fetchedAt:payload.fetchedAt};
  }
  const time=value=>value?new Date(value).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'}):'onbekend';
  function text(tag,value,className) {
    const e=document.createElement(tag);e.textContent=value;if(className)e.className=className;return e;
  }
  function cards(root,rows) {
    root.replaceChildren();
    for(const d of rows){
      const card=text('article','', 'weather-day');
      card.append(text('b',d.name));
      if(d.temperature!==null)card.append(text('strong',d.temperature.toLocaleString('nl-NL',{maximumFractionDigits:1})+' °C'),text('small','Temperatuur gemeten: '+time(d.temperatureAt)));
      if(d.light!==null)card.append(text('strong',d.light?'Verlichting aan':'Verlichting uit'),text('small','Laatst gemeld: '+time(d.lightAt)));
      if(d.light===null&&d.temperature===null)card.append(text('small','Geen actuele waarde ontvangen.'));
      root.append(card);
    }
  }
  function render(status) {
    if(view){
      view.querySelector('[data-homey-status]').textContent=status;
      const list=view.querySelector('[data-homey-devices]');
      cards(list,snapshot?.items||[]);
    }
    if(deck?.isConnected){
      cards(deck.querySelector('[data-homey-mini]'),snapshot?.items.slice(0,3)||[]);
      deck.querySelector('p').textContent=snapshot?'Laatste Homey-waarde: '+time(snapshot.fetchedAt)+' (kan verouderd zijn).':'Nog geen Homey-gegevens. Open Homey om te koppelen.';
    }
  }
  function stop({forget=false}={}) {
    clearInterval(seconds);seconds=undefined;
    request?.abort();request=null;
    version++;
    if(forget){code='';snapshot=null;render('Homey is niet verbonden.');}
    view=null;
  }
  async function poll() {
    if(!view||!isPair(code)||request)return;
    const current=version, controller=new AbortController();
    request=controller;
    try{
      const response=await fetch(endpoint,{
        cache:'no-store',redirect:'error',credentials:'omit',
        headers:{'X-VMMS-Pair':code},
        signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])
      });
      if(version!==current)return;
      if(response.status===401||response.status===403){snapshot=null;render('Koppelcode geweigerd. Gebruik alleen de tijdelijke code uit het Homey-hulpvenster.');return;}
      if(!response.ok)throw Error();
      const next=normalize(await response.json());
      if(version!==current)return;
      if(!next)throw Error();
      snapshot=next;
      render((next.items.length?'Homey verbonden · alleen-lezen.':'Homey geeft geen gekozen apparaten door.')+' Opgehaald '+time(next.fetchedAt)+'.');
    }catch(error){
      if(version===current){render('Geen nieuwe gegevens. Controleer het Homey-hulpvenster en of Chrome lokale toegang toestaat.'+(snapshot?' Hieronder staat de laatst opgehaalde waarde van '+time(snapshot.fetchedAt)+'.':''));}
    }finally{if(version===current)request=null;}
  }
  function mount(node) {
    if(!node||view===node)return;
    stop();view=node;
    node.innerHTML=`<section class="card">
      <div class="section-title"><h3>Homey Pro</h3></div>
      <p>Kamertemperatuur en de stand van je gekozen lampen. VMMS schakelt of wijzigt niets.</p>
      <a class="btn secondary" href="homey-koppeling/VMMS-Homey.zip">Download Homey-koppeling</a>
      <details>
        <summary>Eenmalig instellen</summary>
        <p>Pak de ZIP uit en open <b>Start-Homey.cmd</b> op Windows. In Linux open je <b>vmms_homey.py</b> met Python 3.10 of nieuwer. De computer en Homey moeten op hetzelfde boordnetwerk zitten.</p>
        <p>Maak in Homey een API-sleutel met alleen leesrechten voor apparaten. Voer die sleutel in het hulpprogramma in, nooit hier. Kies daar je lampen en sensoren.</p>
      </details>
      <form data-homey-form class="vmms-homey-form">
        <label>Tijdelijke koppelcode<input type="password" maxlength="64" autocomplete="off" required name="pair"></label>
        <button class="btn" type="submit">Verbind Homey</button>
        <button type="button" class="btn secondary" data-homey-stop>Verbreek verbinding</button>
      </form>
      <p data-homey-status role="status"></p>
      <div class="weather-vaarweer-hours" data-homey-devices></div>
    </section>`;
    const form=node.querySelector('form');
    form.onsubmit=event=>{
      event.preventDefault();
      const next=form.elements.pair.value.trim();
      form.reset();
      if(!isPair(next)){render('Gebruik de 64 tekens van de tijdelijke koppelcode, niet je Homey-API-sleutel.');return;}
      clearInterval(seconds);request?.abort();request=null;version++;code=next;snapshot=null;
      render('Homey-gegevens ophalen…');poll();seconds=setInterval(poll,25000);
    };
    node.querySelector('[data-homey-stop]').onclick=()=>{
      stop({forget:true});mount(node);
    };
    render(code?'Homey-gegevens ophalen…':'Homey is niet verbonden.');
    if(code){poll();seconds=setInterval(poll,25000);}
  }
  function mountDashboard(root,open) {
    if(!root)return;
    deck=root; deck.replaceChildren();
    const header=text('div','','section-title'),heading=text('h3','Homey aan boord');
    const go=text('button','Open Homey','btn secondary');go.type='button';go.onclick=open;
    header.append(heading,go);deck.append(header,text('p',''));
    const mini=text('div','','weather-vaarweer-hours');mini.setAttribute('data-homey-mini','');deck.append(mini);
    render('Homey is niet verbonden.');
  }
  window.VMMS_HOMEY_LOCAL={mount,mountDashboard,stop,normalize,isPair};
})();
