'use client';

import { useEffect, useState } from 'react';
import { copyrightYear } from '@/lib/copyright-year';

/**
 * Site-wide copyright line. One component so the wording and legal owner live in one place.
 * The year is never hard-coded. It is read from the clock on every server render (the root layout revalidates
 * pages daily, so prerendered HTML moves to the new year on its own), and the browser swaps in its own current
 * year on load, so nobody sees last year in January even before the next refresh.
 */
export const COPYRIGHT_HOLDER = 'Sankofa Network';

export function Copyright({ className = '' }: { className?: string }) {
  const [year, setYear] = useState(copyrightYear());
  useEffect(() => setYear(copyrightYear()), []);
  return (
    <span className={className}>
      &copy; <span suppressHydrationWarning>{year}</span> {COPYRIGHT_HOLDER}. AfriVerify is a {COPYRIGHT_HOLDER} product. All rights reserved.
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
