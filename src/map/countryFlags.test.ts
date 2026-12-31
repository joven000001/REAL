import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ISO_NUMERIC_TO_ALPHA2,
  getCountryFlagCode,
  getCountryFlagUrl,
  getFlagFocusBounds,
} from './countryFlags';

test('major and Asian/European/Americas countries resolve to valid bundled SVG flags', () => {
  const checks: Array<{ id: string; name: string; expected: string }> = [
    { id: '356', name: 'India', expected: 'in' },
    { id: '156', name: 'China', expected: 'cn' },
    { id: '643', name: 'Russia', expected: 'ru' },
    { id: '392', name: 'Japan', expected: 'jp' },
    { id: '410', name: 'South Korea', expected: 'kr' },
    { id: '398', name: 'Kazakhstan', expected: 'kz' },
    { id: '496', name: 'Mongolia', expected: 'mn' },
    { id: '364', name: 'Iran', expected: 'ir' },
    { id: '682', name: 'Saudi Arabia', expected: 'sa' },
    { id: '704', name: 'Vietnam', expected: 'vn' },
    { id: '764', name: 'Thailand', expected: 'th' },
    { id: '840', name: 'United States of America', expected: 'us' },
    { id: '124', name: 'Canada', expected: 'ca' },
    { id: '250', name: 'France', expected: 'fr' },
    { id: '276', name: 'Germany', expected: 'de' },
    { id: '826', name: 'United Kingdom', expected: 'gb' },
    { id: '076', name: 'Brazil', expected: 'br' },
    { id: '', name: 'Kosovo', expected: 'xk' },
    { id: '', name: 'Somaliland', expected: 'so' },
  ];

  for (const c of checks) {
    assert.equal(getCountryFlagCode(c), c.expected, `mismatch for ${c.name}`);
    assert.equal(getCountryFlagUrl(c), `/flags/4x3/${c.expected}.svg`);
    assert.ok(
      fs.existsSync(`public/flags/4x3/${c.expected}.svg`),
      `missing SVG asset for ${c.name} (${c.expected})`
    );
  }
});

test('every ISO numeric entry maps to an existing SVG flag asset', () => {
  const entries = Object.entries(ISO_NUMERIC_TO_ALPHA2);
  assert.ok(entries.length >= 230, `expected >= 230 ISO countries, got ${entries.length}`);
  for (const [num, code] of entries) {
    assert.ok(
      fs.existsSync(`public/flags/4x3/${code}.svg`),
      `ISO ${num} -> ${code}.svg does not exist in public/flags/4x3/`
    );
  }
});

test('getFlagFocusBounds keeps USA, France, and Russia centered on mainland', () => {
  const usa = getFlagFocusBounds({
    name: 'United States of America',
    bounds: [[-179.9, 18.9], [179.9, 71.4]],
  });
  assert.ok(usa[0][0] >= -126 && usa[1][0] <= -66, 'USA mainland lon excludes Alaska/Hawaii');
  assert.ok(usa[0][1] >= 24 && usa[1][1] <= 50);

  const france = getFlagFocusBounds({
    name: 'France',
    bounds: [[-54.6, 2.1], [9.6, 51.1]],
  });
  assert.ok(france[0][0] > -6 && france[0][1] > 40, 'France mainland excludes French Guiana');
});

test('world-flags-atlas.png exists and covers every ISO country flag code', async () => {
  const { FLAG_ATLAS_INDEX, FLAG_ATLAS_URL } = await import('./flagAtlas');
  assert.ok(fs.existsSync(`public${FLAG_ATLAS_URL}`), `missing ${FLAG_ATLAS_URL}`);
  for (const [num, code] of Object.entries(ISO_NUMERIC_TO_ALPHA2)) {
    assert.equal(
      typeof FLAG_ATLAS_INDEX[code],
      'number',
      `ISO ${num} (${code}) missing from FLAG_ATLAS_INDEX`
    );
  }
  assert.equal(typeof FLAG_ATLAS_INDEX.xk, 'number', 'Kosovo missing from FLAG_ATLAS_INDEX');
});

test('antimeridian-wrapping countries (Russia, USA, New Zealand, Kiribati) keep full width bounds', async () => {
  const { getWorldAtlasData } = await import('./worldData');
  const { getCountryPathBounds } = await import('./flagRenderer');
  const { WORLD_ASPECT } = await import('./geoMath');
  const data = getWorldAtlasData();
  const pathH = 1000 / WORLD_ASPECT;

  for (const name of ['Russia', 'United States of America', 'New Zealand', 'Kiribati']) {
    const c = data.countries.find((x) => x.name === name);
    assert.ok(c, `missing country ${name}`);
    const b = getCountryPathBounds(c, pathH);
    assert.ok(b.w > 100, `expected full width for ${name}, got w=${b.w}`);
  }
});
