'use strict';
// Regression tests for the three stranger-judge improvements:
//   1. Mobile-responsive CSS breakpoints (max-width: 720px and 480px)
//   2. Finding-to-workbench deep link (engineer-crossing button on crossing findings)
//   3. Visual risk score bar on the route card
// All deterministic, reading only committed files. No network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const R = require('../js/report.js');
const V = require('../js/render.js');
const M = require('../js/map.js');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const HTML = read('index.html');
const CSS = read('css/app.css');
const SNAP = JSON.parse(read('data/osm-franklin.json'));
const RRI = JSON.parse(read('data/ref/rri.json'));
const WAYS = new Map(SNAP.elements.filter((e) => e.type === 'way').map((e) => [e.id, e]));
const ROUTES = R.ROUTE_IDS.map((stem) => ({ stem, file: JSON.parse(read(`data/routes/${stem}.json`)) }))
  .map((r) => ({ ...r, meta: r.file.meta }));
const dict = (lang) => JSON.parse(read(`i18n/${lang}.json`));
const dom = () => new JSDOM(HTML, { url: 'http://127.0.0.1/CrossSafe/' }).window.document;

// ---- Change 1: Mobile-responsive CSS breakpoints ----

test('IM1 mobile CSS: max-width 720px and 480px breakpoints exist with expected rules', () => {
  assert.match(CSS, /@media \(max-width: 720px\)/, 'missing 720px breakpoint');
  assert.match(CSS, /@media \(max-width: 480px\)/, 'missing 480px breakpoint');
  // 720px: single-column workbench, smaller map, stacked pickers
  const b720 = CSS.slice(CSS.indexOf('@media (max-width: 720px)'), CSS.indexOf('@media (max-width: 480px)'));
  assert.match(b720, /\.cross-controls\s*\{[^}]*grid-template-columns:\s*1fr/, '720px: cross-controls not single column');
  assert.match(b720, /\.cross-measures\s*\{[^}]*grid-template-columns:\s*1fr/, '720px: cross-measures not single column');
  assert.match(b720, /#map\s*\{[^}]*height:\s*260px/, '720px: map height not reduced');
  assert.match(b720, /\.pickers\s*\{[^}]*flex-direction:\s*column/, '720px: pickers not stacked');
  // 480px: full-width action buttons, smaller map, stacked letter foot
  const b480 = CSS.slice(CSS.indexOf('@media (max-width: 480px)'), CSS.indexOf('@media print'));
  assert.match(b480, /\.cross-actions\s*\{[^}]*flex-direction:\s*column/, '480px: cross-actions not stacked');
  assert.match(b480, /#map\s*\{[^}]*height:\s*220px/, '480px: map height not further reduced');
  assert.match(b480, /#letter-foot\s*\{[^}]*flex-direction:\s*column/, '480px: letter-foot not stacked');
});

test('IM2 mobile CSS: breakpoints appear before print media query', () => {
  const i720 = CSS.indexOf('@media (max-width: 720px)');
  const i480 = CSS.indexOf('@media (max-width: 480px)');
  const iPrint = CSS.indexOf('@media print');
  assert.ok(i720 > 0 && i480 > i720 && iPrint > i480, 'mobile breakpoints must appear before print');
});

test('IM3 mobile CSS: dark mode overrides for score bar zones exist', () => {
  const darkIdx = CSS.indexOf('@media (prefers-color-scheme: dark)');
  const darkSection = CSS.slice(darkIdx);
  assert.match(darkSection, /\.score-bar-zone-low/, 'dark mode: score-bar-zone-low override missing');
  assert.match(darkSection, /\.score-bar-zone-mid/, 'dark mode: score-bar-zone-mid override missing');
  assert.match(darkSection, /\.score-bar-zone-high/, 'dark mode: score-bar-zone-high override missing');
});

// ---- Change 2: Finding-to-workbench deep link ----

test('IM4 crossing findings carry speed_mph and lanes_total from buildReport', () => {
  for (const r of ROUTES) {
    const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
    const crossings = rep.list.filter((f) => f.kind === 'crossing');
    assert.ok(crossings.length > 0, `${r.stem}: expected at least one crossing finding`);
    for (const f of crossings) {
      assert.equal(typeof f.speed_mph, 'number', `${r.stem} ${f.fid}: speed_mph missing or not a number`);
      assert.ok(f.speed_mph >= 5 && f.speed_mph <= 70, `${r.stem} ${f.fid}: speed_mph ${f.speed_mph} outside workbench limits [5, 70]`);
      assert.equal(typeof f.lanes_total, 'number', `${r.stem} ${f.fid}: lanes_total missing or not a number`);
      assert.ok(f.lanes_total > 0, `${r.stem} ${f.fid}: lanes_total ${f.lanes_total} not positive`);
    }
  }
});

test('IM5 stretch findings do NOT carry speed_mph or lanes_total', () => {
  for (const r of ROUTES) {
    const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
    const stretches = rep.list.filter((f) => f.kind === 'stretch');
    for (const f of stretches) {
      assert.equal(f.speed_mph, undefined, `${r.stem} ${f.fid}: stretch should not have speed_mph`);
      assert.equal(f.lanes_total, undefined, `${r.stem} ${f.fid}: stretch should not have lanes_total`);
    }
  }
});

test('IM6 renderRoute adds engineer-crossing button only on crossing findings with correct data attrs', () => {
  const d = dom();
  const en = dict('en');
  for (const r of ROUTES) {
    const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
    V.renderRoute(d, en, 'en', r, rep, WAYS, RRI.modes[rep.mode]);
    const items = [...d.querySelectorAll('#findings > li.finding')];
    assert.equal(items.length, rep.list.length, `${r.stem}: finding count mismatch`);
    for (let i = 0; i < items.length; i++) {
      const f = rep.list[i];
      const btn = items[i].querySelector('button.engineer-crossing');
      if (f.kind === 'crossing') {
        assert.ok(btn, `${r.stem} ${f.fid}: crossing missing engineer button`);
        assert.equal(btn.getAttribute('type'), 'button');
        const speedMph = Number(btn.getAttribute('data-speed-mph'));
        const widthFt = Number(btn.getAttribute('data-width-ft'));
        assert.equal(speedMph, f.speed_mph, `${r.stem} ${f.fid}: data-speed-mph mismatch`);
        const expectedWidth = Math.max(8, Math.min(120, Math.round(f.lanes_total * 12)));
        assert.equal(widthFt, expectedWidth, `${r.stem} ${f.fid}: data-width-ft ${widthFt} != expected ${expectedWidth}`);
        assert.ok(widthFt >= 8 && widthFt <= 120, `${r.stem} ${f.fid}: width ${widthFt} outside workbench limits`);
        assert.equal(btn.textContent, 'Engineer countermeasures');
      } else {
        assert.equal(btn, null, `${r.stem} ${f.fid}: stretch should not have engineer button`);
      }
    }
  }
});

test('IM7 engineer button carries lang="en" in a Spanish page', () => {
  const d = dom();
  const es = dict('es');
  const r = ROUTES[0];
  const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
  V.renderRoute(d, es, 'es', r, rep, WAYS, RRI.modes[rep.mode]);
  const btn = d.querySelector('#findings button.engineer-crossing');
  assert.ok(btn, 'expected at least one engineer button');
  assert.equal(btn.getAttribute('lang'), 'en', 'engineer button must carry lang="en" in Spanish page');
});

test('IM8 engineer button width calculation clamps to workbench limits', () => {
  // lanes_total * 12 clamped to [8, 120]: 1 lane -> 12 ft, 10 lanes -> 120 ft (clamped), 0.5 lanes -> 8 ft (clamped)
  const d = dom();
  const en = dict('en');
  const rep = {
    list: [
      { fid: 'crossing:node/1', osm_id: 'node/1', kind: 'crossing', points: 1.0, street: 'Test St', text: 'Test', flags: [], at: [45.5, -122.6], speed_mph: 25, lanes_total: 1 },
      { fid: 'crossing:node/2', osm_id: 'node/2', kind: 'crossing', points: 2.0, street: 'Test Ave', text: 'Test', flags: [], at: [45.5, -122.6], speed_mph: 35, lanes_total: 20 },
      { fid: 'crossing:node/3', osm_id: 'node/3', kind: 'crossing', points: 3.0, street: 'Test Blvd', text: 'Test', flags: [], at: [45.5, -122.6], speed_mph: 45, lanes_total: 0.5 },
    ],
    findings: 3, N: 3, k: 3, entrances: 0, route_m: 1000, rri_per_km: 1.5, score: 50, confidence: 'High', osm_base: SNAP.osm_base,
  };
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  V.renderRoute(d, en, 'en', route, rep, WAYS, null);
  const btns = [...d.querySelectorAll('#findings button.engineer-crossing')];
  assert.equal(btns.length, 3);
  assert.equal(Number(btns[0].getAttribute('data-width-ft')), 12, '1 lane -> 12 ft');
  assert.equal(Number(btns[1].getAttribute('data-width-ft')), 120, '20 lanes -> 240 clamped to 120');
  assert.equal(Number(btns[2].getAttribute('data-width-ft')), 8, '0.5 lanes -> 6 clamped to 8');
});

// ---- Change 3: Visual risk score bar ----

test('IM9 scoreBar renders when rep.score is present', () => {
  const d = dom();
  const en = dict('en');
  const r = ROUTES[0];
  const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
  assert.notEqual(rep.score, null, 'expected a score for this route');
  V.renderRoute(d, en, 'en', r, rep, WAYS, RRI.modes[rep.mode]);
  const bar = d.getElementById('score-bar');
  assert.ok(bar, 'score bar missing');
  assert.equal(bar.getAttribute('role'), 'img');
  assert.match(bar.getAttribute('aria-label'), /Risk score \d+ of 100/);
  assert.ok(bar.querySelector('.score-bar-track'), 'track missing');
  assert.ok(bar.querySelector('.score-bar-marker'), 'marker missing');
  assert.ok(bar.querySelector('.score-bar-ref'), 'reference tick missing');
  assert.equal(bar.querySelectorAll('.score-bar-zone').length, 3, 'expected 3 color zones');
  const marker = bar.querySelector('.score-bar-marker');
  const left = marker.getAttribute('style');
  assert.match(left, /left:\d+(\.\d+)?%/, 'marker must have a left percentage');
});

test('IM10 scoreBar is hidden when rep.score is null', () => {
  const d = dom();
  const en = dict('en');
  const r = ROUTES[0];
  const rep = R.buildReport(SNAP, r.file, r.stem, null); // no rri -> no score
  assert.equal(rep.score, null);
  V.renderRoute(d, en, 'en', r, rep, WAYS, null);
  assert.equal(d.getElementById('score-bar'), null, 'score bar must not render when score is null');
});

test('IM11 scoreBar marker position matches the score value', () => {
  const d = dom();
  const en = dict('en');
  const rep = {
    list: [], findings: 0, N: 0, k: 0, entrances: 0, route_m: 1000, rri_per_km: 1.0,
    score: 75, confidence: 'High', osm_base: SNAP.osm_base,
  };
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  V.renderRoute(d, en, 'en', route, rep, WAYS, null);
  const marker = d.querySelector('#score-bar .score-bar-marker');
  assert.ok(marker);
  assert.match(marker.getAttribute('style'), /left:75%/, 'marker at score 75 must be at left:75%');
  const ref = d.querySelector('#score-bar .score-bar-ref');
  assert.match(ref.getAttribute('style'), /left:50%/, 'reference tick must be at left:50%');
});

test('IM12 scoreBar clamps out-of-range scores to 0-100', () => {
  const d = dom();
  const en = dict('en');
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  // score above 100
  const repHigh = { list: [], findings: 0, N: 0, k: 0, entrances: 0, route_m: 1000, rri_per_km: 1.0, score: 150, confidence: 'High', osm_base: SNAP.osm_base };
  V.renderRoute(d, en, 'en', route, repHigh, WAYS, null);
  let marker = d.querySelector('#score-bar .score-bar-marker');
  assert.match(marker.getAttribute('style'), /left:100%/, 'score 150 must clamp to 100%');
  // score below 0
  V.clearRoute(d);
  const repLow = { list: [], findings: 0, N: 0, k: 0, entrances: 0, route_m: 1000, rri_per_km: 1.0, score: -10, confidence: 'High', osm_base: SNAP.osm_base };
  V.renderRoute(d, en, 'en', route, repLow, WAYS, null);
  marker = d.querySelector('#score-bar .score-bar-marker');
  assert.match(marker.getAttribute('style'), /left:0%/, 'score -10 must clamp to 0%');
});

test('IM13 clearRoute removes the score bar', () => {
  const d = dom();
  const en = dict('en');
  const r = ROUTES[0];
  const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
  V.renderRoute(d, en, 'en', r, rep, WAYS, RRI.modes[rep.mode]);
  assert.ok(d.getElementById('score-bar'), 'score bar should exist after renderRoute');
  V.clearRoute(d);
  assert.equal(d.getElementById('score-bar'), null, 'score bar must be removed by clearRoute');
});

test('IM14 scoreBar carries lang="en" in a Spanish page', () => {
  const d = dom();
  const es = dict('es');
  const r = ROUTES[0];
  const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
  V.renderRoute(d, es, 'es', r, rep, WAYS, RRI.modes[rep.mode]);
  const bar = d.getElementById('score-bar');
  assert.ok(bar);
  assert.equal(bar.getAttribute('lang'), 'en', 'score bar must carry lang="en" in Spanish page');
});

test('IM15 score bar zone labels are present and correct', () => {
  const d = dom();
  const en = dict('en');
  const rep = {
    list: [], findings: 0, N: 0, k: 0, entrances: 0, route_m: 1000, rri_per_km: 1.0,
    score: 50, confidence: 'High', osm_base: SNAP.osm_base,
  };
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  V.renderRoute(d, en, 'en', route, rep, WAYS, null);
  const labels = [...d.querySelectorAll('#score-bar .score-bar-label')].map((e) => e.textContent);
  assert.deepEqual(labels, ['0 lower', '50 median', '100 higher']);
});

test('IM16 score bar CSS classes exist in stylesheet', () => {
  for (const cls of ['score-bar-track', 'score-bar-zone-low', 'score-bar-zone-mid', 'score-bar-zone-high',
    'score-bar-marker', 'score-bar-ref', 'score-bar-labels', 'engineer-crossing']) {
    assert.ok(CSS.includes(`.${cls}`), `CSS missing .${cls}`);
  }
});

test('IM17 score bar aria-label describes the risk zone', () => {
  const d = dom();
  const en = dict('en');
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  // Low score
  const repLow = { list: [], findings: 0, N: 0, k: 0, entrances: 0, route_m: 1000, rri_per_km: 1.0, score: 20, confidence: 'High', osm_base: SNAP.osm_base };
  V.renderRoute(d, en, 'en', route, repLow, WAYS, null);
  assert.match(d.getElementById('score-bar').getAttribute('aria-label'), /lower risk/);
  // Mid score
  V.clearRoute(d);
  const repMid = { ...repLow, score: 50 };
  V.renderRoute(d, en, 'en', route, repMid, WAYS, null);
  assert.match(d.getElementById('score-bar').getAttribute('aria-label'), /typical/);
  // High score
  V.clearRoute(d);
  const repHigh = { ...repLow, score: 80 };
  V.renderRoute(d, en, 'en', route, repHigh, WAYS, null);
  assert.match(d.getElementById('score-bar').getAttribute('aria-label'), /higher risk/);
});

// ---- P1 regression: speed_mph clamped into the workbench LIMITS [5, 70] ----

test('IM18 renderRoute clamps data-speed-mph into [5, 70] (3.1 mph and 75 mph regressions)', () => {
  const d = dom();
  const en = dict('en');
  const mk = (n, speed) => ({ fid: `crossing:node/${n}`, osm_id: `node/${n}`, kind: 'crossing', points: 1.0, street: 'Test St', text: 'Test', flags: [], at: [45.5, -122.6], times: 1, speed_mph: speed, lanes_total: 2 });
  const rep = {
    list: [mk(1, 3.1), mk(2, 75), mk(3, 25), mk(4, 5), mk(5, 70)],
    findings: 5, N: 5, k: 5, entrances: 0, route_m: 1000, rri_per_km: 1.5, score: 50, confidence: 'High', osm_base: SNAP.osm_base,
  };
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  V.renderRoute(d, en, 'en', route, rep, WAYS, null);
  const btns = [...d.querySelectorAll('#findings button.engineer-crossing')];
  assert.equal(btns.length, 5);
  const speeds = btns.map((b) => Number(b.getAttribute('data-speed-mph')));
  assert.deepEqual(speeds, [5, 70, 25, 5, 70], '3.1 mph must clamp up to 5, 75 mph down to 70, in-range values unchanged');
  for (const s of speeds) assert.ok(s >= 5 && s <= 70, `clamped speed ${s} outside [5, 70]`);
  // The app.js click handler clamps defensively too, before WB.writeControls (normScenario throws
  // on an out-of-range speed, which would fail the whole page): the clamp must precede the call.
  const appSrc = read('js/app.js');
  const handler = appSrc.slice(appSrc.indexOf("button.engineer-crossing"));
  const clampAt = handler.search(/Math\.max\(5, Math\.min\(70,/);
  assert.ok(clampAt >= 0, 'app.js engineer-crossing handler must clamp speed_mph into [5, 70]');
  assert.ok(clampAt < handler.indexOf('WB.writeControls'), 'app.js clamp must come before WB.writeControls');
});

// ---- P2 regression: non-finite scores and null list entries ----

test('IM19 scoreBar guards non-finite scores (NaN, Infinity): renders nothing, never left:NaN%', () => {
  const d = dom();
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.doesNotThrow(() => V.scoreBar(d, { score: bad }, 'en'), `scoreBar must not throw on score ${bad}`);
    assert.equal(d.getElementById('score-bar'), null, `score ${bad}: no score bar may render`);
  }
  const en = dict('en');
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  for (const bad of [NaN, Infinity]) {
    const rep = { list: [], findings: 0, N: 0, k: 0, entrances: 0, route_m: 1000, rri_per_km: 1.0, score: bad, confidence: 'High', osm_base: SNAP.osm_base };
    V.renderRoute(d, en, 'en', route, rep, WAYS, null);
    assert.equal(d.getElementById('score-bar'), null, `score ${bad}: renderRoute must not render a score bar`);
    assert.equal(d.querySelector('.score-bar-marker'), null, `score ${bad}: no marker (left:NaN%) may render`);
  }
});

test('IM20 renderRoute tolerates a missing rep.list and null entries inside it', () => {
  const d = dom();
  const en = dict('en');
  const route = { stem: 'test-walk', meta: { anchor: { name: 'Test & Test', kind: 'intersection' }, mode: 'walk' } };
  const base = { findings: 1, N: 1, k: 1, entrances: 0, route_m: 1000, rri_per_km: 1.5, score: null, confidence: 'High', osm_base: SNAP.osm_base };
  // missing list entirely, and a non-array list
  assert.doesNotThrow(() => V.renderRoute(d, en, 'en', route, { ...base }, WAYS, null), 'missing rep.list must not throw');
  assert.doesNotThrow(() => V.renderRoute(d, en, 'en', route, { ...base, list: 'nope' }, WAYS, null), 'non-array rep.list must not throw');
  assert.equal(d.querySelectorAll('#findings > li.finding').length, 0);
  // null/undefined entries mixed with one valid finding: only the valid one renders
  const good = { fid: 'crossing:node/1', osm_id: 'node/1', kind: 'crossing', points: 1.0, street: 'Test St', text: 'Test', flags: [], times: 1, speed_mph: 25, lanes_total: 2 };
  assert.doesNotThrow(() => V.renderRoute(d, en, 'en', route, { ...base, list: [null, good, undefined] }, WAYS, null), 'null entries must not throw');
  const items = [...d.querySelectorAll('#findings > li.finding')];
  assert.equal(items.length, 1, 'only the valid entry renders');
  assert.equal(items[0].getAttribute('data-finding-id'), 'crossing:node/1');
});

// ---- P3 regression: show-on-map precedes engineer-crossing in tab order (e2e B1-1280-maptab) ----

test('IM21 addShowOnMap inserts show-on-map BEFORE engineer-crossing in each finding row (tab order)', () => {
  const d = dom();
  const en = dict('en');
  const dicts = { en, es: dict('es') };
  for (const r of ROUTES) {
    const rep = R.buildReport(SNAP, r.file, r.stem, RRI);
    // Simulate the app.js call order: renderRoute first (adds engineer-crossing), then addShowOnMap.
    V.renderRoute(d, en, 'en', r, rep, WAYS, RRI.modes[rep.mode]);
    V.addShowOnMap(d, dicts, 'en', M.showOnMapNames);
    const items = [...d.querySelectorAll('#findings > li.finding')];
    for (const li of items) {
      const showBtn = li.querySelector('button.show-on-map');
      const engBtn = li.querySelector('button.engineer-crossing');
      if (!showBtn) continue; // addShowOnMap adds one per row; safety check
      if (engBtn) {
        // show-on-map must come BEFORE engineer-crossing in DOM order (and thus tab order).
        // compareDocumentPosition: bit 4 (DOCUMENT_POSITION_FOLLOWING) means engBtn follows showBtn.
        const pos = showBtn.compareDocumentPosition(engBtn);
        assert.ok(pos & 4,
          `${r.stem} ${li.getAttribute('data-finding-id')}: show-on-map must precede engineer-crossing in DOM/tab order`);
      }
    }
    // Also verify with a flat walk: in the first row that has both buttons, show-on-map is the first button.
    const firstWithBoth = items.find((li) => li.querySelector('button.show-on-map') && li.querySelector('button.engineer-crossing'));
    if (firstWithBoth) {
      const firstBtn = firstWithBoth.querySelector('button');
      assert.ok(firstBtn.classList.contains('show-on-map'),
        `${r.stem}: first button in a crossing row must be show-on-map, got .${firstBtn.className}`);
    }
    V.clearRoute(d);
  }
});
