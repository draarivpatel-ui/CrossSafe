'use strict';
/* Countermeasure workbench renderer (revamp, Nov 22, 2026): fills section#cross in index.html and
 * paints the js/aashto.js analysis: the comparison table, the summary chips, the sight-distance
 * deficit note and the two-panel SVG chart (SSD vs speed on top, Tefft severity below). English-only
 * content, like section#verify; in a Spanish page the section carries lang="en" (verify.js
 * markEnglish). Pure apart from the `doc` it is given: no network, no clock, no globals, so tests
 * run it on jsdom and js/app.js runs it in the page. Every string goes in with textContent /
 * createElement / createElementNS only (no innerHTML anywhere).
 */
const A = require('./aashto.js');

const SVGNS = 'http://www.w3.org/2000/svg';
const IDS = {
  mph: 'cx-mph', width: 'cx-width', grade: 'cx-grade', surf: 'cx-surf',
  react: 'cx-react', walk: 'cx-walk', sight: 'cx-sight', budget: 'cx-budget',
};

const INTRO = 'AASHTO stopping sight distance, MUTCD crossing clearance, and FHWA CMF countermeasure planning for one crossing. Every figure is a published planning model, never a claim about a specific intersection; costs are order-of-magnitude planning figures. Works fully offline.';

function el(doc, tag, attrs, text) {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}
function sel(doc, tag, attrs) {
  const e = doc.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  return e;
}
function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }
const clone = (o) => JSON.parse(JSON.stringify(o));
const defaultState = () => clone(A.DEFAULT_STATE);
const clamp = (v, [lo, hi], fb) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fb);
const r1 = (x) => (x == null ? 'n/a' : Math.round(x * 10) / 10);
const money = (n) => '$' + Number(n).toLocaleString('en-US');

// ---------- controls ----------

// Fills the enum selects and builds one checkbox per catalog measure (single source of truth:
// js/aashto.js COUNTERMEASURES), then writes the state into every control. Idempotent.
function renderControls(doc, state) {
  const s = A.normScenario(state || {});
  const surf = doc.getElementById(IDS.surf);
  if (!surf.options.length) {
    for (const k of Object.keys(A.SURFACES)) surf.appendChild(el(doc, 'option', { value: k }, A.SURFACES[k].name));
  }
  const walk = doc.getElementById(IDS.walk);
  if (!walk.options.length) {
    for (const k of Object.keys(A.WALK_MODES)) walk.appendChild(el(doc, 'option', { value: k }, A.WALK_MODES[k].name));
  }
  const box = doc.getElementById('cx-measures');
  if (!box.querySelector('input[type="checkbox"]')) {
    for (const m of A.COUNTERMEASURES) {
      const label = el(doc, 'label', { class: 'cx-measure', for: `cxm-${m.id}` });
      const cb = el(doc, 'input', { type: 'checkbox', id: `cxm-${m.id}`, 'data-id': m.id });
      label.appendChild(cb);
      const body = el(doc, 'span', { class: 'cx-measure-body' });
      body.appendChild(el(doc, 'span', { class: 'cx-measure-name' }, m.name));
      body.appendChild(el(doc, 'span', { class: 'cx-measure-meta' }, `CMF ${m.cmf} · ${money(m.cost_usd)} planning cost`));
      body.appendChild(el(doc, 'span', { class: 'cx-measure-note' }, `${m.note} ${m.cmf_basis}.`));
      label.appendChild(body);
      box.appendChild(label);
    }
  }
  writeControls(doc, s);
}

// DOM -> state. Number inputs are clamped into their limits (an empty or out-of-range typed value
// can never produce a malformed scenario); the selection is read back in catalog order.
function readControls(doc) {
  const num = (id, key) => {
    const raw = doc.getElementById(id).value;
    const v = raw == null || String(raw).trim() === '' ? NaN : Number(raw);
    return clamp(v, A.LIMITS[key], A.DEFAULT_STATE[key]);
  };
  const selected = A.normalizeSelection(
    [...doc.querySelectorAll('#cx-measures input[type="checkbox"]:checked')].map((c) => c.getAttribute('data-id')));
  return A.normScenario({
    speed_mph: num(IDS.mph, 'speed_mph'),
    width_ft: num(IDS.width, 'width_ft'),
    grade_pct: num(IDS.grade, 'grade_pct'),
    surface: doc.getElementById(IDS.surf).value,
    reaction_s: num(IDS.react, 'reaction_s'),
    walk_mode: doc.getElementById(IDS.walk).value,
    sight_ft: num(IDS.sight, 'sight_ft'),
    budget_usd: num(IDS.budget, 'budget_usd'),
    selected,
  });
}

// state -> DOM (hash restore and the optimizer result).
function writeControls(doc, state) {
  const s = A.normScenario(state);
  const put = (id, v) => { doc.getElementById(id).value = String(v); };
  put(IDS.mph, s.speed_mph); put(IDS.width, s.width_ft); put(IDS.grade, s.grade_pct);
  put(IDS.surf, s.surface); put(IDS.react, s.reaction_s); put(IDS.walk, s.walk_mode);
  put(IDS.sight, s.sight_ft); put(IDS.budget, s.budget_usd);
  for (const c of doc.querySelectorAll('#cx-measures input[type="checkbox"]')) {
    c.checked = s.selected.includes(c.getAttribute('data-id'));
  }
}

// ---------- results ----------

const ftm = (ft) => `${r1(ft)} ft (${r1(A.ftToM(ft))} m)`;
const pct1 = (x) => (x == null ? 'n/a' : (Math.round(x * 1000) / 10) + '%');
const signed = (x, unit) => (x == null ? 'n/a' : `${x > 0 ? '+' : ''}${r1(x)} ${unit}`);
const margin = (deficit) => (deficit == null ? 'cannot stop on grade'
  : deficit <= 0 ? `+${r1(-deficit)} ft surplus` : `${r1(deficit)} ft deficit`);

// One results repaint: comparison table, package lines, chips and the deficit note.
function update(doc, state) {
  const s = A.normScenario(state);
  const a = A.analyze(s, s.selected);
  const box = doc.getElementById('cx-results');
  clear(box);
  const table = el(doc, 'table', { class: 'cx-table' });
  const thead = el(doc, 'thead');
  const hr = el(doc, 'tr');
  for (const h of ['measure', 'baseline', 'package']) hr.appendChild(el(doc, 'th', { scope: 'col' }, h));
  thead.appendChild(hr); table.appendChild(thead);
  const tb = el(doc, 'tbody');
  const row = (label, b, p, warn) => {
    const tr = el(doc, 'tr', warn ? { 'data-state': 'warn' } : {});
    tr.appendChild(el(doc, 'th', { scope: 'row' }, label));
    tr.appendChild(el(doc, 'td', { class: 'num' }, b));
    tr.appendChild(el(doc, 'td', { class: 'num' }, p));
    tb.appendChild(tr);
  };
  const deficit = a.baseline.deficit_ft;
  row('Approach speed', `${r1(a.baseline.speed_mph)} mph`, `${r1(a.package.speed_mph)} mph`);
  row('AASHTO stopping sight distance', a.baseline.ssd ? ftm(a.baseline.ssd.total_ft) : 'cannot stop on grade', a.package.ssd ? ftm(a.package.ssd.total_ft) : 'cannot stop on grade');
  row('Sight-distance margin', margin(a.baseline.deficit_ft), margin(a.package.deficit_ft), deficit != null && deficit > 0);
  row('Crossing clearance time', a.baseline.clearance_s == null ? 'n/a' : `${r1(a.baseline.clearance_s)} s`, a.package.clearance_s == null ? 'n/a' : `${r1(a.package.clearance_s)} s`);
  row('Conflict exposure', a.baseline.exposure_s == null ? 'n/a' : `${r1(a.baseline.exposure_s)} s`, a.package.exposure_s == null ? 'n/a' : `${r1(a.package.exposure_s)} s`);
  row('Fatality-risk planning value', pct1(a.baseline.fatality), pct1(a.package.fatality));
  row('Severe-injury planning value', pct1(a.baseline.severe), pct1(a.package.severe));
  table.appendChild(tb);
  box.appendChild(table);

  const chips = el(doc, 'p', { class: 'cx-chips' });
  const chip = (t, state2) => chips.appendChild(el(doc, 'span', { class: 'cx-chip', 'data-state': state2 || 'info' }, t));
  chip(`combined CMF ${a.cmf_combined}`, a.selected.length ? 'good' : 'info');
  chip(`${a.crash_reduction_pct}% est. crash reduction`, a.crash_reduction_pct > 0 ? 'good' : 'info');
  chip(`${a.exposure_reduction_s == null ? 'n/a' : signed(a.exposure_reduction_s, 's')} exposure`, (a.exposure_reduction_s || 0) > 0 ? 'good' : 'info');
  chip(`${a.ssd_margin_gain_ft == null ? 'n/a' : signed(a.ssd_margin_gain_ft, 'ft')} stopping margin`, (a.ssd_margin_gain_ft || 0) > 0 ? 'good' : 'info');
  chip(`${a.risk_index_reduction_pct == null ? 'n/a' : a.risk_index_reduction_pct + '%'} severe-risk index`, (a.risk_index_reduction_pct || 0) > 0 ? 'good' : 'info');
  chip(`${money(a.cost_usd)} · ${a.per10k == null ? 'n/a' : r1(a.per10k) + ' pts/$10k'}`, 'info');
  box.appendChild(chips);

  const note = el(doc, 'p', { class: 'cx-deficit', 'data-state': deficit != null && deficit > 0 ? 'warn' : 'ok' });
  if (a.baseline.ssd == null) {
    note.textContent = `On a ${r1(s.grade_pct)}% downgrade at ${r1(s.speed_mph)} mph, grade exceeds tire friction: the AASHTO model says the vehicle cannot stop. No distance is estimated.`;
  } else if (deficit > 0) {
    note.textContent = `At ${r1(s.speed_mph)} mph the required stopping distance (${r1(a.baseline.ssd.total_ft)} ft) exceeds the available sight distance (${r1(s.sight_ft)} ft) by ${r1(deficit)} ft: a driver at the speed limit first sees the crossing too late to stop.`;
  } else {
    note.textContent = `At ${r1(s.speed_mph)} mph the required stopping distance (${r1(a.baseline.ssd.total_ft)} ft) is within the available sight distance (${r1(s.sight_ft)} ft).`;
  }
  box.appendChild(note);

  const pkg = el(doc, 'p', { class: 'cx-package fine' });
  pkg.textContent = a.applied.length
    ? `Package: ${a.applied.map((m) => `${m.name} (CMF ${m.cmf}, ${money(m.cost_usd)})`).join(' + ')}.`
    : 'Package: none selected. Tick countermeasures or press Best package under budget.';
  box.appendChild(pkg);

  renderChart(doc, s, a);
  return a;
}

// ---------- SVG chart ----------

// Two stacked panels in one viewBox="0 0 720 470" SVG: top, required SSD vs speed with the
// available-sight line and the shaded deficit zone; bottom, Tefft severity planning curves with
// the baseline and package speed markers.
function renderChart(doc, state, a) {
  const wrap = doc.getElementById('cx-chart');
  clear(wrap);
  const s = A.normScenario(state);
  const f = A.SURFACES[s.surface].f, G = s.grade_pct / 100;
  const need = (v) => { const d = A.ssdUs(v, { reaction_s: s.reaction_s, f, grade: G }); return d == null ? null : d.total_ft; };
  const dv = a.applied.reduce((x, m) => x + (m.effects.speed_mph_delta || 0), 0);
  const V0 = 15, V1 = 45;
  const W = 720, X0 = 64, XW = 640;
  const X = (v) => X0 + ((v - V0) / (V1 - V0)) * XW;
  const ymax = Math.ceil(Math.max(s.sight_ft * 1.15, (need(V1) || 0) * 1.08) / 50) * 50;
  const P1 = { top: 30, h: 185 }, P2 = { top: 268, h: 185 };
  const Y1 = (ft) => P1.top + P1.h - (ft / ymax) * P1.h;
  const Y2 = (p) => P2.top + P2.h - p * P2.h;

  const svg = sel(doc, 'svg', { viewBox: `0 0 ${W} 470`, role: 'img', 'aria-labelledby': 'cx-chart-title cx-chart-desc', class: 'cx-svg' });
  const title = sel(doc, 'title', { id: 'cx-chart-title' });
  title.textContent = 'Speed versus stopping sight distance and pedestrian severity';
  svg.appendChild(title);
  const desc = sel(doc, 'desc', { id: 'cx-chart-desc' });
  desc.textContent = 'Top panel: required AASHTO stopping distance for 15 to 45 mph against the available sight distance, with the deficit zone shaded. Bottom panel: Tefft fatality and severe-injury planning curves, with baseline and package speed markers.';
  svg.appendChild(desc);

  const line = (x1, y1, x2, y2, cls, dash) => svg.appendChild(sel(doc, 'line',
    Object.assign({ x1, y1, x2, y2, class: cls }, dash ? { 'stroke-dasharray': dash } : {})));
  const txt = (x, y, t, cls, anchor) => {
    const e = sel(doc, 'text', Object.assign({ x, y, class: cls || 'cx-ax' }, anchor ? { 'text-anchor': anchor } : {}));
    e.textContent = t;
    svg.appendChild(e);
    return e;
  };
  const path = (d, cls, extra) => svg.appendChild(sel(doc, 'path', Object.assign({ d, class: cls }, extra || {})));

  // ---- panel 1: SSD vs speed ----
  const yticks = [];
  const ystep = ymax <= 300 ? 50 : ymax <= 700 ? 100 : 200;
  for (let y = 0; y <= ymax; y += ystep) yticks.push(y);
  for (const y of yticks) {
    line(X0, Y1(y), X0 + XW, Y1(y), 'cx-grid');
    txt(X0 - 8, Y1(y) + 4, String(y), 'cx-ax', 'end');
  }
  for (let v = V0; v <= V1; v += 5) {
    line(X(v), P1.top, X(v), P1.top + P1.h, 'cx-grid');
    txt(X(v), P1.top + P1.h + 16, String(v), 'cx-ax', 'middle');
  }
  txt(X0 + XW / 2, P1.top + P1.h + 34, 'Approach speed (mph)', 'cx-ax', 'middle');
  txt(12, P1.top + P1.h / 2, 'SSD (ft)', 'cx-ax cx-rot', 'middle');
  // deficit zone: area between the required-SSD curve and the sight line where SSD > sight
  const zone = [];
  for (let v = V0; v <= V1; v += 0.25) { const d = need(v); if (d != null && d > s.sight_ft) zone.push([X(v), Y1(Math.min(d, ymax))]); }
  if (zone.length >= 2) {
    const dstr = `M${zone[0][0]},${Y1(s.sight_ft)} ` + zone.map((p) => `L${p[0]},${p[1]}`).join(' ') + ` L${zone[zone.length - 1][0]},${Y1(s.sight_ft)} Z`;
    path(dstr, 'cx-deficit-zone');
    txt((zone[0][0] + zone[zone.length - 1][0]) / 2, Y1((s.sight_ft + ymax) / 2), 'sight-distance deficit', 'cx-warn-txt', 'middle');
  }
  // available sight distance line
  line(X0, Y1(s.sight_ft), X0 + XW, Y1(s.sight_ft), 'cx-sight', '6 4');
  txt(X0 + XW - 4, Y1(s.sight_ft) - 5, `available sight ${r1(s.sight_ft)} ft`, 'cx-sight-txt', 'end');
  // baseline SSD curve
  const basePts = [];
  for (let v = V0; v <= V1; v += 0.5) { const d = need(v); if (d != null && d <= ymax) basePts.push([X(v), Y1(d)]); }
  if (basePts.length >= 2) path(`M${basePts[0][0]},${basePts[0][1]} ` + basePts.slice(1).map((p) => `L${p[0]},${p[1]}`).join(' '), 'cx-curve');
  // package SSD curve: the same speed axis with the package's shifted approach speed
  if (dv !== 0) {
    const pkgPts = [];
    for (let v = V0; v <= V1; v += 0.5) { const d = need(v + dv); if (d != null && d <= ymax) pkgPts.push([X(v), Y1(d)]); }
    if (pkgPts.length >= 2) path(`M${pkgPts[0][0]},${pkgPts[0][1]} ` + pkgPts.slice(1).map((p) => `L${p[0]},${p[1]}`).join(' '), 'cx-curve-pkg');
  }
  // markers at the chosen speed
  line(X(s.speed_mph), P1.top, X(s.speed_mph), P1.top + P1.h, 'cx-marker', '3 3');
  if (a.baseline.ssd) {
    svg.appendChild(sel(doc, 'circle', { cx: X(s.speed_mph), cy: Y1(Math.min(a.baseline.ssd.total_ft, ymax)), r: 4, class: 'cx-dot' }));
    txt(X(s.speed_mph) + 6, Y1(Math.min(a.baseline.ssd.total_ft, ymax)) - 6, `${r1(a.baseline.ssd.total_ft)} ft @ ${r1(s.speed_mph)} mph`, 'cx-ax cx-strong');
  }
  if (a.package.ssd && dv !== 0) {
    svg.appendChild(sel(doc, 'circle', { cx: X(s.speed_mph), cy: Y1(Math.min(a.package.ssd.total_ft, ymax)), r: 4, class: 'cx-dot-pkg' }));
    txt(X(s.speed_mph) + 6, Y1(Math.min(a.package.ssd.total_ft, ymax)) + 14, `package ${r1(a.package.ssd.total_ft)} ft`, 'cx-ax cx-pkg-txt');
  }
  // legend
  line(X0, 14, X0 + 22, 14, 'cx-curve'); txt(X0 + 26, 17, 'required SSD', 'cx-ax');
  line(X0 + 130, 14, X0 + 152, 14, 'cx-sight', '6 4'); txt(X0 + 156, 17, 'available sight', 'cx-ax');
  if (dv !== 0) { line(X0 + 258, 14, X0 + 280, 14, 'cx-curve-pkg'); txt(X0 + 284, 17, 'with package', 'cx-ax'); }

  // ---- panel 2: Tefft severity ----
  for (let p = 0; p <= 100; p += 25) {
    line(X0, Y2(p / 100), X0 + XW, Y2(p / 100), 'cx-grid');
    txt(X0 - 8, Y2(p / 100) + 4, `${p}%`, 'cx-ax', 'end');
  }
  for (let v = V0; v <= V1; v += 5) {
    line(X(v), P2.top, X(v), P2.top + P2.h, 'cx-grid');
    txt(X(v), P2.top + P2.h + 16, String(v), 'cx-ax', 'middle');
  }
  txt(X0 + XW / 2, P2.top + P2.h + 34, 'Approach speed (mph)', 'cx-ax', 'middle');
  txt(12, P2.top + P2.h / 2, 'risk', 'cx-ax cx-rot', 'middle');
  const curve = (fn, cls) => {
    const pts = [];
    for (let v = V0; v <= V1; v += 0.5) pts.push([X(v), Y2(fn(v))]);
    path(`M${pts[0][0]},${pts[0][1]} ` + pts.slice(1).map((p) => `L${p[0]},${p[1]}`).join(' '), cls);
  };
  curve(A.severeRisk, 'cx-curve-sev');
  curve(A.fatalityRisk, 'cx-curve');
  if (a.cmf_combined < 1) curve((v) => A.fatalityRisk(v + dv) * a.cmf_combined, 'cx-curve-pkg');
  line(X(s.speed_mph), P2.top, X(s.speed_mph), P2.top + P2.h, 'cx-marker', '3 3');
  svg.appendChild(sel(doc, 'circle', { cx: X(s.speed_mph), cy: Y2(A.fatalityRisk(s.speed_mph)), r: 4, class: 'cx-dot' }));
  txt(X(s.speed_mph) + 6, Y2(A.fatalityRisk(s.speed_mph)) - 6, `${pct1(A.fatalityRisk(s.speed_mph))} fatality`, 'cx-ax cx-strong');
  if (dv !== 0 || a.cmf_combined < 1) {
    const pv = s.speed_mph + dv, pr = A.fatalityRisk(pv) * a.cmf_combined;
    svg.appendChild(sel(doc, 'circle', { cx: X(Math.min(Math.max(pv, V0), V1)), cy: Y2(pr), r: 4, class: 'cx-dot-pkg' }));
    txt(X(Math.min(Math.max(pv, V0), V1)) + 6, Y2(pr) + 14, `package ${pct1(pr)}`, 'cx-ax cx-pkg-txt');
  }
  const L2 = P2.top - 16;
  line(X0, L2, X0 + 22, L2, 'cx-curve'); txt(X0 + 26, L2 + 3, 'fatality', 'cx-ax');
  line(X0 + 90, L2, X0 + 112, L2, 'cx-curve-sev'); txt(X0 + 116, L2 + 3, 'severe injury', 'cx-ax');
  if (a.cmf_combined < 1) { line(X0 + 210, L2, X0 + 232, L2, 'cx-curve-pkg'); txt(X0 + 236, L2 + 3, 'fatality with package (risk x CMF)', 'cx-ax'); }

  wrap.appendChild(svg);
}

// ---------- self-test panel + status ----------

function setStatus(doc, msg) {
  const e = doc.getElementById('cx-status');
  if (e) e.textContent = msg;
}

function renderSelfTests(doc, res) {
  const box = doc.getElementById('cx-selftest-box');
  box.hidden = false;
  doc.getElementById('cx-selftest-summary').textContent =
    res.failed === 0 ? `${res.passed} of ${res.total} checks passed.` : `${res.failed} of ${res.total} checks FAILED.`;
  doc.getElementById('cx-selftest-summary').setAttribute('data-state', res.failed === 0 ? 'pass' : 'fail');
  const ol = doc.getElementById('cx-selftest-list');
  clear(ol);
  for (const c of res.checks) {
    const li = el(doc, 'li', { 'data-state': c.pass ? 'pass' : 'fail' });
    li.appendChild(el(doc, 'span', { class: 'cx-check-id' }, c.id));
    li.appendChild(doc.createTextNode(` - ${c.name} (${c.group}): ${c.actual}`));
    if (!c.pass) li.appendChild(el(doc, 'span', { class: 'cx-check-want' }, ` want ${c.expected}`));
    ol.appendChild(li);
  }
}

function renderIntro(doc) {
  const p = doc.getElementById('cross-intro');
  if (p) p.textContent = INTRO;
}

module.exports = { IDS, INTRO, defaultState, renderControls, readControls, writeControls, update, renderChart, setStatus, renderSelfTests, renderIntro };
