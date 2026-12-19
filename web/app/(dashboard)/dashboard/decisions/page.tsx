'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

interface Latest {
  id: string;
  event: string;
  action: 'allow' | 'review' | 'block';
  score: number;
  confidence: string;
  platform: string;
  created_at: string;
  top_reason: string | null;
}

interface Summary {
  days: number;
  total: number;
  allow: number;
  review: number;
  block: number;
  top_reasons: Array<{ code: string; count: number }>;
  signal_health: Record<string, { ok: number; unavailable: number }>;
  latest: Latest[];
}

const REASON_LABELS: Record<string, string> = {
  BLACKLISTED: 'On a block list',
  IDENTITY_BLOCKED: 'Identity blocked',
  AML_BLOCKED: 'Failed financial crime screening',
  AML_FLAGGED: 'Needs financial crime review',
  SUBJECT_NOT_VERIFIED: 'Identity not verified yet',
  LOW_TRUST: 'Low trust score',
  REDUCED_TRUST: 'Reduced trust score',
  PEP: 'Politically exposed person',
  NETWORK_RISK_HIGH: 'Strong links to reported fraud',
  NETWORK_RISK_ELEVATED: 'Some links to reported fraud',
  IMPOSSIBLE_TRAVEL: 'Impossible travel',
  LOCATION_CHANGED: 'Location changed',
  DEVICE_CHANGED: 'New device used',
  CONCURRENT_SESSIONS: 'Several sessions at once',
};

const SIGNAL_LABELS: Record<string, string> = {
  identity: 'Identity record',
  blacklist: 'Block lists',
  network: 'Fraud network',
  continuity: 'Device and location',
};

const PILL: Record<Latest['action'], string> = {
  allow: 'bg-emerald-400/15 text-emerald-300',
  review: 'bg-amber-500/15 text-amber-400',
  block: 'bg-red-400/15 text-red-300',
};

const pct = (n: number, total: number) => (total ? `${((n / total) * 100).toFixed(1)}%` : '0%');

export default function DecisionsPage() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setError('');
    api
      .get<Summary>(`/v1/developer/risk/decisions?days=${days}`)
      .then(setData)
      .catch((e: Error) => setError(e.message || 'Could not load decisions. Refresh to try again.'));
  }, [days]);

  const topMax = Math.max(1, ...(data?.top_reasons.map((r) => r.count) ?? [1]));

  return (
    <div className="p-6 md:p-10 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
        <div>
          <h1 className="font-serif text-3xl font-medium tracking-tight">Risk decisions</h1>
          <p className="text-slate-400 mt-1">What <code className="text-slate-300">POST /v1/risk/decide</code> said, across your keys.</p>
        </div>
        <label className="text-sm text-slate-400">
          Period{' '}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="ml-2 bg-slate-800 border border-white/10 rounded-lg px-3 py-2 text-white"
          >
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </label>
      </div>

      {error && <p role="alert" className="text-red-300 mb-6">{error}</p>}
      {!data && !error && <p className="text-slate-400">Loading.</p>}

      {data && data.total === 0 && (
        <div className="bg-slate-900 rounded-2xl p-8 max-w-xl">
          <h2 className="font-semibold mb-2">No decisions yet</h2>
          <p className="text-slate-400 leading-relaxed">
            Decisions appear here once a key with the <code className="text-slate-300">risk</code> permission calls
            <code className="text-slate-300"> POST /v1/risk/decide</code>. Turn on Risk decisions for a key on the API Keys page.
          </p>
        </div>
      )}

      {data && data.total > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ['Decisions', data.total.toLocaleString(), ''],
              ['Allowed', pct(data.allow, data.total), 'text-emerald-300'],
              ['Sent to review', pct(data.review, data.total), 'text-amber-400'],
              ['Blocked', pct(data.block, data.total), 'text-red-300'],
            ].map(([label, value, tone]) => (
              <div key={label} className="bg-slate-900 rounded-2xl p-5">
                <div className="text-sm text-slate-400">{label}</div>
                <div className={`font-serif text-3xl mt-1 tabular-nums ${tone}`}>{value}</div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-[1.5fr_1fr] gap-10 mt-10">
            <section aria-labelledby="latest">
              <h2 id="latest" className="text-xs uppercase tracking-[0.1em] text-slate-400 mb-2">Latest decisions</h2>
              <ul className="divide-y divide-white/10 border-t border-white/10">
                {data.latest.map((d) => (
                  <li key={d.id} className="grid grid-cols-[64px_1fr_84px_44px] gap-3 items-center py-3 text-[15px]">
                    <span className="text-slate-400 text-sm tabular-nums">
                      {new Date(d.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="min-w-0 truncate">
                      {d.event.replace('_', ' ')}
                      <span className="text-slate-500">
                        {' '}
                        , {d.top_reason ? REASON_LABELS[d.top_reason] ?? d.top_reason : 'no concerns'}
                      </span>
                    </span>
                    <span className={`text-center rounded-full px-2.5 py-0.5 text-sm font-semibold capitalize ${PILL[d.action]}`}>
                      {d.action}
                    </span>
                    <span className="text-right font-semibold tabular-nums">{d.score}</span>
                  </li>
                ))}
              </ul>
            </section>

            <div className="space-y-10">
              <section aria-labelledby="reasons">
                <h2 id="reasons" className="text-xs uppercase tracking-[0.1em] text-slate-400 mb-3">Top reasons</h2>
                {data.top_reasons.map((r) => (
                  <div key={r.code} className="mb-4">
                    <div className="flex justify-between text-[15px]">
                      <span>{REASON_LABELS[r.code] ?? r.code}</span>
                      <span className="tabular-nums text-slate-300">{r.count.toLocaleString()}</span>
                    </div>
                    <div className="h-1.5 rounded bg-white/10 mt-1.5">
                      <div className="h-1.5 rounded bg-gold-500" style={{ width: `${(r.count / topMax) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </section>

              <section aria-labelledby="health">
                <h2 id="health" className="text-xs uppercase tracking-[0.1em] text-slate-400 mb-2">Signal health</h2>
                <ul className="border-t border-white/10 divide-y divide-white/10">
                  {Object.entries(data.signal_health).map(([name, h]) => {
                    const total = h.ok + h.unavailable;
                    const bad = total > 0 && h.unavailable / total > 0.02;
                    return (
                      <li key={name} className="flex justify-between py-2.5 text-[15px]">
                        <span>{SIGNAL_LABELS[name] ?? name}</span>
                        <span className={bad ? 'text-amber-400' : 'text-emerald-300'}>
                          {bad ? `Unavailable ${pct(h.unavailable, total)} of the time` : 'Healthy'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
