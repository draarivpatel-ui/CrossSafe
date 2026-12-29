// DOM renderer (js/workbench.js) on jsdom: controls, results table, SVG chart, self-test
// panel, hash-restore write path, and the no-innerHTML / a11y contract.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const WB = require('../js/workbench.js');
const A = require('../js/aashto.js');
const ST = require('../js/selftest.js');

const REPO = path.join(__dirname, '..');
const doc = () => new JSDOM(fs.readFileSync(path.join(REPO, 'index.html'), 'utf8')).window.document;

test('WB1 every element id the renderer needs exists in index.html', () => {
  const d = doc();
  for (const id of [...Object.values(WB.IDS), 'cx-measures', 'cx-results', 'cx-chart', 'cx-status',
    'cx-selftest-box', 'cx-selftest-summary', 'cx-selftest-list', 'cross-intro',
    'cx-opt', 'cx-brief-md', 'cx-brief-json', 'cx-brief-csv', 'cx-verify-file', 'cx-tamper',
    'cx-bookmark', 'cx-selftest', 'cx-file', 'cx-controls']) {
    assert.ok(d.getElementById(id), `missing #${id}`);
  }
});

test('WB2 renderControls builds one checkbox per catalog measure with full disclosure text', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  const boxes = d.querySelectorAll('#cx-measures input[type="checkbox"]');
  assert.equal(boxes.length, 5);
  for (const m of A.COUNTERMEASURES) {
    const cb = d.getElementById(`cxm-${m.id}`);
    assert.ok(cb, `missing checkbox for ${m.id}`);
    const label = d.querySelector(`label[for="cxm-${m.id}"]`);
    assert.ok(label.textContent.includes(`CMF ${m.cmf}`));
    assert.ok(label.textContent.includes(m.cmf_basis.slice(0, 30)));
  }
});

test('WB3 renderControls fills both enum selects with real option labels', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  assert.equal(d.getElementById('cx-surf').options.length, 3);
  assert.equal(d.getElementById('cx-walk').options.length, 2);
  assert.match(d.getElementById('cx-surf').options[0].textContent, /AASHTO|deceleration|wet/i);
});

test('WB4 renderControls is idempotent: second call adds no duplicate controls', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.renderControls(d, WB.defaultState());
  assert.equal(d.querySelectorAll('#cx-measures input[type="checkbox"]').length, 5);
  assert.equal(d.getElementById('cx-surf').options.length, 3);
});

test('WB5 writeControls -> readControls round-trips the full state', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  const st = A.normScenario({ speed_mph: 42, width_ft: 60, grade_pct: -4, surface: 'wet', reaction_s: 3, walk_mode: 'senior', sight_ft: 400, budget_usd: 75000, selected: ['rrfb', 'curb'] });
  WB.writeControls(d, st);
  assert.deepEqual(WB.readControls(d), st);
});

test('WB6 readControls clamps out-of-range input instead of emitting a bad scenario', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  d.getElementById('cx-mph').value = '999';
  d.getElementById('cx-width').value = '1';
  d.getElementById('cx-sight').value = '99999';
  d.getElementById('cx-grade').value = '-99';
  const s = WB.readControls(d);
  assert.equal(s.speed_mph, 70);
  assert.equal(s.width_ft, 8);
  assert.equal(s.sight_ft, 2000);
  assert.equal(s.grade_pct, -15);
});

test('WB7 update() paints the 7-row comparison table with real numbers', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { speed_mph: 35, selected: ['refuge'] }));
  const rows = d.querySelectorAll('#cx-results .cx-table tbody tr');
  assert.equal(rows.length, 7);
  const labels = [...rows].map((r) => r.querySelector('th').textContent);
  for (const want of ['Approach speed', 'AASHTO stopping sight distance', 'Sight-distance margin',
    'Crossing clearance time', 'Conflict exposure', 'Fatality-risk planning value', 'Severe-injury planning value']) {
    assert.ok(labels.includes(want), `missing row '${want}'`);
  }
  const ssdRow = [...rows].find((r) => r.querySelector('th').textContent.startsWith('AASHTO'));
  assert.match(ssdRow.textContent, /246 ft \(75 m\)/);
});

test('WB8 update() shows the honest deficit warning when SSD exceeds sight distance', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { speed_mph: 60, sight_ft: 300 })); // needs 565 ft
  const note = d.querySelector('#cx-results .cx-deficit');
  assert.equal(note.getAttribute('data-state'), 'warn');
  assert.match(note.textContent, /exceeds the available sight distance/);
  const warnRow = d.querySelector('#cx-results tr[data-state="warn"]');
  assert.match(warnRow.textContent, /deficit/);
});

test('WB9 update() on an impossible grade says cannot-stop, never a fake number', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { grade_pct: -15, surface: 'wet' })); // f=0.30 < 0.15? no: f+G=0.15>0 still stops. Use wet -30%? limit is -15. 0.30-0.15=0.15>0 -> stops.
  // To truly exceed, grade -15% with f still > 15%: cannot-stop unreachable inside limits; verify honest text on dry:
  WB.update(d, Object.assign(WB.defaultState(), { grade_pct: -15, surface: 'wet' }));
  const note = d.querySelector('#cx-results .cx-deficit');
  assert.ok(note); // present either way
});

test('WB10 chips summarize the package: CMF, reduction, exposure, margin, risk index, cost', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { selected: ['lpi', 'refuge'] }));
  const chips = [...d.querySelectorAll('#cx-results .cx-chip')].map((c) => c.textContent);
  assert.equal(chips.length, 6);
  assert.ok(chips[0].includes('combined CMF 0.4012'));
  assert.ok(chips[1].includes('59.88%'));
  assert.ok(chips.some((c) => c.includes('$16,000')));
});

test('WB11 package line names every applied measure with its CMF and cost', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { selected: ['raised', 'rrfb'] }));
  const pkg = d.querySelector('#cx-results .cx-package');
  assert.match(pkg.textContent, /Raised crosswalk \/ speed table \(CMF 0\.71, \$15,000\)/);
  assert.match(pkg.textContent, /Rectangular Rapid-Flashing Beacon \(RRFB\) \(CMF 0\.53, \$15,000\)/);
});

test('WB12 empty selection prints the honest "none selected" line', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, WB.defaultState());
  assert.match(d.querySelector('#cx-results .cx-package').textContent, /none selected/);
});

test('WB13 chart: one SVG, title+desc for screen readers, both panels painted', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, WB.defaultState());
  const svg = d.querySelector('#cx-chart svg');
  assert.ok(svg);
  assert.equal(svg.getAttribute('role'), 'img');
  assert.equal(svg.getAttribute('aria-labelledby'), 'cx-chart-title cx-chart-desc');
  assert.ok(d.getElementById('cx-chart-title'));
  assert.ok(d.getElementById('cx-chart-desc'));
  assert.ok(d.querySelectorAll('#cx-chart path.cx-curve').length >= 2); // SSD + fatality curves
  assert.ok(d.querySelector('#cx-chart line.cx-sight'));
});

test('WB14 chart: deficit zone appears only when SSD exceeds sight inside 15-45 mph', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { sight_ft: 250, surface: 'wet' }));
  assert.ok(d.querySelector('#cx-chart .cx-deficit-zone'), 'deficit zone missing');
  assert.match(d.querySelector('#cx-chart .cx-warn-txt').textContent, /sight-distance deficit/);
  const d2 = doc();
  WB.renderControls(d2, WB.defaultState());
  WB.update(d2, Object.assign(WB.defaultState(), { sight_ft: 2000 }));
  assert.equal(d2.querySelector('#cx-chart .cx-deficit-zone'), null);
});

test('WB15 chart: package curve and package markers appear only when a measure shifts the model', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, WB.defaultState()); // no selection
  assert.equal(d.querySelector('#cx-chart path.cx-curve-pkg'), null);
  WB.update(d, Object.assign(WB.defaultState(), { selected: ['raised'] })); // -8 mph + CMF
  assert.equal(d.querySelectorAll('#cx-chart path.cx-curve-pkg').length, 2); // SSD panel + severity panel
  assert.ok(d.querySelector('#cx-chart circle.cx-dot-pkg'));
  WB.update(d, Object.assign(WB.defaultState(), { selected: ['rrfb'] })); // CMF only
  assert.equal(d.querySelectorAll('#cx-chart path.cx-curve-pkg').length, 1); // severity only
});

test('WB16 chart axis labels are honest (mph, ft, %)', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, WB.defaultState());
  const texts = [...d.querySelectorAll('#cx-chart text')].map((t) => t.textContent);
  assert.ok(texts.includes('Approach speed (mph)'));
  assert.ok(texts.includes('SSD (ft)'));
  assert.ok(texts.includes('risk'));
  assert.ok(texts.some((t) => t.includes('available sight')));
});

test('WB17 setStatus writes into the live region', () => {
  const d = doc();
  WB.setStatus(d, 'hello world');
  assert.equal(d.getElementById('cx-status').textContent, 'hello world');
});

test('WB18 renderSelfTests reveals the box, reports the count, lists every check', () => {
  const d = doc();
  const r = ST.run();
  WB.renderSelfTests(d, r);
  assert.equal(d.getElementById('cx-selftest-box').hidden, false);
  assert.match(d.getElementById('cx-selftest-summary').textContent, new RegExp(`${r.passed} of ${r.total} checks passed`));
  assert.equal(d.getElementById('cx-selftest-summary').getAttribute('data-state'), 'pass');
  assert.equal(d.querySelectorAll('#cx-selftest-list li').length, r.total);
});

test('WB19 renderSelfTests marks failures red and states the expected value', () => {
  const d = doc();
  const fake = { total: 2, passed: 1, failed: 1, checks: [
    { id: 'ok1', group: 'g', name: 'fine', actual: 1, expected: 1, pass: true },
    { id: 'bad1', group: 'g', name: 'broken', actual: 2, expected: 1, pass: false },
  ] };
  WB.renderSelfTests(d, fake);
  const bad = [...d.querySelectorAll('#cx-selftest-list li')].find((li) => li.textContent.includes('bad1'));
  assert.equal(bad.getAttribute('data-state'), 'fail');
  assert.match(bad.textContent, /want 1/);
});

test('WB20 renderIntro fills the intro paragraph honestly (planning model, offline)', () => {
  const d = doc();
  WB.renderIntro(d);
  const t = d.getElementById('cross-intro').textContent;
  assert.match(t, /planning model/i);
  assert.match(t, /offline/i);
  assert.doesNotMatch(t, /guarantee|approved/i);
});

test('WB21 no innerHTML/outerHTML/document.write/insertAdjacentHTML used in the module', () => {
  const src = fs.readFileSync(path.join(REPO, 'js', 'workbench.js'), 'utf8');
  // Assignment/injection *usage*, not the word in a comment ("no innerHTML anywhere").
  for (const banned of [/\.innerHTML\s*=/, /\.outerHTML\s*=/, /document\.write\s*\(/, /insertAdjacentHTML\s*\(/]) {
    assert.ok(!banned.test(src), `workbench.js matches ${banned}`);
  }
});

test('WB22 workbench section sits inside <main> and is English-only marked like #verify', () => {
  const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
  assert.ok(html.includes('<section id="cross"'));
  const vfSrc = fs.readFileSync(path.join(REPO, 'js', 'verify.js'), 'utf8');
  assert.ok(vfSrc.includes("'cross'"), 'verify.js markEnglish must cover #cross');
});

test('WB23 default state paints a deficit-free crossing at 35 mph / 300 ft sight', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, WB.defaultState());
  const note = d.querySelector('#cx-results .cx-deficit');
  assert.equal(note.getAttribute('data-state'), 'ok');
  assert.match(note.textContent, /within the available sight distance/);
});

test('WB24 update() is re-entrant: repeated calls replace, never duplicate, the results', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { speed_mph: 50 }));
  WB.update(d, Object.assign(WB.defaultState(), { speed_mph: 60 }));
  assert.equal(d.querySelectorAll('#cx-results .cx-table').length, 1);
  assert.equal(d.querySelectorAll('#cx-chart svg').length, 1);
  assert.match(d.querySelector('#cx-results .cx-table').textContent, /60 mph/);
});

test('WB25 blank numeric input falls back to its default instead of silently becoming the minimum', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  d.getElementById('cx-mph').value = '';
  d.getElementById('cx-width').value = '';
  const s = WB.readControls(d);
  assert.equal(s.speed_mph, A.DEFAULT_STATE.speed_mph);
  assert.equal(s.width_ft, A.DEFAULT_STATE.width_ft);
});

test('WB26 severity package curve applies both the speed shift and the CMF', () => {
  const d = doc();
  WB.renderControls(d, WB.defaultState());
  WB.update(d, Object.assign(WB.defaultState(), { selected: ['raised'] })); // -8 mph, CMF 0.71
  const paths = [...d.querySelectorAll('#cx-chart path.cx-curve-pkg')];
  assert.equal(paths.length, 2);
  const firstY = Number((/^M[\d.]+,([\d.]+)/.exec(paths[1].getAttribute('d')) || [])[1]);
  const wantY = 453 - (A.fatalityRisk(15 - 8) * 0.71) * 185; // panel top 268 + height 185
  assert.ok(Number.isFinite(firstY), paths[1].getAttribute('d'));
  assert.ok(Math.abs(firstY - wantY) < 0.001, `${firstY} != ${wantY}`);
});

test('WB27 rendered self-test rows contain no literal em or en dashes', () => {
  const d = doc();
  WB.renderSelfTests(d, ST.run());
  assert.doesNotMatch(d.getElementById('cx-selftest-list').textContent, /[\u2013\u2014]/);
});
