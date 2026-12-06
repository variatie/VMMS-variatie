import {Router,NoRouteError,TooFarError} from './vendor/dutch-waterways/router.mjs';

const RD = '+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 ' +
  '+x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.417,50.3319,465.552,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs';
export const DATA_DATE='1 december 2026';
export const MAX_ACCESS=150;
export function isDutchPoint(point) {
  return Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)&&
    point[0]>=50.4&&point[0]<=54.1&&point[1]>=2.7&&point[1]<=7.7;
}
export function normalizeVessel(raw) {
  const keys=['length','beam','draught','airDraught'];
  const numbers=keys.map(key=>String(raw[key] ?? '').trim());
  if(numbers.every(n=>n===''))return {};
  const limits=[500,100,30,100];
  if(numbers.some((n,i)=>!/^\d+([.,]\d+)?$/.test(n)||Number(n.replace(',','.'))<=0||Number(n.replace(',','.'))>limits[i])){
    throw new Error('Vul alle vier scheepsmaten in meter in, of laat ze alle vier leeg voor een ongecontroleerde schets.');
  }
  return Object.fromEntries(keys.map((key,i)=>[key,Number(numbers[i].replace(',','.'))]));
}
export function routeWith(router,project,start,end,vessel) {
  if(!isDutchPoint(start)||!isDutchPoint(end))throw new Error('Kies vertrek en bestemming bij een Nederlandse vaarweg.');
  const toRD=([lat,lon])=>project('EPSG:4326',RD,[lon,lat]);
  const toLL=xy=>project(RD,'EPSG:4326',xy).reverse();
  try{
    const r=router.route(toRD(start),toRD(end),vessel,{maxAccess:MAX_ACCESS});
    if(!(r.lengthM>=10))throw new Error('Vertrek en bestemming liggen bij hetzelfde punt op de vaarweg.');
    return {coordinates:r.coords.map(toLL),lengthM:r.lengthM,offsets:[r.origin.distance,r.destination.distance],
      bridges:r.bridges.length,locks:r.locks.length,dimensionsApplied:Boolean(vessel.length)};
  }catch(error){
    if(error instanceof TooFarError)throw new Error('Een punt ligt te ver van een bruikbare vaarweg. Tik bij het water en probeer opnieuw.');
    if(error instanceof NoRouteError)throw new Error('Geen aaneengesloten route in de netwerkdata voor deze punten en opgegeven maten.');
    throw error;
  }
}
let loading;
export function loadRouter(){
  if(!loading)loading=(async()=>{
    if(!('DecompressionStream' in globalThis))throw new Error('Werk Firefox bij om de routegegevens te openen.');
    const segments=await Promise.all([0,1,2,3,4].map(async n=>{
      const response=await fetch(new URL('./waterway-data/fis-v20261201-'+n+'.bin',import.meta.url),{signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw new Error('Vaarweggegevens konden niet worden geladen.');
      return response.arrayBuffer();
    }));
    const stream=new Blob(segments).stream().pipeThrough(new DecompressionStream('gzip'));
    const network=await new Response(stream).json();
    if(network.format!==1||network.crs!=='EPSG:28992')throw new Error('Vaarweggegevens worden niet herkend.');
    return new Router(network);
  })().catch(error=>{loading=null;throw error;});
  return loading;
}
