// The in-page self-test suite (js/selftest.js): the same checks the browser runs from
// section#cross must themselves be green, deterministic, and honestly reported.
const test = require('node:test');
const assert = require('node:assert/strict');
const ST = require('../js/selftest.js');

test('ST1 run() returns a complete report: every check has id, group, name, verdict', () => {
  const r = ST.run();
  assert.ok(r.total >= 30, `only ${r.total} checks`);
  assert.equal(r.passed + r.failed, r.total);
  assert.equal(r.checks.length, r.total);
  for (const c of r.checks) {
    assert.ok(typeof c.id === 'string' && c.id.length > 2);
    assert.ok(typeof c.group === 'string' && c.group.length > 2);
    assert.ok(typeof c.name === 'string' && c.name.length > 5);
    assert.equal(typeof c.pass, 'boolean');
  }
});

test('ST2 every check passes in Node (the browser runs the identical pure functions)', () => {
  const r = ST.run();
  const failed = r.checks.filter((c) => !c.pass);
  assert.equal(r.failed, 0, `failing checks: ${failed.map((c) => c.id).join(', ')}`);
});

test('ST3 run() is deterministic: same checks, same order, same verdicts twice', () => {
  const a = ST.run(), b = ST.run();
  assert.deepEqual(a.checks.map((c) => [c.id, c.pass]), b.checks.map((c) => [c.id, c.pass]));
  assert.equal(a.total, b.total);
});

test('ST4 check ids are unique (a dup would hide a broken check)', () => {
  const ids = ST.run().checks.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('ST5 coverage: the suite exercises every required invariant family', () => {
  const ids = new Set(ST.run().checks.map((c) => c.id));
  for (const required of [
    'ssd_monotonic_speed', 'ssd_monotonic_grade', 'mutcd_35ft', 'mutcd_48ft_senior',
    'risk_bounds', 'risk_monotonic', 'cmf_never_worse', 'cmf_combined_bounds',
    'csv_injection', 'brief_tamper', 'brief_verify_ok',
    'sha_empty', 'sha_abc', 'sha_million_a', 'hash_roundtrip', 'hash_bad',
  ]) {
    assert.ok(ids.has(required), `missing check ${required}`);
  }
});

test('ST6 every group has at least 2 checks (no decorative one-off groups)', () => {
  const byGroup = {};
  for (const c of ST.run().checks) byGroup[c.group] = (byGroup[c.group] || 0) + 1;
  for (const [g, n] of Object.entries(byGroup)) assert.ok(n >= 2, `group ${g}: ${n}`);
  assert.ok(Object.keys(byGroup).length >= 8, 'expected at least 8 groups');
});

test('ST7 failed-check output would be informative (actual + expected both recorded)', () => {
  const r = ST.run();
  for (const c of r.checks) {
    assert.notEqual(c.actual, undefined, `${c.id} has no actual`);
    assert.notEqual(c.expected, undefined, `${c.id} has no expected`);
  }
});
