// crosssafe-spec.md (b) T1-T15 as given/expect tests. Each test has two halves:
//  - "given": the OSM tags of the named real ids, read from the committed snapshot data/osm-franklin.json
//    (re-checked at kickoff; if OSM moved, the given is updated, never the rule);
//  - "expect": the scoring result from js/score.js. On the Fri tests-first SHA js/score.js is a stub, so
//    every T-test fails on the expect half; the scoring rows make them green.
// HIN / AADT values below are the spec's quoted layer values (raw PBOT/Metro rows are not committed).
// Where the Portland snapshot has no real object for a given (no sidewalk:both=no way, no road bridge),
// the test says so and builds a minimal clearly-labeled SYNTHETIC snapshot extension; the rule is unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const S = require('../js/score.js');

const SNAP = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'osm-franklin.json'), 'utf8'));
const byId = new Map(SNAP.elements.map((e) => [e.type + '/' + e.id, e]));
const el = (type, id) => { const e = byId.get(type + '/' + id); assert.ok(e, `${type} ${id} not in the committed snapshot`); return e; };
const tags = (type, id) => el(type, id).tags || {};
// Real ids from crosssafe-spec (b), re-checked against the committed snapshot at kickoff (see the given halves).
const GIVEN = {
  // signalized crossing nodes at Southeast Foster Road x Southeast Powell Boulevard (T1/T2) and at
  // Southeast 50th Avenue x Southeast Division Street (T3)
  T1_NODES: [1391202210, 1391202231, 12452400836],
  T3_NODES: [40645849, 1486833627, 1486833628],
  // T9 resolved on the snapshot: the route crosses the two opposite oneway carriageways of Southeast Powell
  // Boulevard, way 119415830 (lanes 2) and way 1457342567 (lanes 3), 10.3 m apart = lanes 5.
  T9_ROUTE: [[45.497175, -122.608427], [45.497806, -122.608454]],
  // T10 point on way 418552582 (Southeast Powell Boulevard, primary, maxspeed 30 mph): midpoint of its first
  // segment, 58.5 m from the nearest crossing node, so it meets the given 'no crossing node within 30 m'.
  T10_POINT: [45.497424, -122.60117],
  // T11 route along real way 117162976 (Southeast 52nd Avenue), vertex [45.490033, -122.608993] to
  // [45.488476, -122.608876]; the synthetic bridge ways span lon -122.6095..-122.6085 across it.
  T11_ROUTE: [[45.490033, -122.608993], [45.488476, -122.608876]],
  T12_SERVICE_NAME: 'SE Powell Blvd',
  // SYNTHETIC stand-in: a point 3.0 mi (4,828 m) due west of the school point, far outside the 2,000 m snapshot
  T13_FAR_POINT: [45.503362, -122.606972 - 4828.032 / (111320 * Math.cos((45.503362 * Math.PI) / 180))],
};
const HIN_SEG_100_125 = { route: 'HIN-SEG-1', frm_dfo: 1.0, to_dfo: 1.25, tier_ped: 'Top 10%', tier_bike: 'Top 5%', K_bike_cnt: 1, A_bike_cnt: 1 };
const HIN_SEG_025_050 = { route: 'HIN-SEG-2', frm_dfo: 0.25, to_dfo: 0.5, tier_ped: 'Top 5%', tier_bike: '', hin_bike: 0 };

test('T1 Southeast Foster Road x Southeast Powell Boulevard, walk: Q 0.3, T 1.3 unknown, V assumed, H_hin 2 -> M 1.5', () => {
  for (const id of GIVEN.T1_NODES) {
    const t = tags('node', id);
    assert.equal(t.highway, 'crossing'); assert.equal(t.crossing, 'traffic_signals');
  }
  const r = S.scoreCrossing(SNAP, GIVEN.T1_NODES[0], { mode: 'walk', hin: [HIN_SEG_100_125], aadt: [] });
  assert.equal(r.Q, 0.3); assert.equal(r.T, 1.3); assert.equal(r.H_hin, 2); assert.equal(r.M, 1.5);
  assert.ok(r.flags.includes('traffic count unknown') && r.flags.includes('speed assumed'));
  assert.ok(r.text.includes('Southeast Foster Road at Southeast Powell Boulevard'));
});

test('T2 same crossing, bike: H_hin 3 (tier_bike) -> M 1.75', () => {
  const r = S.scoreCrossing(SNAP, GIVEN.T1_NODES[0], { mode: 'bike', hin: [HIN_SEG_100_125], aadt: [] });
  assert.equal(r.H_hin, 3); assert.equal(r.M, 1.75);
});

test('T3 Southeast 50th Avenue x Southeast Division Street: walk H_hin 3 -> M 1.75; bike H_hin 0 without the unknown flag', () => {
  for (const id of GIVEN.T3_NODES) assert.equal(tags('node', id).crossing, 'traffic_signals');
  const w = S.scoreCrossing(SNAP, GIVEN.T3_NODES[0], { mode: 'walk', hin: [HIN_SEG_025_050], aadt: [] });
  assert.equal(w.H_hin, 3); assert.equal(w.M, 1.75);
  const b = S.scoreCrossing(SNAP, GIVEN.T3_NODES[0], { mode: 'bike', hin: [HIN_SEG_025_050], aadt: [] });
  assert.equal(b.H_hin, 0); assert.ok(!b.flags.includes('HIN coverage unknown'));
});

test('T4 sidewalk:both=no (SYNTHETIC clone of real way 5520599, service): G 1.0 from the tag, C 0.3, finding names the tag', () => {
  // SYNTHETIC extension: no way in the Portland snapshot carries sidewalk:both=no, so this test clones real
  // way 5520599 (Southeast Pardee Street - Long Street Alley: highway=service, no maxspeed, no sidewalk tags)
  // under round id 900000001 with only the sidewalk:both=no tag added; geometry and class stay real.
  const base = el('way', 5520599);
  assert.equal(base.tags.highway, 'service'); assert.ok(!base.tags.maxspeed);
  const clone = { type: 'way', id: 900000001, tags: { ...base.tags, 'sidewalk:both': 'no' }, geometry: base.geometry };
  const ext = { ...SNAP, elements: [...SNAP.elements, clone] };
  assert.equal(clone.tags['sidewalk:both'], 'no'); assert.equal(clone.tags.highway, 'service');
  const r = S.scoreStretch(ext, 900000001, { side: 'right' });
  assert.equal(r.G, 1.0); assert.equal(r.C, 0.3); assert.ok(r.flags.includes('speed assumed'));
  assert.ok(r.finding.includes('sidewalk:both=no')); assert.equal(r.unknown, false);
});

test('T5 Southeast Powell Boulevard way 119415835: left side G 1.0; right side with no separate way within 15 m G 0.6 + SIDEWALK_SEPARATE_NOT_FOUND', () => {
  const t = tags('way', 119415835);
  assert.equal(t['sidewalk:left'], 'no'); assert.equal(t['sidewalk:right'], 'separate');
  assert.equal(S.scoreStretch(SNAP, 119415835, { side: 'left' }).G, 1.0);
  const nosep = { ...SNAP, elements: SNAP.elements.filter((e) => !(e.type === 'way' && e.tags && e.tags.footway === 'sidewalk')) };
  const b = S.scoreStretch(nosep, 119415835, { side: 'right' });
  assert.equal(b.G, 0.6); assert.ok(b.flags.includes('SIDEWALK_SEPARATE_NOT_FOUND'));
});

test('T6 Southeast Powell Boulevard way 119415835 with no HIN segment within 25 m: H_hin 0 + "HIN coverage unknown"', () => {
  const r = S.scoreStretch(SNAP, 119415835, { side: 'left', hin: [] });
  assert.equal(r.H_hin, 0); assert.ok(r.flags.includes('HIN coverage unknown'));
  assert.ok(!/not on the High-Injury Network/i.test(r.finding || ''));
});

test('T7 Southeast 63rd Avenue way 5520412 with sidewalk way 1498686087 within 15 m: G 0.1, no "no sidewalk" finding', () => {
  const t = tags('way', 1498686087);
  assert.equal(t.highway, 'footway'); assert.equal(t.footway, 'sidewalk');
  assert.equal(tags('way', 5520412).name, 'Southeast 63rd Avenue');
  const r = S.scoreStretch(SNAP, 5520412, { side: 'left' });
  assert.equal(r.G, 0.1); assert.ok(!/no sidewalk/i.test(r.finding || ''));
});

test('T8 Southeast Sherman Court has no maxspeed: V = modeSpeed(snapshot, "residential") with "speed assumed"', () => {
  const sherman = SNAP.elements.filter((e) => e.type === 'way' && e.tags && e.tags.name === 'Southeast Sherman Court');
  assert.ok(sherman.length > 0); assert.ok(sherman.every((w) => !w.tags.maxspeed));
  const r = S.scoreStretch(SNAP, sherman[0].id, { side: 'right' });
  assert.equal(r.speed_mph, S.modeSpeed(SNAP, 'residential')); assert.ok(r.flags.includes('speed assumed'));
});

test('T9 Southeast Powell Boulevard as a divided road: two oneway carriageways within 40 m = one crossing event, lanes 5 -> N 2.5', () => {
  const a = tags('way', 119415830), b = tags('way', 1457342567);
  assert.equal(a.name, 'Southeast Powell Boulevard'); assert.equal(a.oneway, 'yes'); assert.equal(a.lanes, '2');
  assert.equal(b.name, 'Southeast Powell Boulevard'); assert.equal(b.oneway, 'yes'); assert.equal(b.lanes, '3');
  const r = S.crossingEvents(SNAP, GIVEN.T9_ROUTE);
  const d = r.filter((e) => e.name === 'Southeast Powell Boulevard');
  assert.equal(d.length, 1); assert.equal(d[0].lanes_total, 5); assert.equal(d[0].N, 2.5);
});

test('T10 Southeast Powell Boulevard way 418552582 at grade, no crossing node within 30 m: Q 1.0 "no mapped crossing", T 1.6, V 0.67', () => {
  const t = tags('way', 418552582);
  assert.equal(t.highway, 'primary'); assert.equal(t.maxspeed, '30 mph'); assert.equal(t.oneway, 'yes');
  const crossingNodes = SNAP.elements.filter((e) => e.type === 'node' && e.tags && (e.tags.highway === 'crossing' || e.tags.footway === 'crossing'));
  const hav = ([a1, o1], [a2, o2]) => { const r = (d) => (d * Math.PI) / 180; const h = Math.sin(r(a2 - a1) / 2) ** 2 + Math.cos(r(a1)) * Math.cos(r(a2)) * Math.sin(r(o2 - o1) / 2) ** 2; return 2 * 6371008.8 * Math.asin(Math.sqrt(h)); };
  assert.ok(crossingNodes.every((n) => hav([n.lat, n.lon], GIVEN.T10_POINT) > 30), 'given: no crossing node within 30 m of the T10 point');
  // SYNTHETIC aadt fixture (no verified counts are committed): one station, on the real frontage road name.
  // js/score.js matches a station by road key and by class (a primary-class way matches a service/frontage
  // station, the rule T12 pins), so the fixture road string reads as the frontage road.
  const r = S.scoreAtGrade(SNAP, 418552582, GIVEN.T10_POINT, { aadt: [{ station: 'PBOT-POWELL-FR-01', road: 'Southeast Powell Boulevard Frontage Road', aadt: 54994, year: 2025 }], hin: [] });
  assert.equal(r.Q, 1.0); assert.equal(r.T, 1.6); assert.equal(r.V, 0.67);
  assert.ok(r.text.includes('mapped data shows no crossing')); assert.ok(!/illegal|unsafe/i.test(r.text));
});

test('T11 bridge ways (bridge=yes, layer=1) over a Southeast 52nd Avenue route: 0 crossing events for them', () => {
  // real given: the snapshot's only bridge=yes way is a foot path, not a road way
  const rb = tags('way', 1324035865);
  assert.equal(rb.bridge, 'yes'); assert.equal(rb.layer, '1'); assert.equal(rb.highway, 'path');
  // SYNTHETIC extension: no road way in the snapshot carries bridge=yes, so two synthetic road bridges
  // (round ids 900000011/900000012, highway=secondary, bridge=yes, layer=1) are pushed across the route.
  const span = (id, lat, extra) => ({ type: 'way', id, tags: { highway: 'secondary', ...extra }, geometry: [[lat, -122.6095], [lat, -122.6085]] });
  const ext = { ...SNAP, elements: [...SNAP.elements, span(900000011, 45.4895, { bridge: 'yes', layer: '1' }), span(900000012, 45.489, { bridge: 'yes', layer: '1' })] };
  const ev = S.crossingEvents(ext, GIVEN.T11_ROUTE).filter((e) => [900000011, 900000012].includes(e.way));
  assert.equal(ev.length, 0);
  // positive control: the same ways without the bridge/layer tags ARE crossed, so the zero above is the tags' doing
  const open = { ...SNAP, elements: [...SNAP.elements, span(900000011, 45.4895, {}), span(900000012, 45.489, {})] };
  const ev2 = S.crossingEvents(open, GIVEN.T11_ROUTE).filter((e) => [900000011, 900000012].includes(e.way));
  assert.equal(ev2.length, 2);
});

test('T12 two PBOT stations within 200 m: T uses the station matched by road (service road 17,339), never the nearer/larger one', () => {
  const aadt = [{ station: 'PBOT-POWELL-01', road: 'SE Powell Blvd', aadt: 54994, year: 2025 }, { station: 'PBOT-POWELL-EB-SR', road: 'SE Powell Blvd EB service road', aadt: 17339, year: 2025 }];
  const r = S.crossingWeightByRoad({ highway: 'primary', name: GIVEN.T12_SERVICE_NAME }, aadt);
  assert.equal(r.station, 'PBOT-POWELL-EB-SR'); assert.equal(r.T, 1.6);
});

test('T13 far point ~3.0 mi out: excluded "outside walk zone", no score', () => {
  const r = S.inZone(SNAP.school, GIVEN.T13_FAR_POINT);
  assert.equal(r.in, false); assert.match(r.reason, /^outside walk zone \(3\.0 mi\)$/);
});

test('T14 Southeast Powell Boulevard Frontage Road way 127587263 (unclassified, no sidewalk tags): G 0.6 unknown, C 0.4, SIDEWALK_UNMAPPED', () => {
  const t = tags('way', 127587263);
  assert.equal(t.highway, 'unclassified');
  assert.ok(!t.sidewalk && !t['sidewalk:both'] && !t['sidewalk:left'] && !t['sidewalk:right']);
  const nofoot = { ...SNAP, elements: SNAP.elements.filter((e) => !(e.type === 'way' && e.tags && e.tags.highway === 'footway')) };
  const r = S.scoreStretch(nofoot, 127587263, { side: 'right' });
  assert.equal(r.G, 0.6); assert.equal(r.C, 0.4); assert.equal(r.unknown, true); assert.ok(r.flags.includes('SIDEWALK_UNMAPPED'));
  assert.ok(!/\bsafe\b|no sidewalk\b/i.test(r.finding));
});

test('T15 synthetic crash-style K crash (SYN-0001): piece at 30 m H_crash 3 (capped), piece at 120 m none', () => {
  const crash = { id: 'SYN-0001', sev: 'K', lat: 45.503362, lon: -122.606972 }; // SYNTHETIC, invented
  const at = (m) => [45.503362, -122.606972 + m / (111320 * Math.cos((45.503362 * Math.PI) / 180))];
  assert.equal(S.historyWeight(at(30), [crash]).H_crash, 3);
  assert.equal(S.historyWeight(at(120), [crash]).H_crash, 0);
});
