import 'fake-indexeddb/auto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { backupClicked } from './backup-wait';
import { fixtures } from './fixtures';

/* BEUK:scenecards — Outline UI tests (Cards, List, filters, search, shared tag
   registry, orphaned cards, and no-edit gate). */

type Rec = Record<string, unknown>;

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

beforeEach(() => {
  localStorage.clear();
  resetSidePrefsCache();
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

function makeBook(sections: Rec[], outline?: Rec): Rec {
  const base = structuredClone(fixtures('real')[0]!.book) as Rec;
  const tpl = structuredClone((base.sections as Rec[]).find((s) => s.kind === 'body' && s.type === 'chapter')!);
  delete tpl.synopsis;
  delete tpl.status;
  delete tpl.tags;
  delete tpl.pov;
  delete tpl.threads;
  delete tpl.custom;
  delete tpl.sceneCards;
  base.outline = outline ?? { tags: [], filters: [], threads: [], fields: [] };
  base.sections = sections.map((s) => ({
    ...structuredClone(tpl),
    scenes: [],
    ...s,
  }));
  base.activeSection = 0;
  return base;
}

const backupFile = (book: unknown) =>
  new File([JSON.stringify({ format: 'beuk-backup', version: 1, exportedAt: '2026-12-09T00:00:00.000Z', book })], 'sc.beuk-backup.json', {
    type: 'application/json',
  });

async function openStudio(book: Rec) {
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect(document.getElementById('btnOpenBackup')).not.toBeNull(), { timeout: 10_000 });
  await act(async () => {
    fireEvent.change(document.querySelector('#btnOpenBackup + input')!, { target: { files: [backupFile(book)] } });
  });
  await waitFor(() => expect(document.querySelector('#manuscript .ms-editor')).not.toBeNull(), { timeout: 20_000 });
}

async function openBoard() {
  await act(async () => {
    fireEvent.click(document.getElementById('tabBtnOutline')!);
  });
  await waitFor(() => expect(document.getElementById('olTitle')).not.toBeNull(), { timeout: 10_000 });
}

async function exported(): Promise<Rec> {
  let blob: Blob | null = null;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
    blob = b as Blob;
    return 'blob:test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await backupClicked(() => fireEvent.click(document.getElementById('btnLocalBackup')!));
  const out = JSON.parse(await (blob as unknown as Blob).text()) as { book: Rec };
  vi.restoreAllMocks();
  const b = out.book;
  delete b.history;
  delete b.historyPool;
  return b;
}

describe('Outline scene cards UI', () => {
  it('expanding and collapsing scenes in Cards and List leaves the book untouched (no-edit gate)', async () => {
    const book = makeBook([
      {
        id: 'ch1',
        kind: 'body',
        type: 'chapter',
        title: 'Harbour',
        included: true,
        content: 'First scene words here.\n\n***\n\nSecond scene words here.',
      },
      {
        id: 'ch2',
        kind: 'body',
        type: 'chapter',
        title: 'Single',
        included: true,
        content: 'Only one scene here.',
      },
    ]);
    await openStudio(book);
    const before = JSON.stringify(await exported());
    await openBoard();

    // Multi-scene chapter gets toggle; single-scene chapter without cards does not
    const toggle1 = document.querySelector<HTMLButtonElement>('[data-olsctoggle="ch1"]');
    expect(toggle1).not.toBeNull();
    expect(document.querySelector('[data-olsctoggle="ch2"]')).toBeNull();
    expect(toggle1!.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      fireEvent.click(toggle1!);
    });
    expect(toggle1!.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-olsc="ch1:0"]')).not.toBeNull();
    expect(document.querySelector('[data-olsc="ch1:1"]')).not.toBeNull();

    // Switch to List view — expanded state stays local and renders scene sub-rows
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olview="list"]')!);
    });
    expect(document.querySelector('.ol-scrow[data-olsc="ch1:0"]')).not.toBeNull();
    expect(document.querySelector('.ol-scrow[data-olsc="ch1:1"]')).not.toBeNull();

    expect(JSON.stringify(await exported())).toBe(before);
  }, 60_000);

  it('edits scene card title, pov, synopsis, status, tags and syncs book tag registry + filter + search', async () => {
    const book = makeBook([
      {
        id: 'ch1',
        kind: 'body',
        type: 'chapter',
        title: 'The Crossing',
        included: true,
        content: 'Opening pier scene.\n\n***\n\nMid-channel confrontation.',
      },
      {
        id: 'ch2',
        kind: 'body',
        type: 'chapter',
        title: 'Quiet Shore',
        included: true,
        content: 'Calm aftermath.',
      },
    ]);
    await openStudio(book);
    await openBoard();

    await act(async () => {
      fireEvent.click(document.querySelector('[data-olsctoggle="ch1"]')!);
    });
    const sc1 = () => document.querySelector<HTMLElement>('[data-olsc="ch1:1"]')!;
    expect(sc1()).not.toBeNull();

    // Edit working title, POV, synopsis, status, and add a tag
    const titleEl = sc1().querySelector<HTMLInputElement>('[data-olscf="title"]')!;
    const povEl = sc1().querySelector<HTMLInputElement>('[data-olscf="pov"]')!;
    const synEl = sc1().querySelector<HTMLTextAreaElement>('[data-olscf="synopsis"]')!;
    const statusEl = sc1().querySelector<HTMLSelectElement>('[data-olscf="status"]')!;
    const tagEl = sc1().querySelector<HTMLInputElement>('[data-olscf="tagin"]')!;

    await act(async () => {
      fireEvent.change(titleEl, { target: { value: 'Storm Break' } });
      fireEvent.blur(titleEl);
      fireEvent.change(povEl, { target: { value: 'Elena' } });
      fireEvent.blur(povEl);
      fireEvent.change(synEl, { target: { value: 'Signal lantern fails in fog.' } });
      fireEvent.blur(synEl);
      fireEvent.change(statusEl, { target: { value: 'revised' } });
      fireEvent.change(tagEl, { target: { value: 'cliffhanger' } });
      fireEvent.keyDown(tagEl, { key: 'Enter' });
    });

    // Book export reflects normalized sceneCard and registered book tag
    const out = await exported();
    const sec1 = (out.sections as Rec[]).find((s) => s.id === 'ch1')!;
    expect(sec1.sceneCards).toEqual([
      {
        at: 1,
        title: 'Storm Break',
        synopsis: 'Signal lantern fails in fog.',
        status: 'revised',
        pov: 'Elena',
        tags: ['cliffhanger'],
      },
    ]);
    expect(((out.outline as Rec).tags as { name: string }[]).map((tg) => tg.name)).toContain('cliffhanger');

    // Filter by status = revised matches ch1 via its scene card and hides ch2
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olst="revised"]')!);
    });
    expect(document.querySelector('[data-ol="ch1"]')).not.toBeNull();
    expect(document.querySelector('[data-ol="ch2"]')).toBeNull();

    // Clear filter, then search by scene-card working title
    await act(async () => {
      fireEvent.click(document.getElementById('olClear')!);
    });
    await act(async () => {
      fireEvent.change(document.getElementById('olSearch')!, { target: { value: 'lantern fails' } });
    });
    expect(document.querySelector('[data-ol="ch1"]')).not.toBeNull();
    expect(document.querySelector('[data-ol="ch2"]')).toBeNull();

    // Clear search and verify Tag Manager counts the scene-card tag use & deletes it cleanly
    await act(async () => {
      fireEvent.click(document.getElementById('olClear')!);
    });
    const tagRow = document.querySelector('#olTagMgr .ol-tagrow');
    expect(tagRow?.textContent).toContain('cliffhanger');
    expect(tagRow?.textContent).toContain('1');
    await act(async () => {
      fireEvent.click(document.querySelector('[data-oltagdel="cliffhanger"]')!);
    });
    const afterDel = await exported();
    const secAfterDel = (afterDel.sections as Rec[]).find((s) => s.id === 'ch1')!;
    expect((secAfterDel.sceneCards as Rec[])[0]!.tags).toBeUndefined();
  }, 60_000);

  it('surfaces orphaned scene cards under Cards without a scene and supports Move and Delete', async () => {
    const book = makeBook([
      {
        id: 'ch1',
        kind: 'body',
        type: 'chapter',
        title: 'Shortened',
        included: true,
        content: 'Scene one text.\n\n***\n\nScene two text.',
        sceneCards: [
          { at: 3, title: 'Cut Rooftop Chase', synopsis: 'Used to be scene 4.' },
          { at: 4, title: 'Cut Epilogue', synopsis: 'Used to be scene 5.' },
        ],
      },
    ]);
    await openStudio(book);
    await openBoard();

    await act(async () => {
      fireEvent.click(document.querySelector('[data-olsctoggle="ch1"]')!);
    });

    expect(document.querySelector('[data-olscorphans="ch1"]')).not.toBeNull();
    expect(document.querySelector('[data-olscorphan="ch1:3"]')).not.toBeNull();
    expect(document.querySelector('[data-olscorphan="ch1:4"]')).not.toBeNull();

    // Move orphan at 3 → scene 1 (index 1)
    const moveSel = document.querySelector<HTMLSelectElement>('[data-olscmove="ch1:3"]')!;
    await act(async () => {
      fireEvent.change(moveSel, { target: { value: '1' } });
    });
    expect(document.querySelector('[data-olscorphan="ch1:3"]')).toBeNull();
    expect(document.querySelector<HTMLInputElement>('[data-olsc="ch1:1"] [data-olscf="title"]')!.value).toBe('Cut Rooftop Chase');

    // Delete orphan at 4
    await act(async () => {
      fireEvent.click(document.querySelector('[data-olscdel="ch1:4"]')!);
    });
    expect(document.querySelector('[data-olscorphans="ch1"]')).toBeNull();

    const out = await exported();
    const sec1 = (out.sections as Rec[]).find((s) => s.id === 'ch1')!;
    expect(sec1.sceneCards).toEqual([
      { at: 1, title: 'Cut Rooftop Chase', synopsis: 'Used to be scene 4.' },
    ]);
  }, 60_000);

  it('opens SceneCardDialog from editor SceneBar on a scene break, saves, syncs tags, and clears', async () => {
    const book = makeBook([
      {
        id: 'ch1',
        kind: 'body',
        type: 'chapter',
        title: 'Dockside',
        included: true,
        content: 'Scene one opening.\n\n***\n\nScene two arrival.',
      },
    ]);
    await openStudio(book);

    // Move TipTap selection onto the sceneBreak node
    const ms = document.getElementById('manuscript') as HTMLElement & {
      beukEditor?: {
        state: { doc: { descendants: (fn: (n: { type: { name: string } }, pos: number) => void) => void } };
        commands: { setNodeSelection: (pos: number) => boolean };
      };
    };
    let breakPos = -1;
    ms.beukEditor!.state.doc.descendants((n, pos) => {
      if (n.type.name === 'sceneBreak' && breakPos < 0) breakPos = pos;
    });
    expect(breakPos).toBeGreaterThan(-1);

    await act(async () => {
      ms.beukEditor!.commands.setNodeSelection(breakPos);
    });
    await waitFor(() => expect(document.getElementById('sceneBar')!.classList.contains('open')).toBe(true), { timeout: 10_000 });

    const btn = document.getElementById('btnSceneCard')!;
    expect(btn.classList.contains('sc-has-card')).toBe(false);

    // Open modal and Cancel — no edits written
    const before = JSON.stringify(await exported());
    await act(async () => {
      fireEvent.click(btn);
    });
    await waitFor(() => expect(document.getElementById('modalSceneCard')).not.toBeNull());
    expect(document.getElementById('sceneCardH')!.textContent).toContain('Scene 2 card');
    await act(async () => {
      fireEvent.change(document.getElementById('scDlgTitle')!, { target: { value: 'Unsaved Draft' } });
      fireEvent.click(document.getElementById('btnCloseSceneCard')!);
    });
    expect(document.getElementById('modalSceneCard')).toBeNull();
    expect(JSON.stringify(await exported())).toBe(before);

    // Open modal, edit all fields, Save card
    await act(async () => {
      fireEvent.click(btn);
    });
    await waitFor(() => expect(document.getElementById('modalSceneCard')).not.toBeNull());
    await act(async () => {
      fireEvent.change(document.getElementById('scDlgTitle')!, { target: { value: 'Docks Ambush' } });
      fireEvent.change(document.getElementById('scDlgStatus')!, { target: { value: 'draft' } });
      fireEvent.change(document.getElementById('scDlgPov')!, { target: { value: 'Tomas' } });
      fireEvent.change(document.getElementById('scDlgSyn')!, { target: { value: 'Footsteps behind the crates.' } });
      fireEvent.change(document.getElementById('scDlgTagIn')!, { target: { value: 'ambush' } });
      fireEvent.keyDown(document.getElementById('scDlgTagIn')!, { key: 'Enter' });
    });
    await act(async () => {
      fireEvent.click(document.getElementById('btnSaveSceneCard')!);
    });
    expect(document.getElementById('modalSceneCard')).toBeNull();
    await waitFor(() => expect(document.getElementById('btnSceneCard')!.classList.contains('sc-has-card')).toBe(true));

    const saved = await exported();
    const secSaved = (saved.sections as Rec[]).find((s) => s.id === 'ch1')!;
    expect(secSaved.sceneCards).toEqual([
      {
        at: 1,
        title: 'Docks Ambush',
        synopsis: 'Footsteps behind the crates.',
        status: 'draft',
        pov: 'Tomas',
        tags: ['ambush'],
      },
    ]);
    expect(((saved.outline as Rec).tags as { name: string }[]).map((tg) => tg.name)).toContain('ambush');

    // Reopen and Clear card
    await act(async () => {
      fireEvent.click(document.getElementById('btnSceneCard')!);
    });
    await waitFor(() => expect(document.getElementById('modalSceneCard')).not.toBeNull());
    await act(async () => {
      fireEvent.click(document.getElementById('btnSceneCardClear')!);
    });
    expect(document.getElementById('modalSceneCard')).toBeNull();
    await waitFor(() => expect(document.getElementById('btnSceneCard')!.classList.contains('sc-has-card')).toBe(false));

    const cleared = await exported();
    const secCleared = (cleared.sections as Rec[]).find((s) => s.id === 'ch1')!;
    expect(secCleared.sceneCards).toBeUndefined();
  }, 60_000);
});
