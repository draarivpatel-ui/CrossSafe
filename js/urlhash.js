'use strict';
/* URL-hash bookmarking for the countermeasure workbench (revamp, Nov 22, 2026): the whole
 * workbench state fits in `#cross=v1&mph=35&w=48&g=0&surf=design&tr=2.5&walk=standard&sight=300&b=50000&sel=curb,lpi`
 * so a judge reloads the identical analysis from a shared link. Pure: no DOM, no network.
 * Fail closed: a hash that is not #cross= returns null; a #cross= bookmark with a missing key,
 * an unknown key, a bad number, an out-of-range value, or an unknown countermeasure returns
 * { ok: false, reason } and the page keeps its defaults, never a partial guess.
 */
const A = require('./aashto.js');

const VERSION = 'v1';
// [hash key, scenario key, kind]: order is the encode order, so two states encoding the same
// way always produce byte-identical text.
const FIELDS = [
  ['mph', 'speed_mph', 'num'],
  ['w', 'width_ft', 'num'],
  ['g', 'grade_pct', 'num'],
  ['surf', 'surface', 'surface'],
  ['tr', 'reaction_s', 'num'],
  ['walk', 'walk_mode', 'walk'],
  ['sight', 'sight_ft', 'num'],
  ['b', 'budget_usd', 'num'],
  ['sel', 'selected', 'sel'],
];

const fmt = (x) => {
  const s = String(Math.round(Number(x) * 10000) / 10000);
  return s === '-0' ? '0' : s;
};

// state -> '#cross=v1&...' (without the leading '#'? keep the '#': the hash includes it).
function encode(state) {
  if (state == null || typeof state !== "object") state = {};
  const s = A.normScenario(state);
  const parts = [VERSION];
  for (const [hk, sk, kind] of FIELDS) {
    let v;
    if (kind === 'sel') v = s.selected.join(',');
    else if (kind === 'num') v = fmt(s[sk]);
    else v = s[sk];
    parts.push(`${hk}=${v}`);
  }
  return `#cross=${parts.join('&')}`;
}

// hash (with or without '#') -> null | { ok: true, state } | { ok: false, reason }.
function decode(hash) {
  const h = String(hash == null ? '' : hash);
  const body = h.startsWith('#') ? h.slice(1) : h;
  if (!body.startsWith('cross=')) return null;
  const pairs = body.slice(6).split('&').filter((p) => p !== '');
  if (!pairs.length) return { ok: false, reason: 'empty bookmark' };
  if (pairs[0] !== VERSION) return { ok: false, reason: `bookmark version '${pairs[0]}' is not ${VERSION}` };
  const raw = {};
  const seen = new Set();
  for (const p of pairs.slice(1)) {
    const i = p.indexOf('=');
    if (i <= 0) return { ok: false, reason: `malformed pair '${p}'` };
    const k = p.slice(0, i), v = p.slice(i + 1);
    const f = FIELDS.find((x) => x[0] === k);
    if (!f) return { ok: false, reason: `unknown key '${k}'` };
    if (seen.has(k)) return { ok: false, reason: `key '${k}' twice` };
    seen.add(k);
    raw[f[1]] = { v, kind: f[2] };
  }
  const out = { selected: [] };
  for (const [, sk, kind] of FIELDS) {
    const r = raw[sk];
    if (!r) return { ok: false, reason: `missing '${sk}'` };
    if (kind === 'num') {
      const n = Number(r.v);
      if (!Number.isFinite(n) || r.v.trim() === '') return { ok: false, reason: `'${sk}' is not a number: '${r.v}'` };
      out[sk] = n;
    } else if (kind === 'sel') {
      out.selected = r.v === '' ? [] : r.v.split(',');
    } else {
      out[sk] = r.v;
    }
  }
  try {
    return { ok: true, state: A.normScenario(out) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

module.exports = { VERSION, FIELDS, encode, decode };
