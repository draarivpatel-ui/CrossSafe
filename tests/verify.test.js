// Verification panel tests (revamp, Nov 21, 2026): js/verify.js renders the benchmark run() result
// into section#verify with textContent only, marks English-only content in a Spanish page, and builds
// the CSV rows the export carries. Runs on jsdom like tests/ui.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const VF = require('../js/verify.js');
const BM = require('../js/benchmark.js');

const VERIFY_HTML = `<main id="app">
  <button id="map-keys" aria-pressed="true">Map keyboard shortcuts: on</button>
  <section id="verify">
    <h2 id="verify-title">Verification and benchmarks</h2>
    <p id="verify-intro"></p>
    <button id="verify-run" disabled>Run</button><button id="verify-copy" disabled>Copy</button>
    <button id="verify-export" disabled>TXT</button><button id="verify-export-json" disabled>JSON</button>
    <button id="verify-export-csv" disabled>CSV</button><button id="verify-detail" aria-expanded="false" disabled>Detail</button>
    <p id="verify-status"></p>
    <div id="verify-summary" hidden>
      <p id="verify-score"></p><p id="verify-baseline"></p>
      <ul id="verify-groups"></ul><p id="verify-uncertainty"></p><p id="verify-failure"></p>
    </div>
    <details id="verify-detail-box" hidden><summary>All checks</summary><div id="verify-detail-rows"></div></details>
    <pre id="verify-report"></pre>
  </section></main>`;

const dom = () => new JSDOM(VERIFY_HTML).window.document;

const fakeRes = (fail = false) => ({
  passed: fail ? 2 : 3, total: 3, failed: fail ? 1 : 0,
  baseline: 'Prior base release (Nov 14, 2026)',
  groups: [{ name: 'Geometry', total: 2, passed: 2, failed: [] },
    { name: 'Six saved routes', total: 1, passed: fail ? 0 : 1, failed: fail ? ['x:findings'] : [] }],
  vectors: [
    { id: 'v1', group: 'Geometry', actual: 111195, expected: 111195, tolerance: 1, pass: true },
    { id: 'v2', group: 'Geometry', actual: 0, expected: 0, tolerance: 0, pass: true },
  ],
  sensitivity: {
    checks: [{ id: 'mc_min_share', label: 'l', actual: 0.576, baseline: 0.5, threshold: '>=0.5', pass: !fail }],
    uncertainty: { band: 0.031, draws: 1000, minShare: 0.576, orderSame: { walk: 990, bike: 541 }, marginNote: 'm' },
    seed: 20261016, draws: 1000, rows: 9,
  },
  failures: fail ? ['Six saved routes: x:findings'] : [],
});

test('VE1 markEnglish tags the verify section and map-keys button lang="en" only in a Spanish page', () => {
  const doc = dom();
  VF.markEnglish(doc, 'es');
  assert.equal(doc.getElementById('verify').getAttribute('lang'), 'en');
  assert.equal(doc.getElementById('map-keys').getAttribute('lang'), 'en');
  VF.markEnglish(doc, 'en');
  assert.equal(doc.getElementById('verify').getAttribute('lang'), null);
  assert.equal(doc.getElementById('map-keys').getAttribute('lang'), null);
});

test('VE2 renderVerifyIntro fills the intro paragraph', () => {
  const doc = dom();
  VF.renderVerifyIntro(doc);
  assert.equal(doc.getElementById('verify-intro').textContent, VF.INTRO);
  assert.match(VF.INTRO, /seeded/);
});

test('VE3 renderVerify fills score, groups, uncertainty, detail rows and report from the run result', () => {
  const doc = dom();
  const res = fakeRes();
  VF.renderVerify(doc, res);
  assert.equal(doc.getElementById('verify-score').textContent, '3 of 3 checks passed');
  assert.equal(doc.getElementById('verify-score').getAttribute('data-state'), 'pass');
  assert.match(doc.getElementById('verify-baseline').textContent, /Prior base release/);
  assert.equal(doc.getElementById('verify-groups').children.length, 2);
  assert.match(doc.getElementById('verify-uncertainty').textContent, /990 \(walk\) and 541 \(bike\)/);
  assert.equal(doc.getElementById('verify-failure').textContent, 'No failures.');
  assert.equal(doc.getElementById('verify-summary').hidden, false);
  const rows = doc.getElementById('verify-detail-rows').querySelectorAll('tbody tr');
  assert.equal(rows.length, 3); // 2 vectors + 1 sensitivity check
  assert.equal(rows[0].querySelector('td.id').textContent, 'v1');
  assert.equal(rows[2].querySelector('td.id').textContent, 'mc_min_share');
  assert.match(doc.getElementById('verify-status').textContent, /3 of 3/);
});

test('VE4 renderVerify marks failures in the score, the group list and the failure line', () => {
  const doc = dom();
  VF.renderVerify(doc, fakeRes(true));
  assert.equal(doc.getElementById('verify-score').getAttribute('data-state'), 'fail');
  assert.match(doc.getElementById('verify-failure').textContent, /x:findings/);
  const groups = doc.getElementById('verify-groups').children;
  assert.equal(groups[0].getAttribute('data-state'), 'pass');
  assert.equal(groups[1].getAttribute('data-state'), 'fail');
  const failed = doc.getElementById('verify-detail-rows').querySelectorAll('tr[data-state="fail"]');
  assert.equal(failed.length, 1);
});

test('VE5 renderVerify never uses innerHTML: all cell text goes through textContent', () => {
  const doc = dom();
  const res = fakeRes();
  res.vectors[0].id = '<img src=x onerror=alert(1)>'; // hostile check id must render as text
  VF.renderVerify(doc, res);
  const cell = doc.getElementById('verify-detail-rows').querySelector('td.id');
  assert.equal(cell.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(cell.children.length, 0, 'no elements were parsed from the hostile string');
});

test('VE6 csvRows flattens every route report into one row per finding, with street text', () => {
  const ways = new Map([[7, { id: 7, tags: { name: 'Main Street' } }]]);
  const reps = [
    { stem: 'a-walk', rep: { list: [
      { fid: 'F1', osm_id: 'way/7', kind: 'stretch', side: 'right', length_m: 120, points: 0.6, text: 'Main Street: No sidewalk mapped.', flags: ['SIDEWALK_UNMAPPED'], at: [45.5, -122.6] },
      { fid: 'F2', osm_id: 'node/9', kind: 'crossing', times: 2, points: 1.3, text: 'Oak St at Pine Ave: unmarked crossing.', flags: [], at: [45.5, -122.5] },
    ] } },
    { stem: 'b-bike', rep: { list: [] } },
  ];
  const rows = VF.csvRows(reps, ways);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].route, 'a-walk');
  assert.equal(rows[0].fid, 'F1');
  assert.equal(rows[0].side, 'right');
  assert.equal(rows[0].length_m, 120);
  assert.equal(rows[0].street, 'Main Street');
  assert.equal(rows[1].times, 2);
  assert.equal(rows[1].street, 'Oak St at Pine Ave'); // crossing street = text before ": "
});

test('VE7 csvRows leaves crossing side/length blank and stretch times blank', () => {
  const ways = new Map();
  const reps = [{ stem: 'a-walk', rep: { list: [
    { fid: 'F1', osm_id: 'way/1', kind: 'stretch', side: 'left', length_m: 5, points: 1, text: 'T: x.', flags: [], at: [0, 0] },
    { fid: 'F2', osm_id: 'node/2', kind: 'crossing', times: 1, points: 1, text: 'T: y.', flags: [], at: [0, 0] },
  ] } }];
  const rows = VF.csvRows(reps, ways);
  assert.equal(rows[0].times, '');
  assert.equal(rows[1].side, '');
  assert.equal(rows[1].length_m, '');
});

test('VE8 the real benchmark run() result has every field renderVerify reads', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const snap = JSON.parse(fs.readFileSync(path.join(root, 'data', 'osm-franklin.json'), 'utf8'));
  const rri = JSON.parse(fs.readFileSync(path.join(root, 'data', 'ref', 'rri.json'), 'utf8'));
  const routes = require('../js/report.js').ROUTE_IDS.map((stem) => ({
    stem, file: JSON.parse(fs.readFileSync(path.join(root, 'data', 'routes', `${stem}.json`), 'utf8')),
  }));
  const res = BM.run({ snap, routes, rri });
  assert.ok(Number.isInteger(res.total) && res.total > 100);
  assert.equal(res.passed + res.failed, res.total);
  for (const g of res.groups) { assert.ok(g.name && Number.isInteger(g.total)); }
  assert.equal(res.sensitivity.uncertainty.orderSame.walk, 1000);
  assert.equal(res.sensitivity.uncertainty.orderSame.bike, 1000);
  const doc = dom();
  VF.renderVerify(doc, res); // must not throw on the real result
  assert.equal(doc.getElementById('verify-score').textContent, `${res.passed} of ${res.total} checks passed`);
});

test('VE9 reportText renders a shareable report with baseline, groups and uncertainty', () => {
  const text = BM.reportText(fakeRes());
  assert.match(text, /CrossSafe benchmark/);
  assert.match(text, /Baseline: Prior base release/);
  assert.match(text, /Geometry: 2\/2/);
  assert.match(text, /990/);
});

test('VE10 reportText on the real run names all six saved routes', () => {
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const snap = JSON.parse(fs.readFileSync(path.join(root, 'data', 'osm-franklin.json'), 'utf8'));
  const rri = JSON.parse(fs.readFileSync(path.join(root, 'data', 'ref', 'rri.json'), 'utf8'));
  const routes = require('../js/report.js').ROUTE_IDS.map((stem) => ({
    stem, file: JSON.parse(fs.readFileSync(path.join(root, 'data', 'routes', `${stem}.json`), 'utf8')),
  }));
  const text = BM.reportText(BM.run({ snap, routes, rri }));
  for (const stem of ['se-52nd-avenue-se-holgate-boulevard-walk', 'se-52nd-avenue-se-holgate-boulevard-bike', 'se-cesar-e-chavez-boulevard-se-division-street-walk',
    'se-cesar-e-chavez-boulevard-se-division-street-bike', 'se-52nd-avenue-se-division-street-walk', 'se-52nd-avenue-se-division-street-bike']) {
    assert.ok(text.includes(stem), stem);
  }
});
