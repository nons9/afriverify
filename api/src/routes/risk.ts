import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requirePermission } from '../middleware/auth';
import { rateLimitApiKey } from '../middleware/rateLimit';
import { validateBody } from '../middleware/validate';
import { idempotency } from '../middleware/idempotency';
import { writeAuditEvent } from '../middleware/audit';
import '../middleware/requestId';
import { decide } from '../services/risk-decision.service';

const router = Router();
router.use(authenticate);
router.use(rateLimitApiKey);
router.use(idempotency);

// The subject can be named by identity id (the platform already holds it) or looked up by phone or ID number.
// Looking up by phone or ID number needs the platform's record of the user's consent, as in /identity/connect.
export const decideSchema = z
  .object({
    event: z.enum(['signup', 'login', 'payout', 'profile_change', 'other']),
    subject: z.object({
      identity_id: z.string().uuid().optional(),
      phone: z.string().min(7).max(20).optional(),
      id_number: z.string().min(4).max(40).optional()
    }),
    device_id: z.string().min(1).max(200).optional(),
    ip: z.string().min(3).max(64).optional(),
    consent_reference: z.string().min(1).max(255).optional(),
    thresholds: z
      .object({ review_at: z.number().int().min(1).max(99), block_at: z.number().int().min(2).max(100) })
      .refine((t) => t.review_at < t.block_at, { message: 'review_at must be lower than block_at' })
      .optional()
  })
  .refine((b) => b.subject.identity_id || b.subject.phone || b.subject.id_number, {
    message: 'Give at least one of subject.identity_id, subject.phone or subject.id_number',
    path: ['subject']
  })
  .refine((b) => b.subject.identity_id || Boolean(b.consent_reference), {
    message: 'consent_reference is required when the subject is given by phone or ID number',
    path: ['consent_reference']
  });

router.post(
  '/decide',
  requirePermission('risk'),
  validateBody(decideSchema),
  async (req: Request, res: Response): Promise<void> => {
    const b = req.body as z.infer<typeof decideSchema>;
    const result = await decide({
      event: b.event,
      identityId: b.subject.identity_id,
      phone: b.subject.phone,
      idNumber: b.subject.id_number,
      deviceId: b.device_id ?? (req.headers['x-device-id'] as string | undefined),
      ip: b.ip ?? req.ip,
      userAgent: req.headers['user-agent'],
      platform: req.platform ?? 'unknown',
      apiKeyId: req.apiKey!.id,
      requestId: req.requestId,
      thresholds: b.thresholds
    });
    await writeAuditEvent(req, {
      event_type: 'risk_decision',
      risk_score: result.score,
      result: result.action === 'block' ? 'failed' : 'passed',
      metadata: { decision_id: result.decision_id, event: b.event, action: result.action, score: result.score,
                  ...(b.consent_reference ? { consent_reference: b.consent_reference } : {}) }
    });
    res.json(result);
  }
);

export default router;
