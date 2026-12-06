import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={};
const file=readFileSync(new URL('../homey-local.js',import.meta.url),'utf8');
runInNewContext(file,{window});
const {normalize,isPair}=window.VMMS_HOMEY_LOCAL;
test('Homey endpoint is fixed and only accepts a temporary pair code',()=>{
  assert.match(file,/http:\/\/127\.0\.0\.1:8768\/api\/homey\/snapshot/);
  assert.match(file,/X-VMMS-Pair/);
  assert.equal(isPair('a'.repeat(64)),true);
  assert.equal(isPair('a'.repeat(63)),false);
  assert.equal(isPair('sk_live_example'),false);
});
test('Homey values omit credentials and raw device fields; false and zero are valid',()=>{
  const result=normalize({ok:true,fetchedAt:'2026-12-06T09:00:00Z',devices:[
    {name:'Kamertemperatuur',temperatureC:0,lightOn:null,temperatureUpdatedAt:'2026-12-06T08:03:00Z',secret:'should-be-ignored'},
    {name:'Lamp',temperatureC:null,lightOn:false},
    {name:'Geen antwoord',temperatureC:'0',lightOn:'false'}
  ]});
  assert.equal(result.items[0].temperature,0);
  assert.equal(result.items[0].secret,undefined);
  assert.equal(result.items[1].light,false);
  assert.equal(result.items[2].temperature,null);
  assert.equal(result.items[2].light,null);
  assert.equal(normalize({ok:false,devices:[]}),null);
});
