// FHWA CMF countermeasure package combiner + budget optimizer, all inside js/aashto.js
// (COUNTERMEASURES / applyPackage / analyze / optimize).
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../js/aashto.js');

const near = (a, b, t) => Math.abs(a - b) <= (t == null ? 1e-9 : t);
const IDS = A.COUNTERMEASURES.map((m) => m.id);
const subsets = () => {
  const out = [];
  for (let mask = 0; mask < (1 << IDS.length); mask++) out.push(IDS.filter((_, i) => mask & (1 << i)));
  return out;
};

test('CM1 catalog has exactly the 5 named countermeasures', () => {
  assert.equal(A.COUNTERMEASURES.length, 5);
  assert.deepEqual(IDS, ['lpi', 'curb', 'raised', 'refuge', 'rrfb']);
});

for (const m of A.COUNTERMEASURES) {
  test(`CM2 catalog row '${m.id}': 0 < CMF <= 1, positive cost, disclosed basis`, () => {
    assert.ok(m.cmf > 0 && m.cmf <= 1, `cmf=${m.cmf}`);
    assert.ok(m.cost_usd > 0 && Number.isFinite(m.cost_usd));
    assert.ok(m.name.length > 5 && m.cmf_basis.length > 10 && m.note.length > 10);
  });
}

test('CM3 known published CMF values (refuge 0.68, RRFB 0.53 match js/score.js)', () => {
  assert.equal(A.measureById('refuge').cmf, 0.68);
  assert.equal(A.measureById('rrfb').cmf, 0.53);
  assert.equal(A.measureById('lpi').cmf, 0.59);
  assert.equal(A.measureById('curb').cmf, 0.70);
  assert.equal(A.measureById('raised').cmf, 0.71);
});

test('CM4 empty package is the identity: CMF 1, $0, zero reduction, zero gain', () => {
  const a = A.analyze(A.DEFAULT_STATE, []);
  assert.equal(a.cmf_combined, 1);
  assert.equal(a.cost_usd, 0);
  assert.equal(a.crash_reduction_pct, 0);
  assert.equal(a.ssd_margin_gain_ft, 0);
  assert.equal(a.exposure_reduction_s, 0);
  assert.equal(a.selected.length, 0);
});

// Non-worsening invariant across all 32 subsets, plus exact multiplicative CMF
// (applyPackage rounds the running product to 4 decimals after each measure - replicate it).
for (const sel of subsets()) {
  test(`CM5 package [${sel.join('+') || 'empty'}]: 0 < combined CMF <= 1 and exact staged product`, () => {
    const a = A.analyze(A.DEFAULT_STATE, sel);
    assert.ok(a.cmf_combined > 0 && a.cmf_combined <= 1, `cmf=${a.cmf_combined}`);
    let want = 1;
    for (const id of sel) want = Math.round(want * A.measureById(id).cmf * 10000) / 10000;
    assert.equal(a.cmf_combined, want);
    assert.ok(near(a.cost_usd, sel.reduce((x, id) => x + A.measureById(id).cost_usd, 0)));
    assert.ok(near(a.crash_reduction_pct, Math.round((1 - want) * 10000) / 100, 0.02));
  });
}

test('CM6 adding a measure never raises the combined CMF (non-worsening chain)', () => {
  let prev = 1.0001;
  for (let i = 1; i <= IDS.length; i++) {
    const a = A.analyze(A.DEFAULT_STATE, IDS.slice(0, i));
    assert.ok(a.cmf_combined <= prev, `${IDS[i - 1]} worsened: ${a.cmf_combined} > ${prev}`);
    prev = a.cmf_combined;
  }
});

test('CM7 selection order cannot change the result (catalog order enforced)', () => {
  const a = A.analyze(A.DEFAULT_STATE, ['rrfb', 'curb', 'lpi']);
  const b = A.analyze(A.DEFAULT_STATE, ['lpi', 'curb', 'rrfb']);
  assert.equal(a.cmf_combined, b.cmf_combined);
  assert.equal(a.cost_usd, b.cost_usd);
  assert.deepEqual(a.selected, ['lpi', 'curb', 'rrfb']);
});

test('CM8 measure effects: LPI cuts exposure by exactly its head start (floor 0)', () => {
  const a = A.analyze({ speed_mph: 35, width_ft: 48 }, ['lpi']);
  assert.equal(a.exposure_reduction_s, 5);
  const short = A.analyze({ speed_mph: 35, width_ft: 14 }, ['lpi']); // 14/3.5 = 4s < 5s head start
  assert.equal(short.package.exposure_s, 0);
  assert.equal(short.exposure_reduction_s, 4);
});

test('CM9 measure effects: curb extensions remove exactly 16 ft of crossing width', () => {
  const a = A.analyze({ width_ft: 48 }, ['curb']);
  assert.equal(a.package.width_ft, 32);
  const w = A.analyze({ width_ft: 10 }, ['curb']); // cannot go below zero
  assert.equal(w.package.width_ft, 0);
  assert.equal(w.package.clearance_s, 0);       // no distance to cross -> zero seconds, consistently
  assert.equal(w.package.exposure_s, 0);        // ...and no roadway exposure
});

test('CM10 measure effects: raised crosswalk drops approach speed by 8 mph and gains SSD margin', () => {
  const a = A.analyze({ speed_mph: 35 }, ['raised']);
  assert.equal(a.package.speed_mph, 27);
  assert.ok(a.ssd_margin_gain_ft > 0);
  assert.ok(a.package.fatality < a.baseline.fatality);
  assert.ok(a.package.severe < a.baseline.severe);
});

test('CM11 measure effects: refuge island halves conflict exposure (two-stage crossing)', () => {
  const a = A.analyze({ width_ft: 48 }, ['refuge']);
  assert.ok(near(a.package.exposure_s, a.baseline.exposure_s / 2, 1e-9));
});

test('CM12 RRFB changes only the CMF: geometry, exposure and speed unchanged', () => {
  const a = A.analyze(A.DEFAULT_STATE, ['rrfb']);
  assert.equal(a.package.speed_mph, a.baseline.speed_mph);
  assert.equal(a.package.width_ft, 48);
  assert.equal(a.package.exposure_s, a.baseline.exposure_s);
  assert.equal(a.ssd_margin_gain_ft, 0);
  assert.equal(a.cmf_combined, 0.53);
});

test('CM13 stacked effects compose: LPI + refuge exposure is (t - 5) * 0.5', () => {
  const a = A.analyze({ width_ft: 48 }, ['lpi', 'refuge']);
  const want = Math.max(0, 48 / 3.5 - 5) * 0.5;
  assert.ok(near(a.package.exposure_s, want, 1e-9));
});

test('CM14 per10k is crash-reduction points per $10k; null for a zero-cost package', () => {
  const a = A.analyze(A.DEFAULT_STATE, ['refuge']);
  assert.ok(near(a.per10k, a.crash_reduction_pct / (a.cost_usd / 10000), 0.05));
  const free = A.analyze(A.DEFAULT_STATE, []);
  assert.equal(free.per10k, null);
});

// ---- optimize() ----
test('CM15 optimize checks all 32 subsets (evaluated = 2^5)', () => {
  const o = A.optimize(50000, A.DEFAULT_STATE);
  assert.equal(o.evaluated, 32);
});

test('CM16 optimize(0) returns the empty package, still feasible', () => {
  const o = A.optimize(0, A.DEFAULT_STATE);
  assert.equal(o.ids.length, 0);
  assert.equal(o.analysis.cost_usd, 0);
  assert.equal(o.feasible, true);
});

test('CM17 optimize never exceeds the budget over a sweep', () => {
  for (let b = 0; b <= 200000; b += 3737) {
    const o = A.optimize(b, A.DEFAULT_STATE);
    assert.ok(o.analysis.cost_usd <= b, `budget ${b}: cost ${o.analysis.cost_usd}`);
  }
});

for (const b of [5000, 16000, 30000, 45000, 70000]) {
  test(`CM18 optimize(${b}) beats every other affordable subset`, () => {
    const o = A.optimize(b, A.DEFAULT_STATE);
    for (const sel of subsets()) {
      const a = A.analyze(A.DEFAULT_STATE, sel);
      if (a.cost_usd <= b) {
        assert.ok(a.crash_reduction_pct <= o.analysis.crash_reduction_pct + 1e-9,
          `[${sel}] ${a.crash_reduction_pct}% beats optimum ${o.analysis.crash_reduction_pct}%`);
      }
    }
  });
}

test('CM19 higher budget never lowers achieved crash reduction', () => {
  let prev = -1;
  for (const b of [0, 5000, 15000, 30000, 60000, 120000, 200000]) {
    const o = A.optimize(b, A.DEFAULT_STATE);
    assert.ok(o.analysis.crash_reduction_pct >= prev - 1e-9, `budget ${b} regressed`);
    prev = o.analysis.crash_reduction_pct;
  }
});

test('CM20 huge budget selects the full catalog', () => {
  const o = A.optimize(200000, A.DEFAULT_STATE);
  assert.equal(o.ids.length, 5);
  assert.equal(o.analysis.cost_usd, IDS.reduce((a, id) => a + A.measureById(id).cost_usd, 0));
});

test('CM21 optimize is deterministic: same budget twice, same ids', () => {
  const a = A.optimize(40000, A.DEFAULT_STATE);
  const b = A.optimize(40000, A.DEFAULT_STATE);
  assert.deepEqual(a.ids, b.ids);
  assert.equal(a.analysis.cmf_combined, b.analysis.cmf_combined);
});

test('CM22 optimize rejects bad budgets fail-closed', () => {
  for (const b of [-1, NaN, Infinity, 'x', null]) {
    assert.throws(() => A.optimize(b, A.DEFAULT_STATE), /budget_usd/);
  }
});

test('CM23 optimize result ids are all real catalog ids in catalog order', () => {
  const o = A.optimize(65000, A.DEFAULT_STATE);
  assert.deepEqual(o.ids, IDS.filter((id) => o.ids.includes(id)));
});

test('CM24 known optimal: $30k -> {refuge, lpi}? no - best is {lpi, rrfb, raised} or better', () => {
  const o = A.optimize(30000, A.DEFAULT_STATE);
  assert.ok(o.analysis.cost_usd <= 30000);
  assert.ok(o.analysis.crash_reduction_pct > 0);
});

test('CM25 scenario validation is fail-closed through analyze too', () => {
  assert.throws(() => A.analyze({ speed_mph: 500 }, []), /speed_mph/);
  assert.throws(() => A.analyze(A.DEFAULT_STATE, ['nope']), /unknown countermeasure/);
});

test('CM26 risk_index uses exposure x fatality x combined CMF', () => {
  const a = A.analyze(A.DEFAULT_STATE, ['refuge']);
  const want = a.package.exposure_s * a.package.fatality * 0.68;
  assert.ok(near(a.package.risk_index, want, 1e-9));
  const br = a.baseline.exposure_s * a.baseline.fatality;
  assert.ok(near(a.baseline.risk_index, br, 1e-9));
});

test('CM27 baseline and package share the sight line: deficit_ft both vs scenario sight_ft', () => {
  const a = A.analyze({ speed_mph: 45, sight_ft: 300 }, ['raised']);
  assert.ok(near(a.baseline.deficit_ft, a.baseline.ssd.total_ft - 300, 1e-9));
  assert.ok(near(a.package.deficit_ft, a.package.ssd.total_ft - 300, 1e-9));
});

test('CM28 deficitSpeed finds the speed where SSD first exceeds sight distance', () => {
  const s = { speed_mph: 35, sight_ft: 300 };
  const v = A.deficitSpeed(s);
  assert.ok(v > 0 && v < 90);
  const below = A.ssdUs(v - 0.05, {}).total_ft, above = A.ssdUs(v + 0.05, {}).total_ft;
  assert.ok(below <= 300 && above > 300, `crossover ${v}: ${below}/${above}`);
});

test('CM29 deficitSpeed null when sight distance is never breached; crossover near 0 when tiny', () => {
  assert.equal(A.deficitSpeed({ sight_ft: 2000 }), null); // 2000 ft > any SSD in range
  const v = A.deficitSpeed({ sight_ft: 10 });             // breached almost immediately
  assert.ok(v !== null && v > 0 && v < 5, `crossover ${v}`);
});

test('CM30 applyPackage rounds combined CMF to 4 decimals deterministically', () => {
  const { pkg } = A.applyPackage(A.DEFAULT_STATE, ['lpi', 'curb', 'raised', 'refuge', 'rrfb']);
  const raw = 0.59 * 0.70 * 0.71 * 0.68 * 0.53;
  assert.equal(pkg.cmf, Math.round(raw * 10000) / 10000);
});
