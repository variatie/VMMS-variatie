import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={};
for(const name of ['agenda-core.js','agenda-google.js'])runInNewContext(readFileSync(new URL('../'+name,import.meta.url),'utf8'),{window});
const api=window.VMMS_AGENDA_GOOGLE;
test('Amsterdam calendar range keeps both UTC offsets over DST transitions',()=>{
  assert.equal(api.midnight('2026-03-29'),'2026-03-28T23:00:00.000Z');
  assert.equal(api.midnight('2026-03-30'),'2026-03-29T22:00:00.000Z');
  assert.equal(api.midnight('2026-10-25'),'2026-10-24T22:00:00.000Z');
  assert.equal(api.midnight('2026-10-26'),'2026-10-25T23:00:00.000Z');
  assert.equal(api.midnight('2026-02-29'),null);
});
test('Google all-day end is exclusive and no descriptions are retained',()=>{
  const item=api.mapEvent({id:'alpha',summary:'Geplande afspraak',description:'Blijft buiten VMMS',start:{date:'2026-12-30'},end:{date:'2027-01-03'}},'primary');
  assert.equal(item.endDate,'2027-01-02');
  assert.equal(item.date,'2026-12-30');
  assert.equal(item.category,'google');
  assert.equal(item.time,'');
  assert.ok(!('description'in item));
  assert.equal(api.mapEvent({status:'cancelled'}),null);
});
test('Google timed events use Amsterdam time without appearing on an exclusive midnight end',()=>{
  const item=api.mapEvent({id:'alpha',start:{dateTime:'2026-12-06T21:15:00Z'},end:{dateTime:'2026-12-06T23:00:00Z'}});
  assert.equal(item.date,'2026-12-06');
  assert.equal(item.time,'22:15');
  assert.equal(item.endDate,'2026-12-06');
});
