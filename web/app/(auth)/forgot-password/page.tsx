'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/v1/auth/forgot-password', { email });
      setSent(true);
    } catch (err: unknown) {
      setError((err as Error).message || 'We could not send that request. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-white text-center">Check your email</h1>
        <p className="text-slate-300 text-base mt-3 text-center">
          If <strong className="text-white">{email}</strong> has an account, we have sent a link to reset the password.
          It works once and expires in 30 minutes.
        </p>
        <p className="text-slate-400 text-base mt-4 text-center">Nothing arrived? Check your spam folder, or try again in a few minutes.</p>
        <p className="text-center text-base mt-8">
          <Link href="/login" className="text-indigo-400 hover:text-indigo-300 underline">Back to sign in</Link>
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="text-center mb-8">
        <h1 className="text-2xl font-bold text-white">Reset your password</h1>
        <p className="text-slate-300 text-base mt-2">Enter your account email and we will send you a link.</p>
      </div>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-300 text-base px-4 py-3 rounded-lg">{error}</div>
        )}
        <div>
          <label htmlFor="fp-email" className="block text-base font-medium text-slate-200 mb-1.5">Email</label>
          <input
            id="fp-email"
            type="email"
            required
            autoFocus
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="w-full bg-white/5 border border-white/10 text-white placeholder-slate-500 rounded-lg px-4 py-3 text-base focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-500/50 transition-colors"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full bg-indigo-500 hover:bg-indigo-400 disabled:opacity-50 disabled:cursor-not-allowed text-ink font-semibold py-3 rounded-lg text-base transition-colors"
        >
          {loading ? 'Sending...' : 'Send reset link'}
        </button>
      </form>
      <p className="text-center text-base text-slate-400 mt-6">
        <Link href="/login" className="text-indigo-400 hover:text-indigo-300 underline">Back to sign in</Link>
      </p>
    </div>
  );
}
