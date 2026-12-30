'use strict';
/* AASHTO stopping-sight-distance, MUTCD pedestrian clearance, AAA/Tefft speed-severity planning
 * curves, and the deterministic FHWA CMF countermeasure comparator behind section#cross
 * (revamp, Nov 22, 2026). Pure functions: no DOM, no network, no clock, no randomness, so the
 * Node tests (tests/aashto.test.js, tests/cmf.test.js) and the page run the identical math.
 *
 * Formulas and their sources, disclosed on the page and in every exported brief:
 *  - AASHTO Green Book stopping sight distance (US customary):
 *      d = 1.47 * V * t_r + V^2 / (30 * (f + G))      [ft; V mph, t_r s, G = grade decimal, + uphill]
 *    Metric equivalent: d = 0.278 * V * t_r + V^2 / (254 * (f + G))   [m; V km/h]
 *    Design defaults: t_r = 2.5 s perception-reaction, deceleration 11.2 ft/s^2 on wet pavement
 *    (f = 11.2 / 32.2 = 0.347826...). Downhill grade (G < 0) lengthens the braking term; when
 *    f + G <= 0 the model says the vehicle cannot stop on the grade (total = null), never a guess.
 *  - MUTCD pedestrian crossing clearance: t = W / v_walk with v_walk = 3.5 ft/s design walking
 *    speed (2009 MUTCD) and a 3.0 ft/s mode for slower pedestrians and children.
 *  - Speed-severity planning curves: least-squares logistic fits logit(p) = a + b*V to the
 *    mean-risk points published for the AAA Foundation (Tefft 2013): fatality risk 10% at 23 mph,
 *    25% at 32, 50% at 42, 75% at 50, 90% at 58; severe-injury risk 10% at 16, 25% at 23, 50% at
 *    31, 75% at 39, 90% at 46. A planning curve for comparing speeds, not a prediction for any
 *    individual crossing.
 *  - Countermeasures: FHWA Crash Modification Factor (CMF) planning estimates, combined
 *    multiplicatively (standard practice for independent treatments). Refuge island 0.68 and
 *    RRFB 0.53 are the same values js/score.js already applies to mapped crossings. Costs are
 *    order-of-magnitude planning figures, disclosed as such everywhere they are printed.
 */

const M_PER_FT = 0.3048;              // exact definition of the foot
const MPH_PER_KMH = 1 / 1.609344;     // exact
const AASHTO_T_R = 2.5;               // s, Green Book perception-reaction design value
const AASHTO_DECEL_FTPS2 = 11.2;      // ft/s^2 comfortable deceleration assumed on wet pavement
const G_FTPS2 = 32.2;                 // standard gravity used by the US formula
const AASHTO_F = AASHTO_DECEL_FTPS2 / G_FTPS2; // 0.347826...

// f = a/g tire-pavement friction used in the braking term, + any grade effect.
const SURFACES = {
  design: { key: 'design', f: AASHTO_F, name: 'AASHTO design deceleration (wet-pavement design value, 11.2 ft/s^2)' },
  wet: { key: 'wet', f: 0.30, name: 'Wet pavement, reduced tire friction (planning value f = 0.30)' },
  dry: { key: 'dry', f: 0.60, name: 'Dry pavement (planning value f = 0.60)' },
};

const WALK_MODES = {
  standard: { key: 'standard', fps: 3.5, name: 'MUTCD design walking speed (3.5 ft/s)' },
  senior: { key: 'senior', fps: 3.0, name: 'Slower pedestrians and children (3.0 ft/s)' },
};

const fin = Number.isFinite;
const clamp01 = (x) => Math.min(1, Math.max(0, x));

// ---------------- AASHTO stopping sight distance ----------------

// US customary. Returns { reaction_ft, braking_ft, total_ft, f_eff } or null on invalid input /
// a grade steeper than the friction can hold (f + G <= 0: the vehicle cannot stop on this model).
function ssdUs(mph, opts = {}) {
  const t = opts.reaction_s == null ? AASHTO_T_R : opts.reaction_s;
  const f = opts.f == null ? AASHTO_F : opts.f;
  const G = opts.grade == null ? 0 : opts.grade; // decimal rise/run, + uphill
  if (!fin(mph) || !fin(t) || !fin(f) || !fin(G) || mph < 0 || t < 0 || f <= 0) return null;
  const fEff = f + G;
  if (!(fEff > 0)) return null;
  const reaction_ft = 1.47 * mph * t;
  const braking_ft = (mph * mph) / (30 * fEff);
  return { reaction_ft, braking_ft, total_ft: reaction_ft + braking_ft, f_eff: fEff };
}

// Metric equivalent: d = 0.278 * V * t + V^2 / (254 * (f + G)), V km/h, d metres. Same defaults,
// same null contract. The two constants are the rounded published values (0.278 for 1/3.6, 254 for
// 2*9.81*3.6^2), so the metric result sits within ~1% of ssdUs converted, never exactly equal.
function ssdMetric(kmh, opts = {}) {
  const t = opts.reaction_s == null ? AASHTO_T_R : opts.reaction_s;
  const f = opts.f == null ? AASHTO_F : opts.f;
  const G = opts.grade == null ? 0 : opts.grade;
  if (!fin(kmh) || !fin(t) || !fin(f) || !fin(G) || kmh < 0 || t < 0 || f <= 0) return null;
  const fEff = f + G;
  if (!(fEff > 0)) return null;
  const reaction_m = 0.278 * kmh * t;
  const braking_m = (kmh * kmh) / (254 * fEff);
  return { reaction_m, braking_m, total_m: reaction_m + braking_m, f_eff: fEff };
}

const mphToKmh = (mph) => (fin(mph) ? mph / MPH_PER_KMH : null);
const ftToM = (ft) => (fin(ft) ? ft * M_PER_FT : null);

// ---------------- MUTCD crossing clearance ----------------

// Seconds to clear W feet at walk_fps. null on non-finite or non-positive input (fail closed).
function crossingS(width_ft, walk_fps) {
  if (!fin(width_ft) || !fin(walk_fps) || width_ft <= 0 || walk_fps <= 0) return null;
  return width_ft / walk_fps;
}

// ---------------- AAA/Tefft speed-severity planning curves ----------------

// Least-squares fit of logit(p) = a + b*V through published mean-risk points. Deterministic.
function fitLogistic(pts) {
  const zs = pts.map(([v, p]) => [v, Math.log(p / (1 - p))]);
  const mv = zs.reduce((s, x) => s + x[0], 0) / zs.length;
  const mz = zs.reduce((s, x) => s + x[1], 0) / zs.length;
  let num = 0, den = 0;
  for (const [v, z] of zs) { num += (v - mv) * (z - mz); den += (v - mv) * (v - mv); }
  const b = num / den;
  return { a: mz - b * mv, b };
}

const FATALITY_PTS = [[23, 0.10], [32, 0.25], [42, 0.50], [50, 0.75], [58, 0.90]];
const SEVERE_PTS = [[16, 0.10], [23, 0.25], [31, 0.50], [39, 0.75], [46, 0.90]];
const T_F = fitLogistic(FATALITY_PTS); // { a: -5.1080, b: 0.12458 } at 4-5 decimals
const T_S = fitLogistic(SEVERE_PTS);   // { a: -4.4781, b: 0.14445 }

// p = 1 / (1 + e^{-(a + b*V)}), written overflow-safe.
const logistic = (a, b, v) => {
  const z = a + b * v;
  if (z >= 0) { const e = Math.exp(-z); return 1 / (1 + e); }
  const e = Math.exp(z); return e / (1 + e);
};
const fatalityRisk = (mph) => (fin(mph) ? clamp01(logistic(T_F.a, T_F.b, mph)) : null);
const severeRisk = (mph) => (fin(mph) ? clamp01(logistic(T_S.a, T_S.b, mph)) : null);

// ---------------- Countermeasure catalog (FHWA CMF planning estimates) ----------------

/* Every CMF is in (0, 1] so a package can never worsen the estimate, and each row states its
 * planning basis on the page. effects fields, applied in catalog order:
 *   headstart_s       LPI walk head start: conflict exposure is clearance minus this (floor 0)
 *   width_ft_delta    crossing distance removed (curb extensions take the parking lane out)
 *   speed_mph_delta   change in the approach speed used for SSD and severity (raised: -8 mph)
 *   exposure_factor   multiplier on conflict exposure (refuge: two stages, one direction at a time)
 */
const COUNTERMEASURES = [
  {
    id: 'lpi',
    name: 'Leading Pedestrian Interval (+5 s)',
    cmf: 0.59,
    cost_usd: 1000,
    cmf_basis: 'FHWA CMF planning estimate for pedestrian crashes at signalized crossings',
    effects: { headstart_s: 5 },
    note: 'Walkers get a 5 s head start before parallel traffic is released.',
  },
  {
    id: 'curb',
    name: 'Curb extensions + daylighting',
    cmf: 0.70,
    cost_usd: 25000,
    cmf_basis: 'FHWA CMF planning estimate; daylighting studies report about 30 percent fewer pedestrian crashes',
    effects: { width_ft_delta: 16 },
    note: 'Takes one 8 ft parking lane of crossing distance out on each side.',
  },
  {
    id: 'raised',
    name: 'Raised crosswalk / speed table',
    cmf: 0.71,
    cost_usd: 15000,
    cmf_basis: 'FHWA CMF planning estimate',
    effects: { speed_mph_delta: -8 },
    note: 'Planning value: about 8 mph lower approach speed on the table.',
  },
  {
    id: 'refuge',
    name: 'Pedestrian refuge island',
    cmf: 0.68,
    cost_usd: 15000,
    cmf_basis: 'FHWA CMF 0.68 for a raised refuge island (the value js/score.js already uses for crossing:island)',
    effects: { exposure_factor: 0.5 },
    note: 'Two-stage crossing: the walker faces one direction of traffic at a time.',
  },
  {
    id: 'rrfb',
    name: 'Rectangular Rapid-Flashing Beacon (RRFB)',
    cmf: 0.53,
    cost_usd: 15000,
    cmf_basis: 'FHWA CMF 0.53 for RRFB (the value js/score.js already uses for flashing_lights=button)',
    effects: {},
    note: 'Driver-yield rates rise sharply at uncontrolled marked crossings.',
  },
];
const CM_BY_ID = new Map(COUNTERMEASURES.map((m) => [m.id, m]));
const measureById = (id) => {
  const m = CM_BY_ID.get(id);
  if (!m) throw new Error(`unknown countermeasure '${id}'`);
  return m;
};

// ---------------- Scenario ----------------

const LIMITS = {
  speed_mph: [5, 70], width_ft: [8, 120], grade_pct: [-15, 15],
  reaction_s: [0.5, 5], sight_ft: [10, 2000], budget_usd: [0, 200000],
};
const DEFAULT_STATE = {
  speed_mph: 35, width_ft: 48, grade_pct: 0, surface: 'design',
  reaction_s: AASHTO_T_R, walk_mode: 'standard', sight_ft: 300, budget_usd: 50000,
  selected: [],
};

// Normalize + range-check a scenario. Throws a named-field error on anything out of range or
// non-finite (fail closed; the URL-hash decoder relies on this to reject malformed bookmarks).
function normScenario(s = {}) {
  if (s == null || typeof s !== "object") s = {};
  const out = {};
  for (const k of ['speed_mph', 'width_ft', 'grade_pct', 'reaction_s', 'sight_ft', 'budget_usd']) {
    const v = s[k] == null ? DEFAULT_STATE[k] : Number(s[k]);
    const [lo, hi] = LIMITS[k];
    if (!fin(v) || v < lo || v > hi) throw new Error(`scenario.${k} must be a number in [${lo}, ${hi}]`);
    out[k] = v;
  }
  const surf = s.surface == null ? DEFAULT_STATE.surface : s.surface;
  if (!Object.prototype.hasOwnProperty.call(SURFACES, surf)) throw new Error(`scenario.surface '${surf}' is not one of ${Object.keys(SURFACES).join('/')}`);
  const walk = s.walk_mode == null ? DEFAULT_STATE.walk_mode : s.walk_mode;
  if (!Object.prototype.hasOwnProperty.call(WALK_MODES, walk)) throw new Error(`scenario.walk_mode '${walk}' is not one of ${Object.keys(WALK_MODES).join('/')}`);
  out.surface = surf;
  out.walk_mode = walk;
  out.selected = normalizeSelection(s.selected);
  return out;
}
function normalizeSelection(sel) {
  const ids = sel == null ? [] : Array.isArray(sel) ? sel : null;
  if (ids === null) throw new Error('scenario.selected must be an array of countermeasure ids');
  const seen = new Set();
  for (const id of ids) {
    if (!CM_BY_ID.has(id)) throw new Error(`unknown countermeasure '${id}'`);
    if (seen.has(id)) throw new Error(`countermeasure '${id}' listed twice`);
    seen.add(id);
  }
  // catalog order, so equal packages always read the same way
  return COUNTERMEASURES.filter((m) => seen.has(m.id)).map((m) => m.id);
}

// Fold the selected measures into one applied package (deterministic catalog order).
function applyPackage(scenario, ids) {
  const s = normScenario(scenario);
  const sel = normalizeSelection(ids == null ? s.selected : ids);
  const pkg = { speed_mph: s.speed_mph, width_ft: s.width_ft, headstart_s: 0, exposure_factor: 1, cost_usd: 0, cmf: 1, applied: [] };
  for (const id of sel) {
    const m = measureById(id);
    const e = m.effects || {};
    pkg.speed_mph += e.speed_mph_delta || 0;
    pkg.width_ft = Math.max(0, pkg.width_ft - (e.width_ft_delta || 0));
    pkg.headstart_s += e.headstart_s || 0;
    pkg.exposure_factor *= e.exposure_factor == null ? 1 : e.exposure_factor;
    pkg.cost_usd += m.cost_usd;
    pkg.cmf = Math.round(pkg.cmf * m.cmf * 10000) / 10000;
    pkg.applied.push({ id: m.id, name: m.name, cmf: m.cmf, cost_usd: m.cost_usd, cmf_basis: m.cmf_basis, effects: e, note: m.note });
  }
  pkg.speed_mph = Math.max(0, pkg.speed_mph);
  return { scenario: s, selected: sel, pkg };
}

// ---------------- The comparator ----------------

// Full baseline-vs-package work-up of one scenario. Every number the page and the brief print
// comes from this one function, so the three always agree.
function analyze(scenario, ids) {
  const { scenario: s, selected, pkg } = applyPackage(scenario, ids);
  const f = SURFACES[s.surface].f;
  const G = s.grade_pct / 100;
  const fps = WALK_MODES[s.walk_mode].fps;
  const base = {
    speed_mph: s.speed_mph,
    ssd: ssdUs(s.speed_mph, { reaction_s: s.reaction_s, f, grade: G }),
    clearance_s: crossingS(s.width_ft, fps),
    exposure_s: null, fatality: null, severe: null, risk_index: null, deficit_ft: null,
  };
  base.exposure_s = base.clearance_s; // time in the roadway concurrent with vehicle phase
  base.fatality = fatalityRisk(s.speed_mph);
  base.severe = severeRisk(s.speed_mph);
  base.risk_index = base.exposure_s == null || base.fatality == null ? null : base.exposure_s * base.fatality;
  base.deficit_ft = base.ssd == null ? null : base.ssd.total_ft - s.sight_ft;
  const effWidth = pkg.width_ft;
  const clearance2 = effWidth === 0 ? 0 : crossingS(effWidth, fps);
  const exposure2 = clearance2 == null ? (effWidth === 0 ? 0 : null)
    : Math.max(0, clearance2 - pkg.headstart_s) * pkg.exposure_factor;
  const pk = {
    speed_mph: pkg.speed_mph,
    width_ft: effWidth,
    ssd: ssdUs(pkg.speed_mph, { reaction_s: s.reaction_s, f, grade: G }),
    clearance_s: clearance2,
    exposure_s: exposure2,
    fatality: fatalityRisk(pkg.speed_mph),
    severe: severeRisk(pkg.speed_mph),
    risk_index: null, deficit_ft: null,
  };
  pk.risk_index = pk.exposure_s == null || pk.fatality == null ? null : pk.exposure_s * pk.fatality * pkg.cmf;
  pk.deficit_ft = pk.ssd == null ? null : pk.ssd.total_ft - s.sight_ft;
  const ssdGain = base.ssd == null || pk.ssd == null ? null : base.ssd.total_ft - pk.ssd.total_ft;
  const crashReduction = 1 - pkg.cmf;
  const riskIndexReduction = base.risk_index == null || pk.risk_index == null || base.risk_index === 0
    ? (pk.risk_index === 0 ? 1 : null) : 1 - pk.risk_index / base.risk_index;
  return {
    scenario: s, selected, applied: pkg.applied,
    baseline: base, package: pk,
    cmf_combined: pkg.cmf,
    crash_reduction_pct: Math.round(crashReduction * 10000) / 100,
    exposure_reduction_s: base.exposure_s == null || pk.exposure_s == null ? null : base.exposure_s - pk.exposure_s,
    ssd_margin_gain_ft: ssdGain,
    cost_usd: pkg.cost_usd,
    per10k: pkg.cost_usd > 0 ? (crashReduction * 100) / (pkg.cost_usd / 10000) : null,
    risk_index_reduction_pct: riskIndexReduction == null ? null : Math.round(riskIndexReduction * 10000) / 100,
    headstart_s: pkg.headstart_s,
    exposure_factor: pkg.exposure_factor,
  };
}

// Best package under a budget: exhaustive over the catalog (2^5 = 32 subsets, deterministic).
// Ranking: crash reduction, then severe-risk-index reduction, then exposure saved, then cost
// (cheaper first), then the id list itself, so equal answers always come out the same way.
function optimize(budget_usd, scenario) {
  const s = normScenario(scenario);
  if (!fin(budget_usd) || budget_usd < 0) throw new Error('budget_usd must be a non-negative number');
  const ids = COUNTERMEASURES.map((m) => m.id);
  let best = null;
  let evaluated = 0;
  for (let mask = 0; mask < (1 << ids.length); mask++) {
    const sel = ids.filter((_, i) => mask & (1 << i));
    const a = analyze(s, sel);
    evaluated++;
    if (a.cost_usd > budget_usd) continue;
    const rank = [a.crash_reduction_pct, a.risk_index_reduction_pct == null ? -Infinity : a.risk_index_reduction_pct,
      a.exposure_reduction_s == null ? 0 : a.exposure_reduction_s, -a.cost_usd];
    const key = sel.join(',');
    const cmp = best == null ? 1
      : rank[0] !== best.rank[0] ? Math.sign(rank[0] - best.rank[0])
        : rank[1] !== best.rank[1] ? Math.sign(rank[1] - best.rank[1])
          : rank[2] !== best.rank[2] ? Math.sign(rank[2] - best.rank[2])
            : rank[3] !== best.rank[3] ? Math.sign(rank[3] - best.rank[3])
              : key < best.key ? 1 : -1;
    if (cmp > 0) best = { sel, a, rank, key };
  }
  if (!best) return { ids: [], analysis: analyze(s, []), evaluated, feasible: false };
  return { ids: best.sel, analysis: best.a, evaluated, feasible: true };
}

// Speed at which required SSD first exceeds the available sight distance (bisection, deterministic).
// Returns the mph value or null when there is no deficit inside [0, vmax].
function deficitSpeed(scenario, vmax = 90) {
  const s = normScenario(scenario);
  const f = SURFACES[s.surface].f, G = s.grade_pct / 100;
  const need = (v) => { const d = ssdUs(v, { reaction_s: s.reaction_s, f, grade: G }); return d == null ? Infinity : d.total_ft; };
  if (need(0) > s.sight_ft) return 0;
  if (need(vmax) <= s.sight_ft) return null;
  let lo = 0, hi = vmax;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (need(mid) <= s.sight_ft) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

module.exports = {
  M_PER_FT, MPH_PER_KMH, AASHTO_T_R, AASHTO_DECEL_FTPS2, G_FTPS2, AASHTO_F,
  SURFACES, WALK_MODES, LIMITS, DEFAULT_STATE,
  ssdUs, ssdMetric, mphToKmh, ftToM, crossingS,
  fitLogistic, logistic, fatalityRisk, severeRisk, FATALITY_PTS, SEVERE_PTS, T_F, T_S,
  COUNTERMEASURES, CM_BY_ID, measureById,
  normScenario, normalizeSelection, applyPackage, analyze, optimize, deficitSpeed,
};
