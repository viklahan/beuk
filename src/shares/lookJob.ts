import { createHash } from 'node:crypto';
import type { Db } from '../db.js';
import { hydrateDoc } from '../pictures.js';
import { BuildBusyError } from '../book/studio/queue.js';
import type { EpubLimits } from '../book/epub/build.js';
import type { EpubQueue } from '../book/epub/queue.js';
import { epubState } from '../book/epub/state.js';
import { LookBuildError, studioLook, type LookSandbox } from '../book/look/closure.js';
import { readBook } from '../book/read.js';
import { prepareLook, type LookWhy } from './look.js';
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
};
export type LookShare = { id: string; ownerId: string; manuscriptId: string };

/** The job's own failure, already a LookWhy. */
class LookJobStop extends Error {
  constructor(readonly why: LookWhy, message: string) {
    super(message);
  }
}

const whyOfError = (err: unknown): LookWhy => {
  if (err instanceof LookJobStop) return err.why;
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
    const work = async () => {
      const s = await db.query<{ snapshot: Snapshot }>('select snapshot from shares where id = $1', [share.id]);
      const m = await db.query<{ doc: unknown }>('select doc from manuscripts where id = $1 and user_id = $2', [share.manuscriptId, share.ownerId]);
      if (!s.rows[0] || !m.rows[0]) throw new LookJobStop('failed', 'the share or its manuscript is gone');
      const full = await hydrateDoc(db, share.ownerId, m.rows[0].doc);
      if (!full || typeof full !== 'object' || Array.isArray(full)) throw new LookJobStop('failed', 'the book is not an object');
      if (Buffer.byteLength(JSON.stringify(full)) > limits.maxBytes) throw new LookJobStop('too-big', 'the book is too large for a server build');
      const read = readBook(full);
      if (read.status !== 'ok') throw new LookJobStop('failed', `the book could not be read (${read.status})`);
      const state = epubState(read.book, read.book.exportPlatform);
      const lang = String((state.meta as { language?: unknown } | undefined)?.language || 'en');
      const sb = (deps.studio ?? studioLook)();
      const raw = await sb.build(state, { lang, timeoutMs: limits.timeoutMs, heapMb: limits.heapMb });
      /* The engine's identity: the first 12 hex of the sha256 of the studio code the look was lifted from. */
      const engine = createHash('sha256').update(sb.source?.code ?? '').digest('hex').slice(0, 12);
      return prepareLook(raw, s.rows[0].snapshot, collectImages(full as Record<string, unknown>), new Date(startedAt!), engine);
    };
    const out = await queue.run(share.ownerId, undefined, work);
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
