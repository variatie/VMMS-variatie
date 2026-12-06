import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readNavigationProfile} from '../navigation-profile.mjs';

test('normalizes saved inputs and keeps separate registry reference', ()=>{
  const ship = {navigationDimensions:{length:'27,5', beam:5.12, draught:' 1.2 ', airDraught:'3,8'},
    dimensions:'27,4 × 5,12 × 1,00 m'};
  assert.deepEqual(readNavigationProfile(ship),{
    saved:{length:27.5,beam:5.12,draught:1.2,airDraught:3.8},
    reference:{length:27.4,beam:5.12,draught:1},
  });
});

test('one bad or non-numeric field does not discard other saved values', ()=>{
  const ship = {navigationDimensions:{length:[27],beam:100.01,draught:1,airDraught:Infinity}};
  assert.deepEqual(readNavigationProfile(ship),{saved:{draught:1},reference:{}});
  assert.deepEqual(readNavigationProfile({navigationDimensions:{length:0,beam:-5,draught:'1e2',airDraught:'100'}}),
    {saved:{airDraught:100},reference:{}});
});

test('reference accepts x and optional unit but never infers air draft', ()=>{
  assert.deepEqual(readNavigationProfile({dimensions:'27 x 5 X 1.2'}),
    {saved:{},reference:{length:27,beam:5,draught:1.2}});
  assert.deepEqual(readNavigationProfile({dimensions:'501×5×1m'}),
    {saved:{},reference:{beam:5,draught:1}});
  for (const dimensions of ['27 x 5','27 x 5 x 1 x 3,8','27m x 5m x 1m','ca. 27 x 5 x 1','27 x 5 x 1 meter']) {
    assert.deepEqual(readNavigationProfile({dimensions}),{saved:{},reference:{}});
  }
});

test('ignores inherited measurements and has no state writes', ()=>{
  const navigationDimensions = Object.freeze(Object.assign(Object.create({length:27}),{beam:5}));
  const ship = Object.freeze({navigationDimensions, dimensions:'25 × 4 × 1 m'});
  assert.deepEqual(readNavigationProfile(ship),{saved:{beam:5},reference:{length:25,beam:4,draught:1}});
  assert.deepEqual(readNavigationProfile(null),{saved:{},reference:{}});
});
