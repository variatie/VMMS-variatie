import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={};
runInNewContext(readFileSync(new URL('../agenda-core.js',import.meta.url), 'utf8'), {window});
const {isDate,today,addDays,shiftMonth,monthGrid,normalizeEvent,eventsInRange}=window.VMMS_AGENDA_CORE;
const plain=value=>JSON.parse(JSON.stringify(value));

test('validates civil dates including century leap-year rules and invalid input types',()=>{
  for (const date of ['2024-02-29','2000-02-29','0001-01-01','9999-12-31','2026-12-06']) assert.equal(isDate(date),true,date);
  for (const date of ['1900-02-29','2026-02-29','2026-04-31','2026-1-01','2026-12-00','2026-12-06\n','0000-01-01','2026-13-01','2026-01-00','2026-01-32', null, 24]) assert.equal(isDate(date),false,date);
});

test('today is a civil day in Amsterdam, pointed away from UTC and DST',()=>{
  assert.equal(today(Date.parse('2026-12-31T23:15:00Z')),'2027-01-01');
  assert.equal(today(Date.parse('2026-07-12T22:15:00Z')),'2026-07-13');
  assert.equal(today(Date.parse('2026-07-12T21:59:59Z')),'2026-07-12');
  assert.equal(today(Number.NaN),null);
});

test('date and month steps do not skip a month or lose a day at DST',()=>{
  assert.equal(addDays('2026-03-28',2),'2026-03-30');
  assert.equal(addDays('2024-02-28',1),'2024-02-29');
  assert.equal(addDays('2026-01-01',-1),'2025-12-31');
  assert.equal(addDays('9999-12-31',1),null);
  assert.equal(shiftMonth('2026-01-31',1),'2026-02-01');
  assert.equal(shiftMonth('2026-01-31',-1),'2025-12-01');
  assert.equal(shiftMonth('2026-01-31',-13),'2024-12-01');
  assert.equal(shiftMonth('2026-01-31','1'),null);
  assert.equal(shiftMonth('2026-02-30',1),null);
  assert.equal(addDays('2026-02-02',Infinity),null);
});

test('month grid starts Monday; it includes dates outside the selected month',()=>{
  const leap=monthGrid('2024-02-29');
  assert.equal(leap.length,42);
  assert.deepEqual(plain(leap[0]),{date:'2024-01-29',inMonth:false});
  assert.equal(leap.filter(x=>x.inMonth).length,29);
  assert.deepEqual(plain(leap.at(-1)),{date:'2024-03-10',inMonth:false});
  const monday=monthGrid('2026-06-05');
  assert.equal(monday[0].date,'2026-06-01');
  assert.deepEqual(plain(monthGrid('bad')),[]);
});

test('normalizes calendar event fields, rejects unsupported fields and invalid ranges',()=>{
  const valid={id:'agenda-1',title:' Proefvaart ',date:'2026-12-30',category:'voyage',time:'13:05',endDate:'2027-01-02',note:' Vaarplanning ',url:'https://example.test'};
  assert.deepEqual(plain(normalizeEvent(valid)),{id:'agenda-1',title:'Proefvaart',date:'2026-12-30',category:'voyage',time:'13:05',endDate:'2027-01-02',note:'Vaarplanning'});
  assert.deepEqual(plain(normalizeEvent({id:'agenda-1',title:'Afspraak',date:'2027-01-02',category:'private'})),{id:'agenda-1',title:'Afspraak',date:'2027-01-02',category:'private',time:'',endDate:'',note:''});
  for(const change of [{endDate:'2026-12-29'},{time:'24:00'},{time:'13:60'},{time:1300},{note:15},{title:' '},{title:'A'.repeat(161)},{id:'invalid\n'},{id:'<html>'},{category:'external'},{date:'2026-12-32'}]) assert.equal(normalizeEvent({...valid,...change}),null,JSON.stringify(change));
});

test('range boundaries are inclusive and day/time sorting does not mutate stored data',()=>{
  const items=[
    {id:'one-time',date:'2026-12-30',time:'18:00',source:'Google'},
    {id:'all-day',date:'2026-12-30',time:'',category:'maintenance'},
    {id:'crossing',date:'2026-12-29',endDate:'2026-12-30',time:'13:00'},
    {id:'future',date:'2027-01-03'},
    {id:'invalid',date:'2027-01-01',endDate:'2026-12-28'},
    {id:'next-date',date:'2027-01-02'},
  ];
  const selected=eventsInRange(items,'2026-12-30','2027-01-02');
  assert.deepEqual(plain(selected.map(x=>x.id)),['crossing','all-day','one-time','next-date']);
  assert.equal(selected[2].source,'Google');
  assert.equal(items[0].id,'one-time');
  assert.deepEqual(plain(eventsInRange(items,'2027-01-02','2026-12-30')),[]);
});
