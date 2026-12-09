import { createHash } from 'node:crypto';
import type { Db } from '../db.js';
import { hydrateDoc } from '../pictures.js';
import { BuildBusyError } from '../book/studio/queue.js';
import { checkDocSize, EpubInputError, type EpubLimits } from '../book/epub/build.js';
import type { EpubQueue } from '../book/epub/queue.js';
import { epubState } from '../book/epub/state.js';
import { LookBuildError, studioLook, type LookSandbox } from '../book/look/closure.js';
import { readBook } from '../book/read.js';
import { docFontData, prepareLook, withLookFonts, type LookWhy } from './look.js';
import { collectImages, type Snapshot } from './render.js';

/* BEUK:booklook-job — after a beta-reader share is made or republished,
   build the book's own look on the EPUB build queue and store it with the
   share, or store why it could not be built (the share stays plain).

   The newest build wins: a start stamps look_started_at, and every final
   write is guarded by that stamp, so an older build that finishes late
   writes nothing. The look is aligned against the share row's own stored
   snapshot (what readers read and what the comment API checks), never a
   fresh render. startLookBuild never throws. */

/** A build still "building" after this long is read as unfinished (the server went away mid-build). */
export const LOOK_STALE_MS = 10 * 60_000;

export type LookJobDeps = {
  db: Db;
  queue: EpubQueue;
  limits: EpubLimits;
  studio?: () => LookSandbox;
  now?: () => Date;
  /** When the queue is busy, try again this often (ms) ... */
  retryEveryMs?: number;
  /** ... for this long (ms) before leaving the share plain: busy. */
  retryWindowMs?: number;
};
export const LOOK_RETRY_EVERY_MS = 5_000;
export const LOOK_RETRY_WINDOW_MS = 2 * 60_000;
export type LookShare = {
  id: string;
  ownerId: string;
  manuscriptId: string;
  /** The manuscript's updated_at (Postgres text, `updated_at::text`) read in the same
   *  query as the doc the share's snapshot was made from. Given, it is the stamp a later
   *  save is measured against, so a save between the snapshot and this job's start is
   *  caught too. Text, not a Date: a Date drops the microseconds and would never compare equal. */
  docUpdatedAt?: string;
};

/** The job's own failure, already a LookWhy. */
class LookJobStop extends Error {
  constructor(readonly why: LookWhy, message: string) {
    super(message);
  }
}

const whyOfError = (err: unknown): LookWhy => {
  if (err instanceof LookJobStop) return err.why;
  if (err instanceof EpubInputError) return err.status === 413 ? 'too-big' : 'failed';
  if (err instanceof BuildBusyError) return 'busy';
  if (err instanceof LookBuildError) return err.reason;
  return 'failed';
};

export async function startLookBuild(deps: LookJobDeps, share: LookShare): Promise<void> {
  const { db, queue, limits } = deps;
  const now = deps.now ?? (() => new Date());
  let startedAt: string | null = null;
  const plain = async (why: LookWhy): Promise<void> => {
    if (!startedAt) return;
    await db.query(
      `update shares set look_status = 'plain', look_why = $3 where id = $1 and look_started_at = $2`,
      [share.id, startedAt, why],
    );
  };
  try {
    startedAt = now().toISOString();
    await db.query(
      `update shares set look_status = 'building', look_started_at = $2, look_why = null where id = $1`,
      [share.id, startedAt],
    );
    const stamp = async (): Promise<string | null> =>
      (await db.query<{ t: string }>('select updated_at::text as t from manuscripts where id = $1 and user_id = $2', [share.manuscriptId, share.ownerId])).rows[0]?.t ?? null;
    const movedFrom = share.docUpdatedAt ?? (await stamp());
    const work = async () => {
      const s = await db.query<{ snapshot: Snapshot }>('select snapshot from shares where id = $1', [share.id]);
      const m = await db.query<{ doc: unknown; t: string }>(
        'select doc, updated_at::text as t from manuscripts where id = $1 and user_id = $2', [share.manuscriptId, share.ownerId]);
      if (!s.rows[0] || !m.rows[0]) throw new LookJobStop('failed', 'the share or its manuscript is gone');
      /* The writer saved while this build waited: the look would not be of the copy readers read. */
      if (m.rows[0].t !== movedFrom) throw new LookJobStop('changed', 'the manuscript changed while the build waited');
      const doc0 = m.rows[0].doc;
      if (!doc0 || typeof doc0 !== 'object' || Array.isArray(doc0)) throw new LookJobStop('failed', 'the book is not an object');
      /* Counted BEFORE the pictures go back in, as buildEpub does. */
      await checkDocSize(db, share.ownerId, doc0, limits);
      const full = await hydrateDoc(db, share.ownerId, doc0);
      const read = readBook(full);
      if (read.status !== 'ok') throw new LookJobStop('failed', `the book could not be read (${read.status})`);
      const state = epubState(read.book, read.book.exportPlatform);
      const lang = String((state.meta as { language?: unknown } | undefined)?.language || 'en');
      const sb = (deps.studio ?? studioLook)();
      const raw = await sb.build(state, { lang, timeoutMs: limits.timeoutMs, heapMb: limits.heapMb });
      /* The engine's identity: the first 12 hex of the sha256 of the studio code the look was lifted from. */
      const engine = createHash('sha256').update(sb.source?.code ?? '').digest('hex').slice(0, 12);
      const out = prepareLook(raw, s.rows[0].snapshot, collectImages(full as Record<string, unknown>), new Date(startedAt!), engine);
      if ('why' in out) return out;
      /* BEUK:booklook-fonts — the uploaded fonts' bytes from this same doc (the one read, size-checked and
         hydrated above, that the look was built from), by the ids the engine named; each one checked. */
      return { ...out, look: withLookFonts(out.look, raw.uploadedFonts, docFontData(full)) };
    };
    const every = deps.retryEveryMs ?? LOOK_RETRY_EVERY_MS;
    const attempts = Math.floor((deps.retryWindowMs ?? LOOK_RETRY_WINDOW_MS) / Math.max(1, every));
    let out: Awaited<ReturnType<typeof work>>;
    for (let tried = 0; ; tried++) {
      try {
        /* Its own queue key, never the writer's: a look build must not refuse the writer's own
           EPUB export or ARC (one build per key); they wait behind it at most. A second look
           for the same writer while one runs is refused, and retried here. */
        out = await queue.run(`look:${share.ownerId}`, undefined, work);
        break;
      } catch (err) {
        const waitable = err instanceof BuildBusyError && err.reason !== 'aborted';
        if (!waitable || tried >= attempts) throw err;
      }
      await new Promise((r) => setTimeout(r, every));
      /* A newer start owns the row now: this build stops without a word. */
      const mine = await db.query('select 1 from shares where id = $1 and look_started_at = $2', [share.id, startedAt]);
      if (!mine.rows.length) return;
    }
    if ('why' in out) return await plain(out.why);
    await db.query(
      `update shares set look = $3::jsonb, look_status = 'ready', look_why = null, images = images || $4::jsonb
       where id = $1 and look_started_at = $2`,
      [share.id, startedAt, JSON.stringify(out.look), JSON.stringify(out.images)],
    );
  } catch (err) {
    const why = whyOfError(err);
    if (why !== 'busy') console.error('share.look_failed', share.id, why, err instanceof Error ? err.message : String(err));
    try {
      await plain(why);
    } catch (err2) {
      console.error('share.look_status_failed', share.id, err2 instanceof Error ? err2.message : String(err2));
    }
  }
}

export function lookStatusOf(
  row: { look_status: string | null; look_why: string | null; look_started_at: Date | null },
  now: Date,
): { status: 'old' | 'building' | 'ready' | 'plain'; why: LookWhy | null } {
  const st = row.look_status;
  if (st === 'ready') return { status: 'ready', why: null };
  if (st === 'plain') return { status: 'plain', why: (row.look_why as LookWhy | null) ?? null };
  if (st === 'building') {
    const t = row.look_started_at ? new Date(row.look_started_at).getTime() : 0;
    if (!row.look_started_at || now.getTime() - t > LOOK_STALE_MS) return { status: 'plain', why: 'unfinished' };
    return { status: 'building', why: null };
  }
  return { status: 'old', why: null };
}
