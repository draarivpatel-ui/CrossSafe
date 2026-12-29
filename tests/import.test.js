// Fail-closed import validation (revamp, Nov 21, 2026): malformed GeoJSON route files, malformed
// sources.json entries, malformed URLs and malformed dictionaries throw a named error, never a NaN
// route, a guessed language, or a made-up number.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { fromGeoJSON } = require('../js/route.js');
const R = require('../js/report.js');
const V = require('../js/render.js');
const I = require('../js/i18n.js');
const LT = require('../js/letter.js');

const ROOT = path.join(__dirname, '..');
const SNAP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'osm-franklin.json'), 'utf8'));
const RRI = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ref', 'rri.json'), 'utf8'));
const GOOD = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'routes', 'se-52nd-avenue-se-holgate-boulevard-walk.json'), 'utf8'));
const dict = (l) => JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', l + '.json'), 'utf8'));
const J = (o) => JSON.parse(JSON.stringify(o));

test('IM1 fromGeoJSON converts [lon, lat] to [lat, lon] exactly', () => {
  assert.deepEqual(fromGeoJSON([[-122.5, 45.5], [-122.4, 45.6]]), [[45.5, -122.5], [45.6, -122.4]]);
  assert.deepEqual(fromGeoJSON([]), []);
});

for (const [name, coords] of [
  ['not an array', 'x'], ['null', null], ['undefined', undefined], ['object', { coordinates: [] }],
  ['coordinate is a number', [[1, 2], 5]], ['coordinate is a string', [[1, 2], 'a']],
  ['coordinate is null', [[1, 2], null]], ['one-element coordinate', [[1, 2], [3]]],
  ['string numbers', [['-122.5', '45.5']]], ['NaN lon', [[NaN, 45.5]]], ['NaN lat', [[-122.5, NaN]]],
  ['Infinity', [[Infinity, 45.5]]], ['lat > 90', [[-122.5, 91]]], ['lat < -90', [[-122.5, -91]]],
  ['lon > 180', [[181, 45.5]]], ['lon < -180', [[-181, 45.5]]],
]) {
  test(`IM2 fromGeoJSON rejects ${name}`, () => {
    assert.throws(() => fromGeoJSON(coords), /coordinate|coordinates/);
  });
}

test('IM3 fromGeoJSON accepts the boundary points (lon +/-180, lat +/-90)', () => {
  assert.deepEqual(fromGeoJSON([[180, 90], [-180, -90]]), [[90, 180], [-90, -180]]);
});

test('IM4 buildReport throws on a route file with no meta', () => {
  assert.throws(() => R.buildReport(SNAP, {}, 'x-walk', RRI), /meta\.mode/);
  assert.throws(() => R.buildReport(SNAP, null, 'x-walk', RRI), /meta\.mode/);
});

for (const mode of [undefined, null, '', 'drive', 'walking', 'WALK', 5, true]) {
  test(`IM5 buildReport rejects meta.mode ${JSON.stringify(mode)} (never silently "walk")`, () => {
    const j = J(GOOD); j.meta.mode = mode;
    assert.throws(() => R.buildReport(SNAP, j, 'x-walk', RRI), /meta\.mode/);
  });
}

test('IM6 buildReport accepts both real modes and keeps them', () => {
  for (const m of ['walk', 'bike']) {
    const j = J(GOOD); j.meta.mode = m;
    assert.equal(R.buildReport(SNAP, j, 'x-' + m, RRI).mode, m);
  }
});

for (const [name, mutate] of [
  ['routes missing', (j) => { delete j.routes; }],
  ['routes empty', (j) => { j.routes = []; }],
  ['routes not an array', (j) => { j.routes = 'x'; }],
  ['geometry missing', (j) => { delete j.routes[0].geometry; }],
  ['coordinates missing', (j) => { delete j.routes[0].geometry.coordinates; }],
  ['coordinates not an array', (j) => { j.routes[0].geometry.coordinates = 'x'; }],
  ['one coordinate only', (j) => { j.routes[0].geometry.coordinates = [[-122.5, 45.5]]; }],
  ['empty coordinates', (j) => { j.routes[0].geometry.coordinates = []; }],
  ['a bad pair inside', (j) => { j.routes[0].geometry.coordinates[10] = ['x', null]; }],
]) {
  test(`IM7 buildReport throws on ${name} (fail closed, never a made-up 0.00/km)`, () => {
    const j = J(GOOD); mutate(j);
    assert.throws(() => R.buildReport(SNAP, j, 'x-walk', RRI), /coordinates|coordinate/);
  });
}

test('IM8 dataDate accepts only ISO-Z osm_base, else throws', () => {
  assert.equal(V.dataDate('2026-10-16T19:16:19Z'), '2026-10-16');
  for (const bad of [undefined, null, '', '2026-10-16', '16 Oct 2026', 'not-a-date', 12345]) {
    assert.throws(() => V.dataDate(bad), /ISO-Z/);
  }
});

test('IM9 letterUrl accepts only a public https URL', () => {
  assert.equal(LT.letterUrl('https://aariv.xyz/CrossSafe/'), 'https://aariv.xyz/CrossSafe/');
  for (const bad of [undefined, null, '', 'not a url', 'http://example.com/', 'https://localhost/', 'https://127.0.0.1/', 'https://0.0.0.0/x', 'ftp://x.com/', 'https://exam ple.com/', 'javascript:alert(1)']) {
    assert.throws(() => LT.letterUrl(bad), /live_url|URL|https/);
  }
});

test('IM10 crashLine throws on every status but included/not_included (fail closed)', () => {
  const dicts = { en: dict('en'), es: dict('es') };
  for (const st of [undefined, null, 'pending', 'failed', 'NOT_INCLUDED', 0, false]) {
    const raw = { 'crash-data': { status: st } };
    assert.throws(() => V.crashLine(dicts, 'en', raw), /crash-data/);
  }
  assert.equal(V.crashLine(dicts, 'en', { 'crash-data': { status: 'included' } }), null);
});

test('IM11 i18n.t throws on a missing key (never falls back to a guessed string)', () => {
  const dicts = { en: dict('en'), es: dict('es') };
  for (const lang of ['en', 'es', 'fr', '']) {
    assert.throws(() => I.t(dicts, lang, 'NOT_A_KEY'), /NOT_A_KEY is missing/);
  }
});

test('IM12 i18n.fill throws on an unvalued placeholder; values are never re-scanned', () => {
  assert.throws(() => I.fill('go {x} and {y}', { x: '1' }), /\{y\}/);
  assert.equal(I.fill('go {x}', { x: '{y}' }), 'go {y}'); // substituted text is not re-scanned
  assert.equal(I.fill('{a}', { a: '$&' }), '$&');
});

test('IM13 routeLabel throws on a stem with no -walk/-bike suffix and on a missing anchor name', () => {
  const D = dict('en');
  for (const stem of ['x', 'x-driver', 'x-walk-2', 'walk']) {
    assert.throws(() => I.routeLabel(D, stem, { anchor: { name: 'A' } }), /suffix/);
  }
  assert.throws(() => I.routeLabel(D, 'x-walk', { anchor: {} }), /anchor\.name/);
  assert.throws(() => I.routeLabel(D, 'x-walk', {}), /anchor\.name/);
});

test('IM14 demoRouteStem accepts only "franklin"; anything else is null (no guessed route)', () => {
  const routes = [{ stem: 'a-walk', meta: {} }, { stem: 'b-bike', meta: { demo: true } }];
  assert.equal(V.demoRouteStem('franklin', routes), 'b-bike');
  for (const p of [null, undefined, '', 'franklin ', 'Franklin', 'x', 'franklin,x', 0]) {
    assert.equal(V.demoRouteStem(p, routes), null, JSON.stringify(p));
  }
});

test('IM15 buildReport throws on a zero-length route (every coordinate the same point)', () => {
  // Valid-looking pairs but route_m = 0: rri is null and "0.00 risk/km" would be a made-up number.
  const j = J(GOOD); j.routes[0].geometry.coordinates = [[-122.6, 45.5], [-122.6, 45.5], [-122.6, 45.5]];
  assert.throws(() => R.buildReport(SNAP, j, 'x-walk', RRI), /zero length/);
});
