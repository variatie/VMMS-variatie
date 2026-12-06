import test from 'node:test';
import assert from 'node:assert/strict';
import { KAART_OBJECTEN, KAART_OBJECTEN_NOTE } from '../kaart-objecten.mjs';

test('Rijkswaterstaat overlays have separate, token-free secure WMS layer configs', () => {
  assert.deepEqual(Object.keys(KAART_OBJECTEN), ['boeien', 'bruggen']);
  const expected = {
    boeien: ['service.pdok.nl', 'markdrijvendrd', 11],
    bruggen: ['geo.rijkswaterstaat.nl', 'brug', 15]
  };
  for (const [key, {url, sourceUrl, options}] of Object.entries(KAART_OBJECTEN)) {
    const [hostname, layers, minZoom] = expected[key];
    assert.equal(new URL(url).protocol, 'https:');
    assert.equal(new URL(url).hostname, hostname);
    assert.equal(new URL(url).search, '');
    assert.equal(new URL(sourceUrl).protocol, 'https:');
    assert.deepEqual(
      { layers: options.layers, minZoom: options.minZoom, format: options.format,
        transparent: options.transparent, crossOrigin: options.crossOrigin },
      { layers, minZoom, format: 'image/png', transparent: true, crossOrigin: 'anonymous' }
    );
    assert(Object.isFrozen(options));
  }
  assert.match(KAART_OBJECTEN_NOTE, /geen actuele.*stremmingen of doorvaarthoogten/);
});
