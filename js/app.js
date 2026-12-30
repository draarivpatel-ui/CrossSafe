'use strict';
// Page glue for the bare UI (Fri Oct 16, 2026, wave 183). Browser only; everything testable lives in the CommonJS
// modules it loads (js/report.js, js/render.js, js/i18n.js, js/route.js, js/score.js, js/logic.js, js/r50.js).
// [DESIGN] Those modules are shared with Node (`require` / `module.exports`), so this file loads them with a tiny
// same-origin CommonJS loader: fetch each file from js/, wrap it in a function (require, module, exports) and run it
// once. No bundle step, so the bytes the page runs are the bytes the Node tests run. Only files under js/ on this
// origin are ever evaluated. Note for later: a Content-Security-Policy would need 'unsafe-eval' for this loader (or a
// bundle step instead). 'fs' and 'path' resolve to stubs that throw if called: js/r50.js requires them at the top
// but the page only uses its pure score100().
// Runtime assets are same-origin only: Leaflet is vendored and the base map is drawn from the committed
// OpenStreetMap extract on offline canvas tiles. If the local map files fail, the list still works and
// #source-status names the asset group (browser check B3).
// Language: English by default; the visible toggle button#lang (or ?lang=es) switches to the Spanish draft labels from
// i18n/es.json (wave 184). Text with no committed Spanish draft stays English and is tagged lang="en".
// Letter (wave 185, test-spec §L): button#letter-open shows article#letter (js/letter.js) for the chosen route as its own
// view; print CSS (css/app.css) puts only the letter on one US Letter page.
// ?demo=franklin (wave 185): opens with the school and its first demo route already picked (js/render.js demoRouteStem).
// Loading and errors (wave 187, offline-error-test-spec E1): while the data loads, p#load-status says so and #results
// is aria-busy; if a file fails (e.g. the snapshot 404s), #load-error names it, the empty map box is hidden and
// button#load-retry reloads the page to try again. Reduced motion: js/map.js motionOptions().
(function () {
  const app = document.getElementById('app');
  const cache = new Map();
  const stub = (name) => new Proxy({}, { get: (o, k) => () => { throw new Error(`${name}.${String(k)} is not available in the browser`); } });
  const builtins = { fs: stub('fs'), path: stub('path') };

  async function fetchText(url) {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`could not load ${url} (HTTP ${r.status})`);
    return r.text();
  }
  async function fetchJSON(url) {
    const text = await fetchText(url);
    try { return JSON.parse(text); } catch (e) { throw new Error(`could not read ${url} (${e.message})`); }
  }

  // Load the module graph: fetch every file reachable through require('./x.js'), then evaluate on demand.
  const src = new Map();
  async function fetchModule(name) {
    if (src.has(name)) return;
    src.set(name, null);
    const text = await fetchText(`js/${name}`);
    src.set(name, text);
    const deps = [...text.matchAll(/require\(\s*'\.\/([\w-]+\.js)'\s*\)/g)].map((m) => m[1]);
    await Promise.all(deps.map(fetchModule));
  }
  function req(name) {
    if (Object.prototype.hasOwnProperty.call(builtins, name)) return builtins[name];
    const key = String(name).replace(/^\.\//, '');
    if (cache.has(key)) return cache.get(key).exports;
    const text = src.get(key);
    if (typeof text !== 'string') throw new Error(`module js/${key} was not loaded`);
    const module = { exports: {} };
    cache.set(key, module);
    // eslint-disable-next-line no-new-func
    new Function('require', 'module', 'exports', `${text}\n//# sourceURL=js/${key}`)(req, module, module.exports);
    return module.exports;
  }

  function loaded() {
    document.getElementById('load-status').hidden = true;
    document.getElementById('results').removeAttribute('aria-busy');
  }
  function fail(err) {
    // "could not start" only while the page is still loading: the same catch also guards the route
    // picker, the language toggle, the letter button and the verify panel once data-state is ready,
    // so a mid-session error gets honest wording and every stale control is disabled.
    const wasReady = app.getAttribute('data-state') === 'ready';
    app.setAttribute('data-state', 'error');
    loaded();
    const msg = document.getElementById('load-error');
    msg.textContent = `${wasReady ? 'CrossSafe hit an error' : 'CrossSafe could not start'}: ${err && err.message ? err.message : err}`;
    msg.hidden = false;
    document.getElementById('load-retry').hidden = false;
    const sel = document.getElementById('route');
    if (sel) sel.disabled = true;
    document.getElementById('letter-open').disabled = true;
    document.getElementById('judge-demo').disabled = true;
    for (const id of ['verify-run', 'verify-copy', 'verify-export', 'verify-export-json', 'verify-export-csv', 'verify-detail',
      'cx-opt', 'cx-brief-md', 'cx-brief-json', 'cx-brief-csv', 'cx-verify-file', 'cx-tamper', 'cx-bookmark', 'cx-selftest']) {
      const b = document.getElementById(id);
      if (b) b.disabled = true;
    }
    // no blank map box: a map that never got its data is hidden with its key hint and shortcut toggle
    const mapEl = document.getElementById('map');
    if (mapEl.getAttribute('data-map') !== 'ready') {
      mapEl.hidden = true;
      document.getElementById('map-hint').hidden = true;
      document.getElementById('map-keys').hidden = true;
    }
  }
  document.getElementById('load-retry').addEventListener('click', () => location.reload());

  // Leaflet 1.9.4 from the vendored same-origin files with SRI (js/map.js LEAFLET), added by script so the page can
  // name the offline asset group when it fails (browser-checks §3b).
  function loadTag(tag, attrs) {
    return new Promise((resolve, reject) => {
      const e = document.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
      e.addEventListener('load', resolve);
      e.addEventListener('error', () => reject(new Error(`could not load ${attrs.href || attrs.src}`)));
      if (tag === 'link') document.head.insertBefore(e, document.querySelector('link[rel="stylesheet"]'));
      else document.head.appendChild(e);
    });
  }
  async function loadLeaflet(M) {
    await Promise.all([
      loadTag('link', { rel: 'stylesheet', href: M.LEAFLET.css.href, integrity: M.LEAFLET.css.integrity }),
      loadTag('script', { src: M.LEAFLET.js.src, integrity: M.LEAFLET.js.integrity }),
    ]);
    if (!window.L || window.L.version !== '1.9.4') throw new Error('Leaflet 1.9.4 did not start');
    return window.L;
  }

  async function start() {
    let lang = new URLSearchParams(location.search).get('lang') === 'es' ? 'es' : 'en';
    await Promise.all(['report.js', 'render.js', 'map.js', 'letter.js', 'verify.js', 'export.js', 'benchmark.js', 'aashto.js', 'workbench.js', 'urlhash.js', 'brief.js', 'selftest.js', 'sha256.js'].map(fetchModule));
    const R = req('./report.js');
    const V = req('./render.js');
    const M = req('./map.js');
    const LT = req('./letter.js');
    const VF = req('./verify.js');
    const EX = req('./export.js');
    const BM = req('./benchmark.js');
    // The map is optional: the list, the data date and the status lines never wait for it (B3: every outside host
    // blocked -> the findings still show and #source-status names the host). Started now, used when it arrives.
    const leaflet = loadLeaflet(M);
    leaflet.catch(() => {});
    const dicts = {};
    const loadDict = async (l) => { if (!dicts[l]) dicts[l] = await fetchJSON(`i18n/${l}.json`); return dicts[l]; };
    const [, , snap, sources, rri, routeFiles] = await Promise.all([
      loadDict('en'),
      loadDict(lang),
      fetchJSON('data/osm-franklin.json'),
      fetchJSON('data/sources.json'),
      fetchJSON('data/ref/rri.json'),
      Promise.all(R.ROUTE_IDS.map((id) => fetchJSON(`data/routes/${id}.json`))),
    ]);
    const routes = R.ROUTE_IDS.map((stem, i) => ({ stem, meta: routeFiles[i].meta, file: routeFiles[i] }));
    const snapEntry = (sources.files || {})['data/osm-franklin.json'] || {};
    if (snapEntry.osm_base !== snap.osm_base) throw new Error('data/sources.json osm_base does not match data/osm-franklin.json');
    const ways = new Map(snap.elements.filter((e) => e.type === 'way').map((e) => [e.id, e]));
    const sel = document.getElementById('route');
    const mapEl = document.getElementById('map');
    const hintEl = document.getElementById('map-hint');
    const reports = new Map();
    const unreachable = [];
    let view = null; // js/map.js createMap() handle once Leaflet is up
    let current = null; // { route, rep, pins } of the chosen route
    const letterBtn = document.getElementById('letter-open');
    const letterEl = document.getElementById('letter');
    const letterOpen = () => app.getAttribute('data-letter') === 'open';
    function paintStatus() { V.renderStatus(document, lang, snapEntry.osm_base, { dicts, raw: sources.raw, unreachable }); }
    function noteUnreachable(host) { if (!unreachable.includes(host)) { unreachable.push(host); paintStatus(); } }
    function onPin(p) { if (view) view.panTo(p); }
    function paintMap(refit) {
      if (!view) return;
      if (!current) { if (refit) view.overview([].concat(...routes.map((r) => M.routeLatLngs(r.file)))); return; }
      V.addShowOnMap(document, dicts, lang, M.showOnMapNames);
      if (refit) view.show(M.routeLatLngs(current.route.file), current.pins, onPin);
    }
    function paintRoute(refit) {
      const route = routes.find((r) => r.stem === sel.value);
      if (!route) { current = null; V.clearRoute(document); closeLetter(false); LT.renderLetterButton(document, dicts, lang, false); paintMap(refit); return; }
      if (!reports.has(route.stem)) reports.set(route.stem, R.buildReport(snap, route.file, route.stem, rri));
      const rep = reports.get(route.stem);
      current = { route, rep, pins: M.pins(rep) };
      V.renderRoute(document, dicts[lang], lang, route, rep, ways, rri.modes && rri.modes[rep.mode]);
      LT.renderLetterButton(document, dicts, lang, true);
      if (letterOpen()) paintLetter();
      paintMap(refit);
    }
    // Letter view (test-spec §L, wave 185): the letter follows the chosen route; opening it moves focus to its heading,
    // Back or Escape closes it and returns focus to button#letter-open (L10). Nothing is typed into it (L9).
    function paintLetter() {
      LT.renderLetter(document, dicts, lang, current.route, current.rep, ways, rri.modes && rri.modes[current.rep.mode], sources.raw, sources.live_url);
    }
    function openLetter() {
      if (!current) return;
      paintLetter();
      letterEl.hidden = false;
      app.setAttribute('data-letter', 'open');
      window.scrollTo(0, 0);
      document.getElementById('letter-title').focus();
    }
    function closeLetter(focusBack) {
      if (!letterOpen()) return;
      app.removeAttribute('data-letter');
      letterEl.hidden = true;
      if (view) view.map.invalidateSize({ animate: false });
      if (focusBack) letterBtn.focus();
    }
    function paint() {
      V.renderLang(document, dicts, lang);
      LT.renderLetterButton(document, dicts, lang, !!current);
      V.renderControls(document, dicts[lang], lang, routes);
      V.renderMapLabels(document, dicts, lang);
      VF.markEnglish(document, lang);
      paintStatus();
    }
    paint();
    // ?demo=franklin (wave 185): school + first demo route picked before the page reports ready, so the findings appear
    // with no input. Focus is not moved and nothing is stored; an unknown value leaves the page as usual.
    const demoStem = V.demoRouteStem(new URLSearchParams(location.search).get('demo'), routes);
    if (demoStem) {
      document.getElementById('school').value = V.SCHOOL.id;
      sel.value = demoStem;
      paintRoute(true);
    }
    sel.addEventListener('change', () => { try { paintRoute(true); } catch (e) { fail(e); } });
    const judgeBtn = document.getElementById('judge-demo');
    judgeBtn.addEventListener('click', () => {
      judgeBtn.disabled = true;
      V.renderJudgePending(document);
      setTimeout(() => {
        try {
          const rows = routes.map((route) => {
            if (!reports.has(route.stem)) reports.set(route.stem, R.buildReport(snap, route.file, route.stem, rri));
            return { route, rep: reports.get(route.stem) };
          });
          const rank = (x) => x.rep.score != null ? x.rep.score : x.rep.rri_per_km;
          const chosen = rows.reduce((best, x) => rank(x) > rank(best) ? x : best, rows[0]);
          sel.value = chosen.route.stem;
          paintRoute(true);
          V.renderJudgeProof(document, dicts, chosen.route, chosen.rep, rri.modes && rri.modes[chosen.rep.mode]);
        } catch (e) { fail(e); }
        if (app.getAttribute('data-state') !== 'error') judgeBtn.disabled = false;
      }, 30);
    });
    letterBtn.addEventListener('click', () => { try { openLetter(); } catch (e) { fail(e); } });
    document.getElementById('letter-back').addEventListener('click', () => closeLetter(true));
    document.getElementById('letter-print').addEventListener('click', () => window.print());
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && letterOpen()) { ev.preventDefault(); closeLetter(true); } });
    // W3: a row's "Show on map" button pans the map to that finding (the keyboard / screen-reader route to every pin).
    document.getElementById('findings').addEventListener('click', (ev) => {
      const b = ev.target.closest && ev.target.closest('button.show-on-map');
      if (!b || !current) return;
      const fid = b.closest('li.finding').getAttribute('data-finding-id');
      const p = current.pins.find((x) => x.fid === fid);
      if (p) onPin(p);
    });
    // EN/ES toggle (a11y-test-spec A9/W4): a button, so the switch is an activation, not "on input". It re-renders the
    // labels, the route options (the chosen route stays chosen) and the route card in place: no reload, no navigation,
    // focus stays on the button. The URL keeps ?lang=es (history.replaceState) so a reload or a shared link opens the
    // same language; nothing is stored in the browser. The map view is not moved by a language switch.
    document.getElementById('lang').addEventListener('click', async () => {
      try {
        const next = lang === 'es' ? 'en' : 'es';
        await loadDict(next);
        lang = next;
        paint();
        if (sel.value) paintRoute(false);
        const u = new URL(location.href);
        if (lang === 'es') u.searchParams.set('lang', 'es'); else u.searchParams.delete('lang');
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (e) { fail(e); }
    });
    // Verification / benchmarks panel (Nov 21): runs js/benchmark.js run() on the fetched data when the
    // reader asks; the report can be copied or downloaded as TXT, signed JSON (SHA-256 inside the file)
    // or a formula-safe CSV of every saved route's findings (js/export.js).
    const vrun = document.getElementById('verify-run');
    const vstatus = document.getElementById('verify-status');
    const vafter = ['verify-copy', 'verify-export', 'verify-export-json', 'verify-export-csv', 'verify-detail'].map((i) => document.getElementById(i));
    let bench = null; // the run() result, once the suite has run
    let benchReps = null; // [{ stem, rep }] for the CSV export, computed with the suite run
    VF.renderVerifyIntro(document);
    function download(name, text, type) {
      const u = URL.createObjectURL(new Blob([text], { type: type || 'text/plain;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = u; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(u), 30000);
    }
    vrun.addEventListener('click', () => {
      vrun.disabled = true;
      vstatus.textContent = 'Running the seeded suite (1,000 draws) on this data...';
      setTimeout(() => {
        try {
          bench = BM.run({ snap, routes, rri });
          benchReps = routes.map((r) => ({ stem: r.stem, rep: reports.get(r.stem) || R.buildReport(snap, r.file, r.stem, rri) }));
          VF.renderVerify(document, bench);
          for (const b of vafter) b.disabled = false;
        } catch (e) { vrun.disabled = false; vstatus.textContent = `The suite could not run: ${e && e.message ? e.message : e}`; }
      }, 30);
    });
    document.getElementById('verify-copy').addEventListener('click', () => {
      const text = BM.reportText(bench);
      const done = () => { vstatus.textContent = 'Report copied to the clipboard.'; };
      const no = () => { vstatus.textContent = 'Copy failed; the report text below can still be selected and copied by hand.'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, no); else no();
    });
    document.getElementById('verify-export').addEventListener('click', () => {
      download('crosssafe-benchmark.txt', BM.reportText(bench) + '\n');
      vstatus.textContent = 'Report saved as crosssafe-benchmark.txt.';
    });
    document.getElementById('verify-export-json').addEventListener('click', () => {
      EX.signedReport(bench).then(({ json, sha256 }) => {
        download('crosssafe-benchmark.json', json, 'application/json');
        vstatus.textContent = `Report saved as crosssafe-benchmark.json (SHA-256 ${sha256.slice(0, 16)}...).`;
      }, (e) => { vstatus.textContent = `The JSON report could not be signed: ${e && e.message ? e.message : e}`; });
    });
    document.getElementById('verify-export-csv').addEventListener('click', () => {
      download('crosssafe-findings.csv', EX.findingsCsv(VF.csvRows(benchReps, ways)), 'text/csv;charset=utf-8');
      vstatus.textContent = 'Findings saved as crosssafe-findings.csv (formula-safe cells).';
    });
    const vbox = document.getElementById('verify-detail-box');
    const vbtn = document.getElementById('verify-detail');
    function syncDetail() {
      const open = !vbox.hidden && vbox.open;
      vbtn.setAttribute('aria-expanded', String(open));
      vbtn.textContent = open ? 'Hide the check list' : 'Show every check';
    }
    vbtn.addEventListener('click', () => {
      const show = vbox.hidden || !vbox.open;
      vbox.hidden = !show;
      vbox.open = show;
      syncDetail();
    });
    // The <summary> inside the box is a second, native disclosure control: keep the button's
    // aria-expanded and label in step when it flips details.open on its own.
    vbox.addEventListener('toggle', syncDetail);

    // Countermeasure workbench (Nov 22): AASHTO SSD + MUTCD clearance + FHWA CMF comparator.
    // Pure math on the form inputs, so it needs none of the fetched data; it is wired here with the
    // rest so a mid-session failure disables its buttons like every other control. The state lives
    // in the URL hash (#cross=v1&...) so a shared link replays the identical analysis.
    const AA = req('./aashto.js');
    const WB = req('./workbench.js');
    const UH = req('./urlhash.js');
    const BR = req('./brief.js');
    const SELF = req('./selftest.js');
    let cross = WB.defaultState();
    const hd = UH.decode(location.hash);
    if (hd && hd.ok) cross = hd.state;
    WB.renderIntro(document);
    WB.renderControls(document, cross);
    WB.update(document, cross);
    const syncHash = () => {
      const u = new URL(location.href);
      u.hash = UH.encode(cross);
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    };
    syncHash();
    const crossStatus = (m) => WB.setStatus(document, m);
    function repaintCross() { cross = WB.readControls(document); WB.update(document, cross); syncHash(); }
    // Finding-to-workbench deep link: a crossing finding's "Engineer countermeasures" button
    // pre-fills the workbench with that crossing's real scored speed and width, scrolls to the
    // workbench, and updates the URL hash so the analysis is bookmarkable.
    document.getElementById('findings').addEventListener('click', (ev) => {
      const b = ev.target.closest && ev.target.closest('button.engineer-crossing');
      if (!b) return;
      try {
        const speedRaw = Number(b.getAttribute('data-speed-mph'));
        const widthFt = Number(b.getAttribute('data-width-ft'));
        if (!Number.isFinite(speedRaw) || !Number.isFinite(widthFt)) return;
        // Defensive clamp into the workbench LIMITS [5, 70] (js/aashto.js) before writeControls:
        // normScenario throws on an out-of-range speed, which would fail the whole page.
        const speedMph = Math.max(5, Math.min(70, speedRaw));
        cross = Object.assign({}, cross, { speed_mph: speedMph, width_ft: widthFt });
        WB.writeControls(document, cross);
        WB.update(document, cross);
        syncHash();
        document.getElementById('cross').scrollIntoView({ behavior: 'smooth', block: 'start' });
        crossStatus(`Workbench pre-filled from this crossing: ${speedMph} mph approach speed, ${widthFt} ft crossing width. Adjust any input or pick countermeasures.`);
      } catch (e) { fail(e); }
    });
    document.getElementById('cx-controls').addEventListener('input', () => { try { repaintCross(); } catch (e) { fail(e); } });
    document.getElementById('cx-controls').addEventListener('change', () => { try { repaintCross(); } catch (e) { fail(e); } });
    document.getElementById('cx-measures').addEventListener('change', () => { try { repaintCross(); } catch (e) { fail(e); } });
    document.getElementById('cx-opt').addEventListener('click', () => {
      try {
        const o = AA.optimize(cross.budget_usd, cross);
        cross = Object.assign({}, cross, { selected: o.ids });
        WB.writeControls(document, cross);
        WB.update(document, cross);
        syncHash();
        crossStatus(o.feasible === false
          ? `No package fits under ${cross.budget_usd === 0 ? '$0' : 'that budget'}; baseline shown.`
          : `Best package under budget: ${o.ids.length} measure(s), ${o.analysis.crash_reduction_pct}% estimated crash reduction, $${o.analysis.cost_usd.toLocaleString('en-US')} (${o.evaluated} combinations checked).`);
      } catch (e) { fail(e); }
    });
    const briefPayload = () => BR.payload(cross, cross.selected);
    document.getElementById('cx-brief-md').addEventListener('click', () => {
      try {
        const p = briefPayload();
        const s = BR.sign(p);
        download('crosssafe-engineering-brief.md', BR.markdown(p, s.sha256), 'text/markdown;charset=utf-8');
        crossStatus(`Brief saved as crosssafe-engineering-brief.md (SHA-256 ${s.sha256.slice(0, 16)}...).`);
      } catch (e) { fail(e); }
    });
    document.getElementById('cx-brief-json').addEventListener('click', () => {
      try {
        const s = BR.sign(briefPayload());
        download('crosssafe-engineering-brief.json', s.text, 'application/json');
        crossStatus(`Signed brief saved as crosssafe-engineering-brief.json (SHA-256 ${s.sha256.slice(0, 16)}...).`);
      } catch (e) { fail(e); }
    });
    document.getElementById('cx-brief-csv').addEventListener('click', () => {
      try {
        download('crosssafe-engineering-brief.csv', BR.csv(briefPayload()), 'text/csv;charset=utf-8');
        crossStatus('Brief table saved as crosssafe-engineering-brief.csv (formula-safe cells).');
      } catch (e) { fail(e); }
    });
    const fileIn = document.getElementById('cx-file');
    document.getElementById('cx-verify-file').addEventListener('click', () => fileIn.click());
    fileIn.addEventListener('change', () => {
      const f = fileIn.files && fileIn.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.addEventListener('load', () => {
        try {
          const v = BR.verify(String(rd.result || ''));
          crossStatus(v.ok ? `Signature verified: ${v.reason} (SHA-256 ${v.sha256.slice(0, 16)}...).` : `Verification FAILED: ${v.reason}`);
        } catch (e) { fail(e); }
      });
      rd.addEventListener('error', () => crossStatus('The file could not be read.'));
      rd.readAsText(f);
      fileIn.value = '';
    });
    document.getElementById('cx-tamper').addEventListener('click', () => {
      try {
        const s = BR.sign(briefPayload());
        const i = s.text.indexOf('"cost_usd"');
        const pos = i > 0 ? i + 10 : Math.floor(s.text.length / 2);
        const ch = s.text[pos];
        const flipped = s.text.slice(0, pos) + (ch === '0' ? '1' : '0') + s.text.slice(pos + 1);
        const v = BR.verify(flipped);
        crossStatus(v.ok
          ? 'Tamper check could not be proven: the flipped file still verified (this should not happen).'
          : `Tamper check: one flipped character inside the signed payload -> verification failed as expected (${v.reason}).`);
      } catch (e) { fail(e); }
    });
    document.getElementById('cx-bookmark').addEventListener('click', () => {
      const done = () => crossStatus('Bookmark link copied; it replays this exact analysis.');
      const no = () => crossStatus(`Copy failed; the bookmark is the URL in the address bar: ${location.hash}`);
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(location.href).then(done, no); else no();
    });
    document.getElementById('cx-selftest').addEventListener('click', () => {
      try {
        const r = SELF.run();
        WB.renderSelfTests(document, r);
        crossStatus(r.failed === 0 ? `Self-tests: ${r.passed} of ${r.total} checks passed.` : `Self-tests: ${r.failed} of ${r.total} checks FAILED.`);
      } catch (e) { fail(e); }
    });

    sel.disabled = false;
    judgeBtn.disabled = false;
    loaded();
    app.setAttribute('data-state', 'ready');
    vrun.disabled = false;
    // The map, when (if) the vendored Leaflet files arrive. A missing local asset: no map, #map and #map-hint hidden,
    // one status line; the findings still render because their data is already same-origin.
    leaflet.then((L) => {
      const reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
      view = M.createMap(L, mapEl, { snapshot: snap, reducedMotion });
      paintMap(true);
      mapEl.setAttribute('data-map', 'ready');
      // WCAG 2.1.4: the map's character-key shortcuts (+/- zoom) and arrow-key pans get a visible off switch.
      const kb = document.getElementById('map-keys');
      let keysOn = true;
      kb.disabled = false;
      kb.addEventListener('click', () => {
        const st = view.setKeys(!keysOn);
        if (st === null) return;
        keysOn = st !== false;
        kb.setAttribute('aria-pressed', String(keysOn));
        kb.textContent = `Map keyboard shortcuts: ${keysOn ? 'on' : 'off'}`;
      });
    }, () => {
      mapEl.hidden = true;
      hintEl.hidden = true;
      // no map, so nothing claims keyboard shortcuts exist (and nothing stale says they are on)
      document.getElementById('map-keys').hidden = true;
      mapEl.setAttribute('data-map', 'unavailable');
      noteUnreachable(M.OFFLINE_ASSET_LABEL);
    }).catch(fail);
  }

  start().catch(fail);
}());
