/**
 * Converts hashes stored before keyed hashing (plain SHA-256) to keyed hashes, without needing the
 * original ID numbers, phone numbers or IPs: HMAC(key, kind + SHA-256 value) is computed from the stored
 * SHA-256 itself. See src/utils/identifier-hash.ts.
 *
 *   IDENTIFIER_HASH_KEYS=k1:... DATABASE_URL=... npx ts-node scripts/rekey-identifier-hashes.ts [--dry-run]
 *
 * Each column is converted in one transaction and recorded in identifier_rekey_ledger, so a crash changes
 * nothing and a second run skips finished columns. Run it right after deploying the keyed-hash release,
 * then set IDENTIFIER_HASH_ACCEPT_LEGACY=false.
 *
 * Not converted, on purpose: verification_events.ip_hash and email_events.recipient_hash (append-only tables,
 * the database refuses updates; old rows age out with the retention policy), and live_ledger.ip_geohash
 * (a coarse two-octet region marker, rolls over as new entries arrive).
 */
import 'dotenv/config';
import pool from '../src/db';
import { assertIdentifierHashConfigured, hashIdentifier, rekeyLegacyHash, type HashKind } from '../src/utils/identifier-hash';

interface Target {
  table: string;
  column: string;
  kind: HashKind | ((row: Record<string, string>) => HashKind | null);
  /** Other columns the kind depends on. */
  extra?: string[];
  where?: string;
}

const HEX64 = /^[0-9a-f]{64}$/;

const TARGETS: Target[] = [
  { table: 'verified_identities', column: 'id_number_hash', kind: 'id_number', where: "id_number_hash <> ''" },
  {
    table: 'blacklist',
    column: 'value',
    extra: ['type'],
    kind: (r) => ({ phone: 'phone', device_id: 'device', id_number_hash: 'id_number', ip_range: 'blacklist_ip_range' } as Record<string, HashKind>)[r.type] ?? null,
  },
  { table: 'fraud_graph_nodes', column: 'node_hash', kind: 'graph_node' },
  { table: 'live_ledger', column: 'device_fingerprint_hash', kind: 'device', where: 'device_fingerprint_hash IS NOT NULL' },
  { table: 'live_ledger', column: 'user_agent_hash', kind: 'user_agent', where: 'user_agent_hash IS NOT NULL' },
  { table: 'inquiry_submissions', column: 'ip_hash', kind: 'ip', where: 'ip_hash IS NOT NULL' },
  { table: 'sms_messages', column: 'phone_hash', kind: 'phone' },
];

async function run(dryRun: boolean): Promise<void> {
  assertIdentifierHashConfigured();
  const keyId = (process.env.IDENTIFIER_HASH_KEYS ?? '').split(',')[0]?.split(':')[0]?.trim();
  if (!keyId) throw new Error('IDENTIFIER_HASH_KEYS is not set');

  for (const t of TARGETS) {
    const done = await pool.query('SELECT 1 FROM identifier_rekey_ledger WHERE table_name = $1 AND column_name = $2', [t.table, t.column]);
    if (done.rowCount) {
      console.log(`${t.table}.${t.column}: already converted, skipped`);
      continue;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Block other writers of this table for the short time the conversion takes, so no row is half old, half new.
      await client.query(`LOCK TABLE ${t.table} IN SHARE ROW EXCLUSIVE MODE`);
      const cols = [t.column, ...(t.extra ?? [])].join(', ');
      const rows = await client.query(`SELECT id, ${cols} FROM ${t.table}${t.where ? ` WHERE ${t.where}` : ''}`);
      let updated = 0;
      let rawNow = 0;
      for (const row of rows.rows) {
        const kind = typeof t.kind === 'function' ? t.kind(row) : t.kind;
        const current = String(row[t.column] ?? '');
        if (!kind || !current) continue;
        // A 64 character hex value is a stored SHA-256. Anything else was stored as typed (older admin entries),
        // so it is the real value and is hashed directly, which also removes it from the database in the clear.
        const next = HEX64.test(current) ? rekeyLegacyHash(kind, current) : hashIdentifier(kind, current);
        if (!HEX64.test(current)) rawNow++;
        if (!dryRun) await client.query(`UPDATE ${t.table} SET ${t.column} = $1 WHERE id = $2`, [next, row.id]);
        updated++;
      }
      if (dryRun) {
        await client.query('ROLLBACK');
        console.log(`${t.table}.${t.column}: would convert ${updated} rows (${rawNow} stored in the clear)`);
      } else {
        await client.query('INSERT INTO identifier_rekey_ledger (table_name, column_name, key_id, rows_updated) VALUES ($1,$2,$3,$4)', [t.table, t.column, keyId, updated]);
        await client.query('COMMIT');
        console.log(`${t.table}.${t.column}: converted ${updated} rows (${rawNow} stored in the clear)`);
      }
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }
}

run(process.argv.includes('--dry-run'))
  .then(() => pool.end())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
