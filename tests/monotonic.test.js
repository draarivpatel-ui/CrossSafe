// Scoring monotonicity and comparison-exactness checks (revamp, Nov 21, 2026). The risk score must
// move in one direction only as each input gets worse, and the same inputs must always give the same
// output (deterministic, no clock, no randomness). SYNTHETIC fixtures (ids >= 9e12).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const L = require('../js/logic.js');
const S = require('../js/score.js');
const R50 = require('../js/r50.js');
const X = require('../js/sensitivity.js');

const SNAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'osm-franklin.json'), 'utf8'));
const ID = 9000000000000;
const LAT0 = 45.5, LON0 = -122.58;
const way = (id, tags, geometry) => ({ type: 'way', id, tags, geometry });
const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });

test('M1 vFromMph is non-decreasing across 0-70 mph and hits the Tefft anchor points', () => {
  let prev = -Infinity;
  for (let mph = 0; mph <= 70; mph += 0.5) {
    const v = S.vFromMph(mph);
    assert.ok(v >= prev, `vFromMph(${mph}) = ${v} < ${prev}`);
    prev = v;
  }
  assert.equal(S.vFromMph(23), 0.31);
  assert.equal(S.vFromMph(35), 1.0);
  assert.equal(S.vFromMph(55), 2.6);
});

test('M2 vFromMph clamps outside the table: below 23 mph holds 0.31, above 55 mph holds 2.6', () => {
  assert.equal(S.vFromMph(0), 0.31);
  assert.equal(S.vFromMph(-5), 0.31);
  assert.equal(S.vFromMph(80), 2.6);
  assert.equal(S.vFromMph(999), 2.6);
});

test('M3 vFromMph interpolates inside every segment (linear between the pinned points)', () => {
  // midpoint 24 -> mean of 0.31 and 0.41
  assert.equal(S.vFromMph(24), 0.36);
  // midpoint 47.5 -> mean of 1.83 and 2.31
  assert.equal(S.vFromMph(47.5), 2.07);
});

test('M4 parseMph: "mph" units pass through, bare numbers and km/h convert, junk is null', () => {
  assert.equal(S.parseMph('30 mph'), 30);
  assert.equal(S.parseMph('55mph'), 55);
  assert.equal(S.parseMph('30'), 18.6); // bare = km/h in OSM
  assert.equal(S.parseMph('50 km/h'), 31.1);
  assert.equal(S.parseMph('50kmh'), 31.1);
  assert.equal(S.parseMph('walk'), null);
  assert.equal(S.parseMph(''), null);
  assert.equal(S.parseMph(null), null);
  assert.equal(S.parseMph('15 mph school zone'), null); // not the simple form -> unknown, never guessed
});

test('M5 T band is non-decreasing in AADT with the documented break points', () => {
  const tags = { highway: 'trunk', name: 'Test Road' }; // trunk -> main lanes, matches a plain road name
  const at = (aadt) => S.crossingWeightByRoad(tags, [{ station: 'S1', road: 'Test Road', aadt, year: 2025 }]).T;
  assert.equal(at(1), 1.0);
  assert.equal(at(8999), 1.0);
  assert.equal(at(9000), 1.3);
  assert.equal(at(15000), 1.3);
  assert.equal(at(15001), 1.6);
  assert.ok(at(50000) >= at(9000) && at(9000) >= at(8999));
});

test('M5b crossingWeightByRoad: non-positive or invalid AADT reads as "traffic count unknown", matching logic.js crossingWeight', () => {
  // P2-1 fix: previously aadt=0 or aadt=-500 returned T=1.0 (lowest band, fail-open) and
  // aadt=NaN returned T=1.6 (highest band), both with NO flag. logic.js crossingWeight treats
  // the same inputs as { weight: null, reason: 'traffic count unknown' }. The score.js path
  // now filters out stations with aadt <= 0 or invalid, so they read as "unknown" (T=1.3 + flag).
  const tags = { highway: 'trunk', name: 'Test Road' };
  const at = (aadt) => S.crossingWeightByRoad(tags, [{ station: 'S1', road: 'Test Road', aadt, year: 2025 }]);

  // aadt=0: was T=1.0 (lowest band, fail-open), now "unknown"
  const zero = at(0);
  assert.equal(zero.T, 1.3, 'aadt=0 reads as unknown (T=1.3), not lowest band');
  assert.ok(zero.flags.includes('traffic count unknown'), 'aadt=0 carries the unknown flag');
  assert.equal(zero.station, null, 'aadt=0 station is null');

  // aadt=-500: was T=1.0 (lowest band, fail-open), now "unknown"
  const neg = at(-500);
  assert.equal(neg.T, 1.3, 'aadt=-500 reads as unknown (T=1.3), not lowest band');
  assert.ok(neg.flags.includes('traffic count unknown'), 'aadt=-500 carries the unknown flag');

  // aadt=NaN: was T=1.6 (highest band!), now "unknown"
  const nan = at(NaN);
  assert.equal(nan.T, 1.3, 'aadt=NaN reads as unknown (T=1.3), not highest band');
  assert.ok(nan.flags.includes('traffic count unknown'), 'aadt=NaN carries the unknown flag');

  // Valid positive aadt still works as before (M5 contract preserved).
  assert.equal(at(1).T, 1.0, 'aadt=1 still reads as lowest band');
  assert.equal(at(50000).T, 1.6, 'aadt=50000 still reads as highest band');
  assert.ok(!at(50000).flags.includes('traffic count unknown'), 'valid aadt has no unknown flag');
});

test('M6 score100 is non-decreasing in route RRI, bounded [0,100], refuses bad input', () => {
  const summary = { show_score: true, r50: 5.57 };
  let prev = -1;
  for (const rri of [0, 1, 2.5, 5.57, 10, 25, 50, 100, 500, 1e6]) {
    const s = R50.score100(rri, summary);
    assert.ok(s >= prev && s >= 0 && s <= 100, `score100(${rri}) = ${s}`);
    prev = s;
  }
  for (const bad of [-0.01, -5, NaN, Infinity, -Infinity, null, undefined, 'x']) {
    assert.equal(R50.score100(bad, summary), null, `score100(${bad}) must be null`);
  }
  assert.equal(R50.score100(5, null), null);
  assert.equal(R50.score100(5, { show_score: false, r50: 5.57 }), null);
  assert.equal(R50.score100(5, { show_score: true, r50: 0 }), null);
});

test('M7 score100 ordering: a riskier route never shows a lower score for the same R50', () => {
  const summary = { show_score: true, r50: 8.64 };
  const safer = R50.score100(5, summary), riskier = R50.score100(12, summary);
  assert.ok(riskier > safer, `${riskier} should be > ${safer}`);
  assert.equal(R50.score100(8.64, summary), 50); // the median reference route is score 50 by definition
});

test('M8 gapScore is non-increasing as uncovered metres grow; clamps at 0', () => {
  let prev = Infinity;
  for (const gap of [0, 100, 250, 500, 999, 1000, 1001, 5000]) {
    const s = L.gapScore({ walk_m: 1000, gap_m: gap }).score;
    assert.ok(s <= prev && s >= 0 && s <= 100, `gap ${gap} -> ${s}`);
    prev = s;
  }
  assert.equal(L.gapScore({ walk_m: 1000, gap_m: -50 }).score, 100); // negative gap is clamped to covered
});

test('M9 crossing weight log10(AADT)/5 is non-decreasing in AADT', () => {
  const p = [LAT0, LON0];
  const w = (aadt) => L.crossingWeight(p, [{ lat: LAT0, lon: LON0, aadt }]).weight;
  let prev = -Infinity;
  for (const aadt of [1, 10, 100, 1000, 10000, 100000]) {
    assert.ok(w(aadt) >= prev, `aadt ${aadt}`);
    prev = w(aadt);
  }
  assert.equal(L.crossingWeight(p, [{ lat: LAT0, lon: LON0, aadt: -10 }]).weight, null); // invalid data -> unknown
});

test('M10 lane count: more lanes -> higher N factor (nFromLanes via scoreAtGrade)', () => {
  const roadGeom = [[LAT0, LON0 - 0.002], [LAT0, LON0 + 0.002]];
  const crossingNode = node(ID + 1, LAT0, LON0, { highway: 'crossing', crossing: 'marked' });
  const nFor = (lanes) => {
    const snap = { elements: [way(ID + 2, { highway: 'residential', lanes: String(lanes) }, roadGeom), crossingNode] };
    return S.scoreAtGrade(snap, ID + 2, [LAT0, LON0]).N;
  };
  const n2 = nFor(2), n4 = nFor(4), n6 = nFor(6), n8 = nFor(8);
  assert.ok(n2 <= n4 && n4 <= n6 && n6 <= n8, `N ${n2}/${n4}/${n6}/${n8}`);
  assert.equal(n6, 3); // capped at 3
  assert.equal(n8, 3);
});

test('M11 crossing control ordering: signalized < marked < unmarked < no mapped crossing', () => {
  const roadGeom = [[LAT0, LON0 - 0.002], [LAT0, LON0 + 0.002]];
  const mkRoad = (id) => way(id, { highway: 'residential' }, roadGeom);
  const qFor = (tags) => {
    const snap = { elements: [mkRoad(ID + 2), node(ID + 1, LAT0, LON0, Object.assign({ highway: 'crossing' }, tags))] };
    return S.scoreAtGrade(snap, ID + 2, [LAT0, LON0]).Q;
  };
  const signal = qFor({ crossing: 'traffic_signals' });
  const marked = qFor({ crossing: 'marked' });
  const unmarked = qFor({ crossing: 'unmarked' });
  const none = S.scoreAtGrade({ elements: [mkRoad(ID + 2)] }, ID + 2, [LAT0, LON0]).Q;
  assert.ok(signal < marked && marked < unmarked && unmarked < none, `Q ${signal}/${marked}/${unmarked}/${none}`);
});

test('M12 stretch A points: worse class and more length never lower A (same G/V/M)', () => {
  // synthetic residential vs secondary, same geometry
  const geom = [[LAT0, LON0], [LAT0 + 0.005, LON0]];
  const aFor = (cls, len) => {
    const snap = { elements: [way(ID + 3, { highway: cls, sidewalk: 'no' }, geom)] };
    return S.scoreStretch(snap, ID + 3, { side: 'right', length_m: len }).A;
  };
  assert.ok(aFor('secondary', 100) > aFor('residential', 100));
  assert.ok(aFor('residential', 200) > aFor('residential', 100));
});

test('M13 same route scored twice is byte-identical (determinism)', () => {
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'routes', 'se-52nd-avenue-se-holgate-boulevard-walk.json'), 'utf8'));
  const a = JSON.stringify(require('../js/report.js').buildReport(SNAP, j, 'se-52nd-avenue-se-holgate-boulevard-walk', null));
  const b = JSON.stringify(require('../js/report.js').buildReport(SNAP, j, 'se-52nd-avenue-se-holgate-boulevard-walk', null));
  assert.equal(a, b);
});

test('M14 route comparison is exact: rri = total points / km, re-derived from its pieces', () => {
  const RT = require('../js/route.js');
  const j = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'routes', 'se-52nd-avenue-se-holgate-boulevard-walk.json'), 'utf8'));
  const r = RT.scoreRoute(SNAP, RT.fromGeoJSON(j.routes[0].geometry.coordinates), { mode: 'walk' });
  const raw = r.pieces.reduce((s, p) => s + (p.kind === 'stretch' ? p.A : p.K), 0);
  assert.ok(Math.abs(raw - r.raw) < 1e-9);
  assert.ok(Math.abs(r.rri - raw / (r.route_m / 1000)) < 1e-9);
  // safest vs shortest: per-km risk is the comparison unit, so a longer route can show the lower RRI
  for (const stem of require('../js/report.js').ROUTE_IDS) {
    const f = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'routes', `${stem}.json`), 'utf8'));
    const rr = RT.scoreRoute(SNAP, RT.fromGeoJSON(f.routes[0].geometry.coordinates), { mode: f.meta.mode });
    assert.ok(rr.rri > 0 && Number.isFinite(rr.rri), `${stem} rri`);
    assert.ok(rr.route_m > 0, `${stem} route_m`);
  }
});

test('M15 history weight is non-decreasing in crash severity sum (KABCO)', () => {
  const p = [LAT0, LON0];
  const mk = (sev) => ({ id: 'SYN', sev, lat: LAT0, lon: LON0 });
  assert.equal(S.historyWeight(p, []).H_crash, 0);
  assert.equal(S.historyWeight(p, [mk('O')]).H_crash, 1);   // 0.5
  assert.equal(S.historyWeight(p, [mk('C'), mk('C')]).H_crash, 2); // 2.0
  assert.equal(S.historyWeight(p, [mk('K')]).H_crash, 3);   // 5 -> capped tier 3
  assert.equal(S.historyWeight(p, [mk('K'), mk('A'), mk('K')]).H_crash, 3);
});

test('M16 sensitivity recompute honors the exact rounding of js/score.js (A and K to 0.001)', () => {
  const st = { kind: 'stretch', C: 0.6, G: 1.0, unknown: false, cls: 'secondary', L: 133.7, mph: 30, V: 0.67, assumed: false, H: 0, M: 1, way: 1, side: 'right', flags: [], finding: 'x' };
  const w = X.weights();
  const a = X.stretchA(st, w);
  assert.equal(a, Math.round((133.7 / 100) * 1.0 * 0.6 * 0.67 * 1 * 1000) / 1000);
  const cr = { kind: 'crossing', Q: 0.7, cmf: 1, N: 2.5, T: 1.3, tUnknown: true, mph: 30, V: 0.67, assumed: false, H: 0, M: 1, way: 1, node: 2, flags: [], text: 'x' };
  const k = X.crossingK(cr, w);
  assert.equal(k, Math.round(0.7 * 2.5 * 1.3 * 0.67 * 1 * 1000) / 1000);
});

test('M17 sensitivity weights change a crossing K monotonically (higher weight never lowers K)', () => {
  const cr = { kind: 'crossing', Q: 0.7, cmf: 1, N: 2.5, T: 1.3, tUnknown: true, mph: 30, V: 0.67, assumed: false, H: 0, M: 1, way: 1, node: 2, flags: [], text: 'x' };
  const k1 = X.crossingK(cr, X.weights({ Q_marked: 0.35 }));
  const k2 = X.crossingK(cr, X.weights({ Q_marked: 0.7 }));
  const k3 = X.crossingK(cr, X.weights({ Q_marked: 1.0 }));
  assert.ok(k1 <= k2 && k2 <= k3);
  const t1 = X.crossingK(cr, X.weights({ T_unknown: 1.0 }));
  const t2 = X.crossingK(cr, X.weights({ T_unknown: 1.6 }));
  assert.ok(t1 <= t2);
});
