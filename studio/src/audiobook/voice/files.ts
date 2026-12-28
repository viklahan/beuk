/* The maker's files on the writer's device: fetched from Beuk's own origin when the writer asks, each checked against
   its SHA-256, kept in the engine's own Cache API bucket (so the next book, or no network, needs no download), and
   removed whole. Nothing here runs until the button is pressed. */
import manifest from '../../../scripts/audiobook-voices.manifest.json';
import { voiceEngine, type EngineFile } from './engine';

const encoder = manifest.packages.find((f) => f.path === 'mp3.wasm')!;
/** The MP3 encoder: a file of its own, loaded by its address (its licence asks that it can be replaced). */
export const ENCODER_FILE: EngineFile = { url: manifest.basePath + encoder.path, size: encoder.size, sha256: encoder.sha256 };
const all = (): EngineFile[] => [...voiceEngine.files, ENCODER_FILE];

export const downloadBytes = (): number => all().reduce((n, f) => n + f.size, 0);
const abs = (u: string): string => {
  const x = new URL(u, self.location.origin);
  if (x.origin !== self.location.origin) throw new Error('not from this site: ' + x.origin);
  return x.href;
};
export const canKeepFiles = (): boolean => typeof caches !== 'undefined' && !!globalThis.crypto?.subtle;

/** Whether every file is on this device already. */
export async function filesReady(): Promise<boolean> {
  if (!canKeepFiles()) return false;
  try {
    if (!(await caches.has(voiceEngine.cacheName))) return false;
    const c = await caches.open(voiceEngine.cacheName);
    for (const f of all()) if (!(await c.match(abs(f.url)))) return false;
    return true;
  } catch {
    return false;
  }
}
/** Bytes still to fetch (0: all here). */
export async function missingBytes(): Promise<number> {
  if (!canKeepFiles() || !(await caches.has(voiceEngine.cacheName))) return downloadBytes();
  const c = await caches.open(voiceEngine.cacheName);
  let n = 0;
  for (const f of all()) if (!(await c.match(abs(f.url)))) n += f.size;
  return n;
}

const hex = (b: ArrayBuffer): string => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

export async function downloadFiles(onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<void> {
  if (!canKeepFiles()) throw new Error('no-storage');
  const c = await caches.open(voiceEngine.cacheName);
  const total = downloadBytes();
  let before = 0;
  for (const f of all()) {
    signal.throwIfAborted();
    const at = abs(f.url);
    if (!(await c.match(at))) {
      const res = await fetch(at, { credentials: 'same-origin', signal });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}: ${f.url}`);
      const buf = new Uint8Array(f.size);
      let n = 0;
      const r = res.body.getReader();
      for (;;) {
        const { done, value } = await r.read();
        if (done) break;
        if (n + value.length > f.size) throw new Error('wrong size: ' + f.url);
        buf.set(value, n);
        n += value.length;
        onProgress(before + n, total);
      }
      if (n !== f.size || hex(await crypto.subtle.digest('SHA-256', buf)) !== f.sha256) throw new Error('wrong bytes: ' + f.url);
      await c.put(at, new Response(buf, { headers: { 'Content-Length': String(n), 'Content-Type': res.headers.get('Content-Type') ?? 'application/octet-stream' } }));
    }
    before += f.size;
    onProgress(before, total);
  }
}

export async function readFile(f: EngineFile): Promise<ArrayBuffer> {
  const hit = await (await caches.open(voiceEngine.cacheName)).match(abs(f.url));
  if (!hit) throw new Error('missing on this device: ' + f.url);
  return hit.arrayBuffer();
}
/** Take the voices off this device (the recordings stay). */
export async function removeFiles(): Promise<void> {
  if (typeof caches !== 'undefined') await caches.delete(voiceEngine.cacheName);
}
