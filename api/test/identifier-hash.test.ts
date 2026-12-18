import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { assertIdentifierHashConfigured, hashIdentifier, identifierCandidates, rekeyLegacyHash, sha256Hex } from '../src/utils/identifier-hash';

const K1 = 'k1:' + 'a1'.repeat(32);
const K2 = 'k2:' + 'b2'.repeat(32);

function withEnv(env: Record<string, string | undefined>, fn: () => void) {
  const before = { ...process.env };
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try { fn(); } finally { process.env = before; }
}

test('a keyed hash differs from plain SHA-256 and is stable', () => {
  withEnv({ IDENTIFIER_HASH_KEYS: K1 }, () => {
    const h = hashIdentifier('id_number', '12345678901');
    assert.match(h, /^[0-9a-f]{64}$/);
    assert.notEqual(h, sha256Hex('12345678901'));
    assert.equal(h, hashIdentifier('id_number', '12345678901'));
  });
});

test('the same value under different kinds never collides', () => {
  withEnv({ IDENTIFIER_HASH_KEYS: K1 }, () => {
    assert.notEqual(hashIdentifier('id_number', '08031234567'), hashIdentifier('phone', '08031234567'));
  });
});

test('without the key the stored hash cannot be recomputed from the value', () => {
  let stored = '';
  withEnv({ IDENTIFIER_HASH_KEYS: K1 }, () => { stored = hashIdentifier('phone', '+2348031234567'); });
  // An attacker who only has the database tries plain SHA-256 and a guess at the scheme.
  assert.notEqual(stored, sha256Hex('+2348031234567'));
  assert.notEqual(stored, crypto.createHash('sha256').update('phone\0' + sha256Hex('+2348031234567')).digest('hex'));
});

test('re-keying a legacy hash equals hashing the value fresh, so old data upgrades without the original value', () => {
  withEnv({ IDENTIFIER_HASH_KEYS: K1 }, () => {
    const legacy = sha256Hex('12345678901');
    assert.equal(rekeyLegacyHash('id_number', legacy), hashIdentifier('id_number', '12345678901'));
  });
});

test('lookups match the current key, older keys and (until switched off) legacy hashes', () => {
  let old = '';
  withEnv({ IDENTIFIER_HASH_KEYS: K1 }, () => { old = hashIdentifier('phone', '+2348030000000'); });
  withEnv({ IDENTIFIER_HASH_KEYS: `${K2},${K1}`, IDENTIFIER_HASH_ACCEPT_LEGACY: undefined }, () => {
    const c = identifierCandidates('phone', '+2348030000000');
    assert.equal(c[0], hashIdentifier('phone', '+2348030000000'));
    assert.ok(c.includes(old), 'rotated key still matches');
    assert.ok(c.includes(sha256Hex('+2348030000000')), 'legacy accepted during migration');
  });
  withEnv({ IDENTIFIER_HASH_KEYS: `${K2},${K1}`, IDENTIFIER_HASH_ACCEPT_LEGACY: 'false' }, () => {
    assert.ok(!identifierCandidates('phone', '+2348030000000').includes(sha256Hex('+2348030000000')));
  });
});

test('bad key settings are refused, and production will not start without one', () => {
  withEnv({ IDENTIFIER_HASH_KEYS: 'k1:tooshort' }, () => assert.throws(() => hashIdentifier('phone', 'x'), /IDENTIFIER_HASH_KEYS/));
  withEnv({ IDENTIFIER_HASH_KEYS: `${K1},${K1}` }, () => assert.throws(() => hashIdentifier('phone', 'x'), /repeated/));
  withEnv({ IDENTIFIER_HASH_KEYS: undefined, NODE_ENV: 'production' }, () => assert.throws(() => assertIdentifierHashConfigured(), /not set/));
  withEnv({ IDENTIFIER_HASH_KEYS: undefined, NODE_ENV: 'test' }, () => assert.doesNotThrow(() => assertIdentifierHashConfigured()));
  withEnv({ IDENTIFIER_HASH_KEYS: K1, NODE_ENV: 'production' }, () => assert.doesNotThrow(() => assertIdentifierHashConfigured()));
});
