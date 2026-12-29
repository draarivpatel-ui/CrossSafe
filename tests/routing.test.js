// Route/scoring correctness regressions (adversarial second pass, Nov 2026). Every fixture is
// SYNTHETIC (way ids 5001+, node ids 9001+) so tests never depend on committed OSM data drifting.
// Each test reproduces a defect the hostile review confirmed live, then pins the fixed behavior.
const test = require('node:test');
const assert = require('node:assert/strict');
const { scoreRoute, fromGeoJSON } = require('../js/route.js');
const S = require('../js/score.js');

const rad = (d) => (d * Math.PI) / 180;
const LAT0 = 45.5, LON0 = -122.58;
const eastM = (m) => m / (111320 * Math.cos(rad(LAT0))); // metres -> degrees of longitude at LAT0
const northM = (m) => m / 110540; // metres -> degrees of latitude
const snap = (elements) => ({ schema: 1, osm_base: '2026-10-16T19:00:00Z', elements });
const way = (id, tags, geometry) => ({ type: 'way', id, tags, geometry });
const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });

test('RG1 nearbyRoads keeps a way whose SEGMENT crosses the route box with both endpoints outside it', () => {
  // Old prune tested way vertices against the padded route bbox: a ~1 km segment passing through it
  // was dropped before crossing/stretch scoring, so the route scored raw 0 on a real crossing.
  const route = fromGeoJSON([[-122.6000, 45.5000], [-122.5960, 45.5000]]);
  const road = way(5001, { highway: 'primary', name: 'Long Road', lanes: '4', maxspeed: '45 mph' },
    [[45.4955, -122.5980], [45.5045, -122.5980]]);
  const r = scoreRoute(snap([road]), route, { mode: 'walk' });
  assert.equal(r.n_crossings, 1, 'the crossing on the long segment must be found');
  assert.ok(r.raw > 0 && r.rri > 0, 'a real crossing can never score raw 0');
});

test('RG2 controlQ uses the NEAREST crossing node within 30 m, never first in element order', () => {
  // 45 of 84 committed scored pieces have >1 candidate within 30 m; element order (which an OSM
  // re-fetch can reshuffle) used to decide Q. Two orders of the same nodes must score identically.
  const road = way(5002, { highway: 'residential', name: 'RG2 St' }, [[LAT0, LON0 - eastM(50)], [LAT0, LON0 + eastM(50)]]);
  const pt = [LAT0, LON0];
  const near = node(9001, LAT0 + northM(7), LON0, { highway: 'crossing', crossing: 'unmarked', 'crossing:markings': 'no' });
  const far = node(9002, LAT0 + northM(10), LON0, { highway: 'crossing', crossing: 'marked' });
  const a = S.scoreAtGrade(snap([far, road, near]), 5002, pt, { mode: 'walk' });
  const b = S.scoreAtGrade(snap([near, road, far]), 5002, pt, { mode: 'walk' });
  for (const r of [a, b]) {
    assert.equal(r.node, 9001, 'nearest candidate decides');
    assert.equal(r.Q, 0.9, 'the nearer node is unmarked');
    assert.ok(r.text.includes('OSM node 9001'));
  }
  assert.equal(a.K, b.K, 'K is element-order independent');
});

test('RG3 crossingEvents never merges hits on DIFFERENT unnamed roads at the same point', () => {
  // Most road ways in the snapshot are unnamed; merging by "name === name" collapsed
  // undefined === undefined and silently dropped a real crossing at shared junctions.
  const route = [[LAT0 - northM(20), LON0], [LAT0 + northM(20), LON0]]; // N-S route through [LAT0, LON0]
  const a = way(5010, { highway: 'residential' }, [[LAT0, LON0 - eastM(20)], [LAT0, LON0 + eastM(20)]]); // E-W through the point
  const b = way(5011, { highway: 'residential' }, [[LAT0, LON0], [LAT0 + northM(15), LON0 + eastM(15)]]); // starts AT the point, heads NE
  const ev = S.crossingEvents(snap([a, b]), route);
  assert.equal(ev.length, 2, 'two different unnamed roads meeting the route at one point = two events');
  assert.notEqual(ev[0].way, ev[1].way);
  // ... while a same-name split carriageway at the same point still merges into one event.
  const aN = way(5012, { highway: 'residential', name: 'Split Rd' }, a.geometry);
  const bN = way(5013, { highway: 'residential', name: 'Split Rd' }, b.geometry);
  assert.equal(S.crossingEvents(snap([aN, bN]), route).length, 1, 'same-name split way still merges');
});

test('RG4 duplicate hits on the SAME way at the same point still merge (route vertex on the way)', () => {
  // The fix above must not double-count a single physical crossing: a route vertex sitting on a way
  // intersects two of that way's segments at one point.
  const road = way(5014, { highway: 'residential' }, [[LAT0, LON0 - eastM(30)], [LAT0, LON0 + eastM(30)]]);
  const route = [[LAT0 - northM(20), LON0], [LAT0, LON0], [LAT0 + northM(20), LON0]]; // vertex exactly on the way
  const ev = S.crossingEvents(snap([road]), route).filter((e) => e.way === 5014);
  assert.equal(ev.length, 1, 'same way, same point: one event');
});

test('RG5 a route crossing the same way twice inside the probe window counts both crossings', () => {
  // Tight out-and-back: each event's fixed ±15 m side probes used to land on the same side, so BOTH
  // crossings were dropped. Probes now clamp to half the same-way spacing.
  const road = way(5015, { highway: 'residential', name: 'Hairpin Rd' }, [[LAT0, LON0 - eastM(30)], [LAT0, LON0 + eastM(30)]]);
  const route = [
    [LAT0 - northM(11), LON0 - eastM(10)],   // south of the way, west
    [LAT0 + northM(5.5), LON0 - eastM(10)],  // crosses at lon -10 m, continues ~5.5 m north
    [LAT0 + northM(5.5), LON0 - eastM(4.5)], // jogs ~5.5 m east, still north of the way
    [LAT0 - northM(11), LON0 - eastM(4.5)],  // crosses back ~10 m east of the first crossing
  ];
  const r = scoreRoute(snap([road]), route, { mode: 'walk' });
  assert.equal(r.n_crossings, 2, 'both real crossings count (probes clamped to half the spacing)');
});

test('RG6 clamped probes still reject a route that only grazes within SIDE_MIN_M of the way', () => {
  // The clamp must not manufacture a crossing: crossing in, staying < 2 m off the road, and crossing
  // back is a graze, and the probes still land under the 2 m minimum distance.
  const road = way(5016, { highway: 'residential', name: 'Graze Rd' }, [[LAT0, LON0 - eastM(30)], [LAT0, LON0 + eastM(30)]]);
  const route = [
    [LAT0 - northM(11), LON0 - eastM(10)],
    [LAT0 + northM(1), LON0 - eastM(5)],  // peaks only 1 m north of the way
    [LAT0 - northM(11), LON0 + eastM(5)], // back south: two crossing points ~1-2 m apart on the way
  ];
  const r = scoreRoute(snap([road]), route, { mode: 'walk' });
  assert.equal(r.n_crossings, 0, 'a graze inside SIDE_MIN_M is still not a crossing');
});
