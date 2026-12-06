import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createRouter} from '../route-engine.mjs';
import {destinationPresets} from '../route-destinations.mjs';
import proj4 from '../vendor/proj4/proj4.js';

const network=JSON.parse(gunzipSync(Buffer.concat(Array.from({length:5},(_,i)=>
  readFileSync(new URL('../waterway-data/fis-v20261201-'+i+'.bin',import.meta.url))))));
const router=createRouter(network);
const RD='+proj=sterea +lat_0=52.15616055555555 +lon_0=5.38763888888889 +k=0.9999079 '+
  '+x_0=155000 +y_0=463000 +ellps=bessel +towgs84=565.417,50.3319,465.552,-0.398957,0.343988,-1.8774,4.0725 +units=m +no_defs';
const checked=(p)=>router.snap(...proj4('EPSG:4326',RD,[p[1],p[0]]),router.usableMask(router.vessel({}),true));

test('plaatszoeking geeft Harlingen twee kanten van de sluis en Heeg één herkenbare aanloop',()=>{
  const results=destinationPresets('  Harlingen, Fryslân  ');
  assert.equal(results.length,2);
  assert.match(results[0].label,/binnen de sluis/);
  assert.match(results[1].label,/Wadzijde/);
  assert.match(destinationPresets('Heeg')[0].label,/aanloop Heegerwâl/);
  assert.deepEqual(destinationPresets('Jachthaven Heegerwâl'),destinationPresets('Heeg'));
  assert.match(destinationPresets('West-Terschelling')[0].label,/West-Terschelling · Haven/);
  assert.deepEqual(destinationPresets('Pharshoeke 99, Heeg'),[]);
  assert.deepEqual(destinationPresets('Harlingenweg 10, Heeg'),[]);
  assert.deepEqual(destinationPresets('Den Haag'),[]);
});

test('alle vaste bestemmingen liggen op het bedoelde FIS-vaarvak',()=>{
  for(const name of ['Harlingen','Heeg','West-Terschelling']){
    for(const preset of destinationPresets(name)){
      const match=checked(preset.point);
      assert.equal(router.data.edges.sectionId[match.edge],preset.section,preset.label);
      assert.ok(match.distance<2,preset.label+': '+match.distance+' m');
    }
  }
  assert.ok(checked([52.97213316,5.59219453]).distance>300,'PDOK-dorpscentroid Heeg ligt buiten de routegrens');
});
