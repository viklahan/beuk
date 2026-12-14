/**
 * Agora Part 1 — Shared pictures in the owner's picture store & 30-day sweep.
 *
 * Authority: 2026-11-25-agora-design.md ("Pictures"):
 *  - Every picture added by any writer in an Agora circle lives once in the
 *    BOOK OWNER's picture store (`pictures`, keyed by `(user_id = owner_id, sha256)`).
 *  - Any active member of the circle reads a picture by its hash through the
 *    Agora picture proxy; co-authors and the owner upload new pictures into the
 *    owner's store.
 *  - Unreferenced pictures are kept for `pictureSweepDays` (default 30 days)
 *    before the sweep collects them so an offline writer returning with a
 *    picture reference still finds the bytes.
 */

import type { Db } from '../db.js';
import {
  canonicalBase64Sha,
  collectUnusedPictures,
  PICTURE_MEDIA_RE,
  SHA256_RE,
} from '../pictures.js';
import { agoraT } from './strings.js';

export interface AgoraPictureRecord {
  sha256: string;
  mediaType: string;
  data: string;
  bytes: number;
}

export class AgoraPictureError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'AgoraPictureError';
    this.status = status;
  }
}

/** Read a picture from the circle owner's picture store by hash. */
export async function getAgoraPictureByHash(
  db: Db,
  ownerId: string,
  sha256: string,
): Promise<AgoraPictureRecord | null> {
  if (!SHA256_RE.test(sha256)) return null;
  const r = await db.query<{ sha256: string; media_type: string; data: string; byte_size: number }>(
    `select sha256, media_type, data, byte_size
     from pictures
     where user_id = $1 and sha256 = $2`,
    [ownerId, sha256],
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    sha256: row.sha256,
    mediaType: row.media_type,
    data: row.data,
    bytes: row.byte_size,
  };
}

/**
 * Store (or touch) a picture inside the circle owner's picture store and link
 * it to the book's manuscript so it is immediately protected from sweeping.
 */
export async function uploadAgoraPictureToOwnerStore(
  db: Db,
  ownerId: string,
  manuscriptId: string,
  expectedSha256: string,
  mediaType: string,
  base64Data: string,
  maxBytes = 20 * 1024 * 1024,
  lang = 'en',
): Promise<AgoraPictureRecord> {
  if (!SHA256_RE.test(expectedSha256)) {
    throw new AgoraPictureError(400, agoraT('agora.error.pictureInvalidHash', undefined, lang));
  }
  if (typeof mediaType !== 'string' || !PICTURE_MEDIA_RE.test(mediaType)) {
    throw new AgoraPictureError(415, agoraT('agora.error.pictureUnsupportedType', undefined, lang));
  }
  const parsed = canonicalBase64Sha(base64Data);
  if (!parsed) {
    throw new AgoraPictureError(400, agoraT('agora.error.pictureInvalidBase64', undefined, lang));
  }
  if (parsed.bytes > maxBytes) {
    throw new AgoraPictureError(413, agoraT('agora.error.pictureTooLarge', undefined, lang));
  }
  if (parsed.sha256 !== expectedSha256) {
    throw new AgoraPictureError(400, agoraT('agora.error.pictureHashMismatch', undefined, lang));
  }

  await db.tx(async (tx) => {
    await tx.query(
      `insert into pictures (user_id, sha256, media_type, data, byte_size, touched_at)
       values ($1, $2, $3, $4, $5, now())
       on conflict (user_id, sha256)
       do update set touched_at = now()`,
      [ownerId, parsed.sha256, mediaType, base64Data, parsed.bytes],
    );
    await tx.query(
      `insert into manuscript_pictures (manuscript_id, user_id, sha256)
       values ($1, $2, $3)
       on conflict do nothing`,
      [manuscriptId, ownerId, parsed.sha256],
    );
  });

  return {
    sha256: parsed.sha256,
    mediaType,
    data: base64Data,
    bytes: parsed.bytes,
  };
}

/**
 * Sweep unreferenced pictures for an Agora book owner using the 30-day
 * retention grace window (default 30 * 86400 seconds).
 *
 * Any picture still referenced by `manuscript_pictures`, `user_theme_pictures`,
 * `user_signature_pictures`, or touched within the last `sweepDays` days is kept.
 */
export async function sweepUnusedAgoraPictures(
  db: Db,
  ownerId: string,
  sweepDays = 30,
): Promise<number> {
  const graceSeconds = Math.max(1, sweepDays) * 24 * 60 * 60;
  return collectUnusedPictures(db, ownerId, graceSeconds);
}
