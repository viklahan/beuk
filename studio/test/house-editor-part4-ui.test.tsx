import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { DEFAULT_CHECKS } from '../src/houseEditor/events';
import { ModelPanel } from '../src/houseEditor/ModelPanel';
import { configureModelClientHooks, resetModelClientHooks } from '../src/houseEditor/model/client';
import { setModelManifestOverride, setModelMarker, type HouseEditorManifest } from '../src/houseEditor/model/manifest';
import type { Input, Report } from '../src/houseEditor/rules';
import { SCENE_CACHE_DB } from '../src/houseEditor/sceneCache';

/* Part 4 panel tests: a reading belongs to the text it was started on. When the text changes, or a newer reading
   starts, the older one is stopped and what it still brings is dropped; an older revision's files do not stay behind. */

const manifest: HouseEditorManifest = {
  schemaVersion: 1,
  revision: 'r2',
  license: '',
  credit: 'c',
  basePath: '/studio/house-editor-model/r2/',
  cacheKey: 'beuk-house-editor-model-r2',
  modelFile: 'm',
  cardFile: 'c',
  onnxruntimeWebVersion: '',
  checks: { ...DEFAULT_CHECKS, position: true },
  files: [{ path: 'm', size: 1, sha256: '' }],
  ortFiles: [],
};
const input = (content: string): Input => ({
  sections: [{ id: 's1', label: 'One', content }],
  lang: 'en',
  people: [{ id: 'c1', name: 'Nora', names: ['Nora'] }],
  names: [],
  secrets: [],
  stop: new Set(),
});
const OLD = 'Nora saw that the door was open.';
const NEW = 'A new first line was written here. ' + OLD;
const t = ((k: string) => k) as never;
const NONE = { events: [], passages: [], speakers: [] };
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`);
const later = (ms = 100) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

/** A reader whose every scene waits for its own release, whatever the abort signal says. */
function gatedReader() {
  const waiting: { text: string; release: () => void }[] = [];
  configureModelClientHooks({
    createReader: () => ({
      revision: 'r2',
      checks: manifest.checks,
      readScene: (i) => new Promise((resolve) => waiting.push({ text: i.text, release: () => resolve(NONE) })),
    }),
  });
  return waiting;
}

beforeEach(async () => {
  localStorage.clear();
  setModelManifestOverride(manifest);
  setModelMarker('r2');
  await new Promise<void>((resolve) => {
    const r = indexedDB.deleteDatabase(SCENE_CACHE_DB);
    r.onsuccess = r.onerror = r.onblocked = () => resolve();
  });
});
afterEach(() => {
  cleanup();
  setModelManifestOverride(null);
  resetModelClientHooks();
  vi.unstubAllGlobals();
});

const reports = (fn: ReturnType<typeof vi.fn>): Report[] => fn.mock.calls.map((c) => c[0] as Report | null).filter((r): r is Report => r !== null);

describe('a reading belongs to the text it was started on', () => {
  it('text changed while reading: the old report is dropped and the new text can be read', async () => {
    const waiting = gatedReader();
    const onReport = vi.fn();
    const panel = (i: Input) => <ModelPanel t={t} bookId="b1" input={i} readOnly={false} onReport={onReport} />;
    const v = render(panel(input(OLD)));
    fireEvent.click(await waitFor(() => button('btnHouseModelRead')!));
    await waitFor(() => expect(waiting).toHaveLength(1));

    v.rerender(panel(input(NEW)));
    await waitFor(() => expect(button('btnHouseModelStop')).toBeNull());
    await act(async () => waiting[0]!.release());
    await later();
    expect(reports(onReport)).toEqual([]);
    expect(button('btnHouseModelRead')!.textContent).toBe('ared.mRead');

    fireEvent.click(button('btnHouseModelRead')!);
    await waitFor(() => expect(waiting).toHaveLength(2));
    await act(async () => waiting[1]!.release());
    await waitFor(() => expect(reports(onReport)).toHaveLength(1));
    const flag = reports(onReport)[0]!.flags.find((f) => f.kind === 'filter')!;
    expect(NEW.slice(flag.s, flag.e)).toBe(OLD);
    expect(document.body.textContent).toContain('ared.mDone');
  });

  it('text changed after reading: "done" and the report go with the old text', async () => {
    const waiting = gatedReader();
    const onReport = vi.fn();
    const panel = (i: Input) => <ModelPanel t={t} bookId="b1" input={i} readOnly={false} onReport={onReport} />;
    const v = render(panel(input(OLD)));
    fireEvent.click(await waitFor(() => button('btnHouseModelRead')!));
    await waitFor(() => expect(waiting).toHaveLength(1));
    await act(async () => waiting[0]!.release());
    await waitFor(() => expect(document.body.textContent).toContain('ared.mDone'));
    v.rerender(panel(input(NEW)));
    await waitFor(() => expect(document.body.textContent).not.toContain('ared.mDone'));
    expect(onReport).toHaveBeenLastCalledWith(null);
  });

  it('a stopped reading that ends after Resume does not pause the one that is running', async () => {
    const waiting = gatedReader();
    const onReport = vi.fn();
    render(<ModelPanel t={t} bookId="b1" input={input(OLD)} readOnly={false} onReport={onReport} />);
    fireEvent.click(await waitFor(() => button('btnHouseModelRead')!));
    await waitFor(() => expect(waiting).toHaveLength(1));
    fireEvent.click(button('btnHouseModelStop')!);
    fireEvent.click(await waitFor(() => button('btnHouseModelRead')!));
    await waitFor(() => expect(waiting).toHaveLength(2));
    await act(async () => waiting[0]!.release());
    await later();
    expect(button('btnHouseModelStop')).not.toBeNull();
    expect(reports(onReport)).toEqual([]);
    await act(async () => waiting[1]!.release());
    await waitFor(() => expect(document.body.textContent).toContain('ared.mDone'));
    expect(reports(onReport)).toHaveLength(1);
  });
});

describe('an older revision', () => {
  const stub = (names: string[]) => {
    const have = new Set(names);
    const keys = vi.fn(async () => [...have]);
    vi.stubGlobal('caches', { keys, delete: async (k: string) => have.delete(k), open: async (k: string) => { have.add(k); return { match: async () => ({}) }; } });
    return { have, keys };
  };

  it('is cleared when the room opens with a newer one, and nothing else is', async () => {
    setModelMarker('r1');
    const { have } = stub(['beuk-dictation-v1', 'beuk-next-precache-1', 'beuk-house-editor-model-r1', 'beuk-house-editor-model-r2']);
    render(<ModelPanel t={t} bookId="b1" input={input(OLD)} readOnly={false} onReport={() => undefined} />);
    await waitFor(() => expect([...have].sort()).toEqual(['beuk-dictation-v1', 'beuk-house-editor-model-r2', 'beuk-next-precache-1']));
  });

  it('with the empty manifest the panel shows nothing, looks at no cache and reports nothing, whatever the text does', async () => {
    setModelManifestOverride(null);
    const { keys } = stub(['beuk-house-editor-model-r1']);
    const onReport = vi.fn();
    const v = render(<ModelPanel t={t} bookId="b1" input={input(OLD)} readOnly={false} onReport={onReport} />);
    v.rerender(<ModelPanel t={t} bookId="b1" input={input(NEW)} readOnly={false} onReport={onReport} />);
    await later(50);
    expect(v.container.innerHTML).toBe('');
    expect(keys).not.toHaveBeenCalled();
    expect(onReport).not.toHaveBeenCalled();
  });
});
