'use client';

import { Suspense, useState, FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('The two passwords do not match.'); return; }
    setLoading(true);
    try {
      await api.post('/v1/auth/reset-password', { token, password });
      setDone(true);
    } catch (err: unknown) {
      setError((err as Error).message || 'We could not change the password. Try again.');
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <div className="text-center">
        <h1 className="text-2xl font-bold text-white">This link is not complete</h1>
        <p className="text-slate-300 text-base mt-3">Open the link from your email again, or ask for a new one.</p>
        <p className="mt-6 text-base"><Link href="/forgot-password" className="text-indigo-400 hover:text-indigo-300 underline">Get a new link</Link></p>
      </div>
    );
  }

  if (done) {
    return (
      <div className="text-center">
        <h1 className="text-2xl font-bold text-white">Password changed</h1>
        <p className="text-slate-300 text-base mt-3">Sign in with your new password. Other devices were signed out.</p>
        <p className="mt-6"><Link href="/login" className="inline-block bg-indigo-500 hover:bg-indigo-400 text-ink font-semibold px-6 py-3 rounded-lg">Sign in</Link></p>
      </div>
    );
  }

  const field = 'w-full bg-white/5 border border-white/10 text-white placeholder-slate-500 rounded-lg px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-colors';
  return (
    <div>
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-white">Choose a new password</h1>
        <p className="text-slate-300 text-base mt-2">Use at least 8 characters.</p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-300 text-base px-4 py-3 rounded-lg">
            {error}{' '}
            {/expired|already used/i.test(error) && <Link href="/forgot-password" className="underline">Get a new link</Link>}
          </div>
        )}
        <div>
          <label htmlFor="rp-new" className="block text-base font-medium text-slate-200 mb-1.5">New password</label>
          <input id="rp-new" type="password" required autoFocus autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor="rp-confirm" className="block text-base font-medium text-slate-200 mb-1.5">Type it again</label>
          <input id="rp-confirm" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} />
        </div>
        <button type="submit" disabled={loading} className="w-full bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 disabled:cursor-not-allowed text-ink font-semibold py-3 rounded-lg text-base transition-colors">
          {loading ? 'Saving...' : 'Change password'}
        </button>
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={null}>
      <ResetForm />
    </Suspense>
  );
}
