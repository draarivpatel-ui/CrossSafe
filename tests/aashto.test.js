// AASHTO stopping sight distance, MUTCD clearance and Tefft severity planning curves
// (js/aashto.js). Golden vectors, exactness, monotonicity, fail-closed inputs.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/aashto.js');

const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 1e-9 : tol);

// ---- ssdUs golden vectors: d = 1.47*V*t + V^2/(30*(f+G)) ----
for (const [v, t, f, g, want] of [
  [60, 2.5, A.AASHTO_F, 0, 565.5],
  [35, 2.5, A.AASHTO_F, 0, 246.02],
  [25, 2.5, A.AASHTO_F, 0, 151.77],
  [45, 2.5, A.AASHTO_F, 0, 359.44],
  [30, 2.5, A.AASHTO_F, -0.06, 214.48],
  [30, 2.5, A.AASHTO_F, 0.06, 183.81],
  [40, 1.0, A.AASHTO_F, 0, 212.13],
  [20, 2.5, 0.30, 0, 117.94],
  [50, 2.5, 0.60, 0, 322.64],
]) {
  test(`AA1 ssdUs(${v} mph, t=${t}, f=${f.toFixed(3)}, G=${g}) = ${want} ft`, () => {
    const d = A.ssdUs(v, { reaction_s: t, f, grade: g });
    assert.ok(near(d.total_ft, want, 0.02), `got ${d.total_ft}`);
    assert.ok(near(d.reaction_ft + d.braking_ft, d.total_ft, 1e-9));
  });
}

// Formula exactness at every speed 5..70 mph step 5: no magic, the formula itself.
for (let v = 5; v <= 70; v += 5) {
  test(`AA2 ssdUs(${v}) = 1.47*V*2.5 + V^2/(30*f) exactly`, () => {
    const d = A.ssdUs(v, {});
    const want = 1.47 * v * A.AASHTO_T_R + (v * v) / (30 * A.AASHTO_F);
    assert.ok(near(d.total_ft, want, 1e-9));
    assert.ok(near(d.reaction_ft, 1.47 * v * A.AASHTO_T_R));
    assert.ok(near(d.braking_ft, (v * v) / (30 * A.AASHTO_F)));
    assert.ok(near(d.f_eff, A.AASHTO_F));
  });
}

test('AA3 ssdUs monotonic in speed over 5-70 mph at every surface', () => {
  for (const k of Object.keys(A.SURFACES)) {
    let prev = -Infinity;
    for (let v = 5; v <= 70; v++) {
      const d = A.ssdUs(v, { f: A.SURFACES[k].f });
      assert.ok(d.total_ft > prev, `${k} v=${v}: ${d.total_ft} <= ${prev}`);
      prev = d.total_ft;
    }
  }
});

// Grade monotonicity at each speed: SSD strictly decreases as grade rises (downhill is worse).
for (const v of [15, 25, 35, 45, 55, 65]) {
  test(`AA4 ssdUs strictly decreases as grade rises -12% -> +12% at ${v} mph`, () => {
    let prev = Infinity;
    for (let g = -12; g <= 12; g += 2) {
      const d = A.ssdUs(v, { grade: g / 100 });
      assert.ok(d.total_ft < prev, `g=${g}: ${d.total_ft} >= ${prev}`);
      prev = d.total_ft;
    }
  });
}

test('AA5 wet < design < dry friction ordering lengthens SSD at every speed', () => {
  for (const v of [20, 35, 50]) {
    const dry = A.ssdUs(v, { f: A.SURFACES.dry.f }).total_ft;
    const des = A.ssdUs(v, { f: A.SURFACES.design.f }).total_ft;
    const wet = A.ssdUs(v, { f: A.SURFACES.wet.f }).total_ft;
    assert.ok(dry < des && des < wet, `v=${v}: ${dry}/${des}/${wet}`);
  }
});

test('AA6 ssdUs fails closed on bad input or a grade the friction cannot hold', () => {
  for (const args of [[NaN], [-5], [30, { reaction_s: -1 }], [30, { f: 0 }], [30, { f: -0.1 }], [30, { grade: -0.40 }], [Infinity], ['x']]) {
    assert.equal(A.ssdUs(...args), null, JSON.stringify(args));
  }
});

test('AA7 ssdUs reaction term is exactly 1.47*V*t at several (V, t)', () => {
  for (const [v, t] of [[25, 2.5], [45, 1.0], [60, 3.0], [30, 0.5]]) {
    const d = A.ssdUs(v, { reaction_s: t });
    assert.ok(near(d.reaction_ft, 1.47 * v * t));
    assert.ok(near(d.braking_ft, (v * v) / (30 * A.AASHTO_F), 1e-9));
  }
});

// Metric golden vectors (d = 0.278*V*t + V^2/(254*(f+G))) and parity with ssdUs within ~1%.
for (const [kmh, want] of [[100, 182.69], [50, 63.05], [80, 128.04], [30, 31.04]]) {
  test(`AA8 ssdMetric(${kmh} km/h) = ${want} m`, () => {
    const d = A.ssdMetric(kmh, {});
    assert.ok(near(d.total_m, want, 0.05), `got ${d.total_m}`);
    assert.ok(near(d.reaction_m + d.braking_m, d.total_m, 1e-9));
  });
}

for (const mph of [20, 35, 50, 60]) {
  test(`AA9 metric/US parity within 1% at ${mph} mph`, () => {
    const us = A.ssdUs(mph, {}).total_ft;
    const m = A.ssdMetric(mph * 1.609344, {}).total_m;
    assert.ok(Math.abs(m - us * 0.3048) / (us * 0.3048) < 0.01, `${mph}: ${m} vs ${us * 0.3048}`);
  });
}

test('AA10 ssdMetric fails closed like ssdUs', () => {
  for (const args of [[-1], [NaN], [50, { grade: -0.5 }], [50, { f: 0 }], ['x']]) {
    assert.equal(A.ssdMetric(...args), null);
  }
});

test('AA11 unit conversions are exact definitions', () => {
  assert.equal(A.ftToM(1), 0.3048);
  assert.ok(near(A.mphToKmh(60), 96.56064, 1e-9));
  assert.equal(A.ftToM(NaN), null);
  assert.equal(A.mphToKmh(undefined), null);
});

// ---- MUTCD clearance ----
for (const [w, fps, want] of [[35, 3.5, 10], [48, 3.0, 16], [24, 3.5, 6.857142], [60, 3.5, 17.142857], [12.25, 3.5, 3.5], [9, 3.0, 3]]) {
  test(`AA12 crossingS(${w} ft / ${fps} ft/s) = ${want} s`, () => {
    assert.ok(near(A.crossingS(w, fps), want, 1e-4), `got ${A.crossingS(w, fps)}`);
  });
}

for (let w = 8; w <= 120; w += 8) {
  test(`AA13 crossingS(${w} ft) at 3.5 ft/s = ${(w / 3.5).toFixed(4)} s, strictly increasing`, () => {
    assert.ok(near(A.crossingS(w, 3.5), w / 3.5, 1e-12));
    if (w > 8) assert.ok(A.crossingS(w, 3.5) > A.crossingS(w - 8, 3.5));
  });
}

test('AA14 crossingS fails closed on non-positive or non-finite input', () => {
  for (const [w, f] of [[0, 3.5], [-1, 3.5], [35, 0], [35, -1], [NaN, 3.5], [35, NaN], ['x', 3.5]]) {
    assert.equal(A.crossingS(w, f), null);
  }
});

test('AA15 slower walk mode takes strictly longer at every width', () => {
  for (const w of [10, 30, 60, 90, 120]) {
    assert.ok(A.crossingS(w, A.WALK_MODES.senior.fps) > A.crossingS(w, A.WALK_MODES.standard.fps), `w=${w}`);
  }
});

// ---- Tefft curves ----
for (const [v, p] of A.FATALITY_PTS) {
  test(`AA16 fatalityRisk(${v} mph) within 4 pts of published ${p}`, () => {
    assert.ok(Math.abs(A.fatalityRisk(v) - p) <= 0.04, `got ${A.fatalityRisk(v)}`);
  });
}
for (const [v, p] of A.SEVERE_PTS) {
  test(`AA17 severeRisk(${v} mph) within 3.5 pts of published ${p}`, () => {
    assert.ok(Math.abs(A.severeRisk(v) - p) <= 0.035, `got ${A.severeRisk(v)}`);
  });
}
for (let v = 0; v <= 90; v += 5) {
  test(`AA18 risk bounds at ${v} mph: both curves in [0,1] and non-decreasing`, () => {
    const f = A.fatalityRisk(v), s = A.severeRisk(v);
    assert.ok(f >= 0 && f <= 1 && s >= 0 && s <= 1);
    if (v > 0) {
      assert.ok(f >= A.fatalityRisk(v - 5), 'fatality not non-decreasing');
      assert.ok(s >= A.severeRisk(v - 5), 'severe not non-decreasing');
    }
    assert.ok(s > f, `severe ${s} should exceed fatality ${f}`);
  });
}
test('AA19 risk curves asymptotic, never NaN at extremes', () => {
  assert.ok(A.fatalityRisk(200) <= 1 && A.fatalityRisk(200) > 0.999);
  assert.ok(A.fatalityRisk(-50) >= 0 && A.fatalityRisk(-50) < 0.001);
  assert.ok(A.severeRisk(200) <= 1 && A.severeRisk(-50) >= 0);
});
test('AA20 risk curves return null on non-numeric input', () => {
  for (const fn of [A.fatalityRisk, A.severeRisk]) {
    for (const v of [NaN, undefined, null, 'x', {}]) assert.equal(fn(v), null);
  }
});
test('AA21 logistic fit is deterministic: refitting the points reproduces the constants', () => {
  const f2 = A.fitLogistic(A.FATALITY_PTS);
  assert.ok(near(f2.a, A.T_F.a, 1e-12) && near(f2.b, A.T_F.b, 1e-12));
  const s2 = A.fitLogistic(A.SEVERE_PTS);
  assert.ok(near(s2.a, A.T_S.a, 1e-12) && near(s2.b, A.T_S.b, 1e-12));
});
test('AA22 logistic() is overflow-safe at huge |z| and exact at 0', () => {
  assert.equal(A.logistic(0, 1, 1e9), 1);
  assert.equal(A.logistic(0, 1, -1e9), 0);
  assert.equal(A.logistic(0, 0, 5), 0.5);
});

// ---- scenario validation ----
test('AA23 normScenario({}) fills every field with the defaults', () => {
  assert.deepEqual(A.normScenario({}), A.DEFAULT_STATE);
  assert.deepEqual(A.normScenario(), A.DEFAULT_STATE);
});
for (const [k, v] of [['speed_mph', 0], ['speed_mph', 500], ['width_ft', 1], ['width_ft', 999], ['grade_pct', -50], ['reaction_s', 0], ['sight_ft', 5], ['budget_usd', -1]]) {
  test(`AA24 normScenario rejects ${k}=${v} with a named-field error`, () => {
    assert.throws(() => A.normScenario({ [k]: v }), new RegExp(`scenario\\.${k}`));
  });
}
test('AA25 normScenario rejects bad enums and unknown/duplicate selections', () => {
  assert.throws(() => A.normScenario({ surface: 'gravel' }), /surface/);
  assert.throws(() => A.normScenario({ walk_mode: 'sprint' }), /walk_mode/);
  assert.throws(() => A.normScenario({ selected: ['nope'] }), /unknown countermeasure/);
  assert.throws(() => A.normScenario({ selected: ['lpi', 'lpi'] }), /twice/);
  assert.throws(() => A.normScenario({ selected: 'lpi' }), /array/);
});
test('AA26 normalizeSelection returns catalog order regardless of input order', () => {
  assert.deepEqual(A.normalizeSelection(['rrfb', 'lpi', 'curb']), ['lpi', 'curb', 'rrfb']);
  assert.deepEqual(A.normalizeSelection([]), []);
  assert.deepEqual(A.normalizeSelection(null), []);
});
test('AA27 LIMITS match the page control ranges', () => {
  assert.deepEqual(A.LIMITS.speed_mph, [5, 70]);
  assert.deepEqual(A.LIMITS.width_ft, [8, 120]);
  assert.deepEqual(A.LIMITS.grade_pct, [-15, 15]);
  assert.deepEqual(A.LIMITS.sight_ft, [10, 2000]);
});

test('AA28 a fully removed crossing width is zero seconds, never an inconsistent n/a', () => {
  const a = A.analyze({ width_ft: 8 }, ['curb']); // curb extensions remove 16 ft in the planning model
  assert.equal(a.package.width_ft, 0);
  assert.equal(a.package.clearance_s, 0);
  assert.equal(a.package.exposure_s, 0);
});

test('AA29 normScenario fails safe on null, undefined and non-object input', () => {
  assert.deepEqual(A.normScenario(null), A.DEFAULT_STATE);
  assert.deepEqual(A.normScenario(undefined), A.DEFAULT_STATE);
  assert.deepEqual(A.normScenario('strict'), A.DEFAULT_STATE);
  assert.deepEqual(A.normScenario(42), A.DEFAULT_STATE);
  assert.deepEqual(A.normScenario(true), A.DEFAULT_STATE);
});
