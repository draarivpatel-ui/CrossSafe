'use strict';
/* Signed crosswalk engineering brief (revamp, Nov 22, 2026): one deterministic payload from
 * js/aashto.js analyze(), exported three ways: canonical JSON signed with a SHA-256 integrity
 * field (pure-JS js/sha256.js, FIPS 180-4), a Markdown summary, and a formula-safe CSV table.
 * verify() replays the signature: it re-serializes the payload canonically, re-hashes, and
 * compares; any edit to the file flips the verdict to fail. Pure: no DOM, no network, no clock.
 */
const EX = require('./export.js');
const A = require('./aashto.js');
const { sha256hex } = require('./sha256.js');

const TOOL = 'crosssafe-countermeasure-workbench';
const TOOL_VERSION = 1;

const DISCLOSURES = [
  'Planning-level screening estimates only: FHWA CMF values are combined multiplicatively and are not site-calibrated; no local crash counts are asserted or implied.',
  'AASHTO stopping sight distance d = 1.47*V*t_r + V^2/(30*(f+G)) in US customary units (t_r default 2.5 s, design deceleration 11.2 ft/s^2 on wet pavement); metric equivalent d = 0.278*V*t_r + V^2/(254*(f+G)).',
  'Pedestrian clearance uses MUTCD walking speeds 3.5 ft/s (design) or 3.0 ft/s (slower pedestrians and children).',
  'Speed-severity values are least-squares logistic planning fits to the published Tefft 2013 mean-risk points (fatality: 10/25/50/75/90 percent at 23/32/42/50/58 mph; severe injury at 16/23/31/39/46 mph), not a prediction for any individual crossing.',
  'Costs are order-of-magnitude planning figures for comparison only. Verify every input on site before any engineering decision.',
];
const METHODS = {
  ssd: 'AASHTO Green Book stopping sight distance',
  clearance: 'MUTCD pedestrian crossing clearance (3.5 / 3.0 ft/s)',
  severity: 'logistic planning fit to Tefft 2013 mean-risk points',
  countermeasures: 'FHWA CMF planning estimates, multiplicative combination',
  integrity: 'SHA-256 (FIPS 180-4) over the canonical JSON payload',
};

const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
const r4 = (x) => (x == null ? null : Math.round(x * 10000) / 10000);

// The deterministic payload: one scenario + selection -> the full analysis, rounded for print.
function payload(scenario, selected) {
  const a = A.analyze(Object.assign({}, scenario, { selected }), selected);
  const roundSsd = (d) => (d == null ? null : { reaction_ft: r2(d.reaction_ft), braking_ft: r2(d.braking_ft), total_ft: r2(d.total_ft), total_m: r2(A.ftToM(d.total_ft)), f_eff: r4(d.f_eff) });
  const side = (x) => ({
    speed_mph: r2(x.speed_mph), ssd: roundSsd(x.ssd),
    clearance_s: r2(x.clearance_s), exposure_s: r2(x.exposure_s),
    fatality: r4(x.fatality), severe: r4(x.severe),
    risk_index: r4(x.risk_index), deficit_ft: r2(x.deficit_ft),
  });
  return {
    tool: TOOL, version: TOOL_VERSION,
    scenario: a.scenario,
    selected: a.selected,
    applied: a.applied.map((m) => ({ id: m.id, name: m.name, cmf: m.cmf, cost_usd: m.cost_usd, cmf_basis: m.cmf_basis, note: m.note })),
    baseline: side(a.baseline),
    package: Object.assign(side(a.package), { width_ft: r2(a.package.width_ft) }),
    deltas: {
      cmf_combined: r4(a.cmf_combined),
      crash_reduction_pct: a.crash_reduction_pct,
      exposure_reduction_s: r2(a.exposure_reduction_s),
      ssd_margin_gain_ft: r2(a.ssd_margin_gain_ft),
      risk_index_reduction_pct: a.risk_index_reduction_pct,
      cost_usd: a.cost_usd,
      per10k: r2(a.per10k),
    },
    methods: METHODS,
    disclosures: DISCLOSURES,
  };
}

// { text, sha256 }: canonical JSON of { integrity, payload }: the file a reader downloads.
function sign(payloadObj) {
  const sha = sha256hex(EX.reportJson(payloadObj));
  return { text: EX.reportJson({ integrity: { algo: 'sha256', value: sha }, payload: payloadObj }), sha256: sha };
}

// The integrity hash proves bytes were not edited after signing; it is not a schema check.
// Verification therefore also rejects a correctly hashed payload whose own scenario, selection
// and applied-measure list disagree or fall outside the same fail-closed limits payload() uses.
function validPayloadScenario(p) {
  const s = p && p.scenario;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  for (const k of ['speed_mph', 'width_ft', 'grade_pct', 'surface', 'reaction_s', 'walk_mode', 'sight_ft', 'budget_usd', 'selected']) {
    if (!Object.prototype.hasOwnProperty.call(s, k)) return false;
  }
  if (!Array.isArray(p.selected) || !Array.isArray(p.applied)) return false;
  try {
    const n = A.normScenario(Object.assign({}, s, { selected: p.selected }));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    return same(n.selected, p.selected) && same(n.selected, A.normalizeSelection(s.selected))
      && same(p.applied.map((m) => m && m.id), p.selected);
  } catch (e) {
    return false;
  }
}

// Replays the signature of a downloaded file. { ok, sha256, reason }: ok only when the file
// parses, has the integrity envelope, and the recomputed hash matches byte for byte.
function verify(text) {
  let doc;
  try { doc = JSON.parse(String(text)); } catch (e) { return { ok: false, sha256: null, reason: `not JSON (${e.message})` }; }
  const ig = doc && doc.integrity;
  if (!ig || ig.algo !== 'sha256' || typeof ig.value !== 'string' || !/^[0-9a-f]{64}$/.test(ig.value)) {
    return { ok: false, sha256: null, reason: 'missing or malformed integrity { algo: sha256, value }' };
  }
  if (doc.payload == null || typeof doc.payload !== 'object') {
    return { ok: false, sha256: null, reason: 'missing payload object' };
  }
  let recomputed;
  try { recomputed = sha256hex(EX.reportJson(doc.payload)); }
  catch (e) { return { ok: false, sha256: null, reason: 'payload cannot be canonicalized safely: ' + e.message }; }
  if (recomputed !== ig.value) {
    return { ok: false, sha256: recomputed, reason: `integrity mismatch: file claims ${ig.value.slice(0, 16)}..., payload hashes ${recomputed.slice(0, 16)}...` };
  }
  const p = doc.payload;
  if (p.tool !== TOOL || p.version !== TOOL_VERSION) {
    return { ok: false, sha256: recomputed, reason: `payload is signed but is not a ${TOOL} v${TOOL_VERSION} brief` };
  }
  if (!validPayloadScenario(p)) {
    return { ok: false, sha256: recomputed, reason: 'malformed payload scenario or countermeasure selection' };
  }
  return { ok: true, sha256: recomputed, reason: 'signature verified' };
}

const money = (n) => '$' + Number(n).toLocaleString('en-US');
const pct = (x) => (x == null ? 'n/a' : r2(x * 100) + '%');

// Markdown brief. The SHA-256 line inside the file is the value sign() would embed: it is printed
// for the reader; the JSON file is the verifiable artifact.
function markdown(payloadObj, sha) {
  const p = payloadObj;
  const s = p.scenario, d = p.deltas;
  const L = [];
  L.push('# CrossSafe crosswalk engineering brief');
  L.push('');
  L.push(`Scenario: ${r2(s.speed_mph)} mph approach, ${r2(s.width_ft)} ft crossing, ${r2(s.grade_pct)}% grade, surface '${s.surface}', reaction ${r2(s.reaction_s)} s, walking mode '${s.walk_mode}', available sight distance ${r2(s.sight_ft)} ft, budget cap ${money(s.budget_usd)}.`);
  L.push('');
  L.push('## Baseline vs selected package');
  L.push('');
  L.push('| Measure | Baseline | Package |');
  L.push('|---|---|---|');
  const row = (label, a, b) => L.push(`| ${label} | ${a} | ${b} |`);
  row('Approach speed', `${r2(p.baseline.speed_mph)} mph`, `${r2(p.package.speed_mph)} mph`);
  row('AASHTO SSD', p.baseline.ssd ? `${r2(p.baseline.ssd.total_ft)} ft (${r2(p.baseline.ssd.total_m)} m)` : 'n/a (cannot stop on grade)', p.package.ssd ? `${r2(p.package.ssd.total_ft)} ft (${r2(p.package.ssd.total_m)} m)` : 'n/a (cannot stop on grade)');
  row('Sight-distance margin', p.baseline.deficit_ft == null ? 'n/a' : (p.baseline.deficit_ft <= 0 ? `+${r2(-p.baseline.deficit_ft)} ft surplus` : `${r2(p.baseline.deficit_ft)} ft DEFICIT`), p.package.deficit_ft == null ? 'n/a' : (p.package.deficit_ft <= 0 ? `+${r2(-p.package.deficit_ft)} ft surplus` : `${r2(p.package.deficit_ft)} ft DEFICIT`));
  row('Crossing clearance time', `${r2(p.baseline.clearance_s)} s`, `${r2(p.package.clearance_s)} s`);
  row('Conflict exposure', `${r2(p.baseline.exposure_s)} s`, `${r2(p.package.exposure_s)} s`);
  row('Fatality-risk planning value', pct(p.baseline.fatality), pct(p.package.fatality));
  row('Severe-injury planning value', pct(p.baseline.severe), pct(p.package.severe));
  L.push('');
  L.push('## Package');
  L.push('');
  if (!p.applied.length) L.push('Baseline only (no countermeasure selected).');
  for (const m of p.applied) L.push(`- ${m.name}: CMF ${m.cmf} (${m.cmf_basis}); ${money(m.cost_usd)} planning cost.`);
  L.push('');
  L.push(`- Combined CMF: ${d.cmf_combined}`);
  L.push(`- Estimated relative crash reduction: ${d.crash_reduction_pct}%`);
  L.push(`- Crossing exposure reduction: ${d.exposure_reduction_s == null ? 'n/a' : r2(d.exposure_reduction_s) + ' s'}`);
  L.push(`- Stopping-margin gain: ${d.ssd_margin_gain_ft == null ? 'n/a' : r2(d.ssd_margin_gain_ft) + ' ft'}`);
  L.push(`- Severe-risk-index reduction: ${d.risk_index_reduction_pct == null ? 'n/a' : d.risk_index_reduction_pct + '%'}`);
  L.push(`- Planning cost: ${money(d.cost_usd)}; risk reduction per $10k: ${d.per10k == null ? 'n/a' : r2(d.per10k) + ' points'}`);
  L.push('');
  L.push('## Method and disclosures');
  L.push('');
  for (const x of p.disclosures) L.push(`- ${x}`);
  L.push('');
  L.push(`SHA-256: ${sha}`);
  L.push('');
  return L.join('\n');
}

// CSV brief: one row per applied measure, then summary rows. Every text cell passes through
// EX.csvCell, so a hostile name can never inject a spreadsheet formula.
function csv(payloadObj) {
  const p = payloadObj;
  const head = ['section', 'id', 'name', 'cmf', 'cost_usd', 'value', 'note'];
  const rows = [head.join(',')];
  const line = (cells) => rows.push(cells.map(EX.csvCell).join(','));
  for (const m of p.applied) line(['measure', m.id, m.name, m.cmf, m.cost_usd, '', m.cmf_basis]);
  const d = p.deltas;
  line(['summary', 'cmf_combined', '', d.cmf_combined, '', '', '']);
  line(['summary', 'crash_reduction_pct', '', '', '', d.crash_reduction_pct, '']);
  line(['summary', 'exposure_reduction_s', '', '', '', d.exposure_reduction_s, '']);
  line(['summary', 'ssd_margin_gain_ft', '', '', '', d.ssd_margin_gain_ft, '']);
  line(['summary', 'risk_index_reduction_pct', '', '', '', d.risk_index_reduction_pct, '']);
  line(['summary', 'cost_usd', '', '', d.cost_usd, '', '']);
  line(['summary', 'per10k', '', '', '', d.per10k, '']);
  for (const x of p.disclosures) line(['disclosure', '', '', '', '', '', x]);
  return rows.join('\r\n') + '\r\n';
}

module.exports = { TOOL, TOOL_VERSION, DISCLOSURES, METHODS, payload, sign, verify, markdown, csv };
