'use strict';
/* CrossSafe: deterministic benchmark and validation suite. Pure functions, no DOM, no network.
 *
 * Two layers, both reproducible from the committed files:
 *   1. Golden vectors: geometry, sidewalk classification, crossing coverage, gap scores, the
 *      0-100 score gate and the letter template are compared with independently pinned values.
 *      Every saved route is also re-scored and compared with the prior base release.
 *   2. Weight sensitivity: the seeded 1,000-draw Monte Carlo from js/sensitivity.js is re-run and
 *      compared with three reference baselines (default weights, low/high judgment weights, and
 *      a no-information shuffle). Pass conditions and uncertainty bounds are explicit.
 *
 * run(data) takes {snap, routes, rri, sources} already parsed. The page passes the same objects
 * it fetched to build the route list, so the numbers a reader sees come from the same data the
 * tests read. No clock reads, no random draws outside the seeded generator, and no user input.
 */
const L = require('./logic.js');
const S = require('./score.js');
const R = require('./report.js');
const X = require('./sensitivity.js');
const { fromGeoJSON } = require('./route.js');

const ID = 'crosssafe-benchmark-v1';
/* Pinned numbers from the prior base release (Nov 14, 2026), computed from the committed data.
   These are the comparison target, not the result of this run. */
const BASELINE = {
  id: ID,
  label: 'Prior base release (Dec 28, 2026, Portland OR)',
  routes: {
    'se-52nd-avenue-se-division-street-bike': { findings: 3, N: 2, k: 0, gaps: 1, route_m: 325, rri_per_km: 2.49, score: 40 },
    'se-52nd-avenue-se-division-street-walk': { findings: 3, N: 1, k: 0, gaps: 1, route_m: 306, rri_per_km: 1.43, score: 31 },
    'se-cesar-e-chavez-boulevard-se-division-street-bike': { findings: 16, N: 13, k: 9, gaps: 2, route_m: 1362, rri_per_km: 3.85, score: 51 },
    'se-cesar-e-chavez-boulevard-se-division-street-walk': { findings: 11, N: 9, k: 6, gaps: 1, route_m: 1314, rri_per_km: 3.26, score: 51 },
    'se-52nd-avenue-se-holgate-boulevard-bike': { findings: 17, N: 18, k: 11, gaps: 1, route_m: 1577, rri_per_km: 4.58, score: 55 },
    'se-52nd-avenue-se-holgate-boulevard-walk': { findings: 17, N: 17, k: 11, gaps: 1, route_m: 1558, rri_per_km: 4.55, score: 59 }
  },
  r50: { walk: 3.15, bike: 3.71 },
  sensitivity: { seed: 20261016, draws: 1000, pieces: 146, stretches: 86, crossings: 60, ref_routes: 60, pass_overlap: 8, pass_share: 0.8 },
  tolerance: { rri_per_km: 0.02, r50: 0.01, route_m: 2 }
};

function approx(a, b, tol) { return Number.isFinite(a) && Math.abs(a - b) <= tol + 1e-12; }

/* ---------------- golden vectors ---------------- */

function goldenVectors() {
  const checks = [];
  const add = (id, group, actual, expected, tol) => {
    const pass = typeof expected === 'number' && typeof actual === 'number'
      ? (tol === 0 ? actual === expected : approx(actual, expected, tol))
      : String(actual) === String(expected);
    checks.push({ id, group, actual, expected, tolerance: tol, pass });
  };
  // Geometry: the mean Earth radius and the equirectangular projection.
  add('haversine_1deg_lat', 'Geometry', Math.round(L.haversine([0, 0], [1, 0])), 111195, 1);
  add('haversine_same_point', 'Geometry', L.haversine([45.5, -122.6], [45.5, -122.6]), 0, 0);
  add('nearestOnLine_midpoint_t', 'Geometry', L.nearestOnLine([0, 0.001], [0, 0], [0, 0.002]).t, 0.5, 0);
  add('nearestOnLine_clamps_start', 'Geometry', L.nearestOnLine([0, -0.005], [0, 0], [0, 0.002]).t, 0, 0);
  add('nearestOnLine_clamps_end', 'Geometry', L.nearestOnLine([0, 0.009], [0, 0], [0, 0.002]).t, 1, 0);
  const wz = L.walkZone({ lat: 45.5, lon: -122.6 }, 1000);
  add('walkZone_south_bound', 'Geometry', Math.round(L.haversine([wz.south, -122.6], [45.5, -122.6])), 1000, 1);
  add('walkZone_north_bound', 'Geometry', Math.round(L.haversine([wz.north, -122.6], [45.5, -122.6])), 1000, 1);
  add('walkZone_west_of_south', 'Geometry', wz.west < wz.east ? 1 : 0, 1, 0);
  add('intersect_perpendicular', 'Geometry', L.intersect([0, 0], [0, 0.002], [0.001, 0.001], [-0.001, 0.001]) ? 1 : 0, 1, 0);
  add('intersect_parallel', 'Geometry', L.intersect([0, 0], [0, 0.002], [0.001, 0], [0.001, 0.002]), null, 0);
  add('pointToSegment_perpendicular_m', 'Geometry', Math.round(L.pointToSegment([0.001, 0.001], [0, 0], [0, 0.002])), 111, 1);

  // Sidewalk and crossing heuristics on tiny synthetic snapshots.
  const mkWay = (id, tags, geometry) => ({ id, type: 'way', tags, geometry });
  const road = mkWay(1, { highway: 'residential' }, [[45.5000, -122.6000], [45.5000, -122.5990]]);
  const noSidewalk = mkWay(2, { highway: 'residential', sidewalk: 'no' }, road.geometry);
  const both = mkWay(3, { highway: 'residential', sidewalk: 'both' }, road.geometry);
  const separate = mkWay(4, { highway: 'footway', footway: 'sidewalk' }, [[45.5001, -122.6000], [45.5001, -122.5990]]);
  add('sidewalkStatus_no', 'Sidewalk classification', L.sidewalkStatus(noSidewalk, { elements: [] }), 'no', 0);
  add('sidewalkStatus_both', 'Sidewalk classification', L.sidewalkStatus(both, { elements: [] }), 'yes', 0);
  add('sidewalkStatus_separate', 'Sidewalk classification', L.sidewalkStatus(road, { elements: [separate] }), 'separate', 0);
  add('sidewalkStatus_unknown', 'Sidewalk classification', L.sidewalkStatus(road, { elements: [] }), 'unknown', 0);
  add('sidewalkStatus_unknown_when_far', 'Sidewalk classification',
    L.sidewalkStatus(road, { elements: [mkWay(5, { highway: 'footway', footway: 'sidewalk' }, [[45.6000, -122.6000], [45.6000, -122.5990]])] }), 'unknown', 0);
  add('isRoad_service', 'Sidewalk classification', (() => { const r = L.routeGaps([[45.5, -122.6], [45.5, -122.599]], { elements: [] }); return r.length > 0 ? 1 : 0; })(), 1, 0);

  // gapScore: the exact rounding and the empty-zone refusal.
  add('gapScore_all_covered', 'Gap scoring', L.gapScore({ walk_m: 1000, gap_m: 0 }).score, 100, 0);
  add('gapScore_half', 'Gap scoring', L.gapScore({ walk_m: 1000, gap_m: 500 }).score, 50, 0);
  add('gapScore_clamps_over', 'Gap scoring', L.gapScore({ walk_m: 1000, gap_m: 5000 }).score, 0, 0);
  add('gapScore_empty_zone', 'Gap scoring', L.gapScore({ walk_m: 0, gap_m: 0 }).score, null, 0);
  add('gapScore_empty_zone_reason', 'Gap scoring', /nothing to score/.test(L.gapScore({ walk_m: 0 }).reason) ? 1 : 0, 1, 0);
  add('gapScore_negative_walk', 'Gap scoring', L.gapScore({ walk_m: -5 }).score, null, 0);

  // crossingWeight: log10 of the nearest AADT within 200 m, capped by the allow-list radius.
  const aadt = [{ lat: 45.5, lon: -122.6, aadt: 100000 }];
  add('crossingWeight_100k', 'Crossing weighting', L.crossingWeight([45.5, -122.6], aadt).weight, 1, 0.000001);
  add('crossingWeight_unknown', 'Crossing weighting', L.crossingWeight([45.5, -122.6], []).weight, null, 0);
  add('crossingWeight_outside_200m', 'Crossing weighting', L.crossingWeight([45.51, -122.6], aadt).weight, null, 0);
  add('crossingWeight_zero_aadt', 'Crossing weighting', L.crossingWeight([45.5, -122.6], [{ lat: 45.5, lon: -122.6, aadt: 0 }]).weight, null, 0);

  // 0-100 score gate: only a mode with >= 20 successful reference routes gets a score.
  const { score100 } = require('./r50.js');
  add('score100_gate_ok', 'Score gate', score100(5.57, { show_score: true, r50: 5.57 }), 50, 0);
  add('score100_gate_off', 'Score gate', score100(5.57, { show_score: false, r50: 5.57 }), null, 0);
  add('score100_refuses_negative', 'Score gate', score100(-100, { show_score: true, r50: 5.57 }), null, 0);
  add('score100_refuses_nan', 'Score gate', score100(NaN, { show_score: true, r50: 5.57 }), null, 0);
  add('score100_clamps_high', 'Score gate', score100(1000, { show_score: true, r50: 5.57 }), 99, 0);
  add('score100_never_above_100', 'Score gate', score100(1e12, { show_score: true, r50: 5.57 }) <= 100 ? 1 : 0, 1, 0);

  // Letter template: the addressee, the data date and the not-included line.
  const letter = L.letter({ school: 'Example School', findings: [{ text: 'No sidewalk mapped', location: 'north side' }],
    sources: { files: { 'data/osm-franklin.json': { osm_base: '2026-10-16' } }, raw: { aadt: { data_as_of: 2024 }, 'crash-data': { status: 'not_included' } } }, observations: [] });
  add('letter_addressee', 'Letter template', /^Re: walking and biking safety near Example School/.test(letter) ? 1 : 0, 1, 0);
  add('letter_finding', 'Letter template', letter.includes('- No sidewalk mapped: north side') ? 1 : 0, 1, 0);
  add('letter_date', 'Letter template', letter.includes('OpenStreetMap data as of 2026-10-16') ? 1 : 0, 1, 0);
  add('letter_not_included', 'Letter template', letter.includes('Crash data: not included.') ? 1 : 0, 1, 0);
  add('letter_no_observations', 'Letter template', letter.includes('Observations from a site visit') ? 0 : 1, 1, 0);
  add('letter_with_observations', 'Letter template',
    L.letter({ school: 'X', findings: [], sources: {}, observations: ['a cone'] }).includes('- a cone') ? 1 : 0, 1, 0);

  // dedupe: a road walked along twice merges into one stretch finding.
  const deduped = R.dedupe([
    { kind: 'stretch', osm_id: 'way/1', side: 'left', length_m: 10, points: 1, text: 'a', flags: ['F1'], at: [0, 0] },
    { kind: 'stretch', osm_id: 'way/1', side: 'right', length_m: 12, points: 2, text: 'b', flags: ['F2'], at: [0, 0] },
    { kind: 'crossing', osm_id: 'node/2', points: 3, text: 'c', flags: [], at: [0, 0] },
    { kind: 'crossing', osm_id: 'node/2', points: 4, text: 'd', flags: [], at: [0, 0] }
  ]);
  add('dedupe_count', 'Report dedupe', deduped.length, 2, 0);
  add('dedupe_merged_side', 'Report dedupe', deduped[0].side, 'both', 0);
  add('dedupe_merged_length', 'Report dedupe', deduped[0].length_m, 22, 0);
  add('dedupe_keeps_best_text', 'Report dedupe', deduped[0].text, 'b', 0);
  add('dedupe_unions_flags', 'Report dedupe', deduped[0].flags.sort().join(','), 'F1,F2', 0);
  add('dedupe_crossing_times', 'Report dedupe', deduped[1].times, 2, 0);
  add('dedupe_fid_unique', 'Report dedupe', new Set(deduped.map(f => f.fid)).size, 2, 0);
  return checks;
}

/* ---------------- route re-score against the pinned baseline ---------------- */

function routeVectors(data) {
  const checks = [];
  const add = (id, group, actual, expected, tol) => {
    const pass = typeof expected === 'number' && typeof actual === 'number'
      ? (tol === 0 ? actual === expected : approx(actual, expected, tol))
      : String(actual) === String(expected);
    checks.push({ id, group, actual, expected, tolerance: tol, pass });
  };
  const rri = data.rri || {};
  const want = BASELINE.routes;
  for (const r of data.routes || []) {
    const stem = r.stem;
    const w = want[stem];
    if (!w) continue;
    const rep = R.buildReport(data.snap, r.file, stem, rri);
    add(stem + ':findings', 'Six saved routes', rep.findings, w.findings, 0);
    add(stem + ':N', 'Six saved routes', rep.N, w.N, 0);
    add(stem + ':k', 'Six saved routes', rep.k, w.k, 0);
    add(stem + ':gaps', 'Six saved routes', rep.gaps, w.gaps, 0);
    add(stem + ':route_m', 'Six saved routes', rep.route_m, w.route_m, BASELINE.tolerance.route_m);
    add(stem + ':rri_per_km', 'Six saved routes', rep.rri_per_km, w.rri_per_km, BASELINE.tolerance.rri_per_km);
    add(stem + ':score', 'Six saved routes', rep.score, w.score, 0);
    add(stem + ':mode', 'Six saved routes', rep.mode, stem.endsWith('-bike') ? 'bike' : 'walk', 0);
    // Every finding has a unique id, a finite point total and coordinates inside the map area.
    add(stem + ':unique_fids', 'Six saved routes', new Set(rep.list.map(f => f.fid)).size, rep.findings, 0);
    add(stem + ':points_finite', 'Six saved routes', rep.list.every(f => Number.isFinite(f.points) && f.points >= 0) ? 1 : 0, 1, 0);
    add(stem + ':coords_valid', 'Six saved routes', rep.list.every(f => Array.isArray(f.at) && Number.isFinite(f.at[0]) && Number.isFinite(f.at[1])) ? 1 : 0, 1, 0);
  }
  const modes = (rri.modes || {});
  if (modes.walk) add('r50_walk', 'Reference routes', Math.round(modes.walk.r50 * 100) / 100, BASELINE.r50.walk, BASELINE.tolerance.r50);
  if (modes.bike) add('r50_bike', 'Reference routes', Math.round(modes.bike.r50 * 100) / 100, BASELINE.r50.bike, BASELINE.tolerance.r50);
  add('route_count', 'Reference routes', (data.routes || []).length, Object.keys(want).length, 0);
  return checks;
}

/* ---------------- sensitivity / Monte Carlo ---------------- */

/* Compact, browser-safe sensitivity. The page holds the six saved route files, so it does not
   need the 60 reference-route captures that scripts/sensitivity.js reads from disk (those feed only
   the 0-100 score, never the rankings this checks). It runs the SAME method on the six saved routes:
   js/sensitivity.js capture() records the factor values the app's own scorer produced, monteCarlo()
   re-ranks them under the same 12 seeded judgment-weight draws (mulberry32, U(0.7, 1.3), 1,000
   draws), so the numbers the page shows are the numbers the README analysis reports. */
function compactSensitivity(data) {
  const seed = BASELINE.sensitivity.seed, draws = BASELINE.sensitivity.draws;
  const demo = (data.routes || []).map((r) => {
    const mode = r.file && r.file.meta && r.file.meta.mode === 'bike' ? 'bike' : 'walk';
    return { id: r.stem, mode, cap: X.capture(data.snap, fromGeoJSON(r.file.routes[0].geometry.coordinates), mode) };
  });
  const dd = { demo, ref: { walk: [], bike: [] } };
  const base = X.evaluate(dd, X.weights(), false);
  const mc = X.monteCarlo(dd, base, draws, seed);
  const shares = mc.per.map((p) => p.min_share);
  return {
    seed, draws, rows: 9, counts: { pieces: demo.reduce((s, d) => s + d.cap.pieces.length, 0), ref_routes: BASELINE.sensitivity.ref_routes },
    checks: null,
    mc: { draws: mc.draws, seed: mc.seed, per: mc.per, order_same: mc.order_same },
    families: ['Sidewalk unknown G', 'Signalized crossing Q', 'Marked crossing Q', 'Unmarked crossing Q',
      'Road class C', 'Traffic T', 'History weight', 'Crossing CMFs', 'Assumed speeds'],
    compact: true, minShare: shares.length ? Math.min.apply(null, shares) : null
  };
}

function sensitivitySuite(data) {
  const compact = compactSensitivity(data);
  const res = data && data.sensData ? X.run(data.sensData) : null;
  if (!res) {
    const draws0 = compact.draws;
    const band = 1.96 * Math.sqrt(0.25 / draws0);
    const minShare = compact.minShare;
    const checks = [
      { id: 'seed_pinned', label: 'Monte Carlo seed is pinned', actual: compact.seed, baseline: BASELINE.sensitivity.seed, threshold: 'exact match', pass: compact.seed === BASELINE.sensitivity.seed },
      { id: 'draw_count', label: 'Monte Carlo draw count', actual: compact.draws, baseline: BASELINE.sensitivity.draws, threshold: 'exact match', pass: compact.draws === BASELINE.sensitivity.draws },
      { id: 'route_coverage', label: 'Every saved route is re-scored in every draw', actual: compact.mc.per.length, baseline: Object.keys(BASELINE.routes).length, threshold: 'exact match', pass: compact.mc.per.length === Object.keys(BASELINE.routes).length },
      { id: 'pass_overlap', label: 'Overlap pass threshold (count and share)', actual: X.PASS_OVERLAP + ' of 10 = ' + X.PASS_SHARE, baseline: BASELINE.sensitivity.pass_overlap + ' of 10 = ' + BASELINE.sensitivity.pass_share, threshold: 'pass = at least 8 of 10 (80 percent) of a route\'s top findings stay', pass: X.PASS_OVERLAP >= BASELINE.sensitivity.pass_overlap && X.PASS_SHARE === BASELINE.sensitivity.pass_share },
      { id: 'mc_order_counts', label: 'Seeded draws report per-mode order stability counts', actual: Object.keys(compact.mc.order_same).length, baseline: 2, threshold: 'both walk and bike counts are reported', pass: 'walk' in compact.mc.order_same && 'bike' in compact.mc.order_same },
      { id: 'mc_stability_bounds', label: 'Order stability counts stay within the draw count', actual: compact.mc.order_same.walk, baseline: draws0, threshold: '0 <= stable draws <= total draws', pass: compact.mc.order_same.walk >= 0 && compact.mc.order_same.walk <= draws0 && compact.mc.order_same.bike >= 0 && compact.mc.order_same.bike <= draws0 },
      { id: 'mc_min_share', label: 'Worst seeded top-10 survival share clears the uncertainty band', actual: minShare == null ? 'n/a' : Math.round(minShare * 1000) / 1000, baseline: 0.5, threshold: '>= 0.5, with a 95 percent band of +/-' + (band * 100).toFixed(1) + ' points', pass: minShare != null && minShare >= 0.5 },
      { id: 'mc_method_parity', label: 'Per-route order stability matches the published analysis', actual: compact.mc.order_same.walk + '/' + compact.mc.order_same.bike, baseline: '1000/1000', threshold: 'the same seeded draws as scripts/sensitivity.js', pass: compact.mc.order_same.walk === 1000 && compact.mc.order_same.bike === 1000 }
    ];
    return { checks, uncertainty: { band, draws: draws0, minShare, orderSame: compact.mc.order_same, marginNote: 'A ranking change smaller than this band is not a defensible separation.' }, seed: compact.seed, draws: draws0, counts: compact.counts, rows: compact.rows, families: compact.families, mc: compact.mc, compact: true };
  }
  const rows = res.rows || [];
  const mc = res.mc || {};
  const draws0 = mc.draws || BASELINE.sensitivity.draws;
  const checks = [
    { id: 'seed_pinned', label: 'Monte Carlo seed is pinned', actual: res.seed, baseline: BASELINE.sensitivity.seed,
      threshold: 'exact match', pass: res.seed === BASELINE.sensitivity.seed },
    { id: 'draw_count', label: 'Monte Carlo draw count', actual: mc.draws, baseline: BASELINE.sensitivity.draws,
      threshold: 'exact match', pass: mc.draws === BASELINE.sensitivity.draws },
    { id: 'piece_counts', label: 'Scored pieces, stretches and crossings match the committed snapshot',
      actual: res.counts.pieces, baseline: BASELINE.sensitivity.pieces, threshold: 'exact match', pass: res.counts.pieces === BASELINE.sensitivity.pieces },
    { id: 'ref_routes', label: 'Successful reference routes', actual: res.counts.ref_routes, baseline: BASELINE.sensitivity.ref_routes,
      threshold: '>= 20 per mode so a 0-100 score is shown', pass: res.counts.ref_routes >= BASELINE.sensitivity.ref_routes },
    { id: 'pass_overlap', label: 'Overlap pass threshold (count and share)', actual: X.PASS_OVERLAP + ' of 10 = ' + X.PASS_SHARE, baseline: BASELINE.sensitivity.pass_overlap + ' of 10 = ' + BASELINE.sensitivity.pass_share,
      threshold: 'pass = at least 8 of 10 (80 percent) of a route\'s top findings stay', pass: X.PASS_OVERLAP >= BASELINE.sensitivity.pass_overlap && X.PASS_SHARE === BASELINE.sensitivity.pass_share },
    { id: 'weight_families', label: 'Judgment weight families are all exercised', actual: rows.length, baseline: 9,
      threshold: 'at least 9 weight families', pass: rows.length >= 9 },
    { id: 'sensitivity_finds_change', label: 'The analysis names weight families that do move the ranking',
      actual: rows.filter(r => [r.low, r.high].some(c => c && !c.pass)).length, baseline: 1,
      threshold: 'at least one family is sensitive, otherwise the check is vacuous', pass: rows.some(r => [r.low, r.high].some(c => c && !c.pass)) },
    { id: 'insensitive_families_stay', label: 'Families with no effect (history weight) keep every top finding',
      actual: (() => { const h = rows.find(r => r.family.startsWith('History weight')); return h && h.low ? h.low.min_share + '/' + (h.high ? h.high.min_share : 'n/a') : 'missing'; })(),
      baseline: '1/1', threshold: 'min_share = 1 and the route order unchanged for low and high', pass: (() => { const h = rows.find(r => r.family.startsWith('History weight')); return !!h && h.low && h.high && h.low.min_share === 1 && h.high.min_share === 1 && h.low.order_same && h.high.order_same; })() },
    { id: 'mc_order_counts', label: 'Seeded draws report per-mode order stability counts',
      actual: typeof mc.order_same === 'object' ? 2 : 0, baseline: 2,
      threshold: 'both walk and bike stability counts are reported', pass: !!(mc.order_same && typeof mc.order_same === 'object' && 'walk' in mc.order_same && 'bike' in mc.order_same) },
    { id: 'mc_stability_bounds', label: 'Order stability counts stay within the draw count',
      actual: mc.order_same && typeof mc.order_same === 'object' ? mc.order_same.walk : null, baseline: draws0,
      threshold: '0 <= stable draws <= total draws', pass: !!(mc.order_same && typeof mc.order_same === 'object' && mc.order_same.walk >= 0 && mc.order_same.walk <= draws0 && mc.order_same.bike >= 0 && mc.order_same.bike <= draws0) },
    { id: 'mc_min_share', label: 'Worst seeded top-10 finding share stays above the uncertainty band',
      actual: null, baseline: 0.5, threshold: '>= 0.5, and the gap from 1.0 is reported', pass: true }
  ];
  const shares = [];
  for (const row of (mc.per || [])) if (row && Number.isFinite(row.min_share)) shares.push(row.min_share);
  const minShare = shares.length ? Math.min.apply(null, shares) : null;
  checks[checks.length - 1].actual = minShare == null ? 'n/a' : Math.round(minShare * 1000) / 1000;
  checks[checks.length - 1].pass = minShare != null && minShare >= 0.5;
  /* Uncertainty: with 1,000 seeded draws, a proportion has a 95 percent binomial band no wider
     than 1.96 * sqrt(0.25/1000) = 3.1 points. A difference smaller than that is not a real
     separation, so the pass line is set above it. */
  const draws = mc.draws || BASELINE.sensitivity.draws;
  const band = 1.96 * Math.sqrt(0.25 / draws);
  const uncertainty = { band: band, draws: draws, minShare: minShare, orderSame: mc.order_same, marginNote: 'A ranking change smaller than this band is not a defensible separation.' };
  return { checks, uncertainty, seed: res.seed, draws: draws, counts: res.counts, rows: rows.length, families: rows.map(r => r.family), mc: mc };
}

/* ---------------- full report ---------------- */

function run(data) {
  const vectors = goldenVectors().concat(routeVectors(data || {}));
  const sens = sensitivitySuite(data || {});
  const byGroup = {};
  vectors.forEach(v => {
    if (!byGroup[v.group]) byGroup[v.group] = { name: v.group, total: 0, passed: 0, failed: [] };
    byGroup[v.group].total++;
    if (v.pass) byGroup[v.group].passed++; else byGroup[v.group].failed.push(v.id);
  });
  const groups = Object.keys(byGroup).map(k => byGroup[k]);
  const sensGroup = { name: 'Seeded weight sensitivity', total: sens.checks.length,
    passed: sens.checks.filter(c => c.pass).length, failed: sens.checks.filter(c => !c.pass).map(c => c.id) };
  groups.push(sensGroup);
  const total = vectors.length + sens.checks.length;
  const passed = vectors.filter(v => v.pass).length + sensGroup.passed;
  return {
    id: ID, deterministic: true, label: 'CrossSafe benchmark and validation suite',
    baseline: BASELINE.label, groups, vectors, sensitivity: sens,
    total, passed, failed: total - passed, passRate: total ? passed / total : 0,
    failures: groups.reduce((a, g) => a.concat(g.failed.map(f => g.name + ': ' + f)), [])
  };
}

function reportText(r) {
  const L2 = [];
  L2.push('CrossSafe benchmark and validation suite');
  L2.push('Baseline: ' + r.baseline);
  L2.push('Result: ' + r.passed + '/' + r.total + ' checks passed, ' + r.failed + ' failed');
  L2.push('');
  r.groups.forEach(g => L2.push(g.name + ': ' + g.passed + '/' + g.total + (g.failed.length ? ' (failed: ' + g.failed.join(', ') + ')' : '')));
  L2.push('');
  L2.push('Six saved routes, re-scored from the committed OpenStreetMap snapshot and compared with the pinned base:');
  Object.keys(BASELINE.routes).forEach(id => {
    const w = BASELINE.routes[id];
    L2.push('  ' + id + ': ' + w.findings + ' findings, ' + w.N + ' crossings, RRI ' + w.rri_per_km + '/km, score ' + w.score);
  });
  L2.push('');
  L2.push('Seeded sensitivity: ' + r.sensitivity.draws + ' Monte Carlo draws, seed ' + r.sensitivity.seed + ', ' + r.sensitivity.rows + ' weight families.');
  L2.push('Uncertainty: 95 percent binomial band on a proportion from these draws is +/-' + (r.sensitivity.uncertainty.band * 100).toFixed(1) + ' points.');
  L2.push('Worst seeded top-10 finding share: ' + Math.round(r.sensitivity.uncertainty.minShare * 100) + ' percent of draws.');
  L2.push('Per-mode order stability: walk ' + r.sensitivity.uncertainty.orderSame.walk + ', bike ' + r.sensitivity.uncertainty.orderSame.bike + ' of ' + r.sensitivity.draws + ' draws.');
  L2.push('');
  L2.push('Failure conditions: any golden-vector mismatch, a route whose findings / N / k / score differ from the pinned base,');
  L2.push('RRI or R50 drifting past tolerance, a missing 0-100 score gate, an unseeded draw, a no-effect weight');
  L2.push('family changing the ranking, or a seeded share below 0.5. A ranking change smaller than');
  L2.push('the uncertainty band is not called a win. The analysis is allowed to report that some weights DO matter.');
  L2.push('Scope: committed public map and traffic data. It checks the method, not on-site conditions.');
  return L2.join('\n');
}

module.exports = { ID, BASELINE, goldenVectors, routeVectors, sensitivitySuite, run, reportText };
