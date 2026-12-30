'use strict';
// Share/export helpers (revamp, Nov 21, 2026): a formula-safe CSV of the findings, a deterministic
// JSON serialization of the verification report, and its SHA-256 fingerprint. Pure apart from
// sha256hex's crypto call: no DOM, no network, no clock. OSM street names and finding text are
// untrusted, so every CSV text cell is guarded against spreadsheet formula injection.

// CSV injection guard (OWASP "CSV Injection"): a cell whose first non-whitespace character is
// =, +, - or @, or that begins with a tab or carriage return, is prefixed with a single quote so a
// spreadsheet reads it as text, never as a formula. Numbers are not strings and are never guarded.
const FORMULA = /^[\s\u0085\u180E\u200B\u200C\u200D\u2060\uFEFF]*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/;
function csvCell(v) {
  if (v == null) return '';
  if (typeof v !== 'string') return String(v);
  const s = FORMULA.test(v) ? "'" + v : v;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

const CSV_HEAD = ['route', 'fid', 'osm_id', 'kind', 'side', 'times', 'length_m', 'points', 'street', 'flags', 'text'];
// rows = [{route, fid, osm_id, kind, side, times, length_m, points, street, flags, text}] (RFC 4180, CRLF).
function findingsCsv(rows) {
  const lines = [CSV_HEAD.join(',')];
  for (const r of rows || []) {
    lines.push([r.route, r.fid, r.osm_id, r.kind, r.side, r.times, r.length_m, r.points, r.street,
      (r.flags || []).join('; '), r.text].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

// Canonical JSON: object keys sorted recursively, arrays kept in order, so two runs of the same
// inputs produce byte-identical output and one SHA-256 fingerprints the report unambiguously.
// JSON.stringify parity: array items that are undefined, functions, symbols or holes serialize as
// null; object properties with those values are dropped. BigInt and cyclic values fail closed with
// a named TypeError, never a truncated string or a stack overflow.
function canon(v, seen, depth) {
  depth = depth || 0;
  if (depth > 128) throw new TypeError('canonical JSON nesting too deep');
  if (v === null || typeof v !== 'object') {
    if (typeof v === 'bigint') throw new TypeError('canonical JSON cannot encode a BigInt');
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') return 'null';
    return JSON.stringify(v);
  }
  const s = seen || new Set();
  if (s.has(v)) throw new TypeError('canonical JSON cannot encode a cyclic value');
  s.add(v);
  try {
    if (Array.isArray(v)) {
      const parts = [];
      for (let i = 0; i < v.length; i++) parts.push(canon(v[i], s, depth + 1));
      return '[' + parts.join(',') + ']';
    }
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined && typeof v[k] !== 'function' && typeof v[k] !== 'symbol')
      .sort().map((k) => JSON.stringify(k) + ':' + canon(v[k], s, depth + 1)).join(',') + '}';
  } finally {
    s.delete(v);
  }
}
const reportJson = (payload) => canon(payload) + '\n';

async function sha256hex(text) {
  const data = new TextEncoder().encode(String(text));
  if (globalThis.crypto && globalThis.crypto.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return require('crypto').createHash('sha256').update(data).digest('hex');
}

// The report file a reader downloads: { integrity: {algo, value}, payload } where value is the
// SHA-256 of the canonical payload bytes. Re-serializing the payload and hashing it verifies the file.
async function signedReport(payload) {
  const sha = await sha256hex(reportJson(payload));
  return { json: reportJson({ integrity: { algo: 'sha256', value: sha }, payload }), sha256: sha };
}

module.exports = { csvCell, findingsCsv, canon, reportJson, sha256hex, signedReport, CSV_HEAD };
