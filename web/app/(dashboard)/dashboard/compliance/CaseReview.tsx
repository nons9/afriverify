'use client';

import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';

interface Detail {
  id: string;
  case_ref: string;
  status: string;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  scan: { verdict: string | null; liveness_score: number | null; flags: string[]; face_match: string | null };
  evidence: { face_capture: boolean; id_photo: boolean; extra_frames: number; purged: boolean };
  events: { actor: string; action: string; note: string | null; created_at: string }[];
}

const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const ACTION: Record<string, string> = {
  approved: 'Approved', rejected: 'Rejected', viewed_face_capture: 'Opened the face capture', viewed_id_photo: 'Opened the ID photo',
};

function Evidence({ path, label }: { path: string; label: string }) {
  const [src, setSrc] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let url = '';
    let dead = false;
    api.imageUrl(path).then((u) => { url = u; if (!dead) setSrc(u); }).catch((e: Error) => setErr(e.message));
    return () => { dead = true; if (url) URL.revokeObjectURL(url); };
  }, [path]);
  return (
    <figure className="min-w-0">
      <figcaption className="text-xs text-slate-400 mb-1">{label}</figcaption>
      {err ? <p className="text-xs text-amber-400">{err}</p>
        : !src ? <div className="h-40 flex items-center justify-center text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /></div>
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={src} alt={label} className="w-full max-h-72 object-contain rounded-lg bg-black/30" />}
    </figure>
  );
}

export function CaseReview({ id, open, onDecided }: { id: string; open: boolean; onDecided: (msg: string) => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const load = () => api.get<Detail>(`/v1/developer/compliance/cases/${id}`).then(setD).catch((e: Error) => setErr(e.message));
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id]);

  async function decide(status: 'approved' | 'rejected') {
    setErr('');
    if (note.trim().length < 3) { setErr('Add a short note saying why. It is kept with the decision.'); return; }
    setBusy(true);
    try {
      await api.patch(`/v1/developer/compliance/cases/${id}`, { status, resolution_note: note.trim() });
      onDecided(status === 'approved' ? 'Case approved. The person can continue.' : 'Case rejected.');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  if (!d) return err ? <p className="text-sm text-red-400 mt-3">{err}</p> : <div className="mt-3 text-slate-500"><Loader2 className="w-4 h-4 animate-spin" /></div>;
  const s = d.scan;
  return (
    <div className="mt-4 space-y-4 border-t border-white/[0.06] pt-4">
      <div className="grid grid-cols-2 gap-4">
        {d.evidence.face_capture
          ? <Evidence path={`/v1/developer/compliance/cases/${id}/evidence/face`} label="Face capture" />
          : <p className="text-xs text-slate-500">{d.evidence.purged ? 'The face capture was deleted after the retention period.' : 'No face capture is stored for this case.'}</p>}
        {d.evidence.id_photo
          ? <Evidence path={`/v1/developer/compliance/cases/${id}/evidence/id`} label="Photo on the ID" />
          : <p className="text-xs text-slate-500">No ID photo. This was a face-only check.</p>}
      </div>
      <dl className="text-sm grid grid-cols-2 gap-x-4 gap-y-1">
        <dt className="text-slate-400">Scan result</dt><dd className="text-white">{s.verdict ?? 'Not recorded'}</dd>
        <dt className="text-slate-400">Liveness score</dt><dd className="text-white">{s.liveness_score != null ? Number(s.liveness_score).toFixed(2) : 'Not recorded'}</dd>
        <dt className="text-slate-400">Face match</dt><dd className="text-white">{s.face_match === 'no_id_photo' ? 'No ID photo to match' : (s.face_match ?? 'Not recorded')}</dd>
        <dt className="text-slate-400">Flags</dt><dd className="text-white">{s.flags.length ? s.flags.join(', ') : 'None'}</dd>
      </dl>
      {d.events.length > 0 && (
        <ul className="text-xs text-slate-400 space-y-1">
          {d.events.map((e, i) => (
            <li key={i}>{when(e.created_at)}, {e.actor}: {ACTION[e.action] ?? e.action}{e.note ? `. Note: ${e.note}` : ''}</li>
          ))}
        </ul>
      )}
      {open ? (
        <div className="space-y-2">
          <label htmlFor={`note-${id}`} className="text-sm text-slate-300">Why are you deciding this way?</label>
          <textarea id={`note-${id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2}
            className="w-full rounded-lg bg-white/5 border border-white/10 p-3 text-sm text-white" />
          {err && <p className="text-sm text-red-400" role="alert">{err}</p>}
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => decide('approved')} className="text-sm font-medium px-4 py-2 rounded-lg bg-emerald-600 text-white disabled:opacity-50">Approve</button>
            <button type="button" disabled={busy} onClick={() => decide('rejected')} className="text-sm font-medium px-4 py-2 rounded-lg border border-white/20 text-slate-200 disabled:opacity-50">Reject</button>
          </div>
        </div>
      ) : (
        <p className="text-sm text-slate-400">Decided by {d.resolved_by ?? 'unknown'}{d.resolved_at ? ` on ${when(d.resolved_at)}` : ''}.{d.resolution_note ? ` Note: ${d.resolution_note}` : ''}</p>
      )}
    </div>
  );
}
