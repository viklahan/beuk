import { Router, type Request } from 'express';
import type { BackgroundTasks } from './account.js';
import { deleteArcForManuscript } from '../arc/campaigns.js';
import type { Config } from '../config.js';
import type { Db } from '../db.js';
import { readBook } from '../book/index.js';
import { computeBookInsights, InsightsBuildError } from '../book/insights/build.js';
import { observeBook } from '../book/observe.js';
import { sessionOrScopedBearer } from '../oauth/bearer.js';
import { uuidParam } from '../ids.js';
import { HTTP_CODES } from '../help/codes.js';
import { collectPicRefs, collectUnusedPictures, hydrateDoc, isMissingPictureError, missingPictures, writePictureRefs } from '../pictures.js';
import type { Mailer } from '../mailer.js';
import {
  applyOutsideWriteToAgoraIfNeeded,
  notifyCircleMembersOfBookDeletion,
  type AgoraHub,
} from '../agora/index.js';

interface ManuscriptRow {
  id: string;
  title: string;
  doc: unknown;
  revision: number;
  created_at: string;
  updated_at: string;
}

function metadata(row: ManuscriptRow) {
  return {
    id: row.id,
    title: row.title,
    revision: row.revision,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The manuscript's revision as a strong entity tag (RFC 9110 §8.8.3). */
function etagOf(revision: number): string {
  return `"${revision}"`;
}

/** The revision a PUT claims to be based on: the If-Match header
 *  (RFC 9110 §13.1.1 — `"3"`, `W/"3"`, or `*`) wins over
 *  body.revision. Returns null when neither is present, 'invalid'
 *  when one is present but unreadable, '*' for If-Match: *. */
function baseRevision(header: string | undefined, bodyRevision: unknown): number | '*' | 'invalid' | null {
  if (typeof header === 'string' && header.trim() !== '') {
    const raw = header.trim();
    if (raw === '*') return '*';
    // A single entity tag; a list of several is not something this
    // client sends, so anything else is refused as unreadable.
    const m = /^(?:W\/)?"(\d{1,9})"$/.exec(raw) ?? /^(\d{1,9})$/.exec(raw);
    return m ? Number(m[1]) : 'invalid';
  }
  if (bodyRevision === undefined || bodyRevision === null) return null;
  return typeof bodyRevision === 'number' && Number.isInteger(bodyRevision) && bodyRevision > 0
    ? bodyRevision
    : 'invalid';
}

/** The manuscript document is the client's JSON book: metadata fields
 *  (title, subtitle, author, …), settings, and the three-tier sections
 *  (front matter / body / back matter). We store it whole as jsonb and
 *  only require that it is a JSON object. */
function validDoc(doc: unknown): doc is Record<string, unknown> {
  return typeof doc === 'object' && doc !== null && !Array.isArray(doc);
}

/** The studio asks for the doc with its pictures NAMED (`Beuk-Pictures:
 *  ref`): it fills them in from what it already holds and fetches only
 *  the rest. Every other reader gets the whole book, pictures filled
 *  in, exactly as before stored pictures existed. */
function wantsRefs(req: Request): boolean {
  return (req.get('beuk-pictures') ?? '').trim().toLowerCase() === 'ref';
}
/** `Prefer: return=minimal` (RFC 7240 §4.2): a save's answer leaves the
 *  doc out — the studio only needs the new revision, not its own book
 *  echoed back. Without it the answer carries the doc as before. */
function wantsMinimal(req: Request): boolean {
  return /(?:^|[,;\s])return=minimal(?:$|[,;\s])/i.test(req.get('prefer') ?? '');
}

const missingBody = (missing: string[]) => ({
  error: 'the book names pictures this shelf does not hold: upload them, then save again',
  missingPictures: missing,
});

export function manuscriptRoutes(
  db: Db,
  config: Config,
  tasks: BackgroundTasks,
  agora?: { hub: AgoraHub; mailer: Mailer },
): Router {
  const router = Router();
  // Phase 2 (MCP): the studio's cookie sessions work as before; an
  // OAuth bearer may also read (beuk:read) or write (beuk:write) the
  // shelf, per what its consent screen granted.
  router.use(sessionOrScopedBearer(db, config));
  router.param('id', uuidParam('manuscript not found'));

  // Every query below is owner-scoped: user_id always comes from the
  // session, never from the request.

  const docOut = async (req: Request, doc: unknown): Promise<unknown> =>
    wantsRefs(req) ? doc : hydrateDoc(db, req.user!.id, doc);
  const withDoc = async (req: Request, row: ManuscriptRow) => ({ ...metadata(row), doc: await docOut(req, row.doc) });
  /** After a write that may have dropped a picture: collect what no book
   *  names. Best effort — a failure here never fails the save. */
  const collect = async (userId: string): Promise<void> => {
    try {
      await collectUnusedPictures(db, userId, config.pictureGcGraceSeconds);
    } catch (err) {
      console.error('pictures: collecting unused pictures failed', err);
    }
  };

  /** Book format observe mode: runs after the answer, never changes it. */
  const observe = (id: string, doc: unknown): void => {
    // setImmediate first: readBook is synchronous CPU work, so it waits
    // until the answer has been handed to the socket.
    const job = () => new Promise<void>((r) => setImmediate(r)).then(() => observeBook(db, id, doc, new Date()));
    tasks.run(job);
  };

  router.get('/', async (req, res, next) => {
    try {
      const result = await db.query<ManuscriptRow>(
        `select id, title, revision, created_at, updated_at from manuscripts
         where user_id = $1 order by updated_at desc`,
        [req.user!.id],
      );
      return res.json({ manuscripts: result.rows.map(metadata) });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const doc = req.body?.doc;
      if (!validDoc(doc)) return res.status(400).json({ error: 'doc must be a JSON object' });
      const title =
        (typeof req.body?.title === 'string' && req.body.title) ||
        (typeof doc.title === 'string' && doc.title) ||
        'Untitled';
      const refs = collectPicRefs(doc);
      const missing = await missingPictures(db, req.user!.id, refs);
      if (missing.length) return res.status(422).json(missingBody(missing));
      let row: ManuscriptRow;
      try {
        row = await db.tx(async (tx) => {
          const created = await tx.query<ManuscriptRow>(
            `insert into manuscripts (user_id, title, doc) values ($1, $2, $3)
             returning id, title, doc, revision, created_at, updated_at`,
            [req.user!.id, title, JSON.stringify(doc)],
          );
          await writePictureRefs(tx, created.rows[0].id, req.user!.id, refs);
          return created.rows[0];
        });
      } catch (err) {
        if (isMissingPictureError(err)) return res.status(422).json(missingBody(await missingPictures(db, req.user!.id, refs)));
        throw err;
      }
      res.set('ETag', etagOf(row.revision));
      observe(row.id, doc);
      if (wantsMinimal(req)) return res.status(201).json({ manuscript: metadata(row) });
      return res.status(201).json({ manuscript: await withDoc(req, row) });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const result = await db.query<ManuscriptRow>(
        'select id, title, doc, revision, created_at, updated_at from manuscripts where id = $1 and user_id = $2',
        [req.params.id, req.user!.id],
      );
      const row = result.rows[0];
      // 404 (not 403) for other users' manuscripts: existence is not leaked.
      if (!row) return res.status(404).json({ error: 'manuscript not found' });
      res.set('ETag', etagOf(row.revision));
      return res.json({ manuscript: await withDoc(req, row) });
    } catch (err) {
      return next(err);
    }
  });

  // Phase 2 (MCP check_manuscript): readBook's honest findings for one
  // book, read-only. readBook never throws and never modifies: status
  // 'ok' | 'newer' | 'failed', the upgrade steps an older book took,
  // every warning, and the PATHS of values preserved verbatim (the raw
  // values themselves can be whole images — they stay home).
  router.get('/:id/check', async (req, res, next) => {
    try {
      const result = await db.query<{ doc: unknown; title: string; revision: number }>(
        'select doc, title, revision from manuscripts where id = $1 and user_id = $2',
        [req.params.id, req.user!.id],
      );
      const row = result.rows[0];
      if (!row) return res.status(404).json({ error: 'manuscript not found' });
      const read = readBook(row.doc);
      return res.json({
        check: {
          title: row.title,
          revision: row.revision,
          status: read.status,
          upgrades: read.upgrades,
          warnings: read.warnings,
          preservedPaths: read.preserved.map((p) => p.path),
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  // Beuk's own writing insights for one book (cast, cadence, crutch words,
  // dialogue share, readability, echoes, frequency, rhythm, variety),
  // computed by the studio's insComputeFor in a fenced worker. Read-only;
  // the canonical numbers the studio shows, for the MCP get_insights tool.
  router.get('/:id/insights', async (req, res, next) => {
    try {
      const result = await db.query<{ doc: unknown; title: string; revision: number }>(
        'select doc, title, revision from manuscripts where id = $1 and user_id = $2',
        [req.params.id, req.user!.id],
      );
      const row = result.rows[0];
      if (!row) return res.status(404).json({ error: 'manuscript not found' });
      const data = (await computeBookInsights(row.doc)) as Record<string, unknown>;
      return res.json({ insights: { title: row.title, revision: row.revision, ...data } });
    } catch (err) {
      if (err instanceof InsightsBuildError) {
        const status = err.reason === 'timeout' || err.reason === 'memory' ? 503 : 500;
        return res.status(status).json({ error: 'insights could not be computed for this book', reason: err.reason });
      }
      return next(err);
    }
  });

  // Optimistic concurrency: a PUT names the revision it was based on.
  // The update only lands when that is still the shelf's revision; the
  // check and the write are one statement, so two racing saves cannot
  // both win. A stale base gets 409 with the current shelf copy (doc
  // included) so the client can show its conflict notice; a missing
  // base gets 428 (RFC 6585 §3) with the same copy — never a blind
  // overwrite. A doc naming pictures the account does not hold is
  // refused with 422 and nothing is written (revision unchanged).
  /* Phase 3 audit (migration 028): the ids of sections whose content
     differs between the stored and incoming doc — added, removed, or
     edited — diffed HERE by the app, never self-reported by a client. */
  function changedSections(beforeDoc: unknown, afterDoc: unknown): string[] {
    const sectionsOf = (d: unknown): Map<string, string> => {
      const parsed = typeof d === 'string' ? (JSON.parse(d) as unknown) : d;
      const list = (parsed as { sections?: unknown } | null)?.sections;
      const map = new Map<string, string>();
      if (Array.isArray(list))
        for (const s of list) {
          const id = (s as { id?: unknown })?.id;
          if (typeof id === 'string') map.set(id, JSON.stringify(s));
        }
      return map;
    };
    const a = sectionsOf(beforeDoc);
    const b = sectionsOf(afterDoc);
    const changed: string[] = [];
    for (const [id, body] of b) if (a.get(id) !== body) changed.push(id);
    for (const id of a.keys()) if (!b.has(id)) changed.push(id);
    return changed;
  }

  router.put('/:id', async (req, res, next) => {
    try {
      const doc = req.body?.doc;
      if (doc !== undefined && !validDoc(doc))
        return res.status(400).json({ error: 'doc must be a JSON object' });
      const title = typeof req.body?.title === 'string' ? req.body.title : undefined;
      if (doc === undefined && title === undefined)
        return res.status(400).json({ error: 'nothing to update' });
      const base = baseRevision(req.get('if-match'), req.body?.revision);
      if (base === 'invalid')
        return res.status(400).json({ error: 'revision must be a positive integer (If-Match: "<revision>")' });
      const refs = doc === undefined ? [] : collectPicRefs(doc);
      if (base !== null) {
        const missing = await missingPictures(db, req.user!.id, refs);
        if (missing.length) return res.status(422).json(missingBody(missing));
        // Agora Part 1: route outside writes (PUT /api/manuscripts/:id, MCP update_chapter,
        // Aris) through three-way merge into the live Agora Y.Docs so live typing is preserved.
        if (agora && doc !== undefined) {
          const existingRes = await db.query<ManuscriptRow>(
            'select id, title, doc, revision, created_at, updated_at from manuscripts where id = $1 and user_id = $2',
            [req.params.id, req.user!.id],
          );
          const existing = existingRes.rows[0];
          if (existing && (base === '*' || existing.revision === base)) {
            const baseDocObj = (
              typeof existing.doc === 'string' ? JSON.parse(existing.doc) : existing.doc
            ) as Record<string, unknown>;
            const merged = await applyOutsideWriteToAgoraIfNeeded({
              db,
              hub: agora.hub,
              manuscriptId: existing.id,
              baseDoc: baseDocObj,
              incomingDoc: doc,
              actorContext: {
                source: req.oauthGrant ? 'mcp' : 'manuscript-put',
                userId: req.user!.id,
              },
            });
            if (merged.isAgora) {
              await db.tx(async (tx) => {
                if (title !== undefined) {
                  await tx.query('update manuscripts set title = $2 where id = $1 and user_id = $3', [
                    existing.id,
                    title,
                    req.user!.id,
                  ]);
                }
                await writePictureRefs(tx, existing.id, req.user!.id, refs);
                if (req.oauthGrant) {
                  const beforeJson =
                    typeof existing.doc === 'string' ? existing.doc : JSON.stringify(existing.doc);
                  await tx.query(
                    `insert into mcp_writes
                       (user_id, client_id, token_id, manuscript_id, changed_sections, bytes_before, bytes_after)
                     values ($1, $2, $3, $4, $5, $6, $7)`,
                    [
                      req.user!.id,
                      req.oauthGrant.clientId,
                      req.oauthGrant.tokenId,
                      existing.id,
                      JSON.stringify(changedSections(existing.doc, doc)),
                      Buffer.byteLength(beforeJson),
                      Buffer.byteLength(JSON.stringify(doc)),
                    ],
                  );
                }
              });
              const freshRes = await db.query<ManuscriptRow>(
                'select id, title, doc, revision, created_at, updated_at from manuscripts where id = $1 and user_id = $2',
                [existing.id, req.user!.id],
              );
              const fresh = freshRes.rows[0]!;
              await collect(req.user!.id);
              res.set('ETag', etagOf(fresh.revision));
              observe(fresh.id, fresh.doc);
              if (wantsMinimal(req)) return res.json({ manuscript: metadata(fresh) });
              return res.json({ manuscript: await withDoc(req, fresh) });
            }
          }
        }
        let row: ManuscriptRow | undefined;
        try {
          row = await db.tx(async (tx) => {
            // Audit (mcp_writes): only bearer-authed doc writes — the
            // MCP update_chapter path. The old doc is read in the same
            // tx so bytes_before and the section diff are exact.
            const grant = req.oauthGrant;
            const before =
              grant && doc !== undefined
                ? (
                    await tx.query<{ doc: unknown }>(
                      'select doc from manuscripts where id = $1 and user_id = $2',
                      [req.params.id, req.user!.id],
                    )
                  ).rows[0]
                : undefined;
            const updated = await tx.query<ManuscriptRow>(
              `update manuscripts
               set doc = coalesce($3, doc),
                   title = coalesce($4, title),
                   revision = revision + 1,
                   updated_at = now()
               where id = $1 and user_id = $2 and ($5::integer is null or revision = $5::integer)
               returning id, title, doc, revision, created_at, updated_at`,
              [
                req.params.id,
                req.user!.id,
                doc === undefined ? null : JSON.stringify(doc),
                title ?? null,
                base === '*' ? null : base,
              ],
            );
            const written = updated.rows[0];
            if (written && doc !== undefined) await writePictureRefs(tx, written.id, req.user!.id, refs);
            if (written && grant && doc !== undefined && before !== undefined) {
              const beforeJson =
                typeof before.doc === 'string' ? before.doc : JSON.stringify(before.doc);
              await tx.query(
                `insert into mcp_writes
                   (user_id, client_id, token_id, manuscript_id, changed_sections, bytes_before, bytes_after)
                 values ($1, $2, $3, $4, $5, $6, $7)`,
                [
                  req.user!.id,
                  grant.clientId,
                  grant.tokenId,
                  written.id,
                  JSON.stringify(changedSections(before.doc, doc)),
                  Buffer.byteLength(beforeJson),
                  Buffer.byteLength(JSON.stringify(doc)),
                ],
              );
            }
            return written;
          });
        } catch (err) {
          if (isMissingPictureError(err)) return res.status(422).json(missingBody(await missingPictures(db, req.user!.id, refs)));
          throw err;
        }
        if (row) {
          if (doc !== undefined) await collect(req.user!.id);
          res.set('ETag', etagOf(row.revision));
          if (doc !== undefined) observe(row.id, doc);
          if (wantsMinimal(req)) return res.json({ manuscript: metadata(row) });
          return res.json({ manuscript: await withDoc(req, row) });
        }
      }
      // Not written: either the book is not the caller's (404, existence
      // not leaked) or the base is missing / stale (428 / 409 with the
      // current shelf copy).
      const current = await db.query<ManuscriptRow>(
        'select id, title, doc, revision, created_at, updated_at from manuscripts where id = $1 and user_id = $2',
        [req.params.id, req.user!.id],
      );
      const row = current.rows[0];
      if (!row) return res.status(404).json({ error: 'manuscript not found' });
      res.set('ETag', etagOf(row.revision));
      const manuscript = await withDoc(req, row);
      if (base === null)
        return res.status(428).json({ error: 'revision required (If-Match header or body.revision)', manuscript });
      return res.status(409).json({ error: 'revision conflict: the shelf copy has changed', code: HTTP_CODES.manuscriptConflict, manuscript });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      // One transaction: the book's ARC campaigns go first (their shares,
      // readers and builds; arc_campaigns.manuscript_id is ON DELETE
      // RESTRICT, so this is the only way a book with one goes), then the
      // book. Beta shares stay, detached (shares.manuscript_id set null).
      const userId = req.user!.id;
      if (agora) {
        await notifyCircleMembersOfBookDeletion({
          db,
          mailer: agora.mailer,
          hub: agora.hub,
          manuscriptId: req.params.id,
          ownerUserId: userId,
          ownerEmail: req.user!.email,
        });
      }
      const deleted = await db.tx(async (tx) => {
        const own = await tx.query('select id from manuscripts where id = $1 and user_id = $2 for update', [req.params.id, userId]);
        if (!own.rows.length) return false;
        await deleteArcForManuscript(tx, userId, req.params.id);
        const result = await tx.query('delete from manuscripts where id = $1 and user_id = $2 returning id', [req.params.id, userId]);
        return result.rows.length > 0;
      });
      if (!deleted) return res.status(404).json({ error: 'manuscript not found' });
      // The book's picture names went with it (on delete cascade): a
      // picture no other book names is collected now.
      await collect(req.user!.id);
      return res.status(204).end();
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
