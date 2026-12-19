// DB-backed: needs a scratch database that already has the migrations applied. Skipped unless set.
//   TEST_REKEY_DATABASE_URL=postgresql://user:pass@localhost:5432/scratch npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { spawnSync } from 'child_process';
import { Client } from 'pg';

const URL_ = process.env.TEST_REKEY_DATABASE_URL;
const skip = !URL_ && 'set TEST_REKEY_DATABASE_URL to a migrated scratch database to run';
const KEY = 'k1:' + 'c3'.repeat(32);

test('re-keying converts old plain SHA-256 rows, blacklist lookups keep working, and a second run does nothing', { skip, timeout: 60_000 }, async () => {
  process.env.DATABASE_URL = URL_;
  process.env.IDENTIFIER_HASH_KEYS = KEY;
  process.env.NODE_ENV = 'test';
  const { sha256Hex, hashIdentifier } = await import('../src/utils/identifier-hash');
  const { checkBlacklist, addToBlacklist } = await import('../src/services/blacklist.service');
  const { blacklistValue } = await import('../src/services/blacklist.service');

  const db = new Client({ connectionString: URL_ });
  await db.connect();
  try {
    await db.query('DELETE FROM blacklist; DELETE FROM identifier_rekey_ledger;');
    // Rows as the previous release wrote them: plain SHA-256, plus one admin entry stored as typed.
    await db.query(`INSERT INTO blacklist (type, value, reason, scope, added_by, confirmed_at) VALUES
      ('id_number_hash', $1, 'old nin', 'global', 't', NOW()),
      ('phone', $2, 'old phone', 'global', 't', NOW()),
      ('device_id', 'raw-device-typed-by-admin', 'raw', 'global', 't', NOW())`, [sha256Hex('12345678901'), sha256Hex('+2348030000001')]);

    const run = (...args: string[]) => spawnSync(process.execPath, ['--require', 'ts-node/register/transpile-only', path.join(__dirname, '..', 'src', 'db', 'rekey-identifier-hashes.ts'), ...args], {
      env: { ...process.env }, encoding: 'utf8',
    });

    // A dry run changes nothing.
    const dry = run('--dry-run');
    assert.equal(dry.status, 0, dry.stderr);
    assert.ok((await db.query('SELECT 1 FROM blacklist WHERE value = $1', [sha256Hex('12345678901')])).rowCount === 1);

    const first = run('--run');
    assert.equal(first.status, 0, first.stderr);
    assert.equal((await db.query('SELECT 1 FROM blacklist WHERE value = $1', [sha256Hex('12345678901')])).rowCount, 0, 'plain SHA-256 is gone');
    assert.equal((await db.query('SELECT 1 FROM blacklist WHERE value = $1', [hashIdentifier('id_number', '12345678901')])).rowCount, 1, 'keyed hash is there');
    assert.equal((await db.query("SELECT 1 FROM blacklist WHERE value = 'raw-device-typed-by-admin'")).rowCount, 0, 'raw admin entry no longer in the clear');

    // The API lookups still find all three, with legacy hashes no longer accepted.
    process.env.IDENTIFIER_HASH_ACCEPT_LEGACY = 'false';
    assert.equal((await checkBlacklist({ id_number: '12345678901' })).blacklisted, true);
    assert.equal((await checkBlacklist({ phone: '+2348030000001' })).blacklisted, true);
    assert.equal((await checkBlacklist({ device_id: 'raw-device-typed-by-admin' })).blacklisted, true);
    assert.equal((await checkBlacklist({ id_number: '99999999999' })).blacklisted, false);

    // New entries go in keyed, and the admin console path stores the same value as the API path.
    await addToBlacklist({ type: 'phone', value: '+2348030000002', reason: 'new', scope: 'global', added_by: 't' });
    assert.equal((await db.query('SELECT 1 FROM blacklist WHERE value = $1', [blacklistValue('phone', '+2348030000002')])).rowCount, 1);

    // A second run skips finished columns, so nothing is wrapped twice.
    const again = run('--run');
    assert.equal(again.status, 0, again.stderr);
    assert.match(again.stdout, /already converted/);
    assert.equal((await checkBlacklist({ id_number: '12345678901' })).blacklisted, true);
  } finally {
    await db.end();
    const { default: pool } = await import('../src/db');
    await pool.end();
  }
});
