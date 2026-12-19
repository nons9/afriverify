/**
 * Risk decision: one call that turns every signal AfriVerify holds into allow / review / block.
 *
 * Design rules (see docs/FRAUD-INTELLIGENCE-DESIGN.md):
 *  - Hard facts (our own blacklist, a blocked AML status) can block. Soft or shared signals (network graph,
 *    device and location continuity) can send a case to review at most. We never auto-block on shared reports.
 *  - A signal that could not be read is reported as "unavailable". It lowers confidence and is never counted as clean.
 *  - Reasons are plain codes. They never carry names, ID numbers or facts about another person.
 */
import { queryOne } from '../db';
import { checkBlacklist } from './blacklist.service';
import { evaluateNetworkRisk } from './orbitshield/fraud-graph.service';
import { recordContinuity } from './orbitshield/live-ledger.service';
import { identifierCandidates, hashIdentifier } from '../utils/identifier-hash';
import { query } from '../db';
import logger from '../utils/logger';

export type RiskEvent = 'signup' | 'login' | 'payout' | 'profile_change' | 'other';
export type RiskAction = 'allow' | 'review' | 'block';
export type SignalState = 'ok' | 'unavailable' | 'not_applicable';

export const POLICY_VERSION = 'default-2026-12';
export const DEFAULT_REVIEW_AT = 40;
export const DEFAULT_BLOCK_AT = 85;

export interface Reason { code: string; weight: number; message: string; hard: boolean }

export interface Facts {
  subjectKnown: boolean;
  blacklisted: boolean;
  identity?: {
    verification_level: number;
    trust_score: number | null;
    is_blacklisted: boolean;
    aml_status: string | null;
    is_pep: boolean;
  };
  networkRiskScore?: number;
  connectedFraudReports?: number;
  continuityFlags?: string[];
  continuityScore?: number;
}

export interface Decision {
  score: number;
  action: RiskAction;
  confidence: 'high' | 'medium' | 'low';
  reasons: Array<Omit<Reason, 'hard'>>;
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/** Pure: facts and signal states in, decision out. No I/O, so it can be tested exhaustively. */
export function score(
  facts: Facts,
  signals: Record<string, SignalState>,
  thresholds: { review_at: number; block_at: number } = { review_at: DEFAULT_REVIEW_AT, block_at: DEFAULT_BLOCK_AT }
): Decision {
  const reasons: Reason[] = [];
  const add = (code: string, weight: number, message: string, hard = false) => reasons.push({ code, weight, message, hard });

  if (facts.blacklisted) add('BLACKLISTED', 100, 'This subject is on a block list.', true);
  const id = facts.identity;
  if (id) {
    if (id.is_blacklisted) add('IDENTITY_BLOCKED', 100, 'This identity is blocked.', true);
    if (id.aml_status === 'blocked') add('AML_BLOCKED', 100, 'This identity failed a financial crime screening.', true);
    else if (id.aml_status === 'flagged') add('AML_FLAGGED', 45, 'This identity needs a financial crime review.');
    if (id.verification_level < 1) add('SUBJECT_NOT_VERIFIED', 25, 'This identity is not fully verified yet.');
    if (id.trust_score !== null && id.trust_score < 30) add('LOW_TRUST', 30, 'This identity has a low trust score.');
    else if (id.trust_score !== null && id.trust_score < 50) add('REDUCED_TRUST', 15, 'This identity has a reduced trust score.');
    if (id.is_pep) add('PEP', 10, 'This identity is a politically exposed person.');
  } else {
    add('SUBJECT_NOT_VERIFIED', 25, 'We have no verified identity for this subject.');
  }
  if ((facts.networkRiskScore ?? 0) >= 60) add('NETWORK_RISK_HIGH', 45, 'Strong links to reported fraud activity.');
  else if ((facts.networkRiskScore ?? 0) >= 30) add('NETWORK_RISK_ELEVATED', 25, 'Some links to reported fraud activity.');
  const flags = facts.continuityFlags ?? [];
  if (flags.includes('impossible_location_change')) add('IMPOSSIBLE_TRAVEL', 35, 'Location changed faster than travel allows.');
  else if (flags.includes('location_changed')) add('LOCATION_CHANGED', 10, 'Location changed since the last check.');
  if (flags.includes('device_changed')) add('DEVICE_CHANGED', 15, 'A new device was used.');
  if (flags.includes('concurrent_sessions_detected')) add('CONCURRENT_SESSIONS', 20, 'Several sessions are active at once.');

  const total = clamp(reasons.reduce((s, r) => s + r.weight, 0));
  const hasHard = reasons.some((r) => r.hard);
  let action: RiskAction = 'allow';
  if (hasHard && total >= thresholds.block_at) action = 'block';
  else if (total >= thresholds.review_at) action = 'review';
  // Soft signals alone never block: a high total without a hard reason is capped at review.

  const unavailable = Object.values(signals).filter((s) => s === 'unavailable').length;
  const confidence: Decision['confidence'] = unavailable >= 2 ? 'low' : unavailable === 1 || !facts.subjectKnown ? 'medium' : 'high';

  return {
    score: total,
    action,
    confidence,
    reasons: reasons.map(({ code, weight, message }) => ({ code, weight, message }))
  };
}

export interface DecideInput {
  event: RiskEvent;
  identityId?: string;
  phone?: string;
  idNumber?: string;
  deviceId?: string;
  ip?: string;
  userAgent?: string;
  platform: string;
  apiKeyId: string;
  requestId?: string;
  thresholds?: { review_at?: number; block_at?: number };
}

const COLLECT_TIMEOUT_MS = 2500;
function withTimeout<T>(p: Promise<T>, ms = COLLECT_TIMEOUT_MS): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms).unref())]);
}

async function collect<T>(name: string, signals: Record<string, SignalState>, fn: () => Promise<T>): Promise<T | undefined> {
  try {
    const v = await withTimeout(fn());
    signals[name] = 'ok';
    return v;
  } catch (err) {
    signals[name] = 'unavailable';
    logger.warn('risk: signal unavailable', { signal: name, error: (err as Error).message });
    return undefined;
  }
}

export async function decide(input: DecideInput) {
  const signals: Record<string, SignalState> = {};

  // Resolve the subject first: the other signals key off the identity id.
  const identity = await collect('identity', signals, async () => {
    if (input.identityId) {
      return queryOne<{ id: string } & NonNullable<Facts['identity']>>(
        `SELECT id, verification_level, trust_score, is_blacklisted, aml_status, is_pep
         FROM verified_identities WHERE id = $1`, [input.identityId]);
    }
    if (input.phone) {
      return queryOne<{ id: string } & NonNullable<Facts['identity']>>(
        `SELECT id, verification_level, trust_score, is_blacklisted, aml_status, is_pep
         FROM verified_identities WHERE phone = $1`, [input.phone]);
    }
    if (input.idNumber) {
      return queryOne<{ id: string } & NonNullable<Facts['identity']>>(
        `SELECT id, verification_level, trust_score, is_blacklisted, aml_status, is_pep
         FROM verified_identities WHERE id_number_hash = ANY($1::text[])`,
        [identifierCandidates('id_number', input.idNumber)]);
    }
    return undefined;
  });

  const [bl, net, cont] = await Promise.all([
    collect('blacklist', signals, () => checkBlacklist({ phone: input.phone, device_id: input.deviceId, id_number: input.idNumber })),
    identity?.id
      ? collect('network', signals, () => evaluateNetworkRisk(identity.id, input.deviceId, input.ip))
      : Promise.resolve((signals.network = 'not_applicable', undefined)),
    identity?.id
      ? collect('continuity', signals, () => recordContinuity({
          identityId: identity.id, platformName: input.platform, ipAddress: input.ip,
          deviceId: input.deviceId, userAgent: input.userAgent }))
      : Promise.resolve((signals.continuity = 'not_applicable', undefined))
  ]);

  const facts: Facts = {
    subjectKnown: Boolean(identity),
    blacklisted: Boolean(bl?.blacklisted),
    identity: identity ?? undefined,
    networkRiskScore: net?.networkRiskScore,
    connectedFraudReports: net?.connectedFraudReports,
    continuityFlags: cont?.flags,
    continuityScore: cont?.continuityScore
  };
  const thresholds = {
    review_at: input.thresholds?.review_at ?? DEFAULT_REVIEW_AT,
    block_at: input.thresholds?.block_at ?? DEFAULT_BLOCK_AT
  };
  const d = score(facts, signals, thresholds);
  const policy = { version: POLICY_VERSION, ...thresholds };

  const row = await queryOne<{ id: string; created_at: string }>(
    `INSERT INTO risk_decisions
       (api_key_id, platform, event, identity_id, phone_hash, id_number_hash, score, action, confidence,
        reasons, signals, policy, request_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING id, created_at`,
    [input.apiKeyId, input.platform, input.event, identity?.id ?? null,
     input.phone ? hashIdentifier('phone', input.phone) : null,
     input.idNumber ? hashIdentifier('id_number', input.idNumber) : null,
     d.score, d.action, d.confidence, JSON.stringify(d.reasons), JSON.stringify(signals),
     JSON.stringify(policy), input.requestId ?? null]
  );

  return {
    decision_id: row!.id,
    decided_at: row!.created_at,
    event: input.event,
    subject_known: facts.subjectKnown,
    score: d.score,
    action: d.action,
    confidence: d.confidence,
    reasons: d.reasons,
    signals,
    policy
  };
}
