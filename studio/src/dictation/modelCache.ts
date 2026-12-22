/* BEUK:dictlocal — Same-origin model manifest, Cache API downloader, status check, and clean removal.
   - Zero bytes are downloaded until the writer explicitly triggers downloadDictationModel().
   - Every URL is asserted to be same-origin (the manifest's basePath, /studio/dictation-model/...).
   - Stored in a dedicated Cache API bucket (beuk-dictation-v1) so Remove deletes only the speech
     model without touching Beuk's service-worker precache (beuk-next-*). */

import manifestData from '../../scripts/dictation-model.manifest.json';
import { isSafariBelow26WithoutWebGpu } from './device';

export interface ManifestFile {
  path: string;
  size: number;
  sha256: string;
}

export interface DictationManifest {
  schemaVersion: number;
  modelId: string;
  hfRepo: string;
  hfRevision: string;
  license: string;
  upstreamLicense: string;
  transformersVersion: string;
  onnxruntimeWebVersion: string;
  cacheKey: string;
  basePath: string;
  files: ManifestFile[];
  ortFiles: ManifestFile[];
}

export const DICTATION_MANIFEST: DictationManifest = manifestData as DictationManifest;
export const DICTATION_CACHE_KEY = DICTATION_MANIFEST.cacheKey;
export const DICTATION_MODEL_MARKER_KEY = 'beuk.dictLocalModel.v1';

export interface DownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  currentFile: string;
}

export function assertSameOriginUrl(url: string, origin?: string): string {
  const base = origin ?? (typeof self !== 'undefined' && self.location ? self.location.origin : 'http://localhost');
  const parsed = new URL(url, base);
  if (parsed.origin !== base) {
    throw new Error(`Blocked non-same-origin dictation request: ${parsed.origin}`);
  }
  return parsed.href;
}

/** Return the two ORT runtime files needed by this browser (asyncify vs plain for Safari < 26). */
export function requiredOrtFiles(safariLegacy = isSafariBelow26WithoutWebGpu()): ManifestFile[] {
  const wantAsyncify = !safariLegacy;
  return DICTATION_MANIFEST.ortFiles.filter((f) =>
    wantAsyncify ? f.path.includes('.asyncify.') : !f.path.includes('.asyncify.'),
  );
}

/** Exact total byte size of the one-time download for this browser (weights + matching WASM runtime). */
export function dictationDownloadTotalBytes(safariLegacy = isSafariBelow26WithoutWebGpu()): number {
  const weightBytes = DICTATION_MANIFEST.files.reduce((sum, f) => sum + f.size, 0);
  const ortBytes = requiredOrtFiles(safariLegacy).reduce((sum, f) => sum + f.size, 0);
  return weightBytes + ortBytes;
}

/** Rounded download size in MB (e.g. 103 or 91) for truthful UI display. */
export function dictationDownloadSizeMb(safariLegacy = isSafariBelow26WithoutWebGpu()): number {
  return Math.round(dictationDownloadTotalBytes(safariLegacy) / 1_048_576);
}

/** Synchronous hint from localStorage whether this revision was downloaded (fast check for UI). */
export function hasModelMarker(): boolean {
  try {
    return globalThis.localStorage?.getItem(DICTATION_MODEL_MARKER_KEY) === DICTATION_MANIFEST.hfRevision;
  } catch {
    return false;
  }
}

function setModelMarker(present: boolean): void {
  try {
    if (present) globalThis.localStorage?.setItem(DICTATION_MODEL_MARKER_KEY, DICTATION_MANIFEST.hfRevision);
    else globalThis.localStorage?.removeItem(DICTATION_MODEL_MARKER_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Verify against Cache API whether all model files for the pinned revision are cached locally. */
export async function isDictationModelCached(): Promise<boolean> {
  if (!hasModelMarker()) return false;
  if (typeof caches === 'undefined') return true;
  try {
    const cache = await caches.open(DICTATION_CACHE_KEY);
    const origin = typeof self !== 'undefined' && self.location ? self.location.origin : 'http://localhost';
    for (const file of DICTATION_MANIFEST.files) {
      const url = assertSameOriginUrl(`${DICTATION_MANIFEST.basePath}${DICTATION_MANIFEST.modelId}/${file.path}`, origin);
      const hit = (await cache.match(url)) || (await cache.match(`${DICTATION_MANIFEST.basePath}${DICTATION_MANIFEST.modelId}/${file.path}`));
      if (!hit) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Download all pinned model files + warm the browser's matching ORT WASM runtime into Cache API. */
export async function downloadDictationModel(opts: {
  onProgress?: (p: DownloadProgress) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
} = {}): Promise<void> {
  const fetchFn = opts.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetch is unavailable in this environment');
  }
  const origin = typeof self !== 'undefined' && self.location ? self.location.origin : 'http://localhost';
  const ortFiles = requiredOrtFiles();
  const plan: { relUrl: string; absUrl: string; size: number; cacheInBucket: boolean }[] = [
    ...DICTATION_MANIFEST.files.map((f) => {
      const relUrl = `${DICTATION_MANIFEST.basePath}${DICTATION_MANIFEST.modelId}/${f.path}`;
      return { relUrl, absUrl: assertSameOriginUrl(relUrl, origin), size: f.size, cacheInBucket: true };
    }),
    ...ortFiles.map((f) => {
      const relUrl = `${DICTATION_MANIFEST.basePath}${f.path}`;
      return { relUrl, absUrl: assertSameOriginUrl(relUrl, origin), size: f.size, cacheInBucket: false };
    }),
  ];

  const totalBytes = plan.reduce((sum, item) => sum + item.size, 0);
  let loadedBytes = 0;

  const cache = typeof caches !== 'undefined' ? await caches.open(DICTATION_CACHE_KEY) : null;

  for (const item of plan) {
    if (opts.signal?.aborted) {
      throw new DOMException('Download cancelled', 'AbortError');
    }

    // Skip already-cached model files if resuming an interrupted download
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

    // Stream response to report smooth byte progress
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

    if (cache && item.cacheInBucket) {
      const headers = new Headers(res.headers);
      if (!headers.has('Content-Length')) headers.set('Content-Length', String(bodyBuf.byteLength));
      // Store under absolute request URL so Transformers.js cache lookup always hits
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

  setModelMarker(true);
}

/** Delete the cached speech model from Cache API and clear the local marker. Leaves studio precaches untouched. */
export async function removeDictationModel(): Promise<void> {
  setModelMarker(false);
  if (typeof caches !== 'undefined') {
    try {
      await caches.delete(DICTATION_CACHE_KEY);
    } catch {
      /* ignore cache deletion failure */
    }
  }
}
