import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={};
runInNewContext(readFileSync(new URL('../vaarweer.js',import.meta.url),'utf8'),{window});
const {hours,alerts}=window.VMMS_VAARWEER;
const now=Date.parse('2026-12-06T09:10:00Z');
const data={timezone:'Europe/Amsterdam',hourly:{
  time:['2026-12-06T09:00','2026-12-06T10:00','2026-12-06T11:00','2026-12-06T12:00','not a timestamp'],
  wind_speed_10m:[4,0,null,5],
  wind_gusts_10m:[6,5,null,10],
  wind_direction_10m:[90,360,null,270],
  visibility:[10000,300,null,2500],
  weather_code:[0,45,null,95]
}};
test('Vaarweer shows local hours and separates null from zero',()=>{
  const result=hours(data,now);
  assert.equal(result.length,3);
  assert.equal(result[0].time,'2026-12-06T10:00');
  assert.equal(result[0].wind,0);
  assert.equal(result[0].direction,'N');
  assert.equal(result[1].wind,null);
  assert.equal(result[1].gust,null);
  assert.equal(result[1].visibility,null);
  assert.equal(result[1].direction,'');
  assert.equal(Math.round(result[2].gust),19);
  assert.equal(result[2].direction,'W');
});
test('Vaarweer shows only explicit model caution and no invented data or departure verdict',()=>{
  const result=hours(data,now);
  assert.deepEqual([...alerts(result[0])],['Mist in model','Zicht onder 1 km']);
  assert.deepEqual([...alerts(result[1])],[]);
  assert.deepEqual([...alerts(result[2])],['Onweer in model']);
  assert.equal(hours(null,now).length,0);
  assert.equal(hours(data,Date.parse('2026-12-07T08:00:00Z')).length,0);
});
