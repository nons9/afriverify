import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/db', () => ({ query: vi.fn(), queryOne: vi.fn() }));
vi.mock('../src/utils/s3', () => ({ downloadFromS3: vi.fn() }));
vi.mock('../src/services/liveness.service', () => ({ engineMatch: vi.fn() }));

import { query, queryOne } from '../src/db';
import { matchPhotosToScan, toVerdict } from '../src/services/photo-match.service';

const photos = [{ id: 'a', data: Buffer.from('1') }, { id: 'b', data: Buffer.from('2') }];

describe('photo match', () => {
  it('only a clear match is MATCH, anything unsure is REVIEW', () => {
    expect(toVerdict('match')).toBe('MATCH');
    expect(toVerdict('no_match')).toBe('NO_MATCH');
    expect(toVerdict('review')).toBe('REVIEW');
    expect(toVerdict('unable')).toBe('REVIEW');
    expect(toVerdict(undefined)).toBe('REVIEW');
  });

  it('returns verdicts only, and never a score', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 's1', best_frame_s3_key: 'k' });
    vi.mocked(query).mockResolvedValueOnce([{ liveness_session_id: 's1' }] as never);
    const match = vi.fn().mockResolvedValueOnce({ verdict: 'match', similarity: 0.9 }).mockRejectedValueOnce(new Error('engine down'));
    const out = await matchPhotosToScan('id1', 'nech', photos, match as never, (async () => Buffer.from('f')) as never);
    expect(out).toEqual({ ok: true, results: [{ id: 'a', verdict: 'MATCH' }, { id: 'b', verdict: 'REVIEW' }] });
    expect(JSON.stringify(out)).not.toMatch(/similarity|0\.9/);
  });

  it('refuses when there is no recent unused scan, or the scan was just claimed by another request', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce(null as never);
    expect(await matchPhotosToScan('id1', 'nech', photos)).toMatchObject({ ok: false, status: 409, error: 'no_recent_scan' });
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 's1', best_frame_s3_key: 'k' });
    vi.mocked(query).mockResolvedValueOnce([] as never);
    expect(await matchPhotosToScan('id1', 'nech', photos)).toMatchObject({ ok: false, status: 409 });
  });

  it('refuses no photos and too many photos', async () => {
    expect(await matchPhotosToScan('id1', 'nech', [])).toMatchObject({ ok: false, status: 422 });
    expect(await matchPhotosToScan('id1', 'nech', Array.from({ length: 7 }, (_, i) => ({ id: String(i), data: Buffer.from('x') })))).toMatchObject({ ok: false, status: 422 });
  });
});
