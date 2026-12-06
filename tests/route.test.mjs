import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {delayCounts,estimateTrip} from '../route-time.mjs';
import {createRouter,normalizeVessel,routeWith,wadPreview} from '../route-engine.mjs';
import {readOwnAis,signalKEndpoint,MAX_AIS_AGE} from '../ais-source.mjs';
import proj4 from '../vendor/proj4/proj4.js';

const network = JSON.parse(gunzipSync(Buffer.concat(Array.from({length:5},(_,i)=>
  readFileSync(new URL('../waterway-data/fis-v20261201-'+i+'.bin',import.meta.url))))));
const router = createRouter(network);
const testStart = [53.187362,5.431208]; // Harlingen: public city/water test, not a berth.
const testEnd = [53.18578,5.54724]; // Franeker.

test('route volgt het FIS-netwerk, geen rechte lijn',()=>{
  const route=routeWith(router,proj4,testStart,testEnd,{});
  assert.ok(route.lengthM>7000&&route.lengthM<16000);
  assert.ok(route.coordinates.length>20);
  assert.ok(route.offsets.every(n=>n<150));
  assert.equal(route.dimensionCount,0);
});
test('buiten dekking, punten op het land en onvolledige bootmaten worden niet goedgekeurd',()=>{
  assert.throws(()=>routeWith(router,proj4,testStart,[48.8,2.4],{}),/Nederlandse vaarweg/);
  assert.throws(()=>routeWith(router,proj4,testStart,[53.231,5.815],{}),/te ver|Geen aaneengesloten/);
  assert.deepEqual(normalizeVessel({airDraught:'3,80'}),{airDraught:3.8});
  assert.throws(()=>normalizeVessel({beam:'onbekend'}),/scheepsmaten/);
  assert.deepEqual(normalizeVessel({length:'27,4',beam:'5,12',draught:'1',airDraught:'4.5'}),{length:27.4,beam:5.12,draught:1,airDraught:4.5});
});
test('Signal K leest alleen lokale HTTP-loopback of lokaal HTTPS zonder credentials',()=>{
  assert.match(signalKEndpoint('http://localhost:3000'),/vessels\/self\/navigation\/position$/);
  assert.ok(signalKEndpoint('https://192.168.1.15:3443'));
  for(const url of ['http://192.168.1.15','https://example.com','http://localhost:3000/a','http://user:pass@localhost:3000','https://localhost.example.com']){
    assert.equal(signalKEndpoint(url),'');
  }
});
test('AIS: verkeerde, ontbrekende, oude en ongeldige eigen positie tellen niet mee',()=>{
  const now=Date.now(), data={$source:'own.ais',timestamp:new Date(now-3000).toISOString(),value:{latitude:53,longitude:5}};
  assert.deepEqual(readOwnAis(data,'own.ais',now)?.point,[53,5]);
  assert.deepEqual(readOwnAis({$source:'gps',values:{'own.ais':{timestamp:data.timestamp,value:data.value}}},'own.ais',now)?.point,[53,5]);
  assert.equal(readOwnAis(data,'different',now),null);
  assert.equal(readOwnAis(data,'own.ais',now+MAX_AIS_AGE),null);
  assert.equal(readOwnAis({...data,value:{latitude:91,longitude:181}},'own.ais',now),null);
});
test('muziekspeler gebruikt uitsluitend een genormaliseerde officiële Spotify-embed',()=>{
  const window={};
  runInNewContext(readFileSync(new URL('../compact-music.js',import.meta.url),'utf8'),{window,URL});
  const parse=window.VMMS_COMPACT_MUSIC.spotifyEmbed;
  const id='0Lr4kGOYn9l83EjuK6cZFQ';
  assert.equal(parse('https://open.spotify.com/intl-nl/track/'+id+'?si=abc'),'https://open.spotify.com/embed/track/'+id);
  for(const url of ['https://evil.test/track/'+id,'http://open.spotify.com/track/'+id,'https://u@open.spotify.com/track/'+id,'javascript:alert(1)']){
    assert.equal(parse(url),'');
  }
});

test('tuigage kan aan en uit zonder de opgeslagen objectstatus te wijzigen',()=>{
  const window={};
  runInNewContext(readFileSync(new URL('../rigging-status.js',import.meta.url),'utf8'),{window});
  const module=window.VMMS_RIGGING;
  const mast={id:'OBJ0049',status:'Gepland'}, vanGebruiker={id:'X',status:'Gepland',system:'Tuigage'}, pomp={id:'OBJ0052',status:'Actief'};
  assert.equal(module.visible(mast,false),false);
  assert.equal(module.visible(vanGebruiker,false),false);
  assert.equal(module.visible(pomp,false),true);
  assert.equal(module.status(mast,false),'Niet aan boord');
  assert.equal(module.status(mast,true),'Actief');
  assert.equal(module.status({...mast,status:'Buiten gebruik'},true),'Buiten gebruik');
  assert.equal(mast.status,'Gepland');
});

test('Leeuwarden naar Harlingen: geen route door de Zuiderstadsgracht of een stilzwijgende lange omweg met hoogte',()=>{
  const publicStart=[53.2024,5.80305];
  const result=routeWith(router,proj4,publicStart,testStart,{});
  assert.ok(result.lengthM>35000&&result.lengthM<38000);
  assert.throws(()=>routeWith(router,proj4,publicStart,testStart,{airDraught:3.8}),/geen korte route|Geen aaneengesloten/);
  assert.throws(()=>routeWith(router,proj4,publicStart,testStart,{beam:5.12,airDraught:3.8}),/breedte van 5,05 m/);
  const west=[53.35934,5.21749];
  const approach=routeWith(router,proj4,publicStart,west,{});
  assert.ok(approach.lengthM>69000&&approach.lengthM<75000);
  assert.deepEqual(approach.sections.map(s=>s.onWad),[false,true]);
  assert.ok(!approach.sectionIds.some(id=>[40187336,40187435].includes(id)));
  assert.throws(()=>routeWith(router,proj4,publicStart,west,{airDraught:3.8}),/opgegeven maten/);
  assert.throws(()=>routeWith(router,proj4,publicStart,west,{beam:5.12,airDraught:3.8}),/breedte van 5,05 m/);
});
test('Wad-schets volgt de geregistreerde route via de Slenk in beide richtingen',()=>{
  const west=[53.35934,5.21749];
  const route=routeWith(router,proj4,testStart,west,{airDraught:3.8});
  const reverse=routeWith(router,proj4,west,testStart,{airDraught:3.8});
  assert.ok(Math.abs(route.lengthM-reverse.lengthM)<0.1);
  assert.ok(route.wadM>35000&&route.wadM<38000);
  assert.ok([30984494,30984493,30986390].every(id=>route.sectionIds.includes(id)));
  assert.ok(!route.sectionIds.some(id=>[7069276,30984455,40187610].includes(id)));
  assert.ok(Math.abs(route.sections.reduce((sum,p)=>sum+p.lengthM,0)-route.lengthM)<0.01);
  assert.deepEqual(route.sections[0].coordinates.at(-1),route.sections[1].coordinates[0]);
  assert.throws(()=>routeWith(router,proj4,testStart,west,{beam:5.12}),/opgegeven maten/);
  assert.throws(()=>routeWith(router,proj4,testStart,[53.38,5.15],{}),/haven van West-Terschelling|geregistreerde vaarweg/);
  const preview=wadPreview(router,proj4);
  assert.equal(preview.preview,true);
  assert.equal(preview.dimensionCount,0);
  assert.equal(preview.wadM,preview.lengthM);
});
test('vaartijd telt varen, openen, schutten en extra wachten op',()=>{
  assert.deepEqual(estimateTrip({distance:'36',speed:'8',bridges:'5',bridgeMinutes:'10',locks:'1',lockMinutes:'25',extra:'15'}),
    {underway:270,bridgeWait:50,lockWait:25,extra:15,total:360});
  assert.throws(()=>estimateTrip({distance:'36',speed:'8',bridges:'1',locks:'0'}),/minuten per brugopening/);
  assert.throws(()=>estimateTrip({distance:'36',speed:'0',bridges:'0',locks:'0'}),/Ongeldige waarde/);
  assert.throws(()=>estimateTrip({distance:'36',speed:'8',bridges:'1,5',locks:'0'}),/hele aantallen/);
});
test('een bewegende sluisbrug wordt niet extra bovenop de schutting geteld',()=>{
  const route={locks:[{index:1,name:'Sluis',atKm:3}],bridges:[
    {index:2,name:'Brug buitenhoofd Sluis',atKm:3.01,movable:true},
    {index:3,name:'Vaste brug',atKm:2,movable:false},
    {index:4,name:'Bedienbare brug',atKm:4,movable:true},
    {index:4,name:'Bedienbare brug',atKm:4,movable:true}]};
  assert.deepEqual(delayCounts(route),{bridges:1,locks:1});
});
