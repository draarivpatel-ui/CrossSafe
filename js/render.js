'use strict';
// Bare UI renderer (kickoff-runbook Fri 7:00 PM row, pulled into Fri Oct 16, 2026 wave 183): fills the shell in
// index.html. DOM names are the [DESIGN] contract in browser-checks-b1-b3-plan.md §1 (B1-B3 read exactly these).
// Pure apart from the `doc` it is given: no network, no clock, no globals, so Node can require it and run it on jsdom
// (tests/ui.test.js) as well as in the page (js/app.js).
// Rules kept here:
//  - Every string goes in with textContent / createElement only, never innerHTML (OSM names are untrusted).
//  - Labels, placeholder and route option texts come from i18n/<lang>.json through js/i18n.js (i18n-test-spec §9).
//    Option text stays plain (no child elements); the route heading wraps the place name in <span lang="en"> in a
//    non-English page (a11y-test-spec A11, W3C best practice, not a WCAG requirement).
//  - The route summary, findings and data-date line exist in English only so far: in a Spanish page those elements
//    carry lang="en" so a screen reader reads them with English rules. No Spanish wording is invented here.
//  - Wording rule (crosssafe-spec §a): what the mapped data shows or doesn't say; never "safe", "unsafe", "violates".
//  - Each finding row carries data-osm-id (= osm_id, "<type>/<id>") and data-finding-id (= fid, "<kind>:<osm_id>",
//    unique per route: [CS-L1-FID]); a road both walked along and crossed has one row per kind.
//  - A stretch's left/right side is relative to the OSM way's drawing direction (js/route.js), which means nothing to a
//    reader, so the row shows only its length and "both sides" when the route runs along both.
const I = require('./i18n.js');

const SCHOOL = { id: '410555001234', name: 'Franklin High School' };

function el(doc, tag, attrs, text) {
  const e = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, v);
  if (text != null) e.textContent = text;
  return e;
}

function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); }

// "Map data as of YYYY-MM-DD" from an ISO-Z osm_base (UTC calendar date; the file stores ISO-Z, check-data rule C).
function dataDate(osmBase) {
  const m = /^(\d{4}-\d{2}-\d{2})T/.exec(String(osmBase || ''));
  if (!m) throw new Error(`osm_base '${osmBase}' is not ISO-Z`);
  return m[1];
}
const dataLine = (osmBase) => `Map data as of ${dataDate(osmBase)}`;

// Visible street text for one finding row. ways = Map(way id -> way element) from the snapshot.
function streetOf(f, ways) {
  const m = /^(way|node)\/(\d+)$/.exec(f.osm_id);
  if (f.kind === 'crossing') {
    // The structured `street` field (js/score.js) wins: re-parsing f.text at the first ': ' truncates
    // an OSM name that itself contains ': '. The text parse stays as a fallback for findings built
    // without the field.
    if (typeof f.street === 'string' && f.street) return f.street;
    const i = String(f.text).indexOf(': ');
    if (i > 0) return f.text.slice(0, i);
  }
  if (m && m[1] === 'way') {
    const w = ways.get(Number(m[2]));
    const wt = (w && w.tags) || {};
    if (wt.name) return wt.name;
    return `unnamed ${String(wt.highway || 'road').replace(/_link$/, '')} road`;
  }
  return f.osm_id;
}

// Reason line: the finding text without the street prefix (shown as the street) and without the trailing
// "Flags: …" sentence (shown as chips). The data itself is unchanged.
function reasonOf(f, street) {
  let s = String(f.text);
  if (f.kind === 'crossing' && s.startsWith(street + ': ')) s = s.slice(street.length + 2);
  s = s.replace(/\s*Flags: [^]*$/, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// "Along this road · 120 m · both sides" / "Crossing · crossed 2 times": the row's kind line without its points (shared
// with the letter view, js/letter.js, so the letter carries the same words as the list).
function whereOf(f) {
  return f.kind === 'stretch'
    ? `Along this road · ${Math.round(f.length_m)} m${f.side === 'both' ? ' · both sides' : ''}`
    : `Crossing${f.times > 1 ? ` · crossed ${f.times} times` : ''}`;
}

function plural(n, one, many) { return `${n} ${n === 1 ? one : many}`; }

// The live-region summary (p#summary). English only (see header). Numbers are the report's own, unrounded further.
function summaryText(rep, modeSummary) {
  const parts = [
    plural(rep.findings, 'finding', 'findings'),
    `${rep.k} of ${rep.N} crossings: the map doesn't say what kind of crossing it is`,
    plural(rep.entrances, 'driveway/service entrance', 'driveway/service entrances') + ' crossed (not counted as crossings)',
    `${(rep.route_m / 1000).toFixed(2)} km`,
    `${rep.rri_per_km.toFixed(2)} risk points per km`,
  ];
  if (rep.score != null) parts.push(`score ${rep.score} (0-100, 50 = median reference route)`);
  else if (modeSummary && modeSummary.line) parts.push(modeSummary.line);
  parts.push(`confidence ${rep.confidence}`);
  parts.push(dataLine(rep.osm_base));
  return parts.join(' · ') + '.';
}

// Static labels + the school and route pickers, in one language. routes = [{ stem, meta }] in display order.
function renderControls(doc, dict, lang, routes) {
  doc.documentElement.setAttribute('lang', lang);
  // the intro sentence is English only so far (no ES string exists for it): tag it so it is read with English rules
  const intro = doc.querySelector('.intro');
  if (intro) { if (lang === 'en') intro.removeAttribute('lang'); else intro.setAttribute('lang', 'en'); }
  doc.querySelector('label[for="school"]').textContent = dict.SCHOOL_LABEL;
  doc.querySelector('label[for="route"]').textContent = dict.ROUTE_LABEL;
  const school = doc.getElementById('school');
  clear(school);
  const so = el(doc, 'option', { value: SCHOOL.id }, SCHOOL.name);
  so.selected = true;
  school.appendChild(so);
  const sel = doc.getElementById('route');
  const keep = sel.value;
  clear(sel);
  const texts = I.routeOptions(dict, routes);
  sel.appendChild(el(doc, 'option', { value: '' }, texts[0]));
  routes.forEach((r, i) => sel.appendChild(el(doc, 'option', { value: r.stem }, texts[i + 1])));
  if (keep && routes.some((r) => r.stem === keep)) sel.value = keep;
}

// Puts a { text, lang } from I.t() into an element; lang="…" only when the text's language differs from the page's.
function setText(e, r, pageLang) {
  e.textContent = r.text;
  if (r.lang === pageLang) e.removeAttribute('lang'); else e.setAttribute('lang', r.lang);
}

// The visible EN/ES toggle button#lang and the Spanish-draft note p#lang-note (a11y-test-spec A9 / A2m / W4; added
// Fri Oct 16, 2026, wave 184). dicts = { en, es }. The button names the language it switches TO; its text is English
// in both pages ("ES · Spanish draft" / "EN · English"; no new Spanish text), so in the Spanish page it carries
// lang="en". The note shows only in the Spanish page and says plainly that the Spanish is an unreviewed draft.
function renderLang(doc, dicts, lang) {
  doc.documentElement.setAttribute('lang', lang);
  const other = lang === 'es' ? 'en' : 'es';
  const btn = doc.getElementById('lang');
  setText(btn, I.t(dicts, lang, other === 'es' ? 'LANG_TOGGLE_TO_ES' : 'LANG_TOGGLE_TO_EN'), lang);
  btn.setAttribute('data-switch-to', other);
  const note = doc.getElementById('lang-note');
  if (lang === 'es') { setText(note, I.t(dicts, lang, 'LANG_DRAFT_NOTE'), lang); note.hidden = false; }
  else { note.textContent = ''; note.removeAttribute('lang'); note.hidden = true; }
}

// Crash data status line (browser-checks-b1-b3-plan §1 Data status row, i18n-test-spec §11, offline-error E9; added
// Fri Oct 16, 2026, wave 184). raw = data/sources.json "raw". Returns the <li> text as { text, lang } when
// raw["crash-data"].status is "not_included", null when "included"; any other value (or no entry) is an error,
// never a guess. The text is CRASH_NOT_INCLUDED + ". " + CRASH_NOT_INCLUDED_NOTE: it says "not included" (a build-time
// export that was not run), never the "Couldn't reach" wording (nothing was unreachable at page load). Both keys are
// English-only (no Spanish draft is shipped), so a Spanish page shows them in English with lang="en".
function crashLine(dicts, lang, raw) {
  const e = raw && raw['crash-data'];
  const st = e && e.status;
  if (st === 'included') return null;
  if (st !== 'not_included') throw new Error(`data/sources.json raw["crash-data"].status is ${JSON.stringify(st)}, want "included" or "not_included"`);
  const a = I.t(dicts, lang, 'CRASH_NOT_INCLUDED'), b = I.t(dicts, lang, 'CRASH_NOT_INCLUDED_NOTE');
  if (a.lang !== b.lang) throw new Error('CRASH_NOT_INCLUDED and CRASH_NOT_INCLUDED_NOTE must be in one language');
  return { text: `${a.text}. ${b.text}`, lang: a.lang };
}

// div#source-status[role=status] > ul > li[data-source="snapshot"], then (wave 184) li[data-source="crash-data"]
// when the crash data export is not included, then (wave 184, browser-checks §3b) one li[data-source="<host>"] per
// outside host the page could not reach (opts.unreachable, in order): SOURCE_UNREACHABLE with {host} and {date} = the
// snapshot date. opts = { dicts, raw, unreachable } (raw = data/sources.json "raw"); without opts only the snapshot
// line is written.
function renderStatus(doc, lang, osmBase, opts) {
  const box = doc.getElementById('source-status');
  clear(box);
  const ul = el(doc, 'ul');
  ul.appendChild(el(doc, 'li', Object.assign({ 'data-source': 'snapshot' }, lang === 'en' ? {} : { lang: 'en' }), dataLine(osmBase)));
  const crash = opts ? crashLine(opts.dicts, lang, opts.raw) : null;
  if (crash) {
    const li = el(doc, 'li', { 'data-source': 'crash-data' });
    setText(li, crash, lang);
    ul.appendChild(li);
  }
  for (const host of (opts && opts.unreachable) || []) {
    const r = I.t(opts.dicts, lang, 'SOURCE_UNREACHABLE');
    const li = el(doc, 'li', { 'data-source': host });
    setText(li, { text: I.fill(r.text, { host, date: dataDate(osmBase) }), lang: r.lang }, lang);
    ul.appendChild(li);
  }
  box.appendChild(ul);
}

// div#map's accessible name and p#map-hint (i18n-test-spec §10; a11y-test-spec A1-map (e)), in the page language when
// a draft exists, else English with lang="en" on #map and #map-hint (Leaflet's own control names are English too).
function renderMapLabels(doc, dicts, lang) {
  const map = doc.getElementById('map');
  const hint = doc.getElementById('map-hint');
  if (!map || !hint) return;
  const label = I.t(dicts, lang, 'MAP_LABEL');
  map.setAttribute('aria-label', label.text);
  if (label.lang === lang) map.removeAttribute('lang'); else map.setAttribute('lang', label.lang);
  setText(hint, I.t(dicts, lang, 'MAP_KEYS_HINT'), lang);
}

// W3: one button.show-on-map per finding row (added once the map exists), visible text SHOW_ON_MAP, accessible name
// from js/map.js showOnMapNames() (starts with the visible text; distinct per row). Idempotent: old buttons are removed.
function addShowOnMap(doc, dicts, lang, names) {
  const lis = [...doc.querySelectorAll('#findings > li.finding')];
  for (const b of doc.querySelectorAll('#findings button.show-on-map')) b.remove();
  const rows = lis.map((li) => ({ street: li.querySelector('.street').textContent, osm_id: li.getAttribute('data-osm-id'), kind: li.getAttribute('data-finding-id').split(':')[0] }));
  const n = names(dicts, lang, rows);
  lis.forEach((li, i) => {
    const b = el(doc, 'button', Object.assign({ type: 'button', class: 'show-on-map', 'aria-label': n.names[i] }, n.lang === lang ? {} : { lang: n.lang }), n.text);
    // Tab order (e2e B1-1280-maptab): the primary row action (show-on-map) must come BEFORE the
    // engineer-crossing deep-link button so keyboard users tab through the primary action first.
    // renderRoute appends engineer-crossing during row construction; addShowOnMap runs later from
    // paintMap, so a plain appendChild would land show-on-map after it. Insert before it instead.
    const engineerBtn = li.querySelector('button.engineer-crossing');
    if (engineerBtn) li.insertBefore(b, engineerBtn); else li.appendChild(b);
  });
}

// Visual risk score bar (decision-first clarity): a horizontal 0-100 bar with color zones
// (green 0-33 lower risk, yellow 34-66 typical, red 67-100 higher risk), a marker at the route's
// score, and a reference tick at 50 (median reference route). Hidden when rep.score is null or not
// a finite number (reference gate off; NaN/Infinity would otherwise render left:NaN%).
// role="img" with an aria-label so screen readers get the same information.
// English-only like the summary it sits under; tagged lang="en" in a Spanish page.
function scoreBar(doc, rep, lang) {
  const old = doc.getElementById('score-bar');
  if (old) old.remove();
  if (rep.score == null || !Number.isFinite(rep.score)) return;
  const en = lang === 'en' ? {} : { lang: 'en' };
  const score = Math.max(0, Math.min(100, rep.score));
  const zone = score <= 33 ? 'lower risk' : score <= 66 ? 'typical' : 'higher risk';
  const bar = el(doc, 'div', Object.assign({ id: 'score-bar', role: 'img',
    'aria-label': `Risk score ${score} of 100 on a scale where 50 is the median reference route: ${zone}.` }, en));
  const track = el(doc, 'div', { class: 'score-bar-track' });
  track.appendChild(el(doc, 'div', { class: 'score-bar-zone score-bar-zone-low', style: 'width:33%' }));
  track.appendChild(el(doc, 'div', { class: 'score-bar-zone score-bar-zone-mid', style: 'width:34%' }));
  track.appendChild(el(doc, 'div', { class: 'score-bar-zone score-bar-zone-high', style: 'width:33%' }));
  track.appendChild(el(doc, 'div', { class: 'score-bar-ref', style: 'left:50%' }));
  track.appendChild(el(doc, 'div', { class: 'score-bar-marker', style: `left:${score}%` }));
  bar.appendChild(track);
  const labels = el(doc, 'div', { class: 'score-bar-labels' });
  labels.appendChild(el(doc, 'span', { class: 'score-bar-label score-bar-label-low' }, '0 lower'));
  labels.appendChild(el(doc, 'span', { class: 'score-bar-label score-bar-label-ref' }, '50 median'));
  labels.appendChild(el(doc, 'span', { class: 'score-bar-label score-bar-label-high' }, '100 higher'));
  bar.appendChild(labels);
  const summary = doc.getElementById('summary');
  if (summary && summary.parentNode) summary.parentNode.insertBefore(bar, summary.nextSibling);
}

// Route card + findings into section#results (the polite live region that is already in the served markup).
// route = { stem, meta }; rep = buildReport(...) for it; ways = Map(way id -> way); modeSummary = rri.modes[mode].
function renderRoute(doc, dict, lang, route, rep, ways, modeSummary) {
  const heading = doc.getElementById('route-heading');
  const note = doc.getElementById('route-note');
  const summary = doc.getElementById('summary');
  const list = doc.getElementById('findings');
  clear(heading); clear(list);
  const L = I.routeLabel(dict, route.stem, route.meta);
  const at = L.label.indexOf(L.place);
  if (lang !== 'en' && at >= 0) {
    heading.appendChild(doc.createTextNode(L.label.slice(0, at)));
    heading.appendChild(el(doc, 'span', { lang: 'en' }, L.place));
    heading.appendChild(doc.createTextNode(L.label.slice(at + L.place.length)));
  } else heading.textContent = L.label;
  note.textContent = L.note || '';
  note.hidden = !L.note;
  const en = lang === 'en' ? {} : { lang: 'en' };
  for (const e of [summary, list]) { if (lang === 'en') e.removeAttribute('lang'); else e.setAttribute('lang', 'en'); }
  summary.textContent = summaryText(rep, modeSummary);
  scoreBar(doc, rep, lang);
  // Guard a missing/non-array rep.list and null entries inside it: skip them instead of throwing
  // mid-render and leaving a half-painted route card.
  for (const f of (Array.isArray(rep.list) ? rep.list : [])) {
    if (!f || typeof f !== 'object') continue;
    const street = streetOf(f, ways);
    const li = el(doc, 'li', { class: 'finding', 'data-osm-id': f.osm_id, 'data-finding-id': f.fid });
    li.appendChild(el(doc, 'span', { class: 'street' }, street));
    const where = whereOf(f);
    li.appendChild(el(doc, 'span', { class: 'kind' }, `${where} · ${f.points.toFixed(2)} risk points`));
    li.appendChild(el(doc, 'span', { class: 'reason' }, reasonOf(f, street)));
    if (f.flags && f.flags.length) {
      const chips = el(doc, 'ul', Object.assign({ class: 'chips' }, en));
      for (const fl of f.flags) chips.appendChild(el(doc, 'li', { class: 'chip' }, fl));
      li.appendChild(chips);
    }
    // Finding-to-workbench deep link: crossing findings carry speed_mph and lanes_total from
    // scorePoint(), so the button can pre-fill the countermeasure workbench with this crossing's
    // real scored parameters instead of asking the reader to re-type them by hand.
    if (f.kind === 'crossing' && f.speed_mph != null && f.lanes_total != null) {
      const widthFt = Math.max(8, Math.min(120, Math.round(f.lanes_total * 12)));
      // Clamp speed_mph into the workbench LIMITS [5, 70] (js/aashto.js), exactly like width_ft is
      // clamped to [8, 120]: WB.writeControls calls normScenario, which throws on any out-of-range
      // value, so an unclamped speed would fail the whole page when the button is clicked.
      const speedMph = Math.max(5, Math.min(70, Math.round(f.speed_mph)));
      const btn = el(doc, 'button', Object.assign({ type: 'button', class: 'engineer-crossing',
        'data-speed-mph': String(speedMph), 'data-width-ft': String(widthFt) }, en),
        'Engineer countermeasures');
      li.appendChild(btn);
    }
    list.appendChild(li);
  }
}

// ?demo=<school> (build-plan S7 / Sat 4:00-5:30 PM row, kickoff-runbook §B4; added Fri Oct 16, 2026, wave 185): the one
// school id the page knows, 'franklin' (the id scripts/report.js uses), pre-selects that school and its first demo route,
// so a judge sees findings with no clicks. [DESIGN] "first demo route" = the first route whose meta.demo is true, else
// the first saved route in select#route order (no committed route has meta.demo true: all six start at named public
// places). Any other value (or none) returns null and the page opens as usual, with nothing picked: never a guess.
const DEMO_SCHOOLS = { franklin: SCHOOL.id };
function demoRouteStem(param, routes) {
  if (param == null || !Object.prototype.hasOwnProperty.call(DEMO_SCHOOLS, param)) return null;
  const r = routes.find((x) => x.meta && x.meta.demo === true) || routes[0];
  return r ? r.stem : null;
}

// Judge-demo proof card. The inputs are a buildReport() result computed by the page, never canned text.
function renderJudgePending(doc) {
  doc.getElementById('judge-proof-status').textContent = 'Computing the showcase route with the real CrossSafe engine...';
  const metrics = doc.getElementById('judge-proof-metrics');
  clear(metrics);
  metrics.hidden = true;
  const note = doc.getElementById('judge-proof-note');
  note.textContent = '';
  note.hidden = true;
}

function renderJudgeProof(doc, dicts, route, rep, modeSummary) {
  const label = I.routeLabel((dicts && dicts.en) || dicts, route.stem, route.meta).label;
  const ratio = modeSummary && modeSummary.r50 > 0 ? rep.rri_per_km / modeSummary.r50 : null;
  const scoreText = rep.score != null && ratio != null
    ? `score ${rep.score} of 100, ${ratio.toFixed(2)}x the median reference-route risk density`
    : 'no 0-100 score: the reference-route gate is off';
  doc.getElementById('judge-proof-status').textContent =
    `Real engine result for ${label}: ${scoreText}, ${rep.rri_per_km.toFixed(2)} risk points per km, ${plural(rep.findings, 'finding', 'findings')}.`;
  let verdict = `Highest-scoring saved route in the committed data; confidence ${rep.confidence}.`;
  if (rep.N > 0 && rep.k === rep.N) verdict += ` The map does not say what kind of crossing any of the ${rep.N} crossings is.`;
  else if (rep.N > 0) verdict += ` The map does not say what kind of crossing ${rep.k} of the ${rep.N} crossings is.`;
  const rows = [
    ['Scenario', label],
    ['Findings', `${plural(rep.findings, 'finding', 'findings')}; ${rep.k} of ${rep.N} crossing types unmapped; ${plural(rep.entrances, 'driveway/service entrance', 'driveway/service entrances')} excluded`],
    ['Risk density', `${rep.rri_per_km.toFixed(2)} risk points per km over ${(rep.route_m / 1000).toFixed(2)} km`],
    ['Score', scoreText],
    ['Verdict', verdict],
  ];
  const metrics = doc.getElementById('judge-proof-metrics');
  clear(metrics);
  for (const [k, v] of rows) {
    metrics.appendChild(el(doc, 'dt', {}, k));
    metrics.appendChild(el(doc, 'dd', {}, v));
  }
  metrics.hidden = false;
  const note = doc.getElementById('judge-proof-note');
  note.textContent = 'Computed in this browser by js/report.js buildReport() from the committed OpenStreetMap snapshot and route geometry; no canned numbers.';
  note.hidden = false;
}

// Clears the route card (placeholder chosen again).
function clearRoute(doc) {
  for (const id of ['route-heading', 'summary', 'findings']) clear(doc.getElementById(id));
  const note = doc.getElementById('route-note');
  note.textContent = ''; note.hidden = true;
  const bar = doc.getElementById('score-bar');
  if (bar) bar.remove();
}

module.exports = { SCHOOL, DEMO_SCHOOLS, demoRouteStem, setText, whereOf, renderLang, crashLine, renderMapLabels, addShowOnMap, dataDate, dataLine, streetOf, reasonOf, summaryText, scoreBar, renderControls, renderStatus, renderRoute, renderJudgePending, renderJudgeProof, clearRoute };
