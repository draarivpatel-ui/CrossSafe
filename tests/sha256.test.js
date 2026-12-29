// Pure-JS SHA-256 (js/sha256.js): FIPS 180-4 known-answer vectors, byte-level checks, UTF-8.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const S = require('../js/sha256.js');

// FIPS 180-4 + RFC 6234 known-answer vectors.
const VECTORS = [
  ['', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1'],
  ['abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
    'cf5b16a778af8380036ce59e7b0492370b249b11e8f07a51afac45037afee9d1'],
  ['a'.repeat(1000000), 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0'],
];

for (const [msg, want] of VECTORS) {
  test(`SH1 FIPS vector len ${msg.length} -> ${want.slice(0, 12)}...`, () => {
    assert.equal(S.sha256hex(msg), want);
  });
}

// Cross-check the pure-JS digest against Node's crypto over varied lengths, incl. block edges
// (55/56/63/64/65 bytes are where padding bugs live).
for (const n of [1, 2, 3, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 255, 256, 1000, 4096]) {
  test(`SH2 sha256bytes matches node:crypto at ${n} bytes`, () => {
    const bytes = new Uint8Array(n);
    for (let i = 0; i < n; i++) bytes[i] = (i * 31 + 7) & 0xff;
    const want = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(S.toHex(S.sha256bytes(bytes)), want);
  });
}

test('SH3 string and byte forms agree on ASCII', () => {
  const msg = 'crosssafe #cross=v1&mph=35';
  const bytes = [];
  for (const c of msg) bytes.push(c.charCodeAt(0));
  assert.equal(S.sha256hex(msg), S.toHex(S.sha256bytes(Uint8Array.from(bytes))));
});

test('SH4 non-ASCII is UTF-8 encoded, not UTF-16', () => {
  const want = crypto.createHash('sha256').update('é', 'utf8').digest('hex');
  assert.equal(S.sha256hex('é'), want);
  const emoji = crypto.createHash('sha256').update('🚸', 'utf8').digest('hex');
  assert.equal(S.sha256hex('🚸'), emoji); // surrogate pair -> 4 UTF-8 bytes
});

test('SH5 sha256bytes matches crypto on multibyte text', () => {
  for (const s of ['AASHTO d = V²/(30·(f+G))', 'Tefft µ-analysis', '日本語', 'a'.repeat(200) + 'é']) {
    const want = crypto.createHash('sha256').update(s, 'utf8').digest('hex');
    assert.equal(S.sha256hex(s), want);
  }
});

test('SH6 single-bit flip changes the digest (avalanche)', () => {
  const a = S.sha256hex('hello'), b = S.sha256hex('hellp');
  assert.notEqual(a, b);
  let diff = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i]) diff++;
  assert.ok(diff > 20, `avalanche too weak: ${diff} hex digits differ`);
});

test('SH7 output contract: 64 lowercase hex chars, deterministic', () => {
  const d = S.sha256hex('x');
  assert.equal(d.length, 64);
  assert.match(d, /^[0-9a-f]{64}$/);
  assert.equal(S.sha256hex('x'), d);
});

test('SH8 sha256bytes returns the 8-word digest', () => {
  const w = S.sha256bytes(S.utf8('abc'));
  assert.equal(w.length, 8);
  for (const x of w) { assert.ok(Number.isInteger(x) && x >= 0 && x <= 0xffffffff); }
});

test('SH9 utf8() encodes exactly like TextEncoder', () => {
  const te = new TextEncoder();
  for (const s of ['', 'a', 'é', '日本', '🚸', 'a'.repeat(500)]) {
    assert.deepEqual([...S.utf8(s)], [...te.encode(s)]);
  }
});

test('SH10 fail-closed contract: non-string input to sha256hex throws', () => {
  for (const v of [null, undefined, 42, {}, []]) {
    assert.throws(() => S.sha256hex(v), TypeError);
  }
});

test('SH11 round constants are the published FIPS 180-4 values', () => {
  assert.equal(S.K.length, 64);
  assert.equal(S.K[0], 0x428a2f98);
  assert.equal(S.K[63], 0xc67178f2);
  assert.equal(S.H_INIT[0], 0x6a09e667);
  assert.equal(S.H_INIT[7], 0x5be0cd19);
});
