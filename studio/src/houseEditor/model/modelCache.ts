/**
 * Part 3.2 & 3.3: Same-origin model fetcher, SHA-256 + size verifier, and browser cache.
 * Follows Beuk's dictation modelCache pattern: strictly same-origin, zero external requests,
 * rejects tampered bytes or mismatched hashes before writing to cache.
 */

import {
  type HouseEditorModelManifest,
  type ManifestFileEntry,
  isManifestActive,
} from './manifest.ts';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface ModelBinaryStore {
  get(key: string): Promise<ArrayBuffer | null>;
  set(key: string, data: ArrayBuffer): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
}

/**
 * Enforces Beuk's strict same-origin rule: blocks Hugging Face or any external origin.
 */
export function assertSameOriginUrl(url: string, currentOrigin: string): string {
  const resolved = new URL(url, currentOrigin);
  const expected = new URL(currentOrigin);
  if (resolved.origin !== expected.origin) {
    throw new Error(
      `Blocked cross-origin model request to ${resolved.origin}; only ${expected.origin} is allowed.`,
    );
  }
  return resolved.toString();
}

export async function sha256BufferHex(buffer: ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function buildModelFileUrl(
  manifest: HouseEditorModelManifest,
  file: ManifestFileEntry,
  origin: string,
): string {
  const base = manifest.basePath.replace(/\/+$/, '');
  const rev = encodeURIComponent(manifest.revision);
  const rel = file.path.replace(/^\/+/, '');
  return assertSameOriginUrl(`${base}/${rev}/${rel}`, origin);
}

/**
 * Verifies exact byte length and SHA-256 hex digest against manifest entry.
 */
export async function verifyDownloadedBytes(
  file: ManifestFileEntry,
  data: ArrayBuffer,
): Promise<void> {
  if (data.byteLength !== file.size) {
    throw new Error(
      `Size mismatch for ${file.path}: expected ${file.size} bytes, got ${data.byteLength}.`,
    );
  }
  const actualHash = await sha256BufferHex(data);
  if (actualHash.toLowerCase() !== file.sha256.toLowerCase()) {
    throw new Error(
      `Hash mismatch for ${file.path}: expected ${file.sha256}, got ${actualHash}.`,
    );
  }
}

export function createMemoryModelStore(): ModelBinaryStore {
  const map = new Map<string, ArrayBuffer>();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async set(key, data) {
      map.set(key, data);
    },
    async deletePrefix(prefix) {
      for (const k of Array.from(map.keys())) {
        if (k.startsWith(prefix)) map.delete(k);
      }
    },
  };
}

/**
 * Browser Cache Storage backed binary store. Falls back gracefully if Cache API is unavailable.
 */
export function createBrowserModelStore(cacheName = 'beuk-house-editor-model'): ModelBinaryStore {
  return {
    async get(key) {
      if (typeof caches === 'undefined') return null;
      try {
        const cache = await caches.open(cacheName);
        const resp = await cache.match(key);
        return resp ? await resp.arrayBuffer() : null;
      } catch {
        return null;
      }
    },
    async set(key, data) {
      if (typeof caches === 'undefined') return;
      try {
        const cache = await caches.open(cacheName);
        await cache.put(key, new Response(data));
      } catch {
        // Storage refused; caller still holds buffer in memory for this session
      }
    },
    async deletePrefix(prefix) {
      if (typeof caches === 'undefined') return;
      try {
        const cache = await caches.open(cacheName);
        const keys = await cache.keys();
        for (const req of keys) {
          if (req.url.includes(prefix)) {
            await cache.delete(req);
          }
        }
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}

/**
 * Downloads (from same-origin only) and verifies every file listed in the manifest.
 * Returns null immediately when the manifest is empty.
 */
export async function ensureModelFiles(params: {
  manifest: HouseEditorModelManifest;
  origin: string;
  fetchFn?: FetchLike;
  store?: ModelBinaryStore;
  onFileProgress?: (loadedBytes: number, totalBytes: number) => void;
}): Promise<Map<string, ArrayBuffer> | null> {
  if (!isManifestActive(params.manifest)) {
    return null;
  }

  const fetchFn: FetchLike = params.fetchFn ?? ((u, init) => fetch(u, init));
  const store = params.store ?? createBrowserModelStore(params.manifest.cacheKey);
  const files = new Map<string, ArrayBuffer>();
  const totalBytes = params.manifest.files.reduce((a, f) => a + f.size, 0);
  let loadedBytes = 0;

  for (const entry of params.manifest.files) {
    const url = buildModelFileUrl(params.manifest, entry, params.origin);
    const cacheKey = `${params.manifest.cacheKey}/${params.manifest.revision}/${entry.path}`;

    let buf = await store.get(cacheKey);
    if (buf) {
      try {
        await verifyDownloadedBytes(entry, buf);
      } catch {
        buf = null;
      }
    }

    if (!buf) {
      const resp = await fetchFn(url, { credentials: 'same-origin' });
      if (!resp.ok) {
        throw new Error(`Failed to fetch ${entry.path} (HTTP ${resp.status}).`);
      }
      buf = await resp.arrayBuffer();
      await verifyDownloadedBytes(entry, buf);
      await store.set(cacheKey, buf);
    }

    files.set(entry.path, buf);
    loadedBytes += entry.size;
    params.onFileProgress?.(loadedBytes, totalBytes);
  }

  return files;
}

export async function removeCachedModel(
  manifest: HouseEditorModelManifest,
  store?: ModelBinaryStore,
): Promise<void> {
  if (!manifest.revision) return;
  const s = store ?? createBrowserModelStore(manifest.cacheKey);
  await s.deletePrefix(`${manifest.cacheKey}/${manifest.revision}/`);
}
