import { query, queryOne } from '../db';
import { sha256 } from '../utils/crypto';
import { hashIdentifier, identifierCandidates, type HashKind } from '../utils/identifier-hash';
import logger from '../utils/logger';

export interface BlacklistCheckParams {
  phone?: string;
  device_id?: string;
  id_number?: string;
  face_hash?: string;
}

export interface BlacklistResult {
  blacklisted: boolean;
  reason?: string;
  scope?: string;
}

export type BlacklistType = 'face_hash' | 'device_id' | 'phone' | 'ip_range' | 'id_number_hash';

const BLACKLIST_KIND: Record<Exclude<BlacklistType, 'face_hash'>, HashKind> = {
  phone: 'phone',
  device_id: 'device',
  id_number_hash: 'id_number',
  ip_range: 'blacklist_ip_range',
};

/** The value stored for a blacklist entry. One place, so the admin console and the API can never disagree. */
export function blacklistValue(type: BlacklistType, value: string): string {
  return type === 'face_hash' ? sha256(value) : hashIdentifier(BLACKLIST_KIND[type], value);
}

export async function checkBlacklist(
  params: BlacklistCheckParams
): Promise<BlacklistResult> {
  // Each value is matched under every hash it could be stored under (current key, older keys, and plain
  // SHA-256 until existing rows are re-keyed). See utils/identifier-hash.ts.
  const checks: Array<{ type: string; values: string[] }> = [];

  if (params.phone) checks.push({ type: 'phone', values: identifierCandidates('phone', params.phone) });
  if (params.device_id) checks.push({ type: 'device_id', values: identifierCandidates('device', params.device_id) });
  if (params.id_number) checks.push({ type: 'id_number_hash', values: identifierCandidates('id_number', params.id_number) });
  if (params.face_hash) checks.push({ type: 'face_hash', values: [params.face_hash] });

  for (const check of checks) {
    const entry = await queryOne<{ reason: string; scope: string }>(
      'SELECT reason, scope FROM blacklist WHERE type = $1 AND value = ANY($2::text[])',
      [check.type, check.values]
    );
    if (entry) {
      logger.warn('Blacklist hit', { type: check.type, scope: entry.scope });
      return { blacklisted: true, reason: entry.reason, scope: entry.scope };
    }
  }

  return { blacklisted: false };
}

export async function addToBlacklist(params: {
  identity_id?: string;
  type: BlacklistType;
  value: string;
  reason: string;
  scope: 'platform' | 'global';
  reported_by_platform?: string;
  added_by: string;
}): Promise<void> {
  const hashed = blacklistValue(params.type, params.value);

  await query(
    `INSERT INTO blacklist (identity_id, type, value, reason, scope, reported_by_platform, confirmed_at, added_by)
     VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7)
     ON CONFLICT DO NOTHING`,
    [
      params.identity_id ?? null,
      params.type,
      hashed,
      params.reason,
      params.scope,
      params.reported_by_platform ?? null,
      params.added_by
    ]
  );

  if (params.identity_id) {
    await query(
      `UPDATE verified_identities
       SET is_blacklisted = true, blacklist_reason = $1, blacklist_scope = $2, updated_at = NOW()
       WHERE id = $3`,
      [params.reason, params.scope, params.identity_id]
    );
  }
}
