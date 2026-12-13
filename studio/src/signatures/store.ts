/**
 * Account-wide & Offline-First "My Signatures" Store.
 *
 * Follows the same owner-scoped offline-first architecture as Beuk's My Themes
 * (studio/src/style/mine.ts):
 *  - Stores forged signature font records + .ttf bytes in IndexedDB partitioned
 *    by owner (`u:<userId>` when signed in, `device` when offline/signed out).
 *  - Syncs to `/api/signatures` + `/api/pictures/:sha256` when signed in so any
 *    signature created once is reusable across all books in the writer's account.
 *  - Registers live `FontFace` instances for every signature so UI cards and
 *    pickers always render the actual forged vector glyph.
 *  - Installs signatures into the active book's `state.fonts` so the book carries
 *    them itself: the preview, EPUB, print, HTML and a styled share set the glyph in
 *    its face; Word and the submission manuscript set a picture drawn from the
 *    stored outline (client/index.html, BEUK:signatures); backups keep the font.
 */

import { cloudFacts, loadClosure, previewEnv } from '../closure/index';
import { styleRun } from '../style/session';
import { base64ToUint8, SIG_GLYPH_CODE, toArrayBuffer, type ForgedSignatureFont } from './ttfForge';

export const SIG_DEVICE = 'device';

export interface SignatureDoc {
  id: string;
  family: string;
  sha256: string;
  mediaType: 'font/ttf';
  aspectRatio: number;
  glyphCode: number;
  svgPath?: string;
  svgWidth?: number;
  svgHeight?: number;
}

export interface SignatureRec {
  key: string;
  name: string;
  doc: SignatureDoc;
  revision: number | null;
  updatedAt: string;
  pending: 'put' | 'delete' | null;
  /** Canonical base64 of the .ttf bytes (cached locally). */
  ttfBase64: string;
}

const DB_NAME = 'beuk-signatures';
const DB_VER = 1;
const STORE = 'signatures';

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const idb = globalThis.indexedDB;
    if (!idb) {
      dbPromise = null;
      return reject(new Error('IndexedDB unavailable'));
    }
    let req: IDBOpenDBRequest;
    try {
      req = idb.open(DB_NAME, DB_VER);
    } catch (e) {
      dbPromise = null;
      return reject(e);
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const s = db.createObjectStore(STORE, { keyPath: ['owner', 'key'] });
        s.createIndex('byOwner', 'owner');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // another tab's upgrade or a delete of the database: let go of it (opened again on the next use), as My themes
      // does (src/style/mine.ts). A connection held open blocks that delete, and every open queued behind it waits.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('IndexedDB unavailable'));
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('IndexedDB blocked'));
    };
  });
  return dbPromise;
}

type Row = SignatureRec & { owner: string };

async function idbAll(owner: string): Promise<SignatureRec[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).index('byOwner').getAll(owner);
      req.onsuccess = () => resolve((req.result as Row[]).map(({ owner: _o, ...r }) => r));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function idbPut(owner: string, rec: SignatureRec): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ ...rec, owner });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore quota/private-mode storage failure */
  }
}

async function idbDel(owner: string, key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete([owner, key]);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}

/* ---- reactive store state ---- */
let currentOwner = SIG_DEVICE;
let records: SignatureRec[] = [];
let loaded = false;
let version = 0;
const listeners = new Set<() => void>();
const registeredPreviewFonts = new Map<string, string>(); // key -> sha256

function notify(): void {
  version++;
  for (const fn of listeners) fn();
}

export function sigSubscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const sigVersion = (): number => version;
export const sigLoaded = (): boolean => loaded;
export const sigOwner = (): string => currentOwner;
export const sigList = (): readonly SignatureRec[] => records.filter((r) => r.pending !== 'delete');
/** BEUK:signatures (port) — a family no other of the writer's signatures holds ("Name", "Name 2", …): a book keys its
 *  signature fonts by family, so two signatures of one name would replace each other in a book. */
export function uniqueSignatureFamily(base: string, exceptKey?: string | null): string {
  const taken = new Set(sigList().filter((r) => r.key !== exceptKey).map((r) => r.doc.family.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const next = `${base.slice(0, 44)} ${n}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

export function sigOwnerNow(): string {
  const u = cloudFacts.user as { id?: string } | null;
  return u && u.id ? 'u:' + u.id : SIG_DEVICE;
}

/** Register a signature's .ttf in document.fonts for immediate UI specimen previews. */
export async function registerSignaturePreviewFont(rec: SignatureRec): Promise<void> {
  if (typeof FontFace === 'undefined' || !rec.ttfBase64) return;
  if (registeredPreviewFonts.get(rec.doc.family) === rec.doc.sha256) return;
  try {
    const bytes = base64ToUint8(rec.ttfBase64);
    const face = new FontFace(rec.doc.family, toArrayBuffer(bytes));
    await face.load();
    document.fonts.add(face);
    registeredPreviewFonts.set(rec.doc.family, rec.doc.sha256);
    notify();
  } catch {
    /* ignore bad cached font */
  }
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function makeSigKey(): string {
  const rand = new Uint8Array(9);
  crypto.getRandomValues(rand);
  return (
    'sig_' +
    Array.from(rand)
      .map((b) => b.toString(36).padStart(2, '0'))
      .join('')
      .slice(0, 14)
  );
}

async function apiJson(url: string, init?: RequestInit): Promise<Response> {
  return fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
}

async function uploadFontBlob(sha256: string, ttfBase64: string): Promise<boolean> {
  const check = await apiJson('/api/pictures/missing', {
    method: 'POST',
    body: JSON.stringify({ hashes: [sha256] }),
  });
  if (!check.ok) return false;
  const checkData = (await check.json()) as { missing?: string[] };
  if (!checkData.missing || !checkData.missing.includes(sha256)) return true;

  const put = await apiJson('/api/pictures/' + sha256, {
    method: 'PUT',
    body: JSON.stringify({ mediaType: 'font/ttf', data: ttfBase64 }),
  });
  return put.ok;
}

async function fetchFontBlob(sha256: string): Promise<string | null> {
  try {
    const res = await fetch('/api/pictures/' + sha256, { credentials: 'same-origin' });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: string };
    return typeof body.data === 'string' && body.data ? body.data : null;
  } catch {
    return null;
  }
}

async function pushRecord(owner: string, rec: SignatureRec): Promise<void> {
  if (owner === SIG_DEVICE) return;
  if (rec.pending === 'delete') {
    const res = await fetch('/api/signatures/' + encodeURIComponent(rec.key), {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    if (res.ok || res.status === 404) {
      records = records.filter((r) => r.key !== rec.key);
      await idbDel(owner, rec.key);
      notify();
    }
    return;
  }
  if (rec.pending !== 'put') return;
  const blobOk = await uploadFontBlob(rec.doc.sha256, rec.ttfBase64);
  if (!blobOk) return;
  const headers: Record<string, string> = {};
  if (rec.revision !== null) headers['If-Match'] = `"${rec.revision}"`;
  const res = await apiJson('/api/signatures/' + encodeURIComponent(rec.key), {
    method: 'PUT',
    headers,
    body: JSON.stringify({ name: rec.name, doc: rec.doc, revision: rec.revision ?? undefined }),
  });
  if (res.ok) {
    const body = (await res.json()) as { signature?: { revision: number; updated_at: string } };
    const updated: SignatureRec = {
      ...rec,
      revision: body.signature?.revision ?? (rec.revision ?? 0) + 1,
      updatedAt: body.signature?.updated_at ?? new Date().toISOString(),
      pending: null,
    };
    records = records.map((r) => (r.key === rec.key ? updated : r));
    await idbPut(owner, updated);
    notify();
  } else if (res.status === 409 || res.status === 428) {
    // Re-save over latest revision for this user's own signature
    const body = (await res.json()) as { signature?: { revision: number } };
    if (body.signature?.revision) {
      const retry = await apiJson('/api/signatures/' + encodeURIComponent(rec.key), {
        method: 'PUT',
        headers: { 'If-Match': `"${body.signature.revision}"` },
        body: JSON.stringify({ name: rec.name, doc: rec.doc, revision: body.signature.revision }),
      });
      if (retry.ok) {
        const rb = (await retry.json()) as { signature?: { revision: number; updated_at: string } };
        const updated: SignatureRec = {
          ...rec,
          revision: rb.signature?.revision ?? body.signature.revision + 1,
          updatedAt: rb.signature?.updated_at ?? new Date().toISOString(),
          pending: null,
        };
        records = records.map((r) => (r.key === rec.key ? updated : r));
        await idbPut(owner, updated);
        notify();
      }
    }
  }
}

/** Load the active owner's signatures from IndexedDB and reconcile with `/api/signatures` when signed in. */
export async function sigLoad(): Promise<void> {
  const owner = sigOwnerNow();
  currentOwner = owner;
  const local = await idbAll(owner);
  // Also surface any device-local signatures when signed in so nothing made offline disappears
  const deviceExtra = owner !== SIG_DEVICE ? await idbAll(SIG_DEVICE) : [];
  const merged = new Map<string, SignatureRec>();
  for (const r of local) merged.set(r.key, r);
  for (const d of deviceExtra) {
    if (!merged.has(d.key) && d.pending !== 'delete') {
      const promoted: SignatureRec = { ...d, pending: 'put', revision: null };
      merged.set(d.key, promoted);
      await idbPut(owner, promoted);
    }
  }
  records = [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  loaded = true;
  notify();

  for (const r of records) {
    if (r.ttfBase64) void registerSignaturePreviewFont(r);
  }

  if (owner === SIG_DEVICE) return;

  try {
    // Flush pending local changes first
    for (const r of [...records]) {
      if (r.pending) await pushRecord(owner, r);
    }

    // Fetch authoritative account list
    const res = await fetch('/api/signatures', { credentials: 'same-origin' });
    if (!res.ok) return;
    const body = (await res.json()) as {
      signatures?: Array<{ key: string; name: string; revision: number; updated_at: string; doc: SignatureDoc }>;
    };
    const remoteList = body.signatures ?? [];
    const byKey = new Map(records.map((r) => [r.key, r]));
    const next: SignatureRec[] = [];

    for (const remote of remoteList) {
      const existing = byKey.get(remote.key);
      if (existing && existing.pending) {
        next.push(existing);
        continue;
      }
      let ttfBase64 = existing && existing.doc.sha256 === remote.doc.sha256 ? existing.ttfBase64 : '';
      if (!ttfBase64 && remote.doc?.sha256) {
        ttfBase64 = (await fetchFontBlob(remote.doc.sha256)) ?? '';
      }
      const rec: SignatureRec = {
        key: remote.key,
        name: remote.name,
        doc: remote.doc,
        revision: remote.revision,
        updatedAt: remote.updated_at,
        pending: null,
        ttfBase64,
      };
      next.push(rec);
      await idbPut(owner, rec);
      if (ttfBase64) void registerSignaturePreviewFont(rec);
    }

    // Keep any still-pending local items
    for (const r of records) {
      if (r.pending === 'put' && !next.some((x) => x.key === r.key)) {
        next.push(r);
      }
    }

    // Clean removed remote items from IndexedDB
    const keepKeys = new Set(next.map((r) => r.key));
    for (const old of records) {
      if (!keepKeys.has(old.key)) await idbDel(owner, old.key);
    }

    records = next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    notify();
  } catch {
    /* offline: local cache stays active */
  }
}

/** Save a newly forged (or edited) signature font into My Signatures (local + account sync). */
export async function sigSave(
  name: string,
  forged: ForgedSignatureFont,
  existingKey?: string,
): Promise<SignatureRec> {
  const owner = sigOwnerNow();
  if (owner !== currentOwner) {
    currentOwner = owner;
  }
  const sha256 = await sha256Hex(forged.ttfBytes);
  const existing = existingKey ? records.find((r) => r.key === existingKey) : undefined;
  const key = existing?.key ?? makeSigKey();
  const cleanName = name.trim().slice(0, 120) || forged.family;
  const rec: SignatureRec = {
    key,
    name: cleanName,
    doc: {
      id: key,
      family: forged.family,
      sha256,
      mediaType: 'font/ttf',
      aspectRatio: Number(forged.aspectRatio.toFixed(4)),
      glyphCode: SIG_GLYPH_CODE,
      svgPath: forged.svgPath,
      svgWidth: forged.svgWidth,
      svgHeight: forged.svgHeight,
    },
    revision: existing?.revision ?? null,
    updatedAt: new Date().toISOString(),
    pending: owner === SIG_DEVICE ? null : 'put',
    ttfBase64: forged.ttfBase64,
  };

  records = [rec, ...records.filter((r) => r.key !== key)];
  await idbPut(owner, rec);
  await registerSignaturePreviewFont(rec);
  notify();

  if (owner !== SIG_DEVICE) {
    void pushRecord(owner, rec).catch(() => undefined);
  }
  return rec;
}

/** Delete a signature from My Signatures (books that already embedded it keep their copy). */
export async function sigDelete(key: string): Promise<void> {
  const owner = currentOwner;
  const existing = records.find((r) => r.key === key);
  if (!existing) return;

  if (owner === SIG_DEVICE || existing.revision === null) {
    records = records.filter((r) => r.key !== key);
    await idbDel(owner, key);
    notify();
    return;
  }

  const tombstone: SignatureRec = { ...existing, pending: 'delete' };
  records = records.map((r) => (r.key === key ? tombstone : r));
  await idbPut(owner, tombstone);
  notify();
  void pushRecord(owner, tombstone).catch(() => undefined);
}

/** Download a signature font as a standalone `.ttf` file to the writer's computer. */
export function downloadSignatureTtf(family: string, ttfBase64: string): void {
  const bytes = base64ToUint8(ttfBase64);
  const blob = new Blob([toArrayBuffer(bytes)], {
    type: 'font/ttf',
  });
  const slug = family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'signature';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${slug}.ttf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Install (or refresh) a signature font inside the currently open book's `state.fonts`,
 * so the book needs nothing from the account to be set (see the header).
 * False when the book holds an uploaded font of that family that is not a signature:
 * the writer's font is never overwritten.
 */
export async function installSignatureInBook(rec: SignatureRec): Promise<boolean> {
  if (!rec.ttfBase64) return false;
  await loadClosure();
  return Boolean(
    styleRun((c) => {
      const st = c.getState() as unknown as {
        fonts?: Array<Record<string, unknown>>;
      };
      if (!Array.isArray(st.fonts)) st.fonts = [];
      const slug = rec.doc.family
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'signature';
      const fileName = `${slug}.ttf`;
      // BEUK:signatures (port) — only a signature font is refreshed in place; an uploaded font of the same family is the
      // writer's and is left alone (the install refuses)
      const existing = st.fonts.find(
        (f) => f && f.kind === 'signature' && (f.signatureKey === rec.key || f.family === rec.doc.family),
      );
      if (!existing && st.fonts.some((f) => f && f.family === rec.doc.family)) return false;
      if (existing) {
        existing.name = fileName;
        existing.family = rec.doc.family;
        existing.ext = 'ttf';
        existing.mediaType = 'font/ttf';
        existing.data = rec.ttfBase64;
        existing.kind = 'signature';
        existing.signatureKey = rec.key;
        existing.aspectRatio = rec.doc.aspectRatio;
        if (rec.doc.svgPath) {
          existing.svgPath = rec.doc.svgPath;
          existing.svgWidth = rec.doc.svgWidth;
          existing.svgHeight = rec.doc.svgHeight;
        } else {
          // no outline with this one: an older outline would draw the wrong picture in Word
          delete existing.svgPath;
          delete existing.svgWidth;
          delete existing.svgHeight;
        }
        if (typeof c.api.registerUploadedFont === 'function') {
          void c.api.registerUploadedFont(existing, true);
        }
      } else {
        const entry: Record<string, unknown> = {
          id: typeof c.api.uid === 'function' ? c.api.uid() : 'sigf_' + Date.now().toString(36),
          name: fileName,
          family: rec.doc.family,
          ext: 'ttf',
          mediaType: 'font/ttf',
          data: rec.ttfBase64,
          kind: 'signature',
          signatureKey: rec.key,
          aspectRatio: rec.doc.aspectRatio,
          ...(rec.doc.svgPath
            ? { svgPath: rec.doc.svgPath, svgWidth: rec.doc.svgWidth, svgHeight: rec.doc.svgHeight }
            : {}),
        };
        st.fonts.push(entry);
        if (typeof c.api.registerUploadedFont === 'function') {
          void c.api.registerUploadedFont(entry, true);
        }
      }
      c.api.renderStudio?.();
      previewEnv.render();
      c.api.refreshExportTree?.();
      return true;
    }),
  );
}

/** Check which signature families are currently installed in the open book's `state.fonts`. */
export function bookInstalledFonts(): Array<{
  id: string;
  family: string;
  kind?: string;
  signatureKey?: string;
  data: string;
  ext: string;
  aspectRatio?: number;
}> {
  const res = styleRun((c) => {
    const st = c.getState() as unknown as { fonts?: Array<Record<string, unknown>> };
    return (st.fonts ?? [])
      .filter((f) => f && typeof f.family === 'string' && typeof f.data === 'string')
      .map((f) => ({
        id: String(f.id ?? ''),
        family: String(f.family),
        kind: typeof f.kind === 'string' ? f.kind : undefined,
        signatureKey: typeof f.signatureKey === 'string' ? f.signatureKey : undefined,
        data: String(f.data),
        ext: String(f.ext ?? 'ttf'),
        aspectRatio: typeof f.aspectRatio === 'number' ? f.aspectRatio : undefined,
      }));
  });
  return Array.isArray(res) ? res : [];
}

/** Set or clear the Title Page author signature on the active book's theme. */
export function setTitlePageSignature(
  cfg: { family: string; placement: 'below-author' | 'above-author' | 'replace-author'; size: 'sm' | 'md' | 'lg' } | null,
): void {
  styleRun((c) => {
    const st = c.getState() as unknown as { theme?: Record<string, unknown> };
    if (!st.theme) return;
    if (cfg && cfg.family) {
      st.theme.titlePageSignature = {
        family: cfg.family,
        placement: cfg.placement,
        size: cfg.size,
      };
    } else {
      delete st.theme.titlePageSignature;
    }
    previewEnv.render();
    c.api.refreshExportTree?.();
  });
}

export type TitlePageSignatureConfig = {
  family: string;
  placement: 'below-author' | 'above-author' | 'replace-author';
  size: 'sm' | 'md' | 'lg';
};

export function getTitlePageSignature(): TitlePageSignatureConfig | null {
  const res = styleRun((c): TitlePageSignatureConfig | null => {
    const st = c.getState() as unknown as { theme?: Record<string, unknown> };
    const tps = st.theme?.titlePageSignature as Record<string, unknown> | undefined;
    if (!tps || typeof tps.family !== 'string' || !tps.family) return null;
    const placement: TitlePageSignatureConfig['placement'] =
      tps.placement === 'above-author' || tps.placement === 'replace-author' ? tps.placement : 'below-author';
    const size: TitlePageSignatureConfig['size'] = tps.size === 'sm' || tps.size === 'lg' ? tps.size : 'md';
    return { family: tps.family, placement, size };
  });
  return res ?? null;
}
