import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const root = new URL('../', import.meta.url);
const script = readFileSync(new URL('service-worker.js', root), 'utf8');
const scope = 'https://vmms.example/VMMS-variatie/';
const cacheName = /CACHE=CACHE_PREFIX\+'([^']+)'/.exec(script)[1];

function worker(network = async () => { throw Error('offline'); }) {
  const handlers = {}, entries = new Map(), deleted = [];
  const cache = {
    match: key => entries.get(key.url || key),
    put: async (key, response) => entries.set(key.url || key, response),
  };
  runInNewContext(script, {
    URL, Response, fetch: network,
    self: {
      registration: {scope}, clients: {claim: async () => {}},
      addEventListener: (type, callback) => handlers[type] = callback,
    },
    caches: {
      open: async () => cache,
      keys: async () => ['buur-site', 'vmms-variatie-oud', 'vmms-variatie-'+cacheName],
      delete: async key => deleted.push(key),
    },
  });
  return {entries, deleted, handlers, request(path, mode = 'same-origin') {
    let response;
    const url = new URL(path, scope).href;
    handlers.fetch({request:{method:'GET', url, mode}, respondWith: value => response = value});
    return response;
  }};
}

test('de offline bundel verwijst naar de huidige assets', () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  for (const [, asset] of html.matchAll(/(?:src|href)="([^":]+\.(?:js|css|json)\?v=[^"]+)"/g)) {
    assert.ok(script.includes("'"+asset+"'"), asset+' ontbreekt in cache');
    assert.ok(existsSync(new URL(asset, root)), asset+' ontbreekt op schijf');
  }
});

test('alleen de startpagina krijgt het offline startscherm', async () => {
  const w = worker();
  w.entries.set(scope+'index.html', new Response('<!doctype html>'));
  assert.equal(await (await w.request('?vanaf=starter','navigate')).text(), '<!doctype html>');
  const missing = await w.request('nooit-geladen.js');
  assert.equal(missing.status, 503);
  assert.match(missing.headers.get('content-type'), /text\/plain/);
  assert.equal((await w.request('onbekende-pagina.html','navigate')).status, 503);
  assert.equal(w.request('/andere-app/index.html','navigate'), undefined);
});

test('een eerder opgeslagen bestand blijft beschikbaar bij serverstoring', async () => {
  const w = worker(async () => new Response('storing', {status:502}));
  w.entries.set(scope+'app.js?v=test', new Response('offline js'));
  assert.equal(await (await w.request('app.js?v=test')).text(), 'offline js');
  assert.equal((await w.request('app.js?v=nieuw')).status, 502);
});

test('een update verwijdert geen cache van een andere app', async () => {
  const w = worker();
  let activation;
  w.handlers.activate({waitUntil: promise => activation = promise});
  await activation;
  assert.deepEqual(w.deleted, ['vmms-variatie-oud']);
});
