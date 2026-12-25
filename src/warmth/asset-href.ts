import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { clientDir } from './pages.js';

/**
 * A client/ file's address with its bytes' hash as ?v=, so a page and its stylesheet and scripts always change
 * together. The app sends `no-cache` with these files, but the edge replaces that with "keep for 4 hours" (measured
 * on beuk.studio, 2026-12-25), so a file at an unchanged address is served from the browser's old copy after a
 * deploy: the new /byok drew with the old sheet and without its animation until a hard refresh. The studio's service
 * worker never answers these pages' files, so ?v= is enough.
 *
 * `href` is the file's path under client/ ("/site/blog.css"). Read once in production; elsewhere again whenever the
 * file changes.
 */
const seen = new Map<string, { mtime: number; href: string }>();
export function assetHref(href: string): string {
  const file = path.join(clientDir(), href);
  const prod = (process.env.NODE_ENV ?? '').toLowerCase() === 'production';
  const have = seen.get(href);
  if (have && prod) return have.href;
  const mtime = statSync(file).mtimeMs;
  if (have && have.mtime === mtime) return have.href;
  const next = { mtime, href: `${href}?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10)}` };
  seen.set(href, next);
  return next.href;
}
