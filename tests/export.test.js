// Export safety tests (revamp, Nov 21, 2026): formula-safe CSV cells, RFC 4180 quoting, canonical
// JSON and the SHA-256 self-verification inside signed reports.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const E = require('../js/export.js');

const sha256Node = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

test('EX1 csvCell prefixes an apostrophe for every formula lead character', () => {
  for (const lead of ['=', '+', '-', '@']) {
    assert.equal(E.csvCell(`${lead}1+2`), `'${lead}1+2`);
    assert.equal(E.csvCell(`${lead}`), `'${lead}`);
  }
  assert.equal(E.csvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
});

test('EX2 whitespace-then-formula is also neutralized', () => {
  assert.equal(E.csvCell('  =1'), "'  =1");
  assert.equal(E.csvCell('\t=cmd'), "'\t=cmd"); // tab prefix, no quoting needed
  assert.equal(E.csvCell('\n=1'), '"\'\n=1"'); // newline forces quoting after the guard prefix
});

test('EX2b full-width formula leads (U+FF1D/FF0B/FF0D/FF20) are quote-prefixed', () => {
  // Defense-in-depth: major spreadsheet apps do not execute full-width leads, but the audit
  // brief lists these codepoints, so they get the same leading-quote treatment as ASCII.
  assert.equal(E.csvCell('\uFF1D1+1'), "'\uFF1D1+1");       // full-width equals
  assert.equal(E.csvCell('\uFF0B1+1'), "'\uFF0B1+1");       // full-width plus
  assert.equal(E.csvCell('\uFF0D2.5'), "'\uFF0D2.5");       // full-width minus
  assert.equal(E.csvCell('\uFF20SUM(1)'), "'\uFF20SUM(1)"); // full-width at
  // Also behind leading whitespace / ZWSP / BOM, matching the ASCII behavior.
  assert.equal(E.csvCell(' \uFF1D1+1'), "' \uFF1D1+1");
  assert.equal(E.csvCell('\u200B\uFF1D1+1'), "'\u200B\uFF1D1+1");
  assert.equal(E.csvCell('\uFEFF\uFF0B1'), "'\uFEFF\uFF0B1");
});

test('EX3 ordinary text is unchanged', () => {
  assert.equal(E.csvCell('Plain name'), 'Plain name');
  assert.equal(E.csvCell('a-b'), 'a-b'); // minus mid-string is fine
  assert.equal(E.csvCell(' (1+2)'), ' (1+2)');
  assert.equal(E.csvCell(''), '');
});

test('EX4 quoting: commas, quotes and newlines are wrapped and doubled', () => {
  assert.equal(E.csvCell('a,b'), '"a,b"');
  assert.equal(E.csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(E.csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(E.csvCell('=a,"b"'), '"\'=a,""b"""'); // formula + comma + quote together
});

test('EX5 null/undefined become empty cells; numbers pass through; others stringify', () => {
  assert.equal(E.csvCell(null), '');
  assert.equal(E.csvCell(undefined), '');
  assert.equal(E.csvCell(0), '0');
  assert.equal(E.csvCell(-3.14), '-3.14');
  assert.equal(E.csvCell(true), 'true');
});

test('EX6 findingsCsv: header + one line per finding row; CRLF rows, trailing CRLF', () => {
  const rows = [
    { route: 'a-walk', fid: 'F1', osm_id: 'way/1', kind: 'stretch', side: 'right', times: '', length_m: 10, points: 1.5, street: 'Main St', flags: ['X1'], text: 'No sidewalk mapped' },
    { route: 'a-walk', fid: 'F2', osm_id: 'node/2', kind: 'crossing', side: '', times: 1, length_m: '', points: 0.5, street: 'Oak St', flags: [], text: 'No crossing' },
  ];
  const csv = E.findingsCsv(rows);
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'route,fid,osm_id,kind,side,times,length_m,points,street,flags,text');
  assert.equal(lines[1], 'a-walk,F1,way/1,stretch,right,,10,1.5,Main St,X1,No sidewalk mapped');
  assert.equal(lines[2], 'a-walk,F2,node/2,crossing,,1,,0.5,Oak St,,No crossing');
  assert.equal(lines[3], ''); // trailing CRLF
  assert.equal(E.findingsCsv([]), 'route,fid,osm_id,kind,side,times,length_m,points,street,flags,text\r\n');
});

test('EX7 findingsCsv neutralizes a hostile OSM-style street name and finding text', () => {
  const csv = E.findingsCsv([{ route: 'a-walk', fid: 'F1', osm_id: 'way/1', kind: 'stretch', side: 'right', times: '', length_m: 1, points: 1, street: '=HYPERLINK("x")', flags: [], text: '+SUM(A1)' }]);
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+SUM(A1)"));
  // flags with separators are joined with "; " and quoted if needed
  const csv2 = E.findingsCsv([{ route: 'a-walk', fid: 'F1', osm_id: 'way/1', kind: 'stretch', side: '', times: '', length_m: 1, points: 1, street: 'St', flags: ['a, b', 'c'], text: 'x' }]);
  assert.ok(csv2.includes('"a, b; c"'));
});

test('EX8 canon: key order is sorted recursively, separators are minimal', () => {
  assert.equal(E.canon({ b: 1, a: { d: 2, c: 3 } }), '{"a":{"c":3,"d":2},"b":1}');
  assert.equal(E.canon({ z: [{ y: 1, x: 2 }] }), '{"z":[{"x":2,"y":1}]}');
  assert.equal(E.canon(null), 'null');
  assert.equal(E.canon(5), '5');
});

test('EX9 canon drops undefined and keeps array order', () => {
  assert.equal(E.canon({ a: undefined, b: 1 }), '{"b":1}');
  assert.equal(E.canon([{ b: 2, a: 1 }, { d: 4, c: 3 }]), '[{"a":1,"b":2},{"c":3,"d":4}]');
});

test('EX10 sha256hex() resolves to the node-computed digest of the same UTF-8 string', async () => {
  const s = 'CrossSafe revamp check \u00e9\u4e2d';
  assert.equal(await E.sha256hex(s), sha256Node(s));
  assert.equal(await E.sha256hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('EX11 signedReport embeds the sha256 of its canonical payload, verifiable independently', async () => {
  const bench = { version: '1.0', suite: 'test', checks: [{ id: 'c1', pass: true }], total: 1, passed: 1 };
  const { json, sha256 } = await E.signedReport(bench);
  const doc = JSON.parse(json);
  assert.equal(doc.integrity.algo, 'sha256');
  assert.equal(doc.integrity.value, sha256);
  assert.ok(/^[0-9a-f]{64}$/.test(doc.integrity.value));
  // recompute: sha256 over the canonical payload bytes must equal the embedded digest
  assert.equal(sha256Node(E.reportJson(bench)), doc.integrity.value);
  assert.deepEqual(doc.payload, bench);
});

test('EX12 signedReport is deterministic: same input twice gives the same digest', async () => {
  const bench = { a: 1, b: [3, { y: 2, x: 1 }] };
  const first = await E.signedReport(bench);
  const second = await E.signedReport(bench);
  assert.equal(first.sha256, second.sha256);
  assert.equal(first.json, second.json);
});

test('EX13 findingsCsv accepts rows with missing optional fields without throwing', () => {
  const csv = E.findingsCsv([{ route: 'a-walk', fid: 'F1' }]);
  const lines = csv.split('\r\n');
  assert.equal(lines[1], 'a-walk,F1,,,,,,,,,');
});

test('EX15 canon drops undefined object values and nulls undefined array items (JSON.stringify parity)', () => {
  assert.equal(E.canon({ a: undefined, b: 1 }), '{"b":1}');
  assert.equal(E.canon([undefined, 2]), '[null,2]');
  assert.equal(E.canon({ f: () => 1, g: 2 }), '{"g":2}');
  // parity with JSON.stringify key order aside: canon(a) parses to the same data
  const v = { b: [3, { y: 2, x: 1 }], a: 's' };
  assert.deepEqual(JSON.parse(E.canon(v)), v);
});

test('EX14 csvCell handles unicode safely', () => {
  assert.equal(E.csvCell('Caf\u00e9'), 'Caf\u00e9');
  assert.equal(E.csvCell('=\u00e9'), "'=\u00e9");
});

// Regression (adversarial Pass 2): canon() emitted invalid JSON for functions and symbols inside
// arrays ('["a",]'), skipped sparse holes ('[,,]'), left 'undefined'/'Symbol' tokens inside objects,
// and died on BigInt or cyclic input. Every output below must be valid, parseable JSON.
test('EX16 canon serializes functions, symbols and holes as null (never invalid JSON)', () => {
  assert.equal(E.canon(['a', function () {}]), '["a",null]');
  assert.equal(E.canon(['x', Symbol('s'), undefined]), '["x",null,null]');
  assert.equal(E.canon(new Array(3)), '[null,null,null]'); // holes, like JSON.stringify
  assert.equal(E.canon([, 1, , 2]), '[null,1,null,2]');
  assert.equal(E.canon(function () {}), 'null'); // top-level, same contract as undefined
  for (const v of [[, ,], { a: 1, b: [Symbol('s'), () => {}, null] }, { f: function () {}, s: Symbol('x'), ok: true }]) {
    JSON.parse(E.canon(v)); // must not throw
  }
  assert.equal(E.canon({ a: Symbol('x'), b: 1 }), '{"b":1}');
  assert.equal(E.canon({ [Symbol('k')]: 1, b: 2 }), '{"b":2}'); // symbol keys never enumerate
});

test('EX17 canon fails closed on BigInt and cyclic values with a named TypeError', () => {
  assert.throws(() => E.canon(10n), TypeError);
  assert.throws(() => E.canon({ n: 5n }), /BigInt/);
  const cyc = { a: 1 };
  cyc.self = cyc;
  assert.throws(() => E.canon(cyc), TypeError);
  const arr = [1];
  arr.push(arr);
  assert.throws(() => E.canon({ list: arr }), /cyclic/);
  // a shared (non-cyclic) reference is not a cycle and serializes fine
  const shared = { v: 1 };
  assert.equal(E.canon({ a: shared, b: shared }), '{"a":{"v":1},"b":{"v":1}}');
  let deep = 0;
  for (let i = 0; i < 5000; i++) deep = { a: deep };
  assert.throws(() => E.canon(deep), /nesting too deep/);
});

test('EX18 the signed report of a hostile payload still verifies (guard runs inside canon)', async () => {
  const payload = { checks: [{ id: 'c1', fn: function () {}, ok: true }, undefined], meta: { note: Symbol('s') } };
  const { json, sha256 } = await E.signedReport(payload);
  const doc = JSON.parse(json); // the signed bytes must be valid JSON
  assert.equal(doc.integrity.value, sha256Node(E.reportJson(payload)));
  assert.deepEqual(doc.payload, { checks: [{ id: 'c1', ok: true }, null], meta: {} });
  assert.equal(sha256, doc.integrity.value);
});

test('EX24 invisible Unicode before a formula lead is neutralized', () => {
  for (const lead of ['\u00A0', '\u200B', '\uFEFF']) {
    assert.equal(E.csvCell(`${lead}=1`), `'${lead}=1`);
  }
});
