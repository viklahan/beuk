/* Part 3.2 & 3.3 — Same-origin house-editor model manifest, Cache API downloader with SHA-256 verification,
   status check, and clean removal. Mirrors dictation's modelCache pattern without importing or altering dictation.
   - Committed manifest is empty: when empty, isManifestFilled() is false, nothing is shown, fetched, or spawned.
   - Zero bytes are downloaded until the writer explicitly triggers downloadHouseEditorModel().
   - Every URL is asserted to be same-origin; every downloaded file is SHA-256 verified before caching. */

import manifestData from '../../../scripts/house-editor-model.manifest.json';
import { DEFAULT_CHECKS, resolveChecks, type CheckSwitches, type ModelSkill } from '../events';
import { dropAllReadings, sha256Hex } from '../sceneCache';

export interface ModelManifestFile {
  path: string;
  size: number;
  sha256: string;
}

export interface HouseEditorManifest {
  schemaVersion: number;
  revision: string;
  license: string;
  credit: string;
  basePath: string;
  cacheKey: string;
  modelFile: string;
  cardFile: string;
  sourceUrl?: string;
  onnxruntimeWebVersion: string;
  skills?: ModelSkill[];
  checks: CheckSwitches;
  files: ModelManifestFile[];
  ortFiles: ModelManifestFile[];
}

export const SHIPPED_MANIFEST: HouseEditorManifest = {
  ...(manifestData as unknown as HouseEditorManifest),
  checks: resolveChecks(DEFAULT_CHECKS, (manifestData as { checks?: Partial<CheckSwitches> }).checks),
};

export const HOUSE_EDITOR_MODEL_MARKER_KEY = 'beuk.houseEditorModel.v1';

/** Every revision's bucket starts so (scripts/make-house-editor-manifest.mjs); no other cache of the studio's does. */
const MODEL_CACHE_PREFIX = 'beuk-house-editor-model-';

let manifestOverride: HouseEditorManifest | null = null;

/** Active manifest (the committed manifest, or a test override when set). */
export function activeModelManifest(): HouseEditorManifest {
  return manifestOverride ?? SHIPPED_MANIFEST;
}

/** Tests only: override the active manifest (pass null to restore the committed empty manifest). */
export function setModelManifestOverride(m: HouseEditorManifest | null): void {
  manifestOverride = m;
}

/** True only when the manifest names a revision, basePath, cacheKey, and at least one model file. */
export function isManifestFilled(m: HouseEditorManifest = activeModelManifest()): boolean {
  return Boolean(m.revision && m.basePath && m.cacheKey && Array.isArray(m.files) && m.files.length > 0);
}

export interface ModelDownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  currentFile: string;
}

/** Enforce same-origin only: blocks any request to Hugging Face or any external host at runtime. */
export function assertSameOriginUrl(url: string, origin?: string): string {
  const base = origin ?? (typeof self !== 'undefined' && self.location ? self.location.origin : 'http://localhost');
  const parsed = new URL(url, base);
  if (parsed.origin !== base) {
    throw new Error(`Blocked non-same-origin house-editor model request: ${parsed.origin}`);
  }
  return parsed.href;
}

/** Safari < 26 without WebGPU selects the non-asyncify ORT WASM build (mirrors dictation without coupling to it). */
export function isSafariLegacyWithoutWebGpu(): boolean {
  if (typeof navigator === 'undefined') return false;
  const hasWebGpu = 'gpu' in navigator && !!(navigator as Navigator & { gpu?: unknown }).gpu;
  if (hasWebGpu) return false;
  const ua = navigator.userAgent || '';
  const isSafari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\/|Firefox\//.test(ua);
  if (!isSafari) return false;
  const m = /Version\/(\d+)/.exec(ua);
  return m ? Number(m[1]) < 26 : false;
}

export function requiredOrtFiles(
  m: HouseEditorManifest = activeModelManifest(),
  safariLegacy = isSafariLegacyWithoutWebGpu(),
): ModelManifestFile[] {
  const wantAsyncify = !safariLegacy;
  return (m.ortFiles ?? []).filter((f) =>
    wantAsyncify ? f.path.includes('.asyncify.') : !f.path.includes('.asyncify.'),
  );
}

export function modelDownloadTotalBytes(
  m: HouseEditorManifest = activeModelManifest(),
  safariLegacy = isSafariLegacyWithoutWebGpu(),
): number {
  if (!isManifestFilled(m)) return 0;
  const weightBytes = m.files.reduce((sum, f) => sum + f.size, 0);
  const ortBytes = requiredOrtFiles(m, safariLegacy).reduce((sum, f) => sum + f.size, 0);
  return weightBytes + ortBytes;
}

export function modelDownloadSizeMb(
  m: HouseEditorManifest = activeModelManifest(),
  safariLegacy = isSafariLegacyWithoutWebGpu(),
): number {
  const total = modelDownloadTotalBytes(m, safariLegacy);
  if (total <= 0) return 0;
  return Math.max(1, Math.round(total / 1_048_576));
}

export function hasModelMarker(m: HouseEditorManifest = activeModelManifest()): boolean {
  if (!isManifestFilled(m)) return false;
  try {
    return globalThis.localStorage?.getItem(HOUSE_EDITOR_MODEL_MARKER_KEY) === m.revision;
  } catch {
    return false;
  }
}

export function setModelMarker(revision: string | null): void {
  try {
    if (revision) globalThis.localStorage?.setItem(HOUSE_EDITOR_MODEL_MARKER_KEY, revision);
    else globalThis.localStorage?.removeItem(HOUSE_EDITOR_MODEL_MARKER_KEY);
  } catch {
    /* storage unavailable */
  }
}

async function sha256BytesHex(buf: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buf);
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    try {
      const digest = await subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      /* fallback below */
    }
  }
  // Pure fallback for binary bytes when subtle is unavailable: Latin-1 preserves raw bytes only for ASCII; use manual sha256 on UTF-8 text or fallback
  return sha256Hex(new TextDecoder('latin1').decode(bytes));
}

/** Verify against Cache API whether all model files for the pinned revision are cached locally. */
export async function isHouseEditorModelCached(m: HouseEditorManifest = activeModelManifest()): Promise<boolean> {
  if (!isManifestFilled(m) || !hasModelMarker(m)) return false;
  if (typeof caches === 'undefined') return true;
  try {
    const cache = await caches.open(m.cacheKey);
    const origin = typeof self !== 'undefined' && self.location ? self.location.origin : 'http://localhost';
    for (const file of m.files) {
      const relUrl = `${m.basePath}${file.path}`;
      const absUrl = assertSameOriginUrl(relUrl, origin);
      const hit = (await cache.match(absUrl)) || (await cache.match(relUrl));
      if (!hit) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Download and SHA-256-verify all pinned model files + matching ORT runtime from same-origin `manifest.basePath`.
 *  Refuses an empty manifest, any cross-origin URL, or any size/SHA-256 mismatch. */
export async function downloadHouseEditorModel(opts: {
  manifest?: HouseEditorManifest;
  onProgress?: (p: ModelDownloadProgress) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  origin?: string;
} = {}): Promise<void> {
  const m = opts.manifest ?? activeModelManifest();
  if (!isManifestFilled(m)) {
    throw new Error('No house-editor model is configured in the manifest.');
  }
  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetch is unavailable in this environment');
  }
  const origin = opts.origin ?? (typeof self !== 'undefined' && self.location ? self.location.origin : 'http://localhost');
  const ortFiles = requiredOrtFiles(m);
  const plan: { relUrl: string; absUrl: string; size: number; sha256: string; cacheInBucket: boolean }[] = [
    ...m.files.map((f) => {
      const relUrl = `${m.basePath}${f.path}`;
      return { relUrl, absUrl: assertSameOriginUrl(relUrl, origin), size: f.size, sha256: f.sha256, cacheInBucket: true };
    }),
    ...ortFiles.map((f) => {
      const relUrl = `${m.basePath}${f.path}`;
      return { relUrl, absUrl: assertSameOriginUrl(relUrl, origin), size: f.size, sha256: f.sha256, cacheInBucket: false };
    }),
  ];

  const totalBytes = Math.max(1, plan.reduce((sum, item) => sum + item.size, 0));
  let loadedBytes = 0;
  const cache = typeof caches !== 'undefined' ? await caches.open(m.cacheKey) : null;

  for (const item of plan) {
    if (opts.signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }

    if (cache && item.cacheInBucket) {
      const existing = await cache.match(item.absUrl);
      if (existing) {
        loadedBytes += item.size;
        opts.onProgress?.({
          loadedBytes,
          totalBytes,
          percent: Math.min(100, Math.round((loadedBytes / totalBytes) * 100)),
          currentFile: item.relUrl,
        });
        continue;
      }
    }

    const res = await fetchFn(item.relUrl, {
      credentials: 'same-origin',
      signal: opts.signal,
    });
    if (!res.ok) {
      throw new Error(`Model file unavailable (${res.status}): ${item.relUrl}`);
    }

    const loadedBeforeFile = loadedBytes;
    let bodyBuf: ArrayBuffer;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let fileLoaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          fileLoaded += value.byteLength;
          const approxLoaded = loadedBeforeFile + Math.min(fileLoaded, item.size);
          opts.onProgress?.({
            loadedBytes: approxLoaded,
            totalBytes,
            percent: Math.min(99, Math.round((approxLoaded / totalBytes) * 100)),
            currentFile: item.relUrl,
          });
        }
      }
      const joined = new Uint8Array(fileLoaded);
      let off = 0;
      for (const c of chunks) {
        joined.set(c, off);
        off += c.byteLength;
      }
      bodyBuf = joined.buffer;
    } else {
      bodyBuf = await res.arrayBuffer();
    }

    if (bodyBuf.byteLength !== item.size) {
      throw new Error(`Size mismatch for ${item.relUrl}: got ${bodyBuf.byteLength}, expected ${item.size}`);
    }
    if (item.sha256) {
      const digest = await sha256BytesHex(bodyBuf);
      if (digest !== item.sha256.toLowerCase()) {
        throw new Error(`SHA-256 mismatch for ${item.relUrl}: got ${digest}, expected ${item.sha256}`);
      }
    }

    if (cache && item.cacheInBucket) {
      const headers = new Headers(res.headers);
      if (!headers.has('Content-Length')) headers.set('Content-Length', String(bodyBuf.byteLength));
      await cache.put(item.absUrl, new Response(bodyBuf, { status: 200, headers }));
    }

    loadedBytes = loadedBeforeFile + item.size;
    opts.onProgress?.({
      loadedBytes,
      totalBytes,
      percent: Math.min(100, Math.round((loadedBytes / totalBytes) * 100)),
      currentFile: item.relUrl,
    });
  }

  setModelMarker(m.revision);
  await clearOldModelRevisions(m);
}

async function deleteModelCaches(keep: string | null): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    for (const key of await caches.keys())
      if (key.startsWith(MODEL_CACHE_PREFIX) && key !== keep) await caches.delete(key);
  } catch {
    /* ignore cache deletion failure */
  }
}

/** Delete the buckets of every revision but the manifest's own: nothing reads them any more. Does nothing while the
 *  manifest is empty. */
export async function clearOldModelRevisions(m: HouseEditorManifest = activeModelManifest()): Promise<void> {
  if (isManifestFilled(m)) await deleteModelCaches(m.cacheKey);
}

/** Delete the cached house-editor model (every revision) from Cache API, the scene readings it made, and the local
 *  marker. Leaves studio precaches untouched. */
export async function removeHouseEditorModel(m: HouseEditorManifest = activeModelManifest()): Promise<void> {
  setModelMarker(null);
  await dropAllReadings();
  await deleteModelCaches(null);
  if (typeof caches !== 'undefined' && m.cacheKey) {
    try {
      await caches.delete(m.cacheKey);
    } catch {
      /* ignore cache deletion failure */
    }
  }
}
