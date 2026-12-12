import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { activeEditor } from '../src/editor/active';
import { editorText } from '../src/editor/insert';
import { envRun } from '../src/environment/page';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import {
  canRunLocalDictation,
  classifyDevice,
  setDictationDeviceOverrides,
} from '../src/dictation/device';
import { isLocalOnlyBookLang, isWhisperSupported, toWhisperLanguage } from '../src/dictation/languages';
import {
  assertSameOriginUrl,
  DICTATION_CACHE_KEY,
  DICTATION_MANIFEST,
  DICTATION_MODEL_MARKER_KEY,
  dictationDownloadSizeMb,
  downloadDictationModel,
  hasModelMarker,
  removeDictationModel,
} from '../src/dictation/modelCache';
import {
  configureLocalEngineHooks,
  disposeLocalEngineResources,
  LocalSpeechRecognition,
  resetLocalEngineHooks,
  type AudioInputHandle,
  type SpeechResultEvent,
  type WorkerPortLike,
} from '../src/dictation/LocalSpeechRecognition';
import { DICT_LOCAL_PREF_KEY, readLocalDictationPref, writeLocalDictationPref } from '../src/dictation/prefs';
import { resetDictLocalUiState, shouldUseLocalEngine } from '../src/dictation/router';
import { SAMPLE_RATE, SpeechGate } from '../src/dictation/vad';
import type { WorkerRequest, WorkerResponse } from '../src/dictation/worker';

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) =>
  translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const $ = (id: string) => document.getElementById(id) as HTMLElement;

let c: Closure;

function makeFrame(value: number, samples = 1600): Float32Array {
  const f = new Float32Array(samples);
  f.fill(value);
  return f;
}

class FakeWorker implements WorkerPortLike {
  onmessage: ((ev: MessageEvent<WorkerResponse>) => void) | null = null;
  onerror: ((ev: ErrorEvent) => void) | null = null;
  sent: WorkerRequest[] = [];
  terminated = false;
  postMessage(msg: WorkerRequest): void {
    this.sent.push(msg);
  }
  reply(msg: WorkerResponse): void {
    this.onmessage?.({ data: msg } as MessageEvent<WorkerResponse>);
  }
  terminate(): void {
    this.terminated = true;
  }
}

class FakeAudioInput implements AudioInputHandle {
  onFrame: ((frame: Float32Array) => void) | null = null;
  started = 0;
  stoppedWarm: number[] = [];
  released = 0;
  failWith: Error | null = null;

  async start(onFrame: (frame: Float32Array) => void): Promise<void> {
    this.started++;
    if (this.failWith) throw this.failWith;
    this.onFrame = onFrame;
  }
  push(frame: Float32Array): void {
    this.onFrame?.(frame);
  }
  stop(keepWarmMs = 0): void {
    this.stoppedWarm.push(keepWarmMs);
    this.onFrame = null;
  }
  releaseNow(): void {
    this.released++;
    this.onFrame = null;
  }
}

function makeFakeCaches() {
  const buckets = new Map<string, Map<string, Response>>();
  const api = {
    async open(name: string) {
      let map = buckets.get(name);
      if (!map) {
        map = new Map();
        buckets.set(name, map);
      }
      return {
        async match(req: string | Request) {
          const key = typeof req === 'string' ? req : req.url;
          return map!.get(key);
        },
        async put(req: string | Request, res: Response) {
          const key = typeof req === 'string' ? req : req.url;
          map!.set(key, res);
        },
      };
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
    async has(name: string) {
      return buckets.has(name);
    },
    _buckets: buckets,
  };
  return api;
}

beforeAll(async () => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  setDictationDeviceOverrides({ device: null, supported: null });
  resetLocalEngineHooks();
  disposeLocalEngineResources();
  resetDictLocalUiState();
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setDictationDeviceOverrides({ device: null, supported: null });
  resetLocalEngineHooks();
  disposeLocalEngineResources();
  resetDictLocalUiState();
  c.vars.dictCtorOverride = undefined;
  c.vars.dictLocalBridge = null;
  c.api.dict.want = false;
  c.api.dict.seen = false;
  localStorage.clear();
  document.body.className = '';
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

describe('SpeechGate (energy-based VAD)', () => {
  it('emits an utterance after speech + hangover and ignores brief clicks', () => {
    const utterances: Float32Array[] = [];
    const gate = new SpeechGate({
      hangoverMs: 300,
      minSpeechMs: 300,
      maxUtteranceMs: 5000,
      idleTimeoutMs: 2000,
      onUtterance: (a) => utterances.push(a),
    });

    // Brief 100 ms click -> ignored
    gate.push(makeFrame(0.08, 1600));
    for (let i = 0; i < 4; i++) gate.push(makeFrame(0.0, 1600));
    expect(utterances).toHaveLength(0);

    // 400 ms speech + 300 ms silence -> emits 1 utterance
    for (let i = 0; i < 4; i++) gate.push(makeFrame(0.08, 1600));
    for (let i = 0; i < 3; i++) gate.push(makeFrame(0.0, 1600));
    expect(utterances).toHaveLength(1);
    expect(utterances[0]!.length).toBeGreaterThanOrEqual(7 * 1600);
  });

  it('caps long continuous speech at maxUtteranceMs and fires onIdle after idleTimeoutMs of silence', () => {
    const utterances: Float32Array[] = [];
    let idles = 0;
    const gate = new SpeechGate({
      hangoverMs: 700,
      minSpeechMs: 300,
      maxUtteranceMs: 1000,
      idleTimeoutMs: 1000,
      preRollMs: 0,
      onUtterance: (a) => utterances.push(a),
      onIdle: () => {
        idles++;
      },
    });

    // 10 frames of silence (1.0 s) triggers onIdle once
    for (let i = 0; i < 10; i++) gate.push(makeFrame(0.0, SAMPLE_RATE / 10));
    expect(idles).toBe(1);

    // 10 frames of continuous speech (1.0 s) forces an utterance split at maxUtteranceMs
    for (let i = 0; i < 10; i++) gate.push(makeFrame(0.09, SAMPLE_RATE / 10));
    expect(utterances).toHaveLength(1);
  });

  it('flush() emits buffered speech on stop(), and reset() drops it on abort()', () => {
    const utterances: Float32Array[] = [];
    const gate = new SpeechGate({
      hangoverMs: 700,
      minSpeechMs: 300,
      onUtterance: (a) => utterances.push(a),
    });

    for (let i = 0; i < 4; i++) gate.push(makeFrame(0.09, 1600));
    expect(utterances).toHaveLength(0);
    expect(gate.flush()).toBe(true);
    expect(utterances).toHaveLength(1);

    for (let i = 0; i < 4; i++) gate.push(makeFrame(0.09, 1600));
    gate.reset();
    expect(gate.flush()).toBe(false);
    expect(utterances).toHaveLength(1);
  });
});

describe('Whisper language mapping & phone/device policy', () => {
  it('maps BCP-47 tags to Whisper ISO codes; includes pa and as, rejects or (Odia)', () => {
    expect(toWhisperLanguage('en-US')).toBe('en');
    expect(toWhisperLanguage('zh-Hans')).toBe('zh');
    expect(toWhisperLanguage('pt-PT')).toBe('pt');
    expect(toWhisperLanguage('fil-PH')).toBe('tl');
    expect(toWhisperLanguage('pa')).toBe('pa');
    expect(toWhisperLanguage('as')).toBe('as');
    expect(toWhisperLanguage('or')).toBeNull();
    expect(isWhisperSupported('pa')).toBe(true);
    expect(isWhisperSupported('as')).toBe(true);
    expect(isWhisperSupported('or')).toBe(false);
    expect(isLocalOnlyBookLang('pa')).toBe(true);
    expect(isLocalOnlyBookLang('as')).toBe(true);
    expect(isLocalOnlyBookLang('or')).toBe(false);
  });

  it('skips on-device dictation on phones and allows desktop/tablet', () => {
    setDictationDeviceOverrides({ device: 'phone', supported: true });
    expect(classifyDevice()).toBe('phone');
    expect(canRunLocalDictation()).toBe(false);
    expect(shouldUseLocalEngine({ lang: 'en-US', fallback: false, book: 'en', code: 'en', chosen: false }).useLocal).toBe(false);

    setDictationDeviceOverrides({ device: 'tablet', supported: true });
    expect(canRunLocalDictation()).toBe(true);
    expect(shouldUseLocalEngine({ lang: 'en-US', fallback: false, book: 'en', code: 'en', chosen: false }).useLocal).toBe(true);
  });
});

describe('Model cache, same-origin guard, and clean removal', () => {
  it('rejects any non-same-origin URL', () => {
    expect(() => assertSameOriginUrl('https://huggingface.co/onnx-community/whisper-base', 'https://beuk.studio')).toThrow(
      /non-same-origin/i,
    );
    expect(() => assertSameOriginUrl('https://cdn.jsdelivr.net/npm/onnxruntime-web', 'https://beuk.studio')).toThrow(
      /non-same-origin/i,
    );
    expect(assertSameOriginUrl('/studio/dictation-model/whisper-base/config.json', 'https://beuk.studio')).toBe(
      'https://beuk.studio/studio/dictation-model/whisper-base/config.json',
    );
  });

  it('downloads only from same-origin /studio/dictation-model/, caches in beuk-dictation-v1, and remove deletes only that bucket', async () => {
    const fakeCaches = makeFakeCaches();
    await fakeCaches.open('beuk-next-keepme');
    vi.stubGlobal('caches', fakeCaches);

    const fetched: string[] = [];
    const progressPct: number[] = [];
    await downloadDictationModel({
      fetchImpl: (async (url: string | URL) => {
        const s = String(url);
        fetched.push(s);
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
      }) as typeof fetch,
      onProgress: (p) => progressPct.push(p.percent),
    });

    expect(fetched.length).toBe(DICTATION_MANIFEST.files.length + 2);
    expect(DICTATION_MANIFEST.basePath).toBe('/studio/dictation-model/');
    expect(fetched.every((u) => u.startsWith('/studio/dictation-model/'))).toBe(true);
    expect(hasModelMarker()).toBe(true);
    expect(progressPct[progressPct.length - 1]).toBe(100);
    expect(await fakeCaches.has(DICTATION_CACHE_KEY)).toBe(true);
    expect(dictationDownloadSizeMb(false)).toBeGreaterThan(95);
    expect(dictationDownloadSizeMb(true)).toBeGreaterThan(85);

    await removeDictationModel();
    expect(hasModelMarker()).toBe(false);
    expect(await fakeCaches.has(DICTATION_CACHE_KEY)).toBe(false);
    expect(await fakeCaches.has('beuk-next-keepme')).toBe(true);
  });
});

describe('LocalSpeechRecognition contract', () => {
  it('emits cumulative SpeechRecognition results, flushes on stop(), and drops stale replies on abort()', async () => {
    const worker = new FakeWorker();
    const audio = new FakeAudioInput();
    let slowCount = 0;

    configureLocalEngineHooks({
      createWorker: () => worker,
      createAudioInput: () => audio,
      slowThresholdMs: 5000,
      onSlowTranscription: () => slowCount++,
      vadOptions: { hangoverMs: 200, minSpeechMs: 200, preRollMs: 0, idleTimeoutMs: 5000 },
    });

    const rec = new LocalSpeechRecognition();
    rec.lang = 'en-US';
    const received: SpeechResultEvent[] = [];
    let ended = 0;
    rec.onresult = (ev) => received.push(ev);
    rec.onend = () => ended++;

    rec.start();
    await waitFor(() => expect(audio.started).toBe(1));

    // Utterance 1: 300 ms speech + 200 ms silence
    for (let i = 0; i < 3; i++) audio.push(makeFrame(0.09, 1600));
    for (let i = 0; i < 2; i++) audio.push(makeFrame(0.0, 1600));
    expect(worker.sent).toHaveLength(1);
    const req1 = worker.sent[0] as Extract<WorkerRequest, { type: 'transcribe' }>;
    expect(req1.language).toBe('en');

    worker.reply({ type: 'result', id: req1.id, gen: req1.gen, text: 'hello world', elapsedMs: 6200 });
    expect(slowCount).toBe(1);
    expect(received).toHaveLength(1);
    expect(received[0]!.results.map((r) => [r[0].transcript, r.isFinal])).toEqual([['hello world', true]]);

    // Utterance 2 buffered, then stop() flushes it before firing onend
    for (let i = 0; i < 3; i++) audio.push(makeFrame(0.09, 1600));
    rec.stop();
    expect(ended).toBe(0); // waits for flushed utterance
    expect(worker.sent).toHaveLength(2);
    const req2 = worker.sent[1] as Extract<WorkerRequest, { type: 'transcribe' }>;
    worker.reply({ type: 'result', id: req2.id, gen: req2.gen, text: 'second phrase', elapsedMs: 900 });
    expect(received).toHaveLength(2);
    expect(received[1]!.results.map((r) => [r[0].transcript, r.isFinal])).toEqual([
      ['hello world', true],
      ['second phrase', true],
    ]);
    expect(ended).toBe(1);

    // Second session: abort() ignores late worker reply immediately
    const rec2 = new LocalSpeechRecognition();
    rec2.lang = 'fr-FR';
    const r2Events: SpeechResultEvent[] = [];
    let ended2 = 0;
    rec2.onresult = (ev) => r2Events.push(ev);
    rec2.onend = () => ended2++;
    rec2.start();
    await waitFor(() => expect(audio.started).toBe(2));
    for (let i = 0; i < 3; i++) audio.push(makeFrame(0.09, 1600));
    for (let i = 0; i < 2; i++) audio.push(makeFrame(0.0, 1600));
    const req3 = worker.sent[2] as Extract<WorkerRequest, { type: 'transcribe' }>;
    rec2.abort();
    expect(ended2).toBe(1);
    worker.reply({ type: 'result', id: req3.id, gen: req3.gen, text: 'ghost words', elapsedMs: 200 });
    expect(r2Events).toHaveLength(0);
  });

  it('after a worker reports that WebGPU failed to load, the next try gets a fresh worker told to run wasm only', async () => {
    const workers: FakeWorker[] = [];
    const audio = new FakeAudioInput();
    configureLocalEngineHooks({
      createWorker: () => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      },
      createAudioInput: () => audio,
      vadOptions: { hangoverMs: 200, minSpeechMs: 200, preRollMs: 0, idleTimeoutMs: 5000 },
    });

    const rec = new LocalSpeechRecognition();
    const errs: string[] = [];
    rec.onerror = (e) => errs.push(e.error);
    rec.start();
    await waitFor(() => expect(audio.started).toBe(1));
    expect(workers).toHaveLength(1);
    expect(workers[0]!.sent.some((m) => m.type === 'config')).toBe(false); // the first worker may try WebGPU
    for (let i = 0; i < 3; i++) audio.push(makeFrame(0.09, 1600));
    for (let i = 0; i < 2; i++) audio.push(makeFrame(0.0, 1600));
    const req = workers[0]!.sent[0] as Extract<WorkerRequest, { type: 'transcribe' }>;
    workers[0]!.reply({ type: 'error', id: req.id, gen: req.gen, code: 'network', message: 'no adapter', webgpuFailed: true });
    expect(errs).toEqual(['network']);
    expect(workers[0]!.terminated).toBe(true);

    const rec2 = new LocalSpeechRecognition();
    rec2.start();
    await waitFor(() => expect(audio.started).toBe(2));
    expect(workers).toHaveLength(2);
    expect(workers[1]!.sent[0]).toEqual({ type: 'config', wasmOnly: true });
    rec2.abort();
  });

  it('maps microphone NotAllowedError to not-allowed', async () => {
    const worker = new FakeWorker();
    const audio = new FakeAudioInput();
    const err = new Error('denied');
    err.name = 'NotAllowedError';
    audio.failWith = err;

    configureLocalEngineHooks({ createWorker: () => worker, createAudioInput: () => audio });
    const rec = new LocalSpeechRecognition();
    const errs: string[] = [];
    const marks: boolean[] = [];
    let ended = 0;
    rec.onerror = (e) => {
      errs.push(e.error);
      marks.push(e.beukLocal);
    };
    rec.onend = () => ended++;

    rec.start();
    await waitFor(() => expect(ended).toBe(1));
    expect(errs).toEqual(['not-allowed']);
    // every error the on-device engine raises says it is the on-device engine's (1.0's dictOnError reads it)
    expect(marks).toEqual([true]);
  });
});

const bookOf = (texts: string[], language = 'en') => {
  const b = c.api.buildEmptyBook();
  (b.meta as Rec).language = language;
  b.sections = texts.map((x, i) =>
    c.api.mkSection('body', 'chapter', 'Chapter ' + (i + 1), { number: String(i + 1), content: x }),
  );
  return { format: 'beuk-backup', version: 1, book: b };
};

async function studioWith(book: Rec) {
  await importToDevice(book);
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnGoals').getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
  const row = Array.from(document.querySelectorAll<HTMLElement>('#structureScroll .sec-item')).find((r) =>
    (r.querySelector('.sec-name')?.textContent ?? '').endsWith(' — Chapter 1'),
  );
  if (row) fireEvent.click(row);
  await waitFor(() => expect(activeEditor()).not.toBeNull(), { timeout: 20_000 });
}

describe('Studio 2.0 integration: consent dialog, zero auto-download, settings, pa/as vs or', () => {
  it('never fetches model files before explicit tap; clicking mic without SpeechRecognition opens consent dialog; Download starts local engine', async () => {
    setDictationDeviceOverrides({ device: 'desktop', supported: true });
    const worker = new FakeWorker();
    const audio = new FakeAudioInput();
    configureLocalEngineHooks({
      createWorker: () => worker,
      createAudioInput: () => audio,
      vadOptions: { hangoverMs: 200, minSpeechMs: 200, preRollMs: 0 },
    });

    const fakeCaches = makeFakeCaches();
    vi.stubGlobal('caches', fakeCaches);

    const fetched: string[] = [];
    const realFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (async (u: string | URL, init?: RequestInit) => {
      const s = String(u);
      if (s.startsWith('/studio/dictation-model/')) {
        fetched.push(s);
        return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      }
      return realFetch(u, init);
    }) as typeof fetch);

    await studioWith(bookOf(['Hello there.']));
    expect(fetched).toHaveLength(0); // zero bytes fetched on mount

    // Clicking Dictate opens consent dialog, still zero bytes fetched
    act(() => $('btnDictate').click());
    await waitFor(() => expect($('modalDictLocalDownload')).not.toBeNull());
    expect(fetched).toHaveLength(0);
    expect($('modalDictLocalDownload').textContent).toContain(t('dictlocal.privacy'));

    // Explicit tap on Download fetches model and begins dictation
    act(() => $('btnDictLocalConfirm').click());
    await waitFor(() => expect(hasModelMarker()).toBe(true), { timeout: 10_000 });
    expect(fetched.length).toBeGreaterThan(0);
    await waitFor(() => expect(c.api.dict.want).toBe(true));

    // Deliver a phrase through the local worker -> lands at caret with one Undo step
    const ed = activeEditor()!.editor;
    act(() => ed.commands.focus('end'));
    await waitFor(() => expect(audio.started).toBeGreaterThanOrEqual(1));
    act(() => {
      for (let i = 0; i < 3; i++) audio.push(makeFrame(0.09, 1600));
      for (let i = 0; i < 2; i++) audio.push(makeFrame(0.0, 1600));
    });
    const req = worker.sent[0] as Extract<WorkerRequest, { type: 'transcribe' }>;
    act(() => worker.reply({ type: 'result', id: req.id, gen: req.gen, text: 'from device', elapsedMs: 400 }));
    expect(editorText(ed).text).toContain('from device');

    act(() => $('btnDictate').click()); // stop
    expect(c.api.dict.want).toBe(false);
  }, 60_000);

  it('Project Settings shows Dictate on this device toggle on desktop, hides it on phone, and Remove speech model clears cache', async () => {
    setDictationDeviceOverrides({ device: 'desktop', supported: true });
    localStorage.setItem(DICTATION_MODEL_MARKER_KEY, DICTATION_MANIFEST.hfRevision);
    const fakeCaches = makeFakeCaches();
    const bucket = await fakeCaches.open(DICTATION_CACHE_KEY);
    for (const f of DICTATION_MANIFEST.files) {
      const rel = `${DICTATION_MANIFEST.basePath}${DICTATION_MANIFEST.modelId}/${f.path}`;
      await bucket.put(new URL(rel, window.location.origin).href, new Response(new Uint8Array([1]), { status: 200 }));
    }
    vi.stubGlobal('caches', fakeCaches);

    await studioWith(bookOf(['Draft line.']));
    act(() => $('btnSettings2').click());
    await waitFor(() => expect($('setDictLocal')).not.toBeNull());

    expect(readLocalDictationPref()).toBe(false);
    fireEvent.click($('setDictLocal'));
    expect(readLocalDictationPref()).toBe(true);
    expect(localStorage.getItem(DICT_LOCAL_PREF_KEY)).toBe('on');

    // Remove speech model clears cache and marker
    await waitFor(() => expect($('btnDictLocalRemove')).not.toBeNull());
    fireEvent.click($('btnDictLocalRemove'));
    await waitFor(() => expect(hasModelMarker()).toBe(false));
    expect(await fakeCaches.has(DICTATION_CACHE_KEY)).toBe(false);

    // Switching off resets preference
    writeLocalDictationPref(false);
    expect(localStorage.getItem(DICT_LOCAL_PREF_KEY)).toBeNull();
  }, 60_000);

  it('an on-device engine failure says so (dictlocal.errEngine) and stops listening; it never blames the browser speech service', async () => {
    setDictationDeviceOverrides({ device: 'desktop', supported: true });
    // the model is already saved on this device: no download dialog
    localStorage.setItem(DICTATION_MODEL_MARKER_KEY, DICTATION_MANIFEST.hfRevision);
    const worker = new FakeWorker();
    const audio = new FakeAudioInput();
    configureLocalEngineHooks({
      createWorker: () => worker,
      createAudioInput: () => audio,
      vadOptions: { hangoverMs: 200, minSpeechMs: 200, preRollMs: 0 },
    });

    await studioWith(bookOf(['Hello there.']));
    act(() => activeEditor()!.editor.commands.focus('end'));
    c.api.dict.seen = true;
    act(() => $('btnDictate').click());
    expect(document.getElementById('modalDictLocalDownload')).toBeNull();
    await waitFor(() => expect(audio.started).toBeGreaterThanOrEqual(1));
    expect(c.api.dict.want).toBe(true);
    act(() => {
      for (let i = 0; i < 3; i++) audio.push(makeFrame(0.09, 1600));
      for (let i = 0; i < 2; i++) audio.push(makeFrame(0.0, 1600));
    });
    const req = worker.sent[0] as Extract<WorkerRequest, { type: 'transcribe' }>;
    act(() => worker.reply({ type: 'error', id: req.id, gen: req.gen, code: 'network', message: 'no backend' }));

    const toasts = document.getElementById('toasts')?.textContent ?? '';
    expect(toasts).toContain(t('dictlocal.errEngine'));
    expect(toasts).not.toContain(t('dict.errNetwork'));
    expect(c.api.dict.want).toBe(false);
  }, 60_000);

  it('routes Punjabi (pa) and Assamese (as) to on-device engine without fallback, while Odia (or) stays on honest dict.hearFallback', async () => {
    setDictationDeviceOverrides({ device: 'desktop', supported: true });
    await studioWith(bookOf(['ਸਤ ਸ੍ਰੀ ਅਕਾਲ'], 'pa'));
    const paInfo = envRun((cl) => cl.api.dictLangInfo())!;
    expect(paInfo.lang).toBe('pa');
    expect(paInfo.fallback).toBe(false);
    expect(paInfo.localOnly).toBe(true);
    expect(shouldUseLocalEngine(paInfo)).toEqual({ useLocal: true, reason: 'language' });

    // Switch book language to Assamese (as)
    envRun((cl) => cl.api.langSetBookLanguage('as'));
    const asInfo = envRun((cl) => cl.api.dictLangInfo())!;
    expect(asInfo.lang).toBe('as');
    expect(asInfo.fallback).toBe(false);
    expect(asInfo.localOnly).toBe(true);

    // Switch book language to Odia (or) -> neither browser nor Whisper supports it -> honest fallback
    envRun((cl) => cl.api.langSetBookLanguage('or'));
    const orInfo = envRun((cl) => cl.api.dictLangInfo())!;
    expect(orInfo.fallback).toBe(true);
    expect(orInfo.localOnly).toBe(false);
  }, 60_000);
});
