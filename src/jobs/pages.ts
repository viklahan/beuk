import type { Db } from '../db.js';

/** The page count of a manuscript's last finished print-ready PDF, or null.
 *  `before`: a job not to count (the one that is running). `since`: only a
 *  PDF whose print interior was uploaded at or after this time. */
export async function lastPdfPages(db: Db, userId: string, manuscriptId: string | null, o: { before?: string; since?: string } = {}): Promise<number | null> {
  if (!manuscriptId) return null;
  const r = await db.query<{ pages: string | null }>(
    `select j.result->'inspection'->>'pageCount' as pages
       from jobs j
       left join exports a on a.id = j.artifact_export_id
       left join exports s on s.id = j.source_export_id
      where j.user_id = $1 and j.kind = 'pdfx' and j.status = 'done'
        and coalesce(a.manuscript_id, s.manuscript_id) = $2
        and ($3::uuid is null or j.id <> $3::uuid)
        and ($4::timestamptz is null or s.created_at >= $4::timestamptz)
      order by j.finished_at desc nulls last limit 1`,
    [userId, manuscriptId, o.before ?? null, o.since ?? null],
  );
  const n = Number(r.rows[0]?.pages);
  return Number.isInteger(n) && n > 0 ? n : null;
}
