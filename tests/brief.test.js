// Signed engineering brief (js/brief.js): canonical JSON + SHA-256 integrity, replay
// verification, tamper detection, formula-safe CSV, Markdown shape, honest disclosures.
const test = require('node:test');
const assert = require('node:assert/strict');
const BR = require('../js/brief.js');
const EX = require('../js/export.js');
const A = require('../js/aashto.js');
const { sha256hex } = require('../js/sha256.js');

const SC = { speed_mph: 40, width_ft: 36, grade_pct: -2, surface: 'wet', reaction_s: 2.5, walk_mode: 'senior', sight_ft: 250, budget_usd: 30000 };
const SEL = ['lpi', 'refuge'];

test('BR1 payload is deterministic and carries tool, version, scenario, deltas, disclosures', () => {
  const p1 = BR.payload(SC, SEL), p2 = BR.payload(SC, SEL);
  assert.deepEqual(p1, p2);
  assert.equal(p1.tool, 'crosssafe-countermeasure-workbench');
  assert.equal(p1.version, 1);
  assert.equal(p1.scenario.speed_mph, 40);
  assert.deepEqual(p1.selected, ['lpi', 'refuge']);
  assert.equal(p1.applied.length, 2);
  assert.equal(p1.disclosures.length, 5);
  for (const d of p1.disclosures) assert.ok(d.length > 40, 'every disclosure is a real sentence');
});

test('BR2 payload baseline/package mirrors analyze() with print rounding', () => {
  const p = BR.payload(SC, SEL);
  const a = A.analyze(SC, SEL);
  assert.equal(p.baseline.speed_mph, 40);
  assert.ok(Math.abs(p.baseline.ssd.total_ft - a.baseline.ssd.total_ft) < 0.01);
  assert.equal(p.deltas.cmf_combined, Math.round(a.cmf_combined * 10000) / 10000);
  assert.equal(p.deltas.cost_usd, 16000);
});

test('BR3 sign() embeds integrity {algo sha256, value} over the canonical payload', () => {
  const p = BR.payload(SC, SEL);
  const s = BR.sign(p);
  const want = sha256hex(EX.reportJson(p));
  assert.equal(s.sha256, want);
  const doc = JSON.parse(s.text);
  assert.equal(doc.integrity.algo, 'sha256');
  assert.equal(doc.integrity.value, want);
  assert.deepEqual(doc.payload, p);
});

test('BR4 sign() is byte-deterministic: identical input, identical file text and hash', () => {
  const a = BR.sign(BR.payload(SC, SEL));
  const b = BR.sign(BR.payload(SC, SEL));
  assert.equal(a.text, b.text);
  assert.equal(a.sha256, b.sha256);
});

test('BR5 different scenarios produce different hashes', () => {
  const a = BR.sign(BR.payload(SC, SEL));
  const b = BR.sign(BR.payload({ speed_mph: 41 }, SEL));
  assert.notEqual(a.sha256, b.sha256);
});

test('BR6 verify() accepts a freshly signed file', () => {
  const s = BR.sign(BR.payload(SC, SEL));
  const v = BR.verify(s.text);
  assert.equal(v.ok, true);
  assert.equal(v.sha256, s.sha256);
  assert.equal(v.reason, 'signature verified');
});

// Tamper detection: every single-character digit flip inside the payload must fail.
const signedText = BR.sign(BR.payload(SC, SEL)).text;
const payloadStart = signedText.indexOf('"payload"');
for (const i of [payloadStart + 40, payloadStart + 200, payloadStart + 500, signedText.length - 60]) {
  test(`BR7 tamper at byte ${i}: any flipped char fails verification`, () => {
    const ch = signedText[i];
    const rep = /[0-9]/.test(ch) ? (ch === '0' ? '1' : '0') : (ch === 'a' ? 'b' : 'a');
    const t = signedText.slice(0, i) + rep + signedText.slice(i + 1);
    const v = BR.verify(t);
    assert.equal(v.ok, false, `flip at ${i} ('${ch}'->'${rep}') passed`);
    assert.match(v.reason, /integrity mismatch|not JSON|malformed/);
  });
}

test('BR8 verify() rejects files with missing or malformed integrity envelopes', () => {
  const p = BR.payload(SC, SEL);
  const cases = [
    JSON.stringify({ payload: p }),
    JSON.stringify({ integrity: { algo: 'md5', value: 'x'.repeat(64) }, payload: p }),
    JSON.stringify({ integrity: { algo: 'sha256', value: 'ZZ' }, payload: p }),
    JSON.stringify({ integrity: { algo: 'sha256', value: 'a'.repeat(64) }, payload: null }),
    'not json {',
    '',
    '[]',
  ];
  for (const c of cases) {
    const v = BR.verify(c);
    assert.equal(v.ok, false, `case passed: ${String(c).slice(0, 60)}`);
    assert.ok(v.reason.length > 5);
  }
});

test('BR9 verify() rejects a correctly-signed file from a different tool/version', () => {
  const p = BR.payload(SC, SEL);
  const fake = Object.assign({}, p, { tool: 'other-tool' });
  const s = { integrity: { algo: 'sha256', value: sha256hex(EX.reportJson(fake)) }, payload: fake };
  const v = BR.verify(JSON.stringify(s));
  assert.equal(v.ok, false);
  assert.match(v.reason, /not a crosssafe-countermeasure-workbench v1 brief/);
});

test('BR10 markdown brief carries scenario, table, package lines, disclosures and the SHA-256', () => {
  const p = BR.payload(SC, SEL);
  const s = BR.sign(p);
  const md = BR.markdown(p, s.sha256);
  assert.match(md, /^# CrossSafe crosswalk engineering brief/);
  assert.match(md, /40 mph approach/);
  assert.match(md, /\| Measure \| Baseline \| Package \|/);
  assert.match(md, /Leading Pedestrian Interval/);
  assert.match(md, /Pedestrian refuge island/);
  assert.match(md, /Planning-level screening estimates only/);
  assert.match(md, new RegExp(`SHA-256: ${s.sha256}`));
  assert.match(md, /sight distance/i);
});

test('BR11 markdown on an empty selection says so honestly (no invented package)', () => {
  const md = BR.markdown(BR.payload(SC, []), 'x'.repeat(64));
  assert.match(md, /Baseline only \(no countermeasure selected\)/);
});

test('BR12 markdown never claims site calibration or local crash counts', () => {
  const md = BR.markdown(BR.payload(SC, SEL), 'x'.repeat(64));
  assert.doesNotMatch(md, /guarantee|will prevent|approved for construction/i);
  assert.match(md, /not site-calibrated/);
});

test('BR13 CSV: header, one row per measure, summary rows, CRLF line endings', () => {
  const csv = BR.csv(BR.payload(SC, SEL));
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'section,id,name,cmf,cost_usd,value,note');
  const measure = lines.filter((l) => l.startsWith('measure,'));
  assert.equal(measure.length, 2);
  assert.ok(measure[0].startsWith('measure,lpi,'));
  assert.ok(measure[1].startsWith('measure,refuge,'));
  const summary = lines.filter((l) => l.startsWith('summary,'));
  for (const key of ['cmf_combined', 'crash_reduction_pct', 'exposure_reduction_s', 'ssd_margin_gain_ft', 'cost_usd', 'per10k']) {
    assert.ok(summary.some((l) => l.startsWith(`summary,${key},`)), `missing ${key}`);
  }
  assert.ok(csv.endsWith('\r\n'));
  const disclosures = lines.filter((l) => l.startsWith('disclosure,'));
  assert.equal(disclosures.length, 5);
});

test('BR14 CSV numbers land in the right cells', () => {
  const csv = BR.csv(BR.payload(SC, SEL));
  const lpi = csv.split('\r\n').find((l) => l.startsWith('measure,lpi,'));
  assert.match(lpi, /^measure,lpi,.*,0\.59,1000,,/);
  const cmf = csv.split('\r\n').find((l) => l.startsWith('summary,cmf_combined,'));
  assert.match(cmf, /,0\.4012?,/);
});

test('BR15 CSV is formula-injection safe even with hostile names in the payload', () => {
  const evil = BR.payload(SC, SEL);
  evil.applied = [{ id: 'x', name: '=cmd|"/c calc"!A1', cmf: 1, cost_usd: 1, cmf_basis: '+SUM(1,2)', note: '-2+3' }];
  const csv = BR.csv(evil);
  for (const line of csv.split('\r\n')) {
    for (const cell of line.split(',')) {
      assert.ok(!/^[=+\-@\t\r]/.test(cell), `unsafe cell: ${cell}`);
    }
  }
  assert.ok(csv.includes("'=cmd"));
});

test('BR16 payload() fails closed on an invalid scenario instead of signing garbage', () => {
  assert.throws(() => BR.payload({ speed_mph: 999 }, []), /speed_mph/);
  assert.throws(() => BR.payload(SC, ['bogus']), /unknown countermeasure/);
});

test('BR17 verify() never throws on adversarial input types', () => {
  for (const bad of [null, undefined, 0, {}, [], true, Buffer.from('x')]) {
    const v = BR.verify(bad);
    assert.equal(v.ok, false);
  }
});

test('BR18 signed JSON is valid canonical JSON with sorted keys', () => {
  const s = BR.sign(BR.payload(SC, SEL));
  const doc = JSON.parse(s.text);
  const keys = Object.keys(doc);
  assert.deepEqual(keys, [...keys].sort());
  assert.equal(s.text, EX.reportJson(doc)); // byte-equal to canonical serialization
});

test('BR19 verify() rejects a correctly hashed payload whose scenario is malformed', () => {
  const bad = BR.payload(SC, SEL);
  bad.scenario.speed_mph = 999;
  const signed = BR.sign(bad); // integrity is correct by construction; schema validation must still fail closed
  const v = BR.verify(signed.text);
  assert.equal(v.ok, false);
  assert.match(v.reason, /malformed payload scenario/);
});

test('BR20 verify() rejects a correctly hashed payload whose selections disagree', () => {
  const bad = BR.payload(SC, SEL);
  bad.scenario.selected = [];
  const signed = BR.sign(bad);
  const v = BR.verify(signed.text);
  assert.equal(v.ok, false);
  assert.match(v.reason, /malformed payload scenario/);
});
