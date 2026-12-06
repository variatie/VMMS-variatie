import {test} from 'node:test';
import assert from 'node:assert/strict';
import {AIS_TARGET_MAX_AGE_MS, fetchAisTargets, parseAisTargets} from '../ais-targets.mjs';

const NOW = Date.parse('2026-12-06T16:30:00Z');
const iso = (offset = 0) => new Date(NOW + offset).toISOString();
const id = n => 'urn:mrn:imo:mmsi:' + (244000000 + n);
const self = 'urn:mrn:signalk:uuid:77bde038-9c44-40dd-a5d4-c2e10bfdc4a9';
const point = (timestamp=iso(), latitude=53.20, longitude=5.79) => ({timestamp,value:{latitude,longitude}});
const vessel = (position, name) => ({name,navigation:{position}});
const response = data => ({ok:true,json:async()=>data});

test('parses the v1 vessels container and hides the authoritative own MMSI ID', ()=>{
  const result = parseAisTargets({[id(1)]:vessel(point(),'Variatie'),[id(2)]:vessel(point(),'  Afvaart@@ ')},
    {now:NOW,self:'vessels.'+id(1)});
  assert.deepEqual(result,[{id:'244000002',name:'Afvaart',latitude:53.2,longitude:5.79,timestamp:NOW}]);
});

test('hides own alias and duplicate record with its MMSI, not matching names by guess', ()=>{
  const result = parseAisTargets({
    self:{mmsi:'244000001',uuid:self},
    [self]:{...vessel(point(),'Variatie'),mmsi:'244000001'},
    [id(1)]:vessel(point(),'Variatie'),
    [id(2)]:vessel(point(),'Variatie')
  },{now:NOW});
  assert.deepEqual(result.map(x=>x.id), ['244000002']);
});

test('fails closed without authoritative self identification', ()=>{
  assert.throws(()=>parseAisTargets({[id(1)]:vessel(point())},{now:NOW}), /eigen schip/);
  assert.throws(()=>parseAisTargets({self:'self',[id(1)]:vessel(point())},{now:NOW}), /eigen schip/);
});

test('omits old, missing, undated, future, malformed and non-vessel positions', ()=>{
  const result = parseAisTargets({
    [id(1)]:vessel(point(iso(-AIS_TARGET_MAX_AGE_MS))),
    [id(2)]:vessel({value:{latitude:53,longitude:5}}),
    [id(3)]:vessel(point(iso(1))),
    [id(4)]:vessel(point(iso(),181,0)),
    [id(5)]:vessel(point(iso(),'53',5)),
    [id(6)]:vessel(point('2026-12-06')),
    [id(7)]:vessel(point(iso(),NaN,5)),
    'urn:mrn:imo:mmsi:992440000':vessel(point(),'AIS AtoN'),
    [id(8)]:vessel(point(iso(-AIS_TARGET_MAX_AGE_MS+1))),
  },{now:NOW,self,maxAgeMs:3600000});
  assert.deepEqual(result.map(x=>x.id),['244000008']);
});

test('reads preferred and per-source positions, sorts by newest, deduplicates and supplies plain label', ()=>{
  const result = parseAisTargets({
    [id(1)]:vessel({...point(iso(-250000)), values:{abc:point(iso(-5000)),def:point(iso(-3000),53,5)}}, {value:' A\r\n B\u202E '}),
    '244000001':vessel(point(iso(-1000))),
    [id(2)]:vessel(point(iso(-6000)),'   @@@ '),
    [id(3)]:vessel(point(iso(-3000)),{value:'Derde\tBoot\u202E'})
  },{now:NOW,self});
  assert.deepEqual(result.map(x=>[x.name,x.timestamp]),[
    ['AIS 244000001',NOW-1000],['Derde Boot',NOW-3000],['AIS 244000002',NOW-6000],
  ]);
});

test('caps 200 fresh reports at 150 and chooses latest', ()=>{
  const vessels = Object.fromEntries(Array.from({length:200}, (_,i)=>[id(i),vessel(point(iso(-i)))]));
  const result = parseAisTargets(vessels,{now:NOW,self});
  assert.equal(result.length,150);
  assert.equal(result[0].id,'244000000');
  assert.equal(result.at(-1).id,'244000149');
});

test('only does fixed no-credentials, no-storage, no-redirect GET on configured allowed origin', async ()=>{
  const calls = [];
  const signal = new AbortController().signal;
  const data = await fetchAisTargets(' https://192.168.3.15:3443/ ', {
    now:NOW,signal,fetchImpl:async(url, options)=>{
      calls.push(url);
      assert.deepEqual(options,{method:'GET',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
      return response(url.endsWith('/vessels') ? {[id(1)]:vessel(point()),[id(2)]:vessel(point())} : id(1));
    }
  });
  assert.deepEqual(calls,[
    'https://192.168.3.15:3443/signalk/v1/api/vessels',
    'https://192.168.3.15:3443/signalk/v1/api/self',
  ]);
  assert.deepEqual(data.map(x=>x.id),['244000002']);
});

test('supports loopback and local HTTPS; avoids extra lookup if self included in vessels', async ()=>{
  for (const host of ['http://127.0.0.1:3000','http://[::1]:3000','https://plotter.local:3443']) {
    const data = await fetchAisTargets(host,{now:NOW,fetchImpl:async url=>{
      assert.equal(url,host+'/signalk/v1/api/vessels');
      return response({self:id(1),[id(1)]:vessel(point())});
    }});
    assert.deepEqual(data,[]);
  }
});

test('does not request unapproved origins or fall back on denied reads', async ()=>{
  for (const host of ['https://signalk.org','http://192.168.1.2','http://localhost:3000/api','http://user@localhost','http://localhost/?test=1']) {
    await assert.rejects(fetchAisTargets(host,{fetchImpl:()=>assert.fail('unexpected request')}),/lokaal/);
  }
  await assert.rejects(fetchAisTargets('http://localhost',{fetchImpl:async()=>({ok:false,status:403})}),/antwoordt niet/);
});
