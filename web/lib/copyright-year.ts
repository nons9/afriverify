/**
 * The year shown in the site-wide copyright line. It is read from the clock every time a page is rendered,
 * never stored, so it moves to the new year by itself on 1 January:
 *  - the root layout revalidates pages daily, so server-rendered HTML picks up the new year within a day, and
 *  - the browser swaps in its own current year as soon as the page loads (see components/copyright.tsx).
 */
export function copyrightYear(now: Date = new Date()): number {
  return now.getFullYear();
}
