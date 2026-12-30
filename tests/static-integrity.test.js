"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

function visibleMarkup(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
}

function htmlTags(html) {
  const out = [];
  const clean = visibleMarkup(html);
  for (const match of clean.matchAll(/<([A-Za-z][\w:-]*)(\s[^<>]*)?>/g)) {
    const attrs = {};
    for (const attr of (match[2] || '').matchAll(/([\w:-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|[^\s>]+))?/g)) {
      attrs[attr[1].toLowerCase()] = attr[3] ?? attr[4] ?? attr[2]?.replace(/^"|^'|"$|'$/g, '') ?? '';
    }
    out.push({ tag: match[1].toLowerCase(), attrs });
  }
  return out;
}

function printCss(css) {
  const chunks = [];
  for (const match of css.matchAll(/@media\s+([^{]+)\{/gi)) {
    if (!/print/i.test(match[1])) continue;
    let depth = 1;
    let at = match.index + match[0].length;
    while (at < css.length && depth) {
      if (css[at] === '{') depth += 1;
      if (css[at] === '}') depth -= 1;
      at += 1;
    }
    chunks.push(css.slice(match.index, at));
  }
  return chunks.join('\n');
}

function assertStaticHtmlIntegrity(html) {
  const nodes = htmlTags(html);
  const ids = new Map();
  for (const node of nodes) {
    if (!node.attrs.id) continue;
    ids.set(node.attrs.id, (ids.get(node.attrs.id) || 0) + 1);
  }
  assert.deepEqual([...ids].filter(([, count]) => count > 1), [], 'duplicate DOM ids');
  for (const node of nodes) {
    for (const attr of ['aria-labelledby', 'aria-controls', 'aria-describedby']) {
      if (!node.attrs[attr]) continue;
      for (const id of node.attrs[attr].split(/\s+/).filter(Boolean)) {
        assert.ok(ids.has(id), `${attr} references missing #${id}`);
      }
    }
    if (node.tag === 'label' && node.attrs.for) assert.ok(ids.has(node.attrs.for), `label references missing #${node.attrs.for}`);
  }
}

function assertLocalRuntimeAssets(html) {
  for (const node of htmlTags(html)) {
    const rel = node.attrs.rel || '';
    const resourceLink = node.tag === 'link' && /stylesheet|icon|manifest|preload|apple-touch-icon|mask-icon/.test(rel);
    const attr = node.tag === 'script' ? 'src' : node.tag === 'img' ? 'src' : resourceLink ? 'href' : null;
    if (!attr || !node.attrs[attr]) continue;
    const url = node.attrs[attr].trim();
    if (!url || url.startsWith('#') || /^(data|blob|mailto|tel|javascript):/i.test(url)) continue;
    assert.ok(!/^(?:https?:)?\/\//i.test(url), `${node.tag} loads external runtime asset ${url}`);
    const local = decodeURIComponent(url.split('#')[0].split('?')[0]);
    assert.ok(fs.existsSync(path.join(ROOT, local.replace(/^\/+/, ''))), `${node.tag} references missing ${url}`);
  }
}


const html = read('index.html');
const css = read('css/app.css');
const print = printCss(css);

test('static integrity: ids, ARIA references and local runtime assets are sound', () => {
  assertStaticHtmlIntegrity(html);
  assertLocalRuntimeAssets(html);
});

test('print integrity: interactive workbench controls never print', () => {
  assert.match(print, /button,\s*input,\s*select,\s*textarea,\s*summary,\s*\.pickers,\s*\.cross-controls,\s*\.cross-actions,\s*\.verify-actions[^{]*\{\s*display:\s*none !important;/);
});

test('print integrity: scrollable reports unclip on paper', () => {
  assert.match(print, /#verify-report,\s*#cx-selftest-list\s*\{\s*max-height:\s*none;\s*overflow:\s*visible;/);
});

test('dark mode: prefers-color-scheme dark block exists and overrides every :root color token', () => {
  const dark = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*?)\n\}\n\n@media print/);
  assert.ok(dark, 'css/app.css has no @media (prefers-color-scheme: dark) block before @media print');
  const body = dark[1];
  for (const token of ['--ground', '--surface', '--surface-alt', '--ink', '--muted', '--line',
    '--line-subtle', '--accent', '--accent-hover', '--accent-wash', '--danger', '--danger-wash']) {
    assert.match(body, new RegExp(token.replace(/-/g, '\\-') + '\\s*:\\s*#[0-9A-Fa-f]{6}'), `dark block does not override ${token}`);
  }
});

test('dark mode: hardcoded white text on variable backgrounds is overridden', () => {
  const dark = css.match(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{([\s\S]*?)\n\}\n\n@media print/);
  assert.ok(dark, 'no dark block');
  const body = dark[1];
  assert.match(body, /\.skip\s*\{[^}]*color:\s*var\(--ground\)/, 'skip link text not overridden for dark mode');
  assert.match(body, /#judge-demo\s*\{[^}]*color:\s*var\(--ground\)/, 'judge-demo button text not overridden for dark mode');
  assert.match(body, /#map \.leaflet-control-attribution\s*\{[^}]*background:\s*var\(--surface\)/, 'leaflet attribution background not overridden for dark mode');
});

test('head: meta description is present for link shareability', () => {
  assert.match(html, /<meta\s+name="description"\s+content="[^"]{40,}"/, 'index.html has no meta description');
});

test('head: OpenGraph tags are present for link unfurl shareability', () => {
  for (const prop of ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name']) {
    assert.match(html, new RegExp(`<meta\\s+property="${prop.replace(':', '\\:')}"\\s+content="[^"]+"`), `index.html has no ${prop} meta tag`);
  }
  assert.match(html, /<meta\s+property="og:url"\s+content="https:\/\/aariv\.xyz\/CrossSafe\/"/, 'og:url must be the live URL');
  assert.match(html, /<meta\s+property="og:type"\s+content="website"/, 'og:type must be website');
});

test('head: Twitter Card tags are present for link unfurl shareability', () => {
  for (const name of ['twitter:card', 'twitter:title', 'twitter:description']) {
    assert.match(html, new RegExp(`<meta\\s+name="${name.replace(':', '\\:')}"\\s+content="[^"]+"`), `index.html has no ${name} meta tag`);
  }
  assert.match(html, /<meta\s+name="twitter:card"\s+content="summary"/, 'twitter:card must be summary (no raster image ships)');
});

test('evidence: docs/evidence.md is a filled evidence base, not an empty template', () => {
  const ev = read('docs/evidence.md');
  assert.ok(ev.length >= 2000, `docs/evidence.md is only ${ev.length} bytes; expected a substantive evidence base`);
  for (const heading of ['## What I saw', '## Who I talked to', '## Data']) {
    assert.ok(ev.includes(heading), `docs/evidence.md is missing the "${heading}" section`);
  }
  // The three template headers must each carry content below them, not sit empty.
  const sections = ev.split(/^## /m).slice(1);
  for (const s of sections) {
    const body = s.split('\n').slice(1).join('\n').trim();
    assert.ok(body.length >= 200, `docs/evidence.md section "${s.split('\n')[0]}" has only ${body.length} chars of body`);
  }
});

test('data: data/raw/languages.json carries real non-zero Census estimates', () => {
  const lang = JSON.parse(read('data/raw/languages.json'));
  const geo = lang.data && lang.data['05000US41051'];
  assert.ok(geo, 'languages.json has no 05000US41051 geography');
  const table = geo.C16001 || geo.B16001;
  assert.ok(table, 'languages.json has no C16001 or B16001 table');
  const est = table.estimate || {};
  const values = Object.values(est);
  assert.ok(values.length > 0, 'languages.json has no estimate values');
  const nonZero = values.filter((v) => typeof v === 'number' && v > 0);
  assert.ok(nonZero.length > 0, 'languages.json estimates are all zero (the fetch returned an empty table)');
  const total = est.C16001001 || est.B16001001;
  assert.ok(typeof total === 'number' && total > 100000, `languages.json total population ${total} is implausibly low for a county`);
});
