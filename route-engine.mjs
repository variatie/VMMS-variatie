import {Router,NoRouteError,TooFarError} from './vendor/dutch-waterways/router.mjs';
import {delayCounts} from './route-time.mjs';

const RD = '+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 ' +
  '+x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.417,50.3319,465.552,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs';
export const DATA_DATE='1 december 2026';
export const MAX_ACCESS=150;
// FIS 028, municipality CVDR678166: these city-centre bridges are normally
// operated for destination traffic only. Do not propose them as a through route.
const CENTRE_SECTIONS=new Set([40187336,40187435]);
const CAMBUUR_SOURCE='Cambuursterbrug';
export function createRouter(data){
  const original=new Router(data);
  const marker=original.structures.find(s=>s.name===CAMBUUR_SOURCE&&data.edges.sectionId[s.edge]===35228428);
  if(!marker)return original;
  // Split the FIS reach just south of the fixed bridge. A departure on the
  // southern side need not pass the bridge, but a northbound shortcut does.
  const copy=structuredClone(data),e=marker.edge,n=original.n;
  const split=marker.offset-0.1,total=original.length[e];
  if(split<=0||split>=total)return original;
  const join=copy.nodes++, target=copy.edges.target[e];
  for(const column of Object.values(copy.edges))column.push(column[e]);
  copy.edges.target[e]=join;copy.edges.source[n]=join;copy.edges.target[n]=target;
  copy.edges.coords[e]=original.piece({edge:e,from:0,until:split}).flat();
  copy.edges.coords[n]=original.piece({edge:e,from:split,until:total}).flat();
  copy.edges.length[e]=split;copy.edges.length[n]=total-split;
  copy.structures.edge.forEach((v,i)=>{
    if(v===e&&copy.structures.offset[i]>split){copy.structures.edge[i]=n;copy.structures.offset[i]-=split;}
  });
  return new Router(copy);
}
// FIS sections spatially cross-checked against the RWS NWB_vaarwegen WFS.
// The scoped route stays on the Harlingen–Slenk corridor; it does not use a
// Schuitengat shortcut or the parallel Hanerak/recreation channel.
const WAD_SECTION_IDS = new Set([
  30986080,40187616,30984437,30985356,30986882,30984494,
  30985781,45022,30984493,30986390,30985637
]);
const WAD_START_SECTION = 30986080;
const TERSCHELLING_HARBOUR = new Set([30985637,30986390]);
const HARBOUR_SEA_REFERENCE = [53.17615,5.40427];
const WEST_HARBOUR_REFERENCE = [53.35934,5.21749];
const WAD_SOURCE='https://waddenzee.nl/publish/pages/319/rapport_duurzame_vaargeuldimensies_waddenzee.pdf#page=16';
function getPlanningRouter(router,avoidNorthernShortcut,wad=false){
  const key=(avoidNorthernShortcut?'westernTripRouter':'planningRouter')+(wad?'Wad':'');
  if(Object.hasOwn(router,key))return router[key];
  const north=avoidNorthernShortcut?router.structures.find(s=>s.name===CAMBUUR_SOURCE)?.edge:null;
  const scoped=Object.create(router);
  const {sectionId,source,target}=router.data.edges;
  const restrictedSeaNodes=new Set();
  if(wad){
    if([...WAD_SECTION_IDS].some(id=>!sectionId.includes(id)))throw new Error('De veilige afbakening van de Wad-schets ontbreekt in deze kaartdata.');
    const first=sectionId.indexOf(WAD_START_SECTION), harbour=sectionId.indexOf(22924);
    const seam=[source[first],target[first]].find(n=>n===source[harbour]||n===target[harbour]);
    if(seam===undefined)throw new Error('De aansluiting bij Harlingen ontbreekt in deze kaartdata.');
    for(let i=0;i<sectionId.length;i++) if(WAD_SECTION_IDS.has(sectionId[i])){restrictedSeaNodes.add(source[i]);restrictedSeaNodes.add(target[i]);}
    restrictedSeaNodes.delete(seam);
  }
  scoped.usableMask=function(v,withClass){
    const mask=router.usableMask(v,withClass);
    for(let i=0;i<sectionId.length;i++) {
      if(i===north||CENTRE_SECTIONS.has(sectionId[i])||
        (wad&&!WAD_SECTION_IDS.has(sectionId[i])&&(restrictedSeaNodes.has(source[i])||restrictedSeaNodes.has(target[i]))))mask[i]=0;
    }
    return mask;
  };
  scoped.result=function(legs,snaps,v){
    const result=router.result(legs,snaps,v);
    result.sections=[];
    for(const leg of legs){
      const onWad=wad&&WAD_SECTION_IDS.has(sectionId[leg.edge]), pts=router.piece(leg);
      const last=result.sections.at(-1);
      if(last?.onWad===onWad){last.coords.push(...pts.slice(1));last.lengthM+=leg.length;}
      else result.sections.push({onWad,coords:pts,lengthM:leg.length});
    }
    return result;
  };
  router[key]=scoped;
  return scoped;
}

export function isDutchPoint(point) {
  return Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)&&
    point[0]>=50.4&&point[0]<=54.1&&point[1]>=2.7&&point[1]<=7.7;
}
export function normalizeVessel(raw) {
  const keys=['length','beam','draught','airDraught'];
  const numbers=keys.map(key=>String(raw[key] ?? '').trim());
  const limits=[500,100,30,100];
  if(numbers.some((n,i)=>n!==''&&(!/^\d+([.,]\d+)?$/.test(n)||Number(n.replace(',','.'))<=0||Number(n.replace(',','.'))>limits[i]))){
    throw new Error('Vul de bekende scheepsmaten in meter in.');
  }
  return Object.fromEntries(keys.flatMap((key,i)=>numbers[i]===''?[]:[[key,Number(numbers[i].replace(',','.'))]]));
}
export function routeWith(router,project,start,end,vessel) {
  if(!isDutchPoint(start)||!isDutchPoint(end))throw new Error('Kies vertrek en bestemming bij een Nederlandse vaarweg.');
  const toRD=([lat,lon])=>project('EPSG:4326',RD,[lon,lat]);
  const toLL=xy=>project(RD,'EPSG:4326',xy).reverse();
  const inLee=[53.175,53.215,5.75,5.86], inHarl=[53.15,53.215,5.39,5.47], inWest=[53.33,53.48,5.13,5.62];
  const within=(p,b)=>p[0]>=b[0]&&p[0]<=b[1]&&p[1]>=b[2]&&p[1]<=b[3];
  const leeHarlingen=(within(start,inLee)&&within(end,inHarl))||(within(end,inLee)&&within(start,inHarl));
  const wantsWad=(within(start,inWest)&&(within(end,inLee)||within(end,inHarl)))||(within(end,inWest)&&(within(start,inLee)||within(start,inHarl)));
  const westTrip=leeHarlingen||(wantsWad&&(within(start,inLee)||within(end,inLee)));
  const unfiltered=router.usableMask(router.vessel({}),true);
  const startRD=toRD(start), endRD=toRD(end);
  for(const [point,label,position] of [[startRD,'Vertrek',start],[endRD,'Bestemming',end]]){
    const anchor=router.snap(...point,unfiltered);
    if(anchor.distance>MAX_ACCESS)throw new Error(label+' ligt te ver van een geregistreerde vaarweg. Kies een havenpunt of tik in het water.');
    const id=router.data.edges.sectionId[anchor.edge];
    if(wantsWad&&within(position,inWest)&&!TERSCHELLING_HARBOUR.has(id))throw new Error('Deze Wad-schets gaat alleen naar de haven van West-Terschelling. Kies daar een punt in het water.');
    if(CENTRE_SECTIONS.has(id))throw new Error(label+' ligt op een beperkt deel van de Leeuwarder binnenstad. Controleer bediening bij de gemeente.');
    for(const [key,name] of [['length','lengte'],['beam','breedte'],['draught','diepgang'],['airDraught','hoogte']]){
      const limit=router.limits[key][anchor.edge];
      if(Number.isFinite(limit)&&Number.isFinite(vessel[key])&&vessel[key]>limit)throw new Error(label+' ligt op een vaarvak met een geregistreerde grens voor '+name+' van '+limit.toLocaleString('nl-NL')+' m. Controleer dit bij de beheerder.');
    }
  }
  try{
    const r=getPlanningRouter(router,westTrip,wantsWad).route(startRD,endRD,vessel,{maxAccess:MAX_ACCESS});
    const wadM=r.sections.reduce((sum,section)=>sum+(section.onWad?section.lengthM:0),0);
    if(wantsWad&&!wadM)throw new Error('Geen aaneengesloten Wad-schets via Harlingen en de Slenk.');
    if(westTrip&&r.lengthM-wadM>55000)throw new Error('De planner vindt met deze maten geen korte route tussen Leeuwarden en Harlingen. Controleer de oostelijke uitvaart en het Van Harinxmakanaal met de beheerder voordat je gaat.');
    if(!(r.lengthM>=10))throw new Error('Vertrek en bestemming liggen bij hetzelfde punt op de vaarweg.');
    return {coordinates:r.coords.map(toLL),lengthM:r.lengthM,offsets:[r.origin.distance,r.destination.distance],
      sections:r.sections.map(part=>({onWad:part.onWad,coordinates:part.coords.map(toLL),lengthM:part.lengthM})),
      wadM,wadSource:wantsWad?WAD_SOURCE:null,sectionIds:r.edges.map(edge=>router.data.edges.sectionId[edge]),
      bridges:r.bridges.length,locks:r.locks.length,delay:delayCounts(r),dimensionCount:Object.keys(vessel).length};
  }catch(error){
    if(error instanceof TooFarError)throw new Error('Een punt ligt te ver van een bruikbare vaarweg. Tik bij het water en probeer opnieuw.');
    if(error instanceof NoRouteError)throw new Error(wantsWad?'Geen aaneengesloten route via Harlingen en de Slenk met de opgegeven maten. Laat ingevulde maten staan; bekijk zo nodig de losse Wad-schets zonder maatcontrole.':'Geen aaneengesloten route in de netwerkdata voor deze punten en opgegeven maten.');
    throw error;
  }
}
export function wadPreview(router,project){
  const route=routeWith(router,project,HARBOUR_SEA_REFERENCE,WEST_HARBOUR_REFERENCE,{});
  return {...route,preview:true};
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
    return createRouter(network);
  })().catch(error=>{loading=null;throw error;});
  return loading;
}
