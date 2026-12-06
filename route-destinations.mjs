// Fixed selections are public points on the bundled FIS fairway graph, not berths.
// Cross-checked with Rijkswaterstaat NWB WFS (vaarwegvakken): Harlingen
// Van Harinxmakanaal / Havenmond, Heegermeer at the Heegerwâl junction, and
// Haven van Terschelling. Port branches may have other limits or closure times.
const HARLINGEN = [
  {label:'Harlingen · Van Harinxmakanaal (binnen de sluis)', point:[53.1804508,5.4268373], section:19119863},
  {label:'Harlingen · Buitenhaven (Wadzijde)', point:[53.1761499,5.4042698], section:30986080}
];
const HEEG = [
  {label:'Heeg · Heegermeer, aanloop Heegerwâl', point:[52.9626486,5.6053985], section:9307}
];
const TERSCHELLING = [
  {label:'West-Terschelling · Haven', point:[53.359334,5.2176716], section:30985637}
];
const choices = new Map([
  ...['harlingen','harns','harlingen fryslan','harlingen harlingen fryslan','harlingen friesland','haven harlingen','harlingen haven','harlingen van harinxmakanaal'].map(name=>[name,HARLINGEN]),
  ...['harlingen buitenhaven','buitenhaven harlingen','harlingen wadzijde'].map(name=>[name,[HARLINGEN[1]]]),
  ...['heeg','heech','heeg sudwest fryslan','heeg sudwest fryslan fryslan','heeg fryslan','heeg friesland','heegerwal','haven heeg','heeg haven','jachthaven heegerwal','passantenhaven heegerwal','heeg heegermeer'].map(name=>[name,HEEG]),
  ...['terschelling','west terschelling','west terschelling fryslan','west terschelling terschelling fryslan','haven terschelling','haven west terschelling','west skylge'].map(name=>[name,TERSCHELLING])
]);

export function destinationPresets(query) {
  if(typeof query!=='string')return [];
  const key=query.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[-,]/g,' ').replace(/\s+/g,' ').trim();
  return (choices.get(key)||[]).map(({label,point,section})=>({label,point:[...point],section}));
}
