import { query, queryOne } from '../db';
import { downloadFromS3 } from '../utils/s3';
import { engineMatch } from './liveness.service';

export type PhotoVerdict = 'MATCH' | 'REVIEW' | 'NO_MATCH';
export const MAX_SCAN_AGE_MINUTES = 10;
export const MAX_PHOTOS = 6;

/** The engine says match, review, no_match or unable. Anything unsure is REVIEW, never MATCH. */
export function toVerdict(v: string | undefined): PhotoVerdict {
  if (v === 'match') return 'MATCH';
  if (v === 'no_match') return 'NO_MATCH';
  return 'REVIEW';
}

export type PhotoMatchOutcome =
  | { ok: true; results: { id: string; verdict: PhotoVerdict }[] }
  | { ok: false; status: number; error: string; message: string };

/**
 * Compare a partner's profile photos with the best frame of the person's most recent passed live scan.
 * Only a verdict per photo leaves this service. The frame, any embedding and any similarity score stay here,
 * and nothing about the photos is stored. A scan can be used once and only within MAX_SCAN_AGE_MINUTES.
 */
export async function matchPhotosToScan(
  identityId: string,
  platformName: string,
  photos: { id: string; data: Buffer }[],
  match: typeof engineMatch = engineMatch,
  load: typeof downloadFromS3 = downloadFromS3,
): Promise<PhotoMatchOutcome> {
  if (photos.length === 0 || photos.length > MAX_PHOTOS) {
    return { ok: false, status: 422, error: 'invalid_photos', message: `Send 1 to ${MAX_PHOTOS} photos.` };
  }
  const scan = await queryOne<{ id: string; best_frame_s3_key: string }>(
    `SELECT s.id, s.best_frame_s3_key FROM liveness_sessions s
      WHERE s.identity_id = $1 AND s.status = 'passed' AND s.best_frame_s3_key IS NOT NULL AND s.evidence_purged_at IS NULL
        AND s.completed_at > NOW() - make_interval(mins => $2)
        AND NOT EXISTS (SELECT 1 FROM photo_match_uses u WHERE u.liveness_session_id = s.id)
      ORDER BY s.completed_at DESC LIMIT 1`,
    [identityId, MAX_SCAN_AGE_MINUTES],
  );
  if (!scan) return { ok: false, status: 409, error: 'no_recent_scan', message: 'There is no recent unused live scan for this person.' };
  // Claim first, so two parallel requests cannot both use the same scan.
  const claimed = await query(
    `INSERT INTO photo_match_uses (liveness_session_id, platform_name, photo_count) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING liveness_session_id`,
    [scan.id, platformName.slice(0, 60), photos.length],
  );
  if (claimed.length === 0) return { ok: false, status: 409, error: 'no_recent_scan', message: 'There is no recent unused live scan for this person.' };
  const frame = await load(scan.best_frame_s3_key);
  const results: { id: string; verdict: PhotoVerdict }[] = [];
  for (const p of photos) {
    try {
      results.push({ id: p.id, verdict: toVerdict((await match(frame, p.data)).verdict) });
    } catch {
      results.push({ id: p.id, verdict: 'REVIEW' });
    }
  }
  return { ok: true, results };
}
