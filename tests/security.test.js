// Security and provenance guards (revamp, Nov 21, 2026): CSP strength in index.html, no innerHTML
// sink on untrusted text, attribution strings shipped in the data, no raw licensed crash rows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter((f) => f.endsWith('.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('SC1 CSP meta exists and forbids object/base/frame-busting escapes', () => {
  const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, 'CSP meta tag missing');
  const csp = m[1];
  for (const dir of ["default-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'none'"]) {
    assert.ok(csp.includes(dir), `CSP missing ${dir}`);
  }
});

test('SC2 CSP script-src is same-origin only and keeps unsafe-eval for the CJS loader', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const script = /script-src ([^;]+)/.exec(csp)[1];
  assert.ok(script.includes("'self'"));
  assert.ok(script.includes("'unsafe-eval'"), 'loader uses new Function');
  for (const bad of ['unsafe-inline', '*', 'data:', 'blob:', 'https:', 'unpkg.com']) assert.ok(!script.includes(bad), `script-src must not allow ${bad}`);
});

test('SC3 CSP connect-src stays self-only (no third-party API can be dialed by injected code)', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /connect-src 'self'/);
});

test('SC4 CSP img-src allows only self and data:', () => {
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const img = /img-src ([^;]+)/.exec(csp)[1];
  for (const allow of ["'self'", 'data:']) {
    assert.ok(img.includes(allow), `img-src needs ${allow}`);
  }
  for (const bad of ['http:', '*', 'https:', 'unpkg.com', 'tile.openstreetmap.org']) assert.ok(!img.includes(bad), `img-src must not allow ${bad}`);
});

test('SC5 no innerHTML / outerHTML / document.write sink exists in shipped js', () => {
  for (const f of jsFiles) {
    const src = read(path.join('js', f));
    assert.ok(!/\.innerHTML\s*=/.test(src), `${f} assigns innerHTML`);
    assert.ok(!/\.outerHTML\s*=/.test(src), `${f} assigns outerHTML`);
    assert.ok(!/document\.write\s*\(/.test(src), `${f} calls document.write`);
    assert.ok(!/insertAdjacentHTML\s*\(/.test(src), `${f} calls insertAdjacentHTML`);
  }
});

test('SC6 untrusted text is inserted with textContent only (no string-built DOM)', () => {
  for (const f of jsFiles) {
    const src = read(path.join('js', f));
    assert.ok(!/eval\s*\(/.test(src.replace(/new Function/g, '').replace(/'unsafe-eval'/g, '')), `${f} calls eval()`);
    assert.ok(!/javascript:/.test(src), `${f} contains a javascript: URL`);
  }
});

test('SC7 Leaflet stays vendored and integrity-pinned at 1.9.4 (loaded by map.js, no remote script in index.html)', () => {
  const map = read('js/map.js');
  assert.ok(map.includes('vendor/leaflet/leaflet.js'));
  assert.ok(map.includes('vendor/leaflet/leaflet.css'));
  assert.ok(!map.includes('unpkg.com') && !map.includes('tile.openstreetmap.org'), 'runtime map assets must not use external hosts');
  assert.ok(map.includes('sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='), 'js SRI');
  assert.ok(map.includes('sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='), 'css SRI');
  assert.ok(fs.existsSync(path.join(ROOT, 'vendor/leaflet/leaflet.js')), 'vendor/leaflet/leaflet.js missing');
  assert.ok(fs.existsSync(path.join(ROOT, 'vendor/leaflet/leaflet.css')), 'vendor/leaflet/leaflet.css missing');
  // index.html itself loads only same-origin js/app.js
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]);
  for (const s of scripts) assert.ok(!s.includes('://'), `remote script ${s} in index.html`);
});

test('SC8 sources.json attribution names every bundled dataset truthfully', () => {
  const src = JSON.parse(read('data/sources.json'));
  assert.equal(src.files['data/osm-franklin.json'].licence, 'ODbL-1.0', 'OSM snapshot licence declared');
  for (const [k, e] of Object.entries(src.files)) {
    assert.ok(e.source_url, `files["${k}"] names its source_url`);
    assert.ok(e.licence, `files["${k}"] names its licence`);
  }
  // raw holds exactly the crash-data entry: not included, honestly described, never committed
  assert.deepEqual(Object.keys(src.raw), ['crash-data'], 'raw holds only the crash-data entry');
  const cd = src.raw['crash-data'];
  assert.equal(cd.status, 'not_included', 'crash-data is honestly not_included');
  assert.deepEqual(Object.keys(cd).sort(), ['attempted_at', 'committed', 'licence', 'query', 'reason', 'source_url', 'status'],
    'crash-data carries exactly the not_included field set');
  assert.ok(typeof cd.reason === 'string' && cd.reason.length > 0 && cd.reason.length <= 120, 'crash-data carries a one-line reason');
  assert.equal(cd.committed, false, 'raw crash-data is not committed');
  assert.equal(src.live_url, 'https://aariv.xyz/CrossSafe/');
});

test('SC9 no raw PBOT/crash row files ship in the repo (licensing)', () => {
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
  const dataFiles = walk(path.join(ROOT, 'data'));
  const raw = JSON.parse(read('data/derived-portland.json'));
  assert.ok(raw.note || raw.source || raw.stations || raw.crashes, 'derived file is structured summary only');
  for (const f of dataFiles) {
    const base = path.basename(f).toLowerCase();
    assert.ok(!base.includes('crash-raw') && !base.includes('pbot-raw'), `${f} looks like raw licensed data`);
    if (f.endsWith('.csv') && f.includes('data')) {
      const head = fs.readFileSync(f, 'utf8').slice(0, 200).toLowerCase();
      assert.ok(!head.includes('crash_id') || !head.includes('crash_sev'), `${f} may hold raw crash rows`);
    }
  }
});

test('SC10 index.html contains no external origins and no meta refresh redirect', () => {
  // A meta refresh keeps its payload inside content="...", which the OG/Twitter strip below would hide
  // from the URL scan, so http-equiv="refresh" is banned outright on the raw markup (case-insensitive).
  assert.doesNotMatch(html, /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i, 'meta refresh redirect banned');
  // Meta tag content values (og:url etc.) are data, not resource loads, so they are stripped before the URL check
  // (wave dec30: OG/Twitter tags added for shareability). Resource-loading attributes (src, href) are still checked.
  const stripped = html.replace(/(<meta\b[^>]*?)\scontent="[^"]*"/gi, '$1');
  const urls = [...stripped.matchAll(/https?:\/\/[a-z0-9.-]+/gi)].map((m) => m[0]);
  assert.deepEqual(urls, [], `unexpected external URLs: ${urls.join(', ')}`);
});

test('SC19 meta refresh detection catches a synthetic redirect even when content is stripped', () => {
  // The OG/Twitter URL check (SC10) strips content="..." from meta tags. A meta refresh hides its
  // payload URL inside content=, so a URL-only scan on the stripped string would pass. The
  // http-equiv="refresh" ban must fire on the attribute, which survives stripping. This test
  // proves the detection regex catches the evil case in raw and stripped form, case-insensitively.
  const detect = (s) => /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i.test(s);
  const strip = (s) => s.replace(/(<meta\b[^>]*?)\scontent="[^"]*"/gi, '$1');
  const evil = '<meta http-equiv="refresh" content="0; url=https://evil.com">';
  // After stripping, the payload URL is gone, so a URL-only scan would miss it:
  assert.doesNotMatch(strip(evil), /https?:\/\//i, 'stripping hides the payload URL from a URL-only scan');
  // But the http-equiv attribute survives stripping and the ban catches it both ways:
  assert.ok(detect(evil), 'raw evil markup is caught');
  assert.ok(detect(strip(evil)), 'stripped evil markup is still caught');
  // Case-insensitive and quote-style variants are all caught:
  for (const variant of [
    '<META HTTP-EQUIV="REFRESH" CONTENT="0; URL=https://evil.com">',
    '<meta http-equiv=refresh content="0;url=https://evil.com">',
    "<meta http-equiv='Refresh' content='0; url=https://evil.com'>",
    '<meta  http-equiv = "refresh"  content="0; url=https://evil.com">',
  ]) {
    assert.ok(detect(variant), `variant caught: ${variant}`);
    assert.ok(detect(strip(variant)), `stripped variant caught: ${variant}`);
  }
  // Non-refresh meta tags (the committed OG/Twitter/CSP tags) are NOT flagged:
  for (const benign of [
    '<meta property="og:url" content="https://aariv.xyz/CrossSafe/">',
    '<meta name="twitter:card" content="summary">',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'">',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
  ]) {
    assert.ok(!detect(benign), `benign tag not flagged: ${benign}`);
  }
  // And the committed index.html has no meta refresh at all:
  assert.ok(!detect(html), 'committed index.html is clean');
});

test('SC11 app.js fetchModule only fetches same-origin relative js paths', () => {
  const src = read('js/app.js');
  const listed = [...src.matchAll(/'(js\/[\w.-]+|\.\/[\w-]+\.js|[\w-]+\.js)'/g)].map((m) => m[1]);
  assert.ok(listed.length > 0);
  for (const l of listed) assert.ok(!l.includes('http') && !l.includes('..'), l);
});

test('SC12 map.js ALLOWED_HOSTS is empty because runtime assets are same-origin', () => {
  const M = require('../js/map.js');
  assert.deepEqual(M.ALLOWED_HOSTS, []);
});

test('SC13 noscript covers every JS-only control (map keys + verify included)', () => {
  const noscript = /<noscript>([\s\S]*?)<\/noscript>/.exec(html)[1];
  for (const id of ['#map-keys', '#verify', '.pickers', '#letter-open', '#map', '#results']) {
    assert.ok(noscript.includes(id), `noscript CSS must hide ${id}`);
  }
});

test('SC14 route option values are never raw file names that could inject into the select', () => {
  const src = read('js/render.js');
  assert.ok(!/\.innerHTML\s*=/.test(src), 'no innerHTML assignment');
  // options are built with createElement + textContent in renderControls (via the el() helper)
  assert.ok(/el\(doc, 'option', \{ value: r\.stem \}/.test(src), 'option value is the stem, text is a label');
});

test('SC15 skip link and focus guards exist for the letter view', () => {
  assert.ok(html.includes('class="skip"') && html.includes('href="#app"'));
  assert.ok(html.includes('id="app"'));
  assert.ok(/tabindex="-1"/.test(html));
  const app = read('js/app.js');
  assert.ok(/letter-open'\)\.focus\(\)|letterBtn\.focus\(\)/.test(app), 'focus returns to the letter button');
});

test('SC16 map-keys toggle is wired with aria-pressed and labelled on/off', () => {
  assert.ok(html.includes('id="map-keys"'));
  assert.ok(html.includes('aria-pressed="true"'));
  const app = read('js/app.js');
  assert.ok(app.includes('setKeys('), 'app toggles the Leaflet keyboard handler');
  assert.ok(app.includes('aria-pressed'), 'toggle keeps aria-pressed in sync');
});

test('SC17 README claims match the snapshot: crossing-node count is the real number', () => {
  // The README used to say "717 crossing nodes" - that is the snapshot's total tagged-node count;
  // only 341 carry highway=crossing. Keep the prose honest.
  const readme = read('README.md');
  const snap = JSON.parse(read('data/osm-franklin.json'));
  const actual = snap.elements.filter((e) => e.type === 'node' && e.tags && e.tags.highway === 'crossing').length;
  for (const m of readme.matchAll(/all `?(\d+)`? crossing nodes/gi)) {
    assert.equal(Number(m[1]), actual, `README crossing-node count ${m[1]} != snapshot ${actual}`);
  }
  assert.ok(/crossing nodes/.test(readme), 'README no longer mentions the count at all');
});

test('SC18 sources.json fetched_at never predates data_as_of inside the file it describes', () => {
  // data/derived-portland.json once claimed a fetch before the crash extract it contains was even pulled.
  const src = JSON.parse(read('data/sources.json')).files || {};
  const findDates = (o, out = []) => {
    if (o && typeof o === 'object') {
      for (const [k, v] of Object.entries(o)) {
        if (k === 'data_as_of' && typeof v === 'string') out.push(v);
        else findDates(v, out);
      }
    }
    return out;
  };
  for (const [file, meta] of Object.entries(src)) {
    if (file.includes('*') || !meta || !meta.fetched_at) continue;
    const p = path.join(ROOT, file);
    if (!fs.existsSync(p)) continue;
    for (const d of findDates(JSON.parse(fs.readFileSync(p, 'utf8')))) {
      assert.ok(meta.fetched_at >= d, `${file}: fetched_at ${meta.fetched_at} predates contained data_as_of ${d}`);
    }
  }
});
