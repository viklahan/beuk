/* The build the writer is running, printed small in the side strip (SideStatus): "Beuk aa8fcc6 · Dec 2, 2026".
   Baked in at build time (Vite's VITE_* env: the Dockerfile's studio stage passes GIT_SHA and GIT_DATE, which
   deploy/install.sh sets), so it names the bundle in the writer's browser even when the service worker still
   serves an older one than the server's. A build that doesn't know its commit prints nothing, never a guess.
   No words to translate: the brand, the commit and a date in the interface language's own format. */

/** 'aa8fcc66' + '2026-12-02' in 'en' -> "Beuk aa8fcc6 · Dec 2, 2026"; null when the commit is unknown. */
export function buildLabel(sha: string | undefined, date: string | undefined, lang: string): string | null {
  const commit = (sha ?? '').trim();
  if (!/^[0-9a-f]{7,40}$/i.test(commit)) return null;
  const short = commit.slice(0, 7).toLowerCase();
  const d = /^\d{4}-\d{2}-\d{2}$/.test((date ?? '').trim()) ? new Date((date as string).trim() + 'T00:00:00Z') : null;
  if (!d || Number.isNaN(d.getTime())) return `Beuk ${short}`;
  let day: string;
  try {
    day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
  } catch {
    day = (date as string).trim();
  }
  return `Beuk ${short} · ${day}`;
}

/** This bundle's label, from the values Vite baked in. */
export function currentBuildLabel(lang: string): string | null {
  return buildLabel(import.meta.env.VITE_BEUK_BUILD as string | undefined, import.meta.env.VITE_BEUK_BUILD_DATE as string | undefined, lang);
}
