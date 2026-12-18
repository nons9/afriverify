import { test } from 'node:test';
import assert from 'node:assert/strict';
import { score, Facts } from '../src/services/risk-decision.service';
import { decideSchema } from '../src/routes/risk';

const good: Facts['identity'] = { verification_level: 2, trust_score: 80, is_blacklisted: false, aml_status: 'clear', is_pep: false };
const ok = { identity: 'ok', blacklist: 'ok', network: 'ok', continuity: 'ok' } as const;

test('clean verified subject is allowed with high confidence', () => {
  const d = score({ subjectKnown: true, blacklisted: false, identity: good, networkRiskScore: 0, continuityFlags: [] }, { ...ok });
  assert.equal(d.action, 'allow');
  assert.equal(d.confidence, 'high');
  assert.equal(d.score, 0);
});

test('blacklist hit blocks', () => {
  const d = score({ subjectKnown: true, blacklisted: true, identity: good }, { ...ok });
  assert.equal(d.action, 'block');
  assert.equal(d.reasons[0].code, 'BLACKLISTED');
});

test('blocked AML status blocks', () => {
  const d = score({ subjectKnown: true, blacklisted: false, identity: { ...good, aml_status: 'blocked' } }, { ...ok });
  assert.equal(d.action, 'block');
});

test('soft signals alone never block, even when they add up past the block threshold', () => {
  const d = score({
    subjectKnown: true, blacklisted: false,
    identity: { ...good, trust_score: 10, aml_status: 'flagged', is_pep: true },
    networkRiskScore: 90,
    continuityFlags: ['impossible_location_change', 'device_changed', 'concurrent_sessions_detected']
  }, { ...ok });
  assert.equal(d.score, 100);
  assert.equal(d.action, 'review');
});

test('unknown subject is flagged but not blocked, and confidence drops', () => {
  const d = score({ subjectKnown: false, blacklisted: false }, { ...ok, network: 'not_applicable', continuity: 'not_applicable' });
  assert.ok(d.reasons.some((r) => r.code === 'SUBJECT_NOT_VERIFIED'));
  assert.equal(d.action, 'allow');
  assert.equal(d.confidence, 'medium');
});

test('unavailable signals lower confidence and are never treated as clean', () => {
  const d = score({ subjectKnown: true, blacklisted: false, identity: good }, { ...ok, network: 'unavailable', continuity: 'unavailable' });
  assert.equal(d.confidence, 'low');
});

test('custom thresholds apply', () => {
  const d = score({ subjectKnown: false, blacklisted: false }, { ...ok }, { review_at: 20, block_at: 90 });
  assert.equal(d.action, 'review');
});

test('reasons never carry personal data fields', () => {
  const d = score({ subjectKnown: true, blacklisted: true, identity: good }, { ...ok });
  for (const r of d.reasons) assert.deepEqual(Object.keys(r).sort(), ['code', 'message', 'weight']);
});

test('request validation', () => {
  assert.equal(decideSchema.safeParse({ event: 'signup', subject: {} }).success, false);
  assert.equal(decideSchema.safeParse({ event: 'signup', subject: { phone: '+2348012345678' } }).success, false);
  assert.equal(decideSchema.safeParse({ event: 'signup', subject: { phone: '+2348012345678' }, consent_reference: 'c1' }).success, true);
  assert.equal(decideSchema.safeParse({ event: 'login', subject: { identity_id: '3f0b7c1e-0000-4000-8000-000000000001' } }).success, true);
  assert.equal(decideSchema.safeParse({ event: 'login', subject: { identity_id: '3f0b7c1e-0000-4000-8000-000000000001' }, thresholds: { review_at: 80, block_at: 50 } }).success, false);
});
