'use client';

import { useEffect, useState } from 'react';

/**
 * Site-wide copyright line. One component so the wording and legal owner live in one place.
 * The year is never written by hand. The server HTML is regenerated daily (see `revalidate` in app/layout.tsx),
 * and once the page is open the browser replaces the year with its own, so neither needs a rebuild in January.
 */
export const COPYRIGHT_HOLDER = 'Sankofa Network';

export function Copyright({ className = '' }: { className?: string }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return (
    <span className={className}>
      &copy;{' '}
      {/* The new key after mount forces a redraw: React would otherwise keep the server's year on screen. */}
      <span key={mounted ? 'browser' : 'server'} suppressHydrationWarning>
        {new Date().getFullYear()}
      </span>{' '}
      {COPYRIGHT_HOLDER}. AfriVerify is a {COPYRIGHT_HOLDER} product. All rights reserved.
    </span>
  );
}

/** A slim, centred footer bar for layouts and pages that have no footer of their own. */
export function CopyrightBar({ className = '' }: { className?: string }) {
  return (
    <footer className={`border-t border-white/10 px-6 py-4 text-center text-xs text-slate-500 ${className}`}>
      <Copyright />
    </footer>
  );
}
