'use strict';
// Map view (wave 184, Fri Oct 16, 2026): exactly a11y-test-spec A2 'Map setup, one block' + CS-W1-PINS hazard pins +
// the W3 row button. Leaflet 1.9.4 is vendored in this repo and the base map is drawn offline on canvas tiles from
// the committed OpenStreetMap extract, so the page makes no runtime network request outside its own origin.
// The pure parts (constants, pins(), routeLatLngs(), showOnMapNames(), prepareVectorWays() and roadStyle()) run in
// Node for the unit tests; createMap() needs the browser's Leaflet global and is driven by js/app.js.
const I = require('./i18n.js');

const ALLOWED_HOSTS = [];
const OFFLINE_ASSET_LABEL = 'the offline map files';
// Integrity hashes as published on https://leafletjs.com/download.html (re-read Fri Oct 16, 2026 ~8:00 PM EDT) and
// re-computed from the vendored bytes (sha256, base64): both matched.
const LEAFLET = {
  css: { href: 'vendor/leaflet/leaflet.css', integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=' },
  js: { src: 'vendor/leaflet/leaflet.js', integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=' },
};
// Never translated (OSMF: "Attribution must be to “OpenStreetMap”"); prefix: false drops Leaflet's own link
// (attribution.md 'Leaflet attribution control'; Leaflet is credited in the README instead).
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
// CS-W1-PINS: L.circleMarker, 24 CSS px across (WCAG 2.2 SC 2.5.8 AA), never a default L.marker, no tooltip/popup.
const PIN = { radius: 12, weight: 2 };
const TILE_SIZE = 256;
const MAP_BACKGROUND = '#f2efe9';

// One pin per finding row, in list order. rep = buildReport(...); every finding carries at = [lat, lon] (js/report.js).
function pins(rep) {
  return rep.list.map((f) => {
    if (!Array.isArray(f.at) || f.at.length !== 2 || !f.at.every(Number.isFinite)) throw new Error(`finding ${f.fid} has no map position`);
    return { fid: f.fid, osm_id: f.osm_id, lat: f.at[0], lon: f.at[1] };
  });
}

// OSRM GeoJSON [lon, lat] -> Leaflet [lat, lon] for the route line.
function routeLatLngs(routeFile) {
  return routeFile.routes[0].geometry.coordinates.map(([lon, lat]) => [lat, lon]);
}

// W3 'Show-on-map name rule' (i18n-test-spec §12 = a11y-test-spec W3) [DESIGN]: visible text SHOW_ON_MAP, accessible
// name SHOW_ON_MAP_NAME with {finding} = the row's street text, tie-break " · OSM <osm_id>" when two rows share it.
// [DESIGN] (wave 184) A road both walked along and crossed has two rows with the same street AND the same osm_id
// ([CS-L1-FID]), so the spec's tie-break alone can repeat a name; such rows also get " · " + their kind word
// ("along the road" / "crossing"), so every name is distinct (W3 assertion (c)). rows = [{ street, osm_id, kind }].
// Both keys are English-only for now (no Spanish draft shipped), so in a Spanish page they come back with lang 'en'.
function showOnMapNames(dicts, lang, rows) {
  const vis = I.t(dicts, lang, 'SHOW_ON_MAP');
  const tpl = I.t(dicts, lang, 'SHOW_ON_MAP_NAME');
  const count = (xs) => xs.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map());
  const byStreet = count(rows.map((r) => r.street));
  const byStreetId = count(rows.map((r) => `${r.street}\u0000${r.osm_id}`));
  const names = rows.map((r) => {
    let finding = r.street;
    if (byStreet.get(r.street) > 1) finding += ` · OSM ${r.osm_id}`;
    if (byStreetId.get(`${r.street}\u0000${r.osm_id}`) > 1) finding += ` · ${r.kind === 'stretch' ? 'along the road' : 'crossing'}`;
    return I.fill(tpl.text, { finding });
  });
  return { text: vis.text, lang: vis.lang, names };
}

// Reduced motion (wave 187, Fri Oct 16, 2026; a11y-test-spec reduced-motion row): when the visitor's system asks for
// less motion (prefers-reduced-motion: reduce), the map neither animates a zoom, fades tiles or pins, nor glides after
// a drag (inertia). Leaflet has no switch for animated pans (keyboard arrows, panTo/setView call panBy with animation
// on), so createMap() also makes every panBy() on that map jump straight to its end (animate: false). Pure, for the
// unit tests; app.js passes the media-query result as opts.reducedMotion.
function motionOptions(reduced) {
  return reduced ? { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false, inertia: false } : {};
}

function baseHighway(highway) {
  return String(highway || '').replace(/_link$/, '');
}

function roadRank(highway) {
  const h = baseHighway(highway);
  if (h === 'motorway' || h === 'trunk' || h === 'primary') return 4;
  if (h === 'secondary') return 3;
  if (h === 'tertiary' || h === 'residential' || h === 'unclassified') return 2;
  return 1;
}

// Road hierarchy for the offline canvas tiles. The extract carries road and path geometry, not landuse or water
// polygons, so the base map is intentionally a road-network map rather than a counterfeit of OSM's full cartography.
function roadStyle(highway, zoom) {
  const h = baseHighway(highway);
  const rank = roadRank(h);
  if (zoom < 12 && rank < 4) return null;
  if (zoom < 13 && rank < 3) return null;
  if (zoom < 14 && rank < 2) return null;
  const widths = {
    motorway: 5.0, trunk: 4.7, primary: 4.3, secondary: 3.8, tertiary: 3.1,
    residential: 2.4, unclassified: 2.2, service: 1.4, footway: 1.25, path: 1.15,
    cycleway: 1.25, steps: 1.1,
  };
  const fills = {
    motorway: '#e98a97', trunk: '#eaa64f', primary: '#f2c84b', secondary: '#f5df8a',
    tertiary: '#ffffff', residential: '#ffffff', unclassified: '#ffffff', service: '#f8f8f5',
    footway: '#3f8f68', path: '#3f8f68', cycleway: '#2f7f9f', steps: '#3f8f68',
  };
  const casings = {
    motorway: '#a8515f', trunk: '#9c6a30', primary: '#a8872f', secondary: '#9c8b4e',
    tertiary: '#aeb8c0', residential: '#aeb8c0', unclassified: '#aeb8c0', service: '#c2c8ce',
    footway: '#e5f0e9', path: '#e5f0e9', cycleway: '#e4eff3', steps: '#e5f0e9',
  };
  if (!widths[h]) return null;
  const scale = zoom >= 15 ? 1 + (zoom - 15) * 0.22 : zoom === 14 ? 0.82 : zoom === 13 ? 0.65 : 0.5;
  const pedestrian = h === 'footway' || h === 'path' || h === 'cycleway' || h === 'steps';
  return {
    width: Math.max(0.7, widths[h] * scale),
    color: fills[h],
    casing: casings[h],
    dash: pedestrian ? [4, 4] : [],
    rank,
  };
}

// Extract the drawable road network once per map. Keeps the original geometry arrays (read-only here) and adds a
// geographic bounding box so tile drawing rejects almost every way before projecting its points.
function prepareVectorWays(snap) {
  const out = [];
  for (const e of (snap && snap.elements) || []) {
    if (!e || e.type !== 'way' || !e.tags || !e.tags.highway || !Array.isArray(e.geometry) || e.geometry.length < 2) continue;
    let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
    let usable = true;
    for (const p of e.geometry) {
      if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) { usable = false; break; }
      if (p[0] < minLat) minLat = p[0];
      if (p[0] > maxLat) maxLat = p[0];
      if (p[1] < minLon) minLon = p[1];
      if (p[1] > maxLon) maxLon = p[1];
    }
    if (!usable) continue;
    out.push({ highway: e.tags.highway, geometry: e.geometry, minLat, maxLat, minLon, maxLon, rank: roadRank(e.tags.highway) });
  }
  out.sort((a, b) => a.rank - b.rank);
  return out;
}

function tileIntersects(way, minLat, maxLat, minLon, maxLon, pad) {
  return way.minLat <= maxLat + pad && way.maxLat >= minLat - pad && way.minLon <= maxLon + pad && way.maxLon >= minLon - pad;
}

// Browser-only canvas GridLayer. Each 256 px tile is drawn from the committed OSM extract. There is no tile URL and
// therefore no network request, cache dependency, rate limit or third-party pixel in the map path.
function createVectorLayer(L, map, snap) {
  const ways = prepareVectorWays(snap);
  const layer = L.gridLayer({
    attribution: ATTRIBUTION,
    tileSize: TILE_SIZE,
    updateWhenIdle: true,
    keepBuffer: 2,
    maxNativeZoom: 19,
  });
  layer.createTile = (coords) => {
    const canvas = document.createElement('canvas');
    canvas.width = TILE_SIZE;
    canvas.height = TILE_SIZE;
    canvas.className = 'leaflet-tile offline-vector-tile';
    canvas.dataset.zoom = String(coords.z);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = MAP_BACKGROUND;
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    const x0 = coords.x * TILE_SIZE;
    const y0 = coords.y * TILE_SIZE;
    const nw = map.unproject([x0, y0], coords.z);
    const se = map.unproject([x0 + TILE_SIZE, y0 + TILE_SIZE], coords.z);
    const minLat = Math.min(nw.lat, se.lat), maxLat = Math.max(nw.lat, se.lat);
    const minLon = Math.min(nw.lng, se.lng), maxLon = Math.max(nw.lng, se.lng);
    const pad = Math.max((maxLat - minLat) * 0.04, 0.0002);
    const local = ways.filter((w) => tileIntersects(w, minLat, maxLat, minLon, maxLon, pad));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const pass of ['casing', 'inner']) {
      for (const w of local) {
        const st = roadStyle(w.highway, coords.z);
        if (!st) continue;
        ctx.beginPath();
        for (let i = 0; i < w.geometry.length; i++) {
          const p = map.project(w.geometry[i], coords.z);
          const x = p.x - x0;
          const y = p.y - y0;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.setLineDash(pass === 'inner' ? st.dash : []);
        ctx.strokeStyle = pass === 'casing' ? st.casing : st.color;
        ctx.lineWidth = pass === 'casing' ? st.width + Math.max(1.1, st.width * 0.55) : st.width;
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);
    return canvas;
  };
  return layer;
}

// Browser only. L = window.L (Leaflet 1.9.4); el = div#map. opts.snapshot is the committed OSM extract already
// fetched by the page; opts.reducedMotion = true turns every map animation off (motionOptions above).
// Returns a small handle; js/app.js never touches Leaflet directly.
function createMap(L, el, opts = {}) {
  const map = L.map(el, Object.assign({ attributionControl: false }, motionOptions(!!opts.reducedMotion)));
  if (opts.reducedMotion) {
    const panBy = map.panBy.bind(map);
    map.panBy = (offset, o) => panBy(offset, Object.assign({}, o, { animate: false }));
  }
  L.control.attribution({ prefix: false }).addTo(map);
  createVectorLayer(L, map, opts.snapshot || {}).addTo(map);
  const layer = L.layerGroup().addTo(map);
  const fit = (latlngs) => map.fitBounds(L.latLngBounds(latlngs), { padding: [16, 16], animate: false });
  return {
    map,
    // Overview before a route is chosen: every cached route in view.
    overview(allLatLngs) { layer.clearLayers(); fit(allLatLngs); },
    // The route line (not interactive, so the only `path.leaflet-interactive` in #map are the pins) + one pin per
    // finding, in list order, each tagged data-finding-id. A pin click runs onPin(pin) = the row button's action.
    show(latlngs, pinList, onPin) {
      layer.clearLayers();
      L.polyline(latlngs, { interactive: false, color: '#1a1a1a', weight: 4, opacity: 0.8 }).addTo(layer);
      for (const p of pinList) {
        const m = L.circleMarker([p.lat, p.lon], PIN).addTo(layer);
        m.on('click', () => onPin(p));
        const e = m.getElement && m.getElement();
        if (e) e.setAttribute('data-finding-id', p.fid);
      }
      fit(latlngs);
    },
    // W3: one tap, no drag, keeps the zoom, no animation (reduced motion holds; getCenter() is final at once).
    panTo(p) { map.panTo([p.lat, p.lon], { animate: false }); },
    // WCAG 2.1.4 (revamp, Nov 21): the +/- character-key zoom and arrow-key pans can be switched off.
    // Returns the keyboard handler's enabled() state, or null when the map has no keyboard handler.
    setKeys(on) {
      const k = map.keyboard;
      if (!k) return null;
      if (on) k.enable(); else k.disable();
      return k.enabled();
    },
  };
}

module.exports = { ALLOWED_HOSTS, OFFLINE_ASSET_LABEL, LEAFLET, ATTRIBUTION, PIN, TILE_SIZE, MAP_BACKGROUND, pins, routeLatLngs, showOnMapNames, motionOptions, roadRank, roadStyle, prepareVectorWays, createVectorLayer, createMap };
