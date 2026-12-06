(() => {
  'use strict';
  const VALID_HOUR = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  const DIRS = ['N','NNO','NO','ONO','O','OZO','ZO','ZZO','Z','ZZW','ZW','WZW','W','WNW','NW','NNW'];
  const finite = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const knots = value => finite(value) === null ? null : value * 3600 / 1852;
  const direction = value => finite(value) !== null && value <= 360 ? DIRS[Math.round(value / 22.5) % 16] : '';
  function localHour(now,timeZone='Europe/Amsterdam') {
    try {
      const dtf = new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric', month:'2-digit', day:'2-digit',hour:'2-digit',hourCycle:'h23'});
      const p=Object.fromEntries(dtf.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
      return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':00';
    } catch { return ''; }
  }
  function hours(data, now=Date.now()) {
    const forecast = data?.hourly, times=forecast?.time, start=localHour(now,data?.timezone);
    if (!Array.isArray(times)||!start) return [];
    return times.map((time,i)=>({time,i}))
      .filter(({time})=>typeof time==='string'&&VALID_HOUR.test(time)&&time>=start)
      .slice(0,12)
      .map(({time,i})=>({
        time,
        wind:knots(forecast.wind_speed_10m?.[i]),
        gust:knots(forecast.wind_gusts_10m?.[i]),
        direction:direction(forecast.wind_direction_10m?.[i]),
        visibility:finite(forecast.visibility?.[i]),
        code:finite(forecast.weather_code?.[i])
      }));
  }
  function timeLabel(time) {
    return time.slice(8,10)+'-'+time.slice(5,7)+' '+time.slice(11,16);
  }
  function visibilityLabel(value) {
    if (value===null) return 'Onbekend';
    return value<1000 ? Math.round(value)+' m' : (value/1000).toLocaleString('nl-NL',{maximumFractionDigits:1})+' km';
  }
  function alerts(hour) {
    const found=[];
    if ([95,96,99].includes(hour.code)) found.push('Onweer in model');
    if ([45,48].includes(hour.code)) found.push('Mist in model');
    if (hour.visibility!==null&&hour.visibility<1000) found.push('Zicht onder 1 km');
    return found;
  }
  const knotLabel=value=>value===null?'Onbekend':Math.round(value)+' kn';
  function mount(root,data,options={}) {
    if (!root) return;
    root.replaceChildren();
    const card=document.createElement('section');
    card.className='weather-vaarweer';
    const place = document.createElement('p');
    place.textContent = 'Lokale modelverwachting voor '+(options.location||'Leeuwarden')+', niet voor je hele route.';
    card.append(place);
    const refresh = document.createElement('p');
    refresh.className='weather-vaarweer-check';
    refresh.textContent=options.offline?'Offline: opgeslagen verwachting. Controleer actuele verwachtingen vóór vertrek.':'Globale weercheck, geen advies om uit te varen.';
    if (Number.isFinite(options.savedAt)) {
      refresh.textContent+=' Opgehaald '+new Date(options.savedAt).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'})+' (NL).';
    }
    card.append(refresh);
    const forecastHours=hours(data);
    if (forecastHours.length) {
      const list=document.createElement('div');
      list.className='weather-vaarweer-hours';
      list.setAttribute('aria-label','Verwachting komende twaalf uur');
      for (const hour of forecastHours) {
        const h=document.createElement('article');
        h.className='weather-day';
        const title=document.createElement('b');
        title.textContent=timeLabel(hour.time);
        const wind=document.createElement('small');
        wind.textContent='Wind '+knotLabel(hour.wind)+(hour.direction?' '+hour.direction:'');
        const gust=document.createElement('small');
        gust.textContent='Vlagen: '+knotLabel(hour.gust);
        const vis=document.createElement('small');
        vis.textContent='Zicht: '+visibilityLabel(hour.visibility);
        const warning=alerts(hour);
        if (warning.length) {
          const note=document.createElement('small');
          note.className='weather-vaarweer-check';
          note.textContent=warning.join(' · ');
          h.append(title,note,wind,gust,vis);
        } else h.append(title,wind,gust,vis);
        list.append(h);
      }
      card.append(list);
    } else {
      const missing=document.createElement('p');
      missing.textContent='Geen uurgegevens beschikbaar. Check de actuele vaarberichten via de links hieronder.';
      card.append(missing);
    }
    const note=document.createElement('p');
    note.textContent='Voor het Wad: controleer het marifoonbericht, windwaarschuwingen, golfhoogte, getij, stroming en stremmingen apart. VMMS controleert die niet.';
    card.append(note);
    const links=document.createElement('div');
    links.className='wheelhouse-links';
    for (const [label,url] of [
      ['KNMI-marifoonbericht','https://www.knmi.nl/nederland-nu/maritiem/marifoon/'],
      ['KNMI-windwaarschuwingen','https://www.knmi.nl/nederland-nu/weer/waarschuwingen-en-verwachtingen/waarschuwingen-kust-en-noordzee'],
      ['RWS Waterinfo','https://waterinfo.rws.nl/'],
      ['Vaarweginformatie','https://www.vaarweginformatie.nl/']
    ]) {
      const link=document.createElement('a');
      link.className='btn secondary small';link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=label;
      links.append(link);
    }
    card.append(links);root.append(card);
  }
  window.VMMS_VAARWEER={hours,alerts,mount};
})();
