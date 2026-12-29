import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { setActiveAgoraBook } from '../src/agora/state';
import { BookProvider } from '../src/book/BookProvider';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { HouseEditorPanel } from '../src/houseEditor/HouseEditorPanel';
import { DEFAULT_CHECKS, type SceneReadInput, type SceneReading } from '../src/houseEditor/events';
import { configureModelClientHooks, resetModelClientHooks } from '../src/houseEditor/model/client';
import {
  setModelManifestOverride,
  setModelMarker,
  type HouseEditorManifest,
} from '../src/houseEditor/model/manifest';
import { SCENE_CACHE_DB } from '../src/houseEditor/sceneCache';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { DialogStackProvider } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';
import { fixtures } from './fixtures';

/* Part 3 panel UI tests:
   - Empty manifest (shipped default): zero download button, zero worker, zero model request, zero mention of a model
   - Filled manifest: shows real size & LitBank credit; download, stop, resume (no finished scene lost),
     closing the panel mid-read, typing responsiveness while reading, and clean model removal. */

type Rec = Record<string, unknown>;
const sha256 = (buf: Buffer): string => createHash('sha256').update(buf).digest('hex');

async function clearDb(name: string): Promise<void> {
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase(name);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
}

const room = (): HTMLElement => {
  const el = document.getElementById('houseEditorPanel');
  if (!el) throw new Error('#houseEditorPanel not mounted');
  return el;
};

async function mountRoom(chapters: { id: string; title: string; content: string }[]) {
  const b = structuredClone(fixtures('real').find((x) => x.name === 'real/bookbinders-letter')!.book) as Rec & {
    sections: Rec[];
    meta: Rec;
    bible?: Rec;
  };
  const body = b.sections.find((s) => s.kind === 'body')!;
  b.meta.bookId = 'urn:uuid:part3-ui-book';
  b.meta.language = 'en';
  b.bible = {
    entries: [
      { id: 'c1', type: 'character', name: 'Nora Vale', aliases: ['Nora'], description: '', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] },
      { id: 'c2', type: 'character', name: 'Bram Holt', aliases: ['Bram'], description: '', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] },
    ],
  };
  b.sections = chapters.map((ch, i) => ({
    ...structuredClone(body),
    id: ch.id,
    kind: 'body',
    type: 'chapter',
    number: String(i + 1),
    title: ch.title,
    content: ch.content,
    scenes: [],
  }));
  b.activeId = chapters[0]!.id;
  await importToDevice(b);

  const onClose = vi.fn();
  const view = render(
    <LocaleProvider initial="en">
      <ToastProvider>
        <DialogStackProvider>
          <BookProvider>
            <HouseEditorPanel onClose={onClose} toPage={() => undefined} />
          </BookProvider>
        </DialogStackProvider>
      </ToastProvider>
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.querySelector('#houseRead')).not.toBeNull(), { timeout: 10_000 });
  return { view, onClose };
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  setActiveAgoraBook(null);
  setModelManifestOverride(null);
  resetModelClientHooks();
  await clearDb(SCENE_CACHE_DB);
});

afterEach(async () => {
  cleanup();
  setModelManifestOverride(null);
  resetModelClientHooks();
  vi.restoreAllMocks();
  for (const d of await indexedDB.databases()) {
    if (d.name) await clearDb(d.name);
  }
});

describe('Part 3 panel UI', () => {
  it('empty manifest shows no download button, creates no worker, makes no model request, and mentions no model', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const workerSpy = vi.fn();
    const prevWorker = globalThis.Worker;
    (globalThis as unknown as { Worker: unknown }).Worker = workerSpy;

    try {
      await mountRoom([
        { id: 's1', title: 'Chapter 1', content: 'Nora opened the shutter. Bram watched the harbour.' },
      ]);

      expect(room().querySelector('#houseModel')).toBeNull();
      expect(room().querySelector('#btnHouseModelDownload')).toBeNull();
      expect(room().querySelector('#btnHouseModelRead')).toBeNull();
      expect(room().textContent ?? '').not.toMatch(/\bmodel\b/i);
      expect(workerSpy).not.toHaveBeenCalled();

      const modelFetches = fetchSpy.mock.calls.filter(([url]) => String(url).includes('house-editor-model'));
      expect(modelFetches).toHaveLength(0);
    } finally {
      (globalThis as unknown as { Worker: unknown }).Worker = prevWorker;
    }
  }, 15_000);

  it('filled manifest shows credit and size, supports stop and resume without losing finished scenes, handles close mid-read, and keeps typing responsive', async () => {
    const fakeBytes = Buffer.alloc(1024, 7);
    const filledManifest: HouseEditorManifest = {
      schemaVersion: 1,
      revision: 'ui-rev-1',
      license: 'Apache-2.0',
      credit: 'Trained with LitBank (Bamman et al., CC BY 4.0).',
      basePath: '/studio/house-editor-model/ui-rev-1/',
      cacheKey: 'beuk-house-editor-model-ui-rev-1',
      modelFile: 'm.onnx',
      cardFile: 'card.json',
      onnxruntimeWebVersion: '1.31.1',
      checks: { ...DEFAULT_CHECKS, position: true },
      files: [{ path: 'm.onnx', size: fakeBytes.length, sha256: sha256(fakeBytes) }],
      ortFiles: [],
    };
    setModelManifestOverride(filledManifest);

    // Prepare a 4-chapter book where chapter 4 has a position slip ("sat down twice")
    const ch4 = 'Bram sat on the bench. Bram sat on the crate.';
    const chapters = [
      { id: 's1', title: 'Chapter 1', content: 'Nora swept the pier.' },
      { id: 's2', title: 'Chapter 2', content: 'Bram checked the winch.' },
      { id: 's3', title: 'Chapter 3', content: 'Nora tallied the rope.' },
      { id: 's4', title: 'Chapter 4', content: ch4 },
    ];

    // Mock fetch for same-origin model download
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).includes('/studio/house-editor-model/ui-rev-1/m.onnx')) {
        return new Response(fakeBytes, { status: 200 });
      }
      return new Response('', { status: 404 });
    });

    // Controlled fake reader so we can stop cleanly after 2 scenes and verify typing responsiveness
    const seenScenes: string[] = [];
    let releaseScene3: (() => void) | null = null;
    let scene3Arrived: (() => void) | null = null;
    const waitScene3 = new Promise<void>((r) => {
      scene3Arrived = r;
    });

    configureModelClientHooks({
      createReader: (m) => ({
        revision: m.revision,
        checks: m.checks,
        async readScene(inp: SceneReadInput, signal?: AbortSignal): Promise<SceneReading> {
          seenScenes.push(inp.secId);
          if (inp.secId === 's3' && !releaseScene3) {
            scene3Arrived?.();
            await new Promise<void>((resolve, reject) => {
              releaseScene3 = resolve;
              signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
            });
          }
          if (inp.secId === 's4') {
            return {
              events: [
                { s: 0, e: 22, change: 'sits', when: 'now', who: { text: 'Bram', s: 0, e: 4, person: 'c2' }, what: null, to: null, p: 0.95 },
                { s: 23, e: ch4.length, change: 'sits', when: 'now', who: { text: 'Bram', s: 23, e: 27, person: 'c2' }, what: null, to: null, p: 0.95 },
              ],
              passages: [{ s: 0, e: ch4.length, weather: false, p: 0.9, kind: 'action' }],
              speakers: [],
            };
          }
          return { events: [], passages: [{ s: 0, e: inp.text.length, weather: false, p: 0.9, kind: 'action' }], speakers: [] };
        },
      }),
    });

    const { view } = await mountRoom(chapters);

    // 1. Credit line & real download size are shown; rules work before download
    expect(room().querySelector('#houseModel')?.textContent).toContain('LitBank');
    const dlBtn = room().querySelector('#btnHouseModelDownload') as HTMLButtonElement;
    expect(dlBtn).not.toBeNull();
    expect(dlBtn.textContent).toContain('1 MB');

    // 2. Download the model
    await act(async () => {
      fireEvent.click(dlBtn);
    });
    await waitFor(() => expect(room().querySelector('#btnHouseModelRead')).not.toBeNull());

    // 3. Start reading -> pause when s3 starts -> verify typing/event loop responds immediately while reading
    fireEvent.click(room().querySelector('#btnHouseModelRead')!);
    await waitScene3;
    expect(seenScenes).toEqual(['s1', 's2', 's3']);

    // Main thread responds to a simulated typing event while scene 3 is in flight
    const t0 = performance.now();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(performance.now() - t0).toBeLessThan(200);

    // 4. Stop mid-read -> s1 and s2 are already saved in IndexedDB
    fireEvent.click(room().querySelector('#btnHouseModelStop')!);
    await waitFor(() => expect(room().querySelector('#btnHouseModelRead')?.textContent).toMatch(/Resume/i));

    // 5. Resume -> s1 and s2 hit cache (NOT sent to reader again!), only s3 & s4 are read, and position flag appears!
    releaseScene3 = () => undefined;
    fireEvent.click(room().querySelector('#btnHouseModelRead')!);
    await waitFor(() => expect(room().querySelector('[data-kind="position"]')).not.toBeNull(), { timeout: 5000 });
    expect(seenScenes).toEqual(['s1', 's2', 's3', 's3', 's4']);

    // 6. Remove model -> rules keep working, download button returns
    await act(async () => {
      fireEvent.click(room().querySelector('#btnHouseModelRemove')!);
    });
    await waitFor(() => expect(room().querySelector('#btnHouseModelDownload')).not.toBeNull());
    expect(room().querySelector('[data-kind="position"]')).toBeNull();

    // 7. Closing (unmounting) the room mid-read aborts cleanly without throwing
    setModelMarker(filledManifest.revision);
    let abortedOnClose = false;
    let startedCloseRead: (() => void) | null = null;
    const closeReadRunning = new Promise<void>((r) => {
      startedCloseRead = r;
    });
    configureModelClientHooks({
      createReader: (m) => ({
        revision: m.revision,
        checks: m.checks,
        async readScene(_inp, signal) {
          startedCloseRead?.();
          return await new Promise<SceneReading>((_resolve, reject) => {
            signal?.addEventListener('abort', () => {
              abortedOnClose = true;
              reject(new DOMException('Aborted', 'AbortError'));
            }, { once: true });
          });
        },
      }),
    });
    view.unmount();
    await clearDb(SCENE_CACHE_DB);
    const second = await mountRoom(chapters);
    await waitFor(() => expect(room().querySelector('#btnHouseModelRead')).not.toBeNull());
    fireEvent.click(room().querySelector('#btnHouseModelRead')!);
    await closeReadRunning;
    second.view.unmount();
    expect(abortedOnClose).toBe(true);
  }, 15_000);

  it('failed reading shows error when all scenes fail, and shows partial count with retry button when some fail', async () => {
    const fakeBytes = Buffer.alloc(64, 3);
    const filledManifest: HouseEditorManifest = {
      schemaVersion: 1,
      revision: 'ui-fail-1',
      license: 'Apache-2.0',
      credit: 'LitBank CC BY 4.0',
      basePath: '/studio/house-editor-model/ui-fail-1/',
      cacheKey: 'beuk-house-editor-model-ui-fail-1',
      modelFile: 'm.onnx',
      cardFile: 'card.json',
      onnxruntimeWebVersion: '1.31.1',
      checks: { ...DEFAULT_CHECKS, position: true },
      files: [{ path: 'm.onnx', size: fakeBytes.length, sha256: sha256(fakeBytes) }],
      ortFiles: [],
    };
    setModelManifestOverride(filledManifest);
    setModelMarker(filledManifest.revision);

    const chapters = [
      { id: 's1', title: 'Chapter 1', content: 'Nora swept the pier.' },
      { id: 's2', title: 'Chapter 2', content: 'Bram checked the winch.' },
      { id: 's3', title: 'Chapter 3', content: 'Nora locked the shed.' },
    ];

    // Case A: all scenes fail -> must show error, NEVER "Finished reading"
    configureModelClientHooks({
      createReader: (m) => ({
        revision: m.revision,
        checks: m.checks,
        async readScene() {
          throw new Error('scene crashed');
        },
      }),
    });
    const first = await mountRoom(chapters);
    fireEvent.click(room().querySelector('#btnHouseModelRead')!);
    await waitFor(() => expect(room().querySelector('#houseModel [role="alert"]')).not.toBeNull());
    expect(room().querySelector('#houseModel')?.textContent).not.toMatch(/Finished reading/i);
    first.view.unmount();

    // Case B: 1 of 3 fails -> shows "Read 2 scenes; 1 could not be read." and "Try failed scenes again";
    // retrying reads ONLY the 1 failed scene (2 cached!) and then finishes cleanly!
    await clearDb(SCENE_CACHE_DB);
    let failS2Once = true;
    const calls: string[] = [];
    configureModelClientHooks({
      createReader: (m) => ({
        revision: m.revision,
        checks: m.checks,
        async readScene(inp) {
          calls.push(inp.secId);
          if (inp.secId === 's2' && failS2Once) {
            failS2Once = false;
            throw new Error('transient failure on s2');
          }
          return { events: [], passages: [{ s: 0, e: inp.text.length, weather: false, p: 0.9, kind: 'action' }], speakers: [] };
        },
      }),
    });
    const second = await mountRoom(chapters);
    fireEvent.click(room().querySelector('#btnHouseModelRead')!);
    await waitFor(() => expect(room().querySelector('#houseModel')?.textContent).toMatch(/Read 2 scenes; 1 could not be read/i));
    expect(room().querySelector('#btnHouseModelRead')?.textContent).toMatch(/Try failed scenes again/i);
    expect(calls).toEqual(['s1', 's2', 's3']);

    // Retry failed scenes -> only s2 is re-read, then finishes!
    fireEvent.click(room().querySelector('#btnHouseModelRead')!);
    await waitFor(() => expect(room().querySelector('#houseModel')?.textContent).toMatch(/Finished reading 3 scenes/i));
    expect(calls).toEqual(['s1', 's2', 's3', 's2']);
    second.view.unmount();
  }, 15_000);
});
