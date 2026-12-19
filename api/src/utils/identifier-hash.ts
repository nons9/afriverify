import crypto from 'crypto';
import logger from './logger';

/**
 * Keyed hashing for identifiers that are easy to guess: national ID numbers, phone numbers, IP addresses.
 *
 * A plain SHA-256 of an 11 digit ID number can be reversed by trying every number, which takes minutes.
 * A keyed hash (HMAC-SHA-256) cannot be reversed without the secret key, and the key lives in the
 * environment, never in the database. A copy of the database alone no longer exposes any ID number.
 *
 *   keyed(kind, value) = HMAC-SHA-256(key, kind + NUL + SHA-256(value))
 *
 * The inner SHA-256 is kept on purpose: rows stored before this change hold SHA-256(value), and the same
 * HMAC wrapped around that stored value gives the new hash without ever needing the original number
 * (see scripts/rekey-identifier-hashes.ts). `kind` separates uses, so a phone hash can never equal an ID hash.
 *
 * Keys: IDENTIFIER_HASH_KEYS="k2:<64+ hex chars>,k1:<64+ hex chars>". The first key is current and is used for
 * every new hash. Older keys stay listed while data is being re-keyed, so lookups still match.
 * Generate one with:  node -e "console.log('k1:'+require('crypto').randomBytes(32).toString('hex'))"
 */

export type HashKind = 'id_number' | 'phone' | 'device' | 'email' | 'ip' | 'user_agent' | 'graph_node' | 'blacklist_ip_range';

interface Key {
  id: string;
  secret: Buffer;
}

let cache: { raw: string; keys: Key[] } | null = null;
let warned = false;

function parseKeys(raw: string): Key[] {
  const keys: Key[] = [];
  for (const part of raw.split(',').map((s) => s.trim()).filter(Boolean)) {
    const idx = part.indexOf(':');
    const id = idx > 0 ? part.slice(0, idx) : '';
    const hex = idx > 0 ? part.slice(idx + 1) : '';
    if (!/^[A-Za-z0-9_-]{1,16}$/.test(id) || !/^[0-9a-fA-F]{64,}$/.test(hex)) {
      throw new Error('IDENTIFIER_HASH_KEYS must look like "k1:<at least 64 hex characters>", comma separated, newest first');
    }
    keys.push({ id, secret: Buffer.from(hex, 'hex') });
  }
  if (new Set(keys.map((k) => k.id)).size !== keys.length) throw new Error('IDENTIFIER_HASH_KEYS has a repeated key id');
  return keys;
}

function keys(): Key[] {
  const raw = process.env.IDENTIFIER_HASH_KEYS ?? '';
  if (cache?.raw !== raw) cache = { raw, keys: raw ? parseKeys(raw) : [] };
  return cache.keys;
}

/** In production the service refuses to start without a key, so reversible hashes cannot be written by mistake. */
export function assertIdentifierHashConfigured(): void {
  if (keys().length > 0) return;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('IDENTIFIER_HASH_KEYS is not set. Identifier hashes would be reversible. Set it before starting in production.');
  }
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function wrap(key: Key, kind: HashKind, innerHex: string): string {
  return crypto.createHmac('sha256', key.secret).update(`${kind}\0${innerHex}`).digest('hex');
}

/** The hash to store. Uses the current key. Without any key (development and tests only) it falls back to plain SHA-256. */
export function hashIdentifier(kind: HashKind, value: string): string {
  const [current] = keys();
  if (!current) {
    if (!warned) {
      warned = true;
      logger.warn('IDENTIFIER_HASH_KEYS is not set: identifier hashes are plain SHA-256 and can be reversed. Development only.');
    }
    return sha256Hex(value);
  }
  return wrap(current, kind, sha256Hex(value));
}

/** Turns a hash stored before keyed hashing (plain SHA-256 of the value) into the current keyed hash, without the original value. */
export function rekeyLegacyHash(kind: HashKind, legacyHex: string): string {
  const [current] = keys();
  if (!current) throw new Error('IDENTIFIER_HASH_KEYS is not set');
  return wrap(current, kind, legacyHex);
}

/**
 * Every hash this value could be stored under: current key first, then older keys, then (until the data is
 * re-keyed and IDENTIFIER_HASH_ACCEPT_LEGACY=false) the old plain SHA-256. Use it for lookups, never for writes.
 */
export function identifierCandidates(kind: HashKind, value: string): string[] {
  const inner = sha256Hex(value);
  const out = keys().map((k) => wrap(k, kind, inner));
  if (out.length === 0 || process.env.IDENTIFIER_HASH_ACCEPT_LEGACY !== 'false') out.push(inner);
  return [...new Set(out)];
}
