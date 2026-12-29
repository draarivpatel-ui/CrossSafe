// Map keyboard-shortcut toggle and map-handle tests (revamp, Nov 21, 2026): WCAG 2.1.4 says character
// key shortcuts need an off switch; the Leaflet keyboard handler (+/- zoom, arrow pans) is the one
// shortcut the page has. Driven through a fake L, no browser needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/map.js');

// A minimal fake Leaflet 1.9.4 surface: just what createMap uses.
function fakeLeaflet(withKeyboard = true) {
  const map = {
    panByCalls: 0,
    panBy() { this.panByCalls++; },
    fitBounds() {}, panTo() {}, invalidateSize() {},
  };
  if (withKeyboard) {
    let on = true;
    map.keyboard = { enable() { on = true; }, disable() { on = false; }, enabled() { return on; } };
  }
  const layer = { cleared: 0, clearLayers() { this.cleared++; } };
  return {
    _map: map, _layer: layer,
    map: (el, opts) => { map._opts = opts; return map; },
    control: { attribution: () => ({ addTo: () => ({}) }) },
    tileLayer: () => ({ addTo: () => ({ on: () => {} }) }),
    gridLayer: () => ({ addTo: () => ({}) }),
    layerGroup: () => ({ addTo: () => layer }),
    latLngBounds: (x) => x,
    polyline: () => ({ addTo: () => ({}) }),
    circleMarker: () => ({ addTo: () => ({ on: () => {}, getElement: () => null }) }),
  };
}

test('MK1 setKeys(false) disables the Leaflet keyboard handler and reports off', () => {
  const L = fakeLeaflet();
  const view = M.createMap(L, {}, {});
  assert.equal(view.setKeys(false), false);
  assert.equal(L._map.keyboard.enabled(), false);
});

test('MK2 setKeys(true) re-enables it and reports on', () => {
  const L = fakeLeaflet();
  const view = M.createMap(L, {}, {});
  view.setKeys(false);
  assert.equal(view.setKeys(true), true);
  assert.equal(L._map.keyboard.enabled(), true);
});

test('MK3 setKeys returns null when the map has no keyboard handler (fail closed, no throw)', () => {
  const L = fakeLeaflet(false);
  const view = M.createMap(L, {}, {});
  assert.equal(view.setKeys(false), null);
  assert.equal(view.setKeys(true), null);
});

test('MK4 reduced motion: createMap wraps panBy so animation is off and passes motion options', () => {
  const L = fakeLeaflet();
  M.createMap(L, {}, { reducedMotion: true });
  assert.equal(L._map._opts.zoomAnimation, false);
  assert.equal(L._map._opts.fadeAnimation, false);
  assert.equal(L._map._opts.inertia, false);
  L._map.panBy([1, 1], { animate: true });
  assert.equal(L._map.panByCalls, 1); // wrapped call still reached panBy
});

test('MK5 motionOptions only emits the animation switches under prefers-reduced-motion', () => {
  assert.deepEqual(M.motionOptions(true), { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false });
  assert.deepEqual(M.motionOptions(false), {});
});

test('MK6 pins() maps rep.list findings to {fid, osm_id, lat, lon} and throws on a missing position', () => {
  const rep = { list: [
    { fid: 'F1', osm_id: 'way/1', at: [45.5, -122.6] },
    { fid: 'F2', osm_id: 'node/2', at: [45.6, -122.5] },
  ] };
  const ps = M.pins(rep);
  assert.deepEqual(ps, [
    { fid: 'F1', osm_id: 'way/1', lat: 45.5, lon: -122.6 },
    { fid: 'F2', osm_id: 'node/2', lat: 45.6, lon: -122.5 },
  ]);
  assert.throws(() => M.pins({ list: [{ fid: 'F3', osm_id: 'way/3', at: [NaN, 0] }] }), /no map position/);
  assert.throws(() => M.pins({ list: [{ fid: 'F4', osm_id: 'way/4' }] }), /no map position/);
});

test('MK7 routeLatLngs converts OSRM [lon, lat] to Leaflet [lat, lon]', () => {
  const f = { routes: [{ geometry: { coordinates: [[-122.6, 45.5], [-122.5, 45.6]] } }] };
  assert.deepEqual(M.routeLatLngs(f), [[45.5, -122.6], [45.6, -122.5]]);
});

test('MK8 showOnMapNames gives every button a unique accessible name', () => {
  const dicts = {
    en: { SHOW_ON_MAP: 'Show on map', SHOW_ON_MAP_NAME: 'Show {finding} on the map' },
    es: { SHOW_ON_MAP: 'Show on map', SHOW_ON_MAP_NAME: 'Show {finding} on the map' },
  };
  const rows = [
    { street: 'Main St', osm_id: 'way/1', kind: 'stretch' },
    { street: 'Main St', osm_id: 'way/2', kind: 'stretch' },
    { street: 'Main St', osm_id: 'way/1', kind: 'crossing' },
    { street: 'Oak St', osm_id: 'way/3', kind: 'stretch' },
  ];
  const { names } = M.showOnMapNames(dicts, 'en', rows);
  assert.equal(new Set(names).size, 4, 'every name is unique');
  assert.ok(names[0].includes('OSM way/1'));
  assert.ok(names[2].includes('crossing'), 'same street+id rows also get the kind word');
});
