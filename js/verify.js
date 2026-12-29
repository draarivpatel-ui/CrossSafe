'use strict';
// Verification / benchmarks panel (revamp, Nov 21, 2026): renders js/benchmark.js's run() result into
// section#verify in index.html. English-only content, like the findings it reports on; in a Spanish
// page the section carries lang="en". Pure apart from the `doc` it is given: no network, no clock,
// no globals, so tests run it on jsdom and js/app.js runs it in the page. Every string goes in with
// textContent / createElement only (OSM names in the detail rows are untrusted).
const V = require('./render.js');

const INTRO = 'Re-runs the same checks the offline test suite runs: golden vectors for the geometry, sidewalk and crossing math; every saved route re-scored and compared with the pinned base release; and the 1,000-draw seeded weight-sensitivity run. Nothing here is typed in, stored or sent anywhere.';

function el(doc, tag, attrs, text) {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}
function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }

// English-only sections: lang="en" in a non-English page, no attribute in the English one (same rule as
// the findings list). Covers the verification panel, the map keyboard-shortcut toggle button and the
// countermeasure workbench (all English-only labels and results).
function markEnglish(doc, lang) {
  for (const id of ['verify', 'map-keys', 'cross', 'judge-demo-panel', 'judge-proof']) {
    const e = doc.getElementById(id);
    if (!e) continue;
    if (lang === 'en') e.removeAttribute('lang'); else e.setAttribute('lang', 'en');
  }
}

function renderVerifyIntro(doc) {
  const p = doc.getElementById('verify-intro');
  if (p) p.textContent = INTRO;
}

// One <li> per benchmark group, plus the detail rows (one per check, pass or fail).
function renderVerify(doc, res) {
  const score = doc.getElementById('verify-score');
  score.textContent = `${res.passed} of ${res.total} checks passed`;
  score.setAttribute('data-state', res.failed === 0 ? 'pass' : 'fail');
  doc.getElementById('verify-baseline').textContent = `Compared with: ${res.baseline}`;
  const ul = doc.getElementById('verify-groups');
  clear(ul);
  for (const g of res.groups) {
    ul.appendChild(el(doc, 'li', { 'data-state': g.failed.length ? 'fail' : 'pass' },
      `${g.name}: ${g.passed}/${g.total}${g.failed.length ? ` (failed: ${g.failed.join(', ')})` : ''}`));
  }
  const u = res.sensitivity.uncertainty;
  doc.getElementById('verify-uncertainty').textContent =
    `Uncertainty: a 95 percent binomial band on a proportion from ${u.draws} draws is +/-${(u.band * 100).toFixed(1)} points. ` +
    `Worst seeded top-10 finding share ${Math.round(u.minShare * 100)} percent; route order unchanged in ` +
    `${u.orderSame.walk} (walk) and ${u.orderSame.bike} (bike) of ${u.draws} draws.`;
  const fail = doc.getElementById('verify-failure');
  fail.textContent = res.failed === 0 ? 'No failures.' : `Failures: ${res.failures.join('; ')}`;
  doc.getElementById('verify-summary').hidden = false;
  const rows = doc.getElementById('verify-detail-rows');
  clear(rows);
  const table = el(doc, 'table', { class: 'verify-table' });
  const head = el(doc, 'thead');
  const hr = el(doc, 'tr');
  for (const h of ['check', 'group', 'actual', 'expected', 'result']) hr.appendChild(el(doc, 'th', { scope: 'col' }, h));
  head.appendChild(hr); table.appendChild(head);
  const body = el(doc, 'tbody');
  for (const v of res.vectors) {
    const tr = el(doc, 'tr', { 'data-state': v.pass ? 'pass' : 'fail' });
    tr.appendChild(el(doc, 'td', { class: 'id' }, v.id));
    tr.appendChild(el(doc, 'td', {}, v.group));
    tr.appendChild(el(doc, 'td', { class: 'num' }, String(v.actual)));
    tr.appendChild(el(doc, 'td', { class: 'num' }, String(v.expected) + (v.tolerance ? ` +/-${v.tolerance}` : '')));
    tr.appendChild(el(doc, 'td', {}, v.pass ? 'pass' : 'FAIL'));
    body.appendChild(tr);
  }
  for (const c of res.sensitivity.checks) {
    const tr = el(doc, 'tr', { 'data-state': c.pass ? 'pass' : 'fail' });
    tr.appendChild(el(doc, 'td', { class: 'id' }, c.id));
    tr.appendChild(el(doc, 'td', {}, 'Seeded weight sensitivity'));
    tr.appendChild(el(doc, 'td', { class: 'num' }, String(c.actual)));
    tr.appendChild(el(doc, 'td', { class: 'num' }, String(c.baseline)));
    tr.appendChild(el(doc, 'td', {}, c.pass ? 'pass' : 'FAIL'));
    body.appendChild(tr);
  }
  table.appendChild(body);
  rows.appendChild(table);
  doc.getElementById('verify-report').textContent = require('./benchmark.js').reportText(res);
  doc.getElementById('verify-status').textContent = res.failed === 0
    ? `Done: ${res.passed} of ${res.total} checks passed.`
    : `Done: ${res.failed} of ${res.total} checks failed.`;
}

// The findings rows the CSV export carries: one per finding of every saved route, in report order.
// reps = [{ stem, rep }] with rep = buildReport(...); ways = Map(way id -> way element).
function csvRows(reps, ways) {
  const out = [];
  for (const { stem, rep } of reps || []) {
    for (const f of rep.list) {
      out.push({
        route: stem, fid: f.fid, osm_id: f.osm_id, kind: f.kind,
        side: f.kind === 'stretch' ? f.side : '', times: f.kind === 'crossing' ? f.times : '',
        length_m: f.kind === 'stretch' ? f.length_m : '', points: f.points,
        street: V.streetOf(f, ways), flags: f.flags || [], text: f.text,
      });
    }
  }
  return out;
}

module.exports = { INTRO, markEnglish, renderVerifyIntro, renderVerify, csvRows };
