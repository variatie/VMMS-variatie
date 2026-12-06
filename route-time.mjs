const number = (value,min,max,label) => {
  const raw=String(value??'').trim();
  if(!/^\d+([.,]\d+)?$/.test(raw))throw new Error('Vul '+label+' in.');
  const n=Number(raw.replace(',','.'));
  if(!Number.isFinite(n)||n<min||n>max)throw new Error('Ongeldige waarde voor '+label+'.');
  return n;
};
export function estimateTrip(input){
  const distance=number(input.distance,0.01,1500,'de vaarafstand in km');
  const speed=number(input.speed,0.1,100,'je gemiddelde snelheid in km/u');
  const bridges=number(input.bridges,0,500,'het aantal brugopeningen');
  const locks=number(input.locks,0,300,'het aantal schuttingen');
  if(!Number.isInteger(bridges)||!Number.isInteger(locks))throw new Error('Gebruik hele aantallen bruggen en sluizen.');
  const underway=distance/speed*60;
  const bridgeWait=bridges?bridges*number(input.bridgeMinutes,0,720,'minuten per brugopening'):0;
  const lockWait=locks?locks*number(input.lockMinutes,0,1440,'minuten per schutting, inclusief wachten'):0;
  const extra=String(input.extra??'').trim()?number(input.extra,0,2880,'extra minuten'):0;
  return {underway,bridgeWait,lockWait,extra,total:underway+bridgeWait+lockWait+extra};
}
export function delayCounts(route){
  const unique=(list)=>list.filter((item,index)=>!list.slice(0,index).some(prior=>
    (prior.name===item.name&&Math.abs(prior.atKm-item.atKm)<0.15)||prior.index===item.index));
  const locks=unique(route.locks||[]);
  const bridges=unique((route.bridges||[]).filter(s=>s.movable===true)).filter(bridge=>
    !(/sluis|benedenhoofd|buitenhoofd|binnenhoofd|bovenhoofd/i.test(bridge.name)&&
      locks.some(lock=>Math.abs(lock.atKm-bridge.atKm)<0.15)));
  return {bridges:bridges.length,locks:locks.length};
}
