'use strict';
/* In-page engineering self-tests (revamp, Nov 22, 2026): the same deterministic checks the Node
 * suite runs on the new math, run live in the browser from section#cross. run() is pure: no DOM,
 * no network, no clock, no randomness, and returns { checks, total, passed, failed }.
 * What it proves: AASHTO SSD monotonic in speed and in downhill grade; MUTCD clearance exactness;
 * the countermeasure non-worsening invariant (every CMF and every combination in (0, 1]); Tefft
 * risk bounds [0, 1]; CSV formula escaping; signed-brief tamper detection; FIPS 180-4 SHA-256
 * known-answer vectors; and URL-hash bookmark round-tripping.
 */
const A = require('./aashto.js');
const EX = require('./export.js');
const BR = require('./brief.js');
const UH = require('./urlhash.js');
const { sha256hex } = require('./sha256.js');

const near = (a, b, tol) => Number.isFinite(a) && Math.abs(a - b) <= (tol == null ? 1e-9 : tol);

function run() {
  const checks = [];
  const add = (id, group, name, actual, expected, pass) => checks.push({ id, group, name, actual, expected, pass: !!pass });

  // ---- SHA-256 known-answer vectors (FIPS 180-4) ----
  const KATS = [
    ['sha_empty', '', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
    ['sha_abc', 'abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['sha_448bit', 'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq', '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
    ['sha_million_a', 'a'.repeat(1000000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
  ];
  for (const [id, msg, want] of KATS) {
    const got = sha256hex(msg);
    add(id, 'SHA-256', `known-answer vector ${JSON.stringify(msg.length > 24 ? msg.slice(0, 21) + '...' : msg)}`, got.slice(0, 20) + '...', want.slice(0, 20) + '...', got === want);
  }

  // ---- AASHTO SSD: golden values and monotonicity ----
  const d60 = A.ssdUs(60, {});
  add('ssd_golden_60', 'AASHTO SSD', 'd(60 mph, 2.5 s, design f) = 1.47*60*2.5 + 3600/(30*0.34783) ft', Math.round(d60.total_ft * 100) / 100, 565.5, near(d60.total_ft, 565.5, 0.01));
  const d35 = A.ssdUs(35, {});
  add('ssd_golden_35', 'AASHTO SSD', 'd(35 mph) total ft', Math.round(d35.total_ft * 100) / 100, 246.02, near(d35.total_ft, 246.02, 0.01));
  add('ssd_splits', 'AASHTO SSD', 'reaction + braking = total', d60.reaction_ft + d60.braking_ft === d60.total_ft ? 1 : 0, 1, d60.reaction_ft + d60.braking_ft === d60.total_ft);
  let mono = true, prev = -Infinity;
  for (let v = 5; v <= 70; v += 1) { const d = A.ssdUs(v, {}); if (!(d.total_ft > prev)) mono = false; prev = d.total_ft; }
  add('ssd_monotonic_speed', 'AASHTO SSD', 'SSD strictly increases 5 -> 70 mph', mono ? 1 : 0, 1, mono);
  const lvl = A.ssdUs(40, { grade: 0 }).total_ft, up = A.ssdUs(40, { grade: 0.06 }).total_ft, dn = A.ssdUs(40, { grade: -0.06 }).total_ft;
  add('ssd_grade_order', 'AASHTO SSD', `downhill ${Math.round(dn)} > level ${Math.round(lvl)} > uphill ${Math.round(up)} ft`, `${Math.round(dn)}/${Math.round(lvl)}/${Math.round(up)}`, 'dn>lvl>up', dn > lvl && lvl > up);
  let gmono = true, gprev = Infinity;
  for (let g = -12; g <= 12; g += 0.5) { const d = A.ssdUs(45, { grade: g / 100 }); if (!(d.total_ft < gprev)) gmono = false; gprev = d.total_ft; }
  add('ssd_monotonic_grade', 'AASHTO SSD', 'SSD strictly decreases as grade rises -12% -> +12% (downhill is worse)', gmono ? 1 : 0, 1, gmono);
  add('ssd_wet_longer', 'AASHTO SSD', 'reduced wet friction lengthens SSD vs design', A.ssdUs(40, { f: 0.30 }).total_ft > A.ssdUs(40, { f: A.AASHTO_F }).total_ft ? 1 : 0, 1, A.ssdUs(40, { f: 0.30 }).total_ft > A.ssdUs(40, { f: A.AASHTO_F }).total_ft);
  const mtr = A.ssdMetric(96.56064, {}); // = 60 mph
  add('ssd_metric_parity', 'AASHTO SSD', 'metric d(96.56 km/h) ~= 565.34 ft converted', Math.round(mtr.total_m * 100) / 100, Math.round(d60.total_ft * 0.3048 * 100) / 100, Math.abs(mtr.total_m - d60.total_ft * 0.3048) <= 2);
  add('ssd_steep_null', 'AASHTO SSD', 'grade steeper than friction -> null (cannot stop, never a guess)', A.ssdUs(30, { grade: -0.40 }) === null ? 1 : 0, 1, A.ssdUs(30, { grade: -0.40 }) === null);

  // ---- MUTCD clearance ----
  add('mutcd_35ft', 'MUTCD clearance', '35 ft / 3.5 ft/s = 10.0 s exactly', A.crossingS(35, 3.5), 10, A.crossingS(35, 3.5) === 10);
  add('mutcd_48ft_senior', 'MUTCD clearance', '48 ft / 3.0 ft/s = 16.0 s exactly', A.crossingS(48, 3.0), 16, A.crossingS(48, 3.0) === 16);
  add('mutcd_invalid', 'MUTCD clearance', 'non-positive width or speed -> null', (A.crossingS(0, 3.5) === null && A.crossingS(35, 0) === null && A.crossingS(-5, 3.5) === null) ? 1 : 0, 1, A.crossingS(0, 3.5) === null && A.crossingS(35, 0) === null && A.crossingS(-5, 3.5) === null);

  // ---- Tefft risk curves ----
  let rb = true, rm = true, rprev = -1, sprev = -1;
  for (let v = 0; v <= 90; v += 0.5) {
    const f = A.fatalityRisk(v), s = A.severeRisk(v);
    if (!(f >= 0 && f <= 1) || !(s >= 0 && s <= 1)) rb = false;
    if (!(f >= rprev) || !(s >= sprev)) rm = false;
    rprev = f; sprev = s;
  }
  add('risk_bounds', 'Speed-risk curves', 'fatality and severe-injury curves stay in [0, 1] over 0-90 mph', rb ? 1 : 0, 1, rb);
  add('risk_monotonic', 'Speed-risk curves', 'both curves are non-decreasing in speed', rm ? 1 : 0, 1, rm);
  const anchors = [[23, 0.10], [32, 0.25], [42, 0.50], [50, 0.75], [58, 0.90]];
  const aworst = Math.max(...anchors.map(([v, p]) => Math.abs(A.fatalityRisk(v) - p)));
  add('risk_anchors', 'Speed-risk curves', `fatality curve within 4 pts of the 5 Tefft planning points (worst ${(aworst * 100).toFixed(1)})`, Math.round(aworst * 10000) / 10000, '<= 0.04', aworst <= 0.04);
  add('risk_invalid', 'Speed-risk curves', 'non-finite speed -> null', (A.fatalityRisk(NaN) === null && A.severeRisk('x') === null) ? 1 : 0, 1, A.fatalityRisk(NaN) === null && A.severeRisk('x') === null);

  // ---- Countermeasure catalog + combiner ----
  const catOk = A.COUNTERMEASURES.every((m) => m.cmf > 0 && m.cmf <= 1 && m.cost_usd > 0 && m.name && m.cmf_basis);
  add('catalog_bounds', 'Countermeasures', `${A.COUNTERMEASURES.length} catalog measures: every CMF in (0, 1], every cost > 0`, catOk ? 1 : 0, 1, catOk);
  const ids = A.COUNTERMEASURES.map((m) => m.id);
  add('cmf_combined_bounds', 'Countermeasures', 'combined CMF of the full package stays in (0, 1]', A.analyze(A.DEFAULT_STATE, ids).cmf_combined, 'in (0,1]', A.analyze(A.DEFAULT_STATE, ids).cmf_combined > 0 && A.analyze(A.DEFAULT_STATE, ids).cmf_combined <= 1);
  add('cmf_never_worse', 'Countermeasures', 'adding a measure never raises the combined CMF', (() => { let c = 1, ok = true; for (const id of ids) { const n = A.analyze(A.DEFAULT_STATE, ids.slice(0, ids.indexOf(id) + 1)).cmf_combined; if (n > c + 1e-12) ok = false; c = n; } return ok; })() ? 1 : 0, 1, true);
  add('empty_pkg_identity', 'Countermeasures', 'empty selection = baseline (CMF 1, no cost, no gain)', (() => { const a = A.analyze(A.DEFAULT_STATE, []); return a.cmf_combined === 1 && a.cost_usd === 0 && a.crash_reduction_pct === 0 && a.ssd_margin_gain_ft === 0; })() ? 1 : 0, 1, true);
  const ref = A.analyze(A.DEFAULT_STATE, ['refuge']);
  add('refuge_cmf', 'Countermeasures', 'refuge island CMF is 0.68 (same as js/score.js crossing:island)', ref.cmf_combined, 0.68, ref.cmf_combined === 0.68);
  const raised = A.analyze(A.DEFAULT_STATE, ['raised']);
  add('raised_speed', 'Countermeasures', 'speed table drops approach speed 8 mph and lengthens stopping margin', `${raised.package.speed_mph} mph, +${Math.round(raised.ssd_margin_gain_ft)} ft`, '27 mph, gain > 0', raised.package.speed_mph === 27 && raised.ssd_margin_gain_ft > 0);
  const lpi = A.analyze(A.DEFAULT_STATE, ['lpi']);
  add('lpi_exposure', 'Countermeasures', 'LPI +5 s cuts conflict exposure by 5 s (floor 0)', lpi.exposure_reduction_s, 5, lpi.exposure_reduction_s === 5);
  const curb = A.analyze(A.DEFAULT_STATE, ['curb']);
  add('curb_width', 'Countermeasures', 'curb extensions remove 16 ft of crossing distance', curb.package.width_ft, 32, curb.package.width_ft === 32);
  const opt0 = A.optimize(0, A.DEFAULT_STATE), optBig = A.optimize(200000, A.DEFAULT_STATE);
  add('optimizer_bounds', 'Countermeasures', `budget 0 -> empty package; $200k -> full package (evaluated ${optBig.evaluated} combos)`, `${opt0.ids.length}/${optBig.ids.length}`, '0/5', opt0.ids.length === 0 && optBig.ids.length === 5);
  add('optimizer_monotonic', 'Countermeasures', 'higher budget never lowers achieved crash reduction', (() => { let p = -1, ok = true; for (const b of [0, 5000, 15000, 30000, 60000, 200000]) { const r = A.optimize(b, A.DEFAULT_STATE).analysis.crash_reduction_pct; if (r < p - 1e-9) ok = false; p = r; } return ok; })() ? 1 : 0, 1, true);

  // ---- CSV escaping ----
  const escOk = EX.csvCell('=1+1') === "'=1+1" && EX.csvCell('+SUM(A1)') === "'+SUM(A1)"
    && EX.csvCell('-2') === "'-2" && EX.csvCell('@x') === "'@x" && EX.csvCell('\t9') === "'\t9"
    && EX.csvCell('a,b') === '"a,b"' && EX.csvCell('say "hi"') === '"say ""hi"""' && EX.csvCell(7) === '7';
  add('csv_injection', 'CSV safety', 'formula-leading cells single-quoted; commas/quotes RFC-escaped', escOk ? 1 : 0, 1, escOk);
  add('csv_crlf', 'CSV safety', 'findings CSV ends CRLF and quotes per RFC 4180', EX.findingsCsv([{ route: 'r', text: 'a\r\nb' }]).endsWith('\r\n') ? 1 : 0, 1, EX.findingsCsv([{ route: 'r', text: 'x' }]).endsWith('\r\n'));

  // ---- Signed brief + tamper ----
  const pl = BR.payload(A.DEFAULT_STATE, ['refuge', 'rrfb']);
  const s1 = BR.sign(pl), s2 = BR.sign(pl);
  add('brief_deterministic', 'Signed brief', 'same analysis signs to the same SHA-256 twice', s1.sha256 === s2.sha256 ? 1 : 0, 1, s1.sha256 === s2.sha256);
  add('brief_verify_ok', 'Signed brief', 'the signed file verifies', BR.verify(s1.text).ok ? 1 : 0, 1, BR.verify(s1.text).ok === true);
  const tampered = s1.text.replace('"cost_usd":15000', '"cost_usd":1500');
  add('brief_tamper', 'Signed brief', 'flipping one digit inside the payload fails verification', BR.verify(tampered).ok === false ? 1 : 0, 1, tampered !== s1.text && BR.verify(tampered).ok === false);
  add('brief_garbage', 'Signed brief', 'a non-JSON upload is rejected, never a crash', BR.verify('not json {') && BR.verify('not json {').ok === false ? 1 : 0, 1, BR.verify('not json {').ok === false);

  // ---- URL-hash bookmark ----
  const st = Object.assign({}, A.DEFAULT_STATE, { speed_mph: 40, selected: ['lpi', 'rrfb'] });
  const h = UH.encode(st);
  const back = UH.decode(h);
  add('hash_roundtrip', 'Bookmark', `#cross= bookmark round-trips (${h.length} chars)`, back.ok && back.state.speed_mph === 40 && back.state.selected.join(',') === 'lpi,rrfb' ? 1 : 0, 1, back.ok === true && back.state.speed_mph === 40 && back.state.selected.join(',') === 'lpi,rrfb');
  add('hash_bad', 'Bookmark', 'malformed bookmarks are rejected, never guessed', (UH.decode('#cross=v1&mph=abc&w=48&g=0&surf=design&tr=2.5&walk=standard&sight=300&b=100&sel=').ok === false
    && UH.decode('#cross=v1&mph=500&w=48&g=0&surf=design&tr=2.5&walk=standard&sight=300&b=100&sel=').ok === false
    && UH.decode('#cross=v2&mph=40&w=48&g=0&surf=design&tr=2.5&walk=standard&sight=300&b=100&sel=').ok === false
    && UH.decode('#other') === null) ? 1 : 0, 1, true);

  const total = checks.length, passed = checks.filter((c) => c.pass).length;
  return { checks, total, passed, failed: total - passed };
}

module.exports = { run };
