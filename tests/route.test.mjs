import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {runInNewContext} from 'node:vm';
import {Router} from '../vendor/dutch-waterways/router.mjs';
import {normalizeVessel,routeWith} from '../route-engine.mjs';
import {readOwnAis,signalKEndpoint,MAX_AIS_AGE} from '../ais-source.mjs';
import proj4 from '../vendor/proj4/proj4.js';

const network = JSON.parse(gunzipSync(Buffer.concat(Array.from({length:5},(_,i)=>
  readFileSync(new URL('../waterway-data/fis-v20261201-'+i+'.bin',import.meta.url))))));
const router = new Router(network);
const testStart = [53.187362,5.431208]; // Harlingen: public city/water test, not a berth.
const testEnd = [53.18578,5.54724]; // Franeker.

test('route volgt het FIS-netwerk, geen rechte lijn',()=>{
  const route=routeWith(router,proj4,testStart,testEnd,{});
  assert.ok(route.lengthM>7000&&route.lengthM<16000);
  assert.ok(route.coordinates.length>20);
  assert.ok(route.offsets.every(n=>n<150));
  assert.equal(route.dimensionsApplied,false);
});
test('buiten dekking, punten op het land en onvolledige bootmaten worden niet goedgekeurd',()=>{
  assert.throws(()=>routeWith(router,proj4,testStart,[48.8,2.4],{}),/Nederlandse vaarweg/);
  assert.throws(()=>routeWith(router,proj4,testStart,[53.231,5.815],{}),/te ver|Geen aaneengesloten/);
  assert.throws(()=>normalizeVessel({length:'27,4',beam:'5,12'}),/alle vier/);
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
