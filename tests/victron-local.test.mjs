import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const window={__VMMS_TEST__:true};
runInNewContext(readFileSync(new URL('../victron-local.js',import.meta.url),'utf8'),{window});
const {getSummary,validPair,metric}=window.VMMS_VICTRON_TEST;
const PAIR='z'.repeat(32);
test('VMMS uses only the loopback helper and the temporary pair code',async()=>{
  let called=0;
  const got=await getSummary(PAIR,undefined,async(url, init)=>{
    called++;
    assert.equal(url,'http://127.0.0.1:8767/vmms/victron/v1/summary');
    assert.equal(init.method,'GET');
    assert.equal(init.targetAddressSpace,'loopback');
    assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.equal(init.headers['X-VMMS-Pair'],PAIR);
    return {ok:true,json:async()=>({version:1,intervalMinutes:15,metrics:{}})};
  });
  assert.equal(called,1);
  assert.equal(got.version,1);
  assert.equal(validPair('Token abc.def.ghi'),false);
});
test('values distinguish missing from a real zero and reject stale/invalid values',()=>{
  const now=100000;
  assert.equal(metric({solar:{value:0,sampledAt:now-5}},'solar',now).value,0);
  assert.equal(metric({soc:{value:101,sampledAt:now}},'soc',now),null);
  assert.equal(metric({soc:{value:60,sampledAt:now-20000}},'soc',now),null);
  assert.equal(metric({},'solar',now),null);
});
