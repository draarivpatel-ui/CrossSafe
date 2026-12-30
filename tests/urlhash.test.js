// URL-hash bookmarking (js/urlhash.js): #cross=v1&... encode/decode round-trips,
// canonical ordering, and fail-closed rejection of every malformed bookmark class.
const test = require('node:test');
const assert = require('node:assert/strict');
const UH = require('../js/urlhash.js');
const A = require('../js/aashto.js');

const FULL = '#cross=v1&mph=40&w=36&g=-2&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=lpi,refuge';
const DEF = A.DEFAULT_STATE;

test('UH1 encode produces the documented field order and canonical form', () => {
  const h = UH.encode(Object.assign({}, DEF, { speed_mph: 40, width_ft: 36, grade_pct: -2, surface: 'wet', reaction_s: 2, walk_mode: 'senior', sight_ft: 250, budget_usd: 30000, selected: ['lpi', 'refuge'] }));
  assert.equal(h, FULL);
});

test('UH2 decode(FULL) restores every field including enums as strings', () => {
  const d = UH.decode(FULL);
  assert.equal(d.ok, true);
  assert.equal(d.state.speed_mph, 40);
  assert.equal(d.state.width_ft, 36);
  assert.equal(d.state.grade_pct, -2);
  assert.equal(d.state.surface, 'wet');        // enum stays a string, never NaN
  assert.equal(d.state.walk_mode, 'senior');
  assert.equal(d.state.reaction_s, 2);
  assert.equal(d.state.sight_ft, 250);
  assert.equal(d.state.budget_usd, 30000);
  assert.deepEqual(d.state.selected, ['lpi', 'refuge']);
});

// Round-trip across a grid of representative states.
const states = [
  DEF,
  { speed_mph: 15, width_ft: 8, grade_pct: -15, surface: 'wet', reaction_s: 0.5, walk_mode: 'senior', sight_ft: 10, budget_usd: 0, selected: [] },
  { speed_mph: 70, width_ft: 120, grade_pct: 15, surface: 'dry', reaction_s: 5, walk_mode: 'standard', sight_ft: 2000, budget_usd: 200000, selected: ['lpi', 'curb', 'raised', 'refuge', 'rrfb'] },
  { speed_mph: 33.5, width_ft: 47.25, grade_pct: 2.5, surface: 'design', reaction_s: 1.75, walk_mode: 'senior', sight_ft: 333.3, budget_usd: 12345.67, selected: ['rrfb'] },
  { speed_mph: 45, selected: ['rrfb', 'lpi'] },   // order must normalize to catalog order
];
for (const [i, st] of states.entries()) {
  test(`UH3 round-trip state ${i}: decode(encode(s)) equals the normalized state`, () => {
    const want = A.normScenario(st);
    const h = UH.encode(st);
    const d = UH.decode(h);
    assert.equal(d.ok, true, `decode failed: ${d.reason} for ${h}`);
    assert.deepEqual(d.state, want);
    assert.deepEqual(UH.decode(UH.encode(d.state)).state, want); // idempotent
  });
}

test('UH4 encode is byte-deterministic', () => {
  const a = UH.encode({ speed_mph: 30, selected: ['rrfb', 'curb'] });
  const b = UH.encode({ speed_mph: 30, selected: ['rrfb', 'curb'] });
  const c = UH.encode({ speed_mph: 30, selected: ['curb', 'rrfb'] }); // order-normalized
  assert.equal(a, b);
  assert.equal(a, c);
});

test('UH5 decode accepts the hash with or without the leading #', () => {
  assert.equal(UH.decode(FULL).ok, true);
  assert.equal(UH.decode(FULL.slice(1)).ok, true);
});

// Non-cross hashes are ignored (null), never treated as a failed bookmark.
for (const h of [null, undefined, '', '#', '#other', '#map=1', 'plain text', '#cross', '#crossed=v1']) {
  test(`UH6 non-cross hash ${JSON.stringify(h)} -> null (ignored)`, () => {
    assert.equal(UH.decode(h), null);
  });
}

test('UH7 empty and wrong-version bookmarks are rejected with a reason', () => {
  assert.deepEqual(UH.decode('#cross=').ok, false);
  assert.match(UH.decode('#cross=').reason, /empty/);
  const v2 = UH.decode('#cross=v2&mph=40&w=36&g=-2&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=');
  assert.equal(v2.ok, false);
  assert.match(v2.reason, /version/);
});

// Every malformed-bookmark class must fail closed with ok:false + a reason.
const BAD = [
  ['#cross=v1&mph=abc&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /not a number/],
  ['#cross=v1&mph=500&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /speed_mph/],
  ['#cross=v1&mph=&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /not a number/],
  ['#cross=v1&mph=40&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /missing/],
  ['#cross=v1&mph=40&w=36&g=0&surf=gravel&tr=2&walk=senior&sight=250&b=30000&sel=', /surface/],
  ['#cross=v1&mph=40&w=36&g=0&surf=wet&tr=2&walk=sprint&sight=250&b=30000&sel=', /walk_mode/],
  ['#cross=v1&mph=40&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=nope', /unknown countermeasure/],
  ['#cross=v1&mph=40&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=lpi,lpi', /twice/],
  ['#cross=v1&mph=40&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=&zzz=1', /unknown key/],
  ['#cross=v1&mph=40&mph=41&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /twice/],
  ['#cross=v1&mph&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /malformed/],
  ['#cross=v1&mph=40&w=36&g=0&surf=wet&tr=2&walk=senior&sight=250&b=-5&sel=', /budget_usd/],
  ['#cross=v1&mph=40&w=36&g=99&surf=wet&tr=2&walk=senior&sight=250&b=30000&sel=', /grade_pct/],
];
for (const [h, re] of BAD) {
  test(`UH8 malformed bookmark rejected: ${h.slice(0, 55)}...`, () => {
    const d = UH.decode(h);
    assert.equal(d.ok, false);
    assert.match(d.reason, re, `reason '${d.reason}'`);
    assert.equal(d.state, undefined); // never a partial guess
  });
}

test('UH9 sel= decodes to an empty selection and encodes back empty', () => {
  const d = UH.decode(FULL.replace('sel=lpi,refuge', 'sel='));
  assert.equal(d.ok, true);
  assert.deepEqual(d.state.selected, []);
  assert.match(UH.encode(d.state), /sel=$/);
});

test('UH10 every numeric field round-trips with up to 4 decimals', () => {
  const st = A.normScenario({ speed_mph: 33.3333, width_ft: 47.1234, grade_pct: -2.5678, reaction_s: 1.2345, sight_ft: 123.4567, budget_usd: 99999.99 });
  const d = UH.decode(UH.encode(st));
  assert.equal(d.ok, true);
  assert.ok(Math.abs(d.state.speed_mph - 33.3333) < 1e-4);
  assert.ok(Math.abs(d.state.grade_pct - -2.5678) < 1e-4);
});

test('UH11 encode(-0) writes 0, never -0', () => {
  const h = UH.encode({ grade_pct: -0 });
  assert.ok(h.includes('g=0&'), h);
  assert.ok(!h.includes('g=-0'), h);
});

test('UH12 VERSION is v1 and FIELDS covers all 9 bookmark keys', () => {
  assert.equal(UH.VERSION, 'v1');
  assert.equal(UH.FIELDS.length, 9);
  assert.deepEqual(UH.FIELDS.map((f) => f[0]), ['mph', 'w', 'g', 'surf', 'tr', 'walk', 'sight', 'b', 'sel']);
});

test('UH13 hash restore produces a scenario analyze() can run end-to-end', () => {
  const d = UH.decode(FULL);
  const a = A.analyze(d.state, d.state.selected);
  assert.ok(a.baseline.ssd.total_ft > 0);
  assert.equal(a.cmf_combined, Math.round(0.59 * 0.68 * 10000) / 10000);
});

test('UH14 encode fails safe on null, undefined and non-object input', () => {
  const def = UH.encode(A.DEFAULT_STATE);
  assert.equal(UH.encode(null), def);
  assert.equal(UH.encode(undefined), def);
  assert.equal(UH.encode('strict'), def);
  assert.equal(UH.encode(42), def);
  assert.equal(UH.encode(true), def);
});
