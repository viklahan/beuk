import 'fake-indexeddb/auto';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { readBook } from '../../src/book/index';
import { forgetBook } from '../src/book/store';
import { wipeAgoraLocalDatabases } from '../src/agora/conversion';
import { readBookWithEngine } from '../src/houseEditor/engine';
import {
  DEFAULT_CHECKS,
  type CheckSwitches,
  type FilterVerdict,
  type Passage,
  type SceneEvent,
  type SceneReadInput,
  type SceneReader,
  type SceneReading,
  type SpeakerMention,
} from '../src/houseEditor/events';
import { matchPersonName } from '../src/houseEditor/ledger';
import { pick, read, whoIs, type Input, type Person } from '../src/houseEditor/rules';
import {
  SCENE_CACHE_DB,
  cacheBookIdFor,
  createIdbSceneCache,
  defaultSceneCache,
  dropBookCache,
  peopleInScene,
  sceneFingerprint,
} from '../src/houseEditor/sceneCache';

/* Part 2 tests (sections 2.1 to 2.4):
   - Scene fingerprinting (SHA-256 of scene text, only Covenant characters in the scene, reader version)
   - IndexedDB cache (`beuk-house-editor`): hit/miss, move without re-read, edit invalidation & stale pruning,
     storage refusal resilience, removal on `forgetBook`, non-blocking async reading
   - Full-book ledger replay & all 7 checks with a hand-written fake SceneReader (no model yet):
     object, injury, position, secret, voice, pacing, opening, filter, second-opinion ranking, per-check switches
   - Eleven-book parity: with all switches off, Part 2 behaves identically to Part 1 across all 11 fixture books. */

const STOP = new Set(
  'the a an and of to in on at for with from by as is was were he she it they his her that this not had out over into about'.split(' '),
);

const PEOPLE: Person[] = [
  { id: 'c1', name: 'Nora Vale', names: ['Nora Vale', 'Nora'] },
  { id: 'c2', name: 'Bram Holt', names: ['Bram Holt', 'Bram'] },
  { id: 'c3', name: 'Sera Lin', names: ['Sera Lin', 'Sera'] },
  { id: 'c4', name: 'Will Mercer', names: ['Will Mercer', 'Will'] },
  { id: 'c5', name: 'Grace Thorn', names: ['Grace Thorn', 'Grace'] },
];

const emptyReading = (): SceneReading => ({ events: [], passages: [], speakers: [] });

function makeInput(chapters: (string | { id?: string; label?: string; content: string; sceneCards?: { at: number; tags?: string[] }[] })[], more: Partial<Input> = {}): Input {
  const sections = chapters.map((ch, i) =>
    typeof ch === 'string'
      ? { id: `s${i + 1}`, label: `Chapter ${i + 1}`, content: ch }
      : { id: ch.id ?? `s${i + 1}`, label: ch.label ?? `Chapter ${i + 1}`, content: ch.content, ...(ch.sceneCards ? { sceneCards: ch.sceneCards } : {}) },
  );
  return {
    sections,
    lang: 'en',
    people: PEOPLE,
    names: PEOPLE.flatMap((p) => p.names),
    secrets: [],
    stop: STOP,
    ...more,
  };
}

function spanOf(scene: string, sub: string): { s: number; e: number } {
  const s = scene.indexOf(sub);
  if (s < 0) throw new Error(`spanOf: "${sub}" not found in "${scene}"`);
  return { s, e: s + sub.length };
}

function makeFakeReader(
  map: Record<string, SceneReading> | ((inp: SceneReadInput) => SceneReading),
  opts: { revision?: string; checks?: Partial<CheckSwitches> } = {},
): { reader: SceneReader; calls: SceneReadInput[] } {
  const calls: SceneReadInput[] = [];
  const reader: SceneReader = {
    revision: opts.revision ?? 'fake-rev-1',
    ...(opts.checks ? { checks: opts.checks } : {}),
    async readScene(inp) {
      calls.push(inp);
      if (typeof map === 'function') return map(inp);
      return map[inp.text] ?? emptyReading();
    },
  };
  return { reader, calls };
}

async function clearSceneCacheDb(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase(SCENE_CACHE_DB);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

async function countBookRowsInIdb(bookId: string): Promise<number> {
  return new Promise((resolve) => {
    const req = indexedDB.open(SCENE_CACHE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('scenes')) {
        const st = db.createObjectStore('scenes', { keyPath: ['bookId', 'fp'] });
        st.createIndex('byBook', 'bookId', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['scenes'], 'readonly');
      const idx = tx.objectStore('scenes').index('byBook');
      const countReq = idx.count(IDBKeyRange.only(bookId));
      countReq.onsuccess = () => {
        db.close();
        resolve(countReq.result);
      };
      countReq.onerror = () => {
        db.close();
        resolve(0);
      };
    };
    req.onerror = () => resolve(0);
  });
}

beforeEach(async () => {
  await clearSceneCacheDb();
});

describe('2.1 scene fingerprinting, IndexedDB cache, pruning, book removal, and non-blocking reading', () => {
  it('fingerprint changes on edit, stays identical on move, and ignores unrelated Covenant characters', async () => {
    const sceneA = 'Nora lit the lantern by the hatch.';
    const sceneAEdited = 'Nora lit the brass lantern by the hatch.';
    const extraPerson: Person = { id: 'c99', name: 'Dorian Flint', names: ['Dorian Flint', 'Dorian'] };

    const f1 = await sceneFingerprint(sceneA, PEOPLE, 'rev-1');
    const fEdited = await sceneFingerprint(sceneAEdited, PEOPLE, 'rev-1');
    const fWithUnrelated = await sceneFingerprint(sceneA, [...PEOPLE, extraPerson], 'rev-1');
    const fNewRev = await sceneFingerprint(sceneA, PEOPLE, 'rev-2');

    expect(f1.fp).toMatch(/^[0-9a-f]{64}$/);
    expect(fEdited.fp).not.toBe(f1.fp);
    expect(fWithUnrelated.fp).toBe(f1.fp);
    expect(f1.foundPeople.map((p) => p.id)).toEqual(['c1']);
    expect(fNewRev.fp).not.toBe(f1.fp);

    // Whole-word case sensitivity: lowercase "will" and "grace" do not match Will / Grace
    const lowerScene = 'She had the will and the grace to wait.';
    expect(peopleInScene(lowerScene, PEOPLE)).toEqual([]);
    const capScene = 'Will waited beside Grace on the pier.';
    expect(peopleInScene(capScene, PEOPLE).map((p) => p.id)).toEqual(['c4', 'c5']);
  });

  it('caches in IndexedDB beuk-house-editor: moved scene hits cache, edited scene re-reads and prunes stale entry', async () => {
    const s1 = 'Nora swept the boathouse.';
    const s2 = 'Bram oiled the winch.';
    const s3 = 'Sera counted the rope coils.';
    const { reader, calls } = makeFakeReader(() => emptyReading(), { checks: { position: true } });

    // First pass: 3 misses, saved in IndexedDB
    const r1 = await readBookWithEngine({ bookId: 'book-cache-1', input: makeInput([s1, s2, s3]), reader });
    expect(r1.stats).toEqual({ scenes: 3, cacheHits: 0, cacheMisses: 3, failed: 0, aborted: false, skipped: false });
    expect(calls).toHaveLength(3);
    expect(await countBookRowsInIdb('book-cache-1')).toBe(3);

    // Move s3 ahead of s1: 3 cache hits, 0 reader calls!
    const rMoved = await readBookWithEngine({ bookId: 'book-cache-1', input: makeInput([s3, s1, s2]), reader });
    expect(rMoved.stats).toEqual({ scenes: 3, cacheHits: 3, cacheMisses: 0, failed: 0, aborted: false, skipped: false });
    expect(calls).toHaveLength(3);

    // Edit middle scene s2 -> only edited scene is re-read, stale fingerprint is pruned (still 3 rows in DB)
    const s2Edited = 'Bram oiled the heavy iron winch.';
    const rEdited = await readBookWithEngine({ bookId: 'book-cache-1', input: makeInput([s3, s1, s2Edited]), reader });
    expect(rEdited.stats).toEqual({ scenes: 3, cacheHits: 2, cacheMisses: 1, failed: 0, aborted: false, skipped: false });
    expect(calls).toHaveLength(4);
    expect(calls[3]!.text).toBe(s2Edited);
    expect(await countBookRowsInIdb('book-cache-1')).toBe(3);
  });

  it('forgetBook and dropBookCache remove only that book from beuk-house-editor', async () => {
    const { reader } = makeFakeReader(() => emptyReading(), { checks: { position: true } });
    await readBookWithEngine({ bookId: 'book-keep', input: makeInput(['Nora waited.']), reader });
    await readBookWithEngine({ bookId: 'book-drop', input: makeInput(['Bram waited.', 'Sera waited.']), reader });

    expect(await countBookRowsInIdb('book-keep')).toBe(1);
    expect(await countBookRowsInIdb('book-drop')).toBe(2);

    await forgetBook('book-drop');
    expect(await countBookRowsInIdb('book-drop')).toBe(0);
    expect(await countBookRowsInIdb('book-keep')).toBe(1);

    await dropBookCache('book-keep');
    expect(await countBookRowsInIdb('book-keep')).toBe(0);
  });

  it('handles storage refusal cleanly without throwing or breaking reading', async () => {
    const refusingIdb = {
      open() {
        throw new DOMException('Storage disabled', 'SecurityError');
      },
    } as unknown as IDBFactory;
    const refusingCache = createIdbSceneCache(refusingIdb);
    const s1 = 'Bram sat on the bench. Bram sat on the crate.';
    const { reader } = makeFakeReader(
      {
        [s1]: {
          events: [
            { ...spanOf(s1, 'Bram sat on the bench.'), change: 'sits', when: 'now', who: { text: 'Bram', ...spanOf(s1, 'Bram'), person: 'c2' }, what: null, to: null, p: 0.95 },
            { ...spanOf(s1, 'Bram sat on the crate.'), change: 'sits', when: 'now', who: { text: 'Bram', s: s1.lastIndexOf('Bram'), e: s1.lastIndexOf('Bram') + 4, person: 'c2' }, what: null, to: null, p: 0.95 },
          ],
          passages: [{ s: 0, e: s1.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
      },
      { checks: { position: true } },
    );

    const res = await readBookWithEngine({ bookId: 'book-refuse', input: makeInput([s1]), reader, cache: refusingCache });
    expect(res.report.flags.some((f) => f.kind === 'position')).toBe(true);
    expect(res.stats.cacheHits).toBe(0);
    expect(res.stats.cacheMisses).toBe(1);
  });

  it('yields between scenes so reading events never blocks the page', async () => {
    const chapters = ['Nora opened chapter one.', 'Bram opened chapter two.', 'Sera opened chapter three.', 'Will opened chapter four.'];
    const timeline: string[] = [];
    const { reader } = makeFakeReader((inp) => {
      timeline.push(`read:${inp.secId}`);
      return emptyReading();
    }, { checks: { position: true } });

    const timerDone = new Promise<void>((resolve) => {
      setTimeout(() => {
        timeline.push('ui-event');
        resolve();
      }, 0);
    });

    await Promise.all([
      readBookWithEngine({ bookId: 'book-yield', input: makeInput(chapters), reader }),
      timerDone,
    ]);

    const uiIdx = timeline.indexOf('ui-event');
    expect(uiIdx).toBeGreaterThanOrEqual(0);
    // UI event must run BEFORE the last scene finishes (proving control yielded back to the event loop)
    expect(uiIdx).toBeLessThan(timeline.length - 1);
  });
});

describe('2.3 & 2.4 full-book ledger replay and object check', () => {
  it('edit in chapter 1 corrects a flag in chapter 9; lent thing returning clears the flag; scene move replays in new order', async () => {
    const ch1Give = 'Bram handed the brass compass to Nora.';
    const ch1Keep = 'Bram checked the brass compass and tucked it in his pocket.';
    const filler = (n: number) => `Sera logged weather tally ${n}.`;
    const ch5Return = 'Nora gave the brass compass back to Bram.';
    const ch9Has = 'Bram held the brass compass up to the lantern.';

    const makeReadings = (): Record<string, SceneReading> => ({
      [ch1Give]: {
        events: [{
          ...spanOf(ch1Give, ch1Give),
          change: 'gives',
          when: 'now',
          who: { text: 'Bram', ...spanOf(ch1Give, 'Bram'), person: 'c2' },
          what: { text: 'the brass compass', ...spanOf(ch1Give, 'the brass compass'), person: null },
          to: { text: 'Nora', ...spanOf(ch1Give, 'Nora'), person: 'c1' },
          p: 0.96,
        }],
        passages: [{ s: 0, e: ch1Give.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch1Keep]: {
        events: [{
          ...spanOf(ch1Keep, ch1Keep),
          change: 'has',
          when: 'now',
          who: { text: 'Bram', ...spanOf(ch1Keep, 'Bram'), person: 'c2' },
          what: { text: 'the brass compass', ...spanOf(ch1Keep, 'the brass compass'), person: null },
          to: null,
          p: 0.95,
        }],
        passages: [{ s: 0, e: ch1Keep.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch5Return]: {
        events: [{
          ...spanOf(ch5Return, ch5Return),
          change: 'gives',
          when: 'now',
          who: { text: 'Nora', ...spanOf(ch5Return, 'Nora'), person: 'c1' },
          what: { text: 'the brass compass', ...spanOf(ch5Return, 'the brass compass'), person: null },
          to: { text: 'Bram', ...spanOf(ch5Return, 'Bram'), person: 'c2' },
          p: 0.95,
        }],
        passages: [{ s: 0, e: ch5Return.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch9Has]: {
        events: [{
          ...spanOf(ch9Has, ch9Has),
          change: 'has',
          when: 'now',
          who: { text: 'Bram', ...spanOf(ch9Has, 'Bram'), person: 'c2' },
          what: { text: 'the brass compass', ...spanOf(ch9Has, 'the brass compass'), person: null },
          to: null,
          p: 0.94,
        }],
        passages: [{ s: 0, e: ch9Has.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
    });

    const { reader } = makeFakeReader(makeReadings(), { checks: { object: true } });

    // 9-chapter book: ch1 gives compass away, ch9 Bram has it -> raises object in Chapter 9
    const nineChapters = [ch1Give, filler(2), filler(3), filler(4), filler(5), filler(6), filler(7), filler(8), ch9Has];
    const r1 = await readBookWithEngine({ bookId: 'book-obj', input: makeInput(nineChapters), reader });
    const objFlags = r1.report.flags.filter((f) => f.kind === 'object');
    expect(objFlags).toHaveLength(1);
    expect(objFlags[0]!.sec).toBe('s9');
    expect(objFlags[0]!.first?.sec).toBe('s1');

    // Edit chapter 1 so Bram never gave it away -> full replay clears the flag in chapter 9!
    const editedCh1 = [ch1Keep, ...nineChapters.slice(1)];
    const r2 = await readBookWithEngine({ bookId: 'book-obj', input: makeInput(editedCh1), reader });
    expect(r2.report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);

    // Restore ch1Give, add ch5Return (lent thing comes back in Ch 5) -> silent in Ch 9!
    const withReturn = [ch1Give, filler(2), filler(3), filler(4), ch5Return, filler(6), filler(7), filler(8), ch9Has];
    const r3 = await readBookWithEngine({ bookId: 'book-obj', input: makeInput(withReturn), reader });
    expect(r3.report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);

    // Move ch5Return AFTER ch9Has (same 9 scenes reordered -> 0 cache misses, raises object in s8!)
    const movedLate = [ch1Give, filler(2), filler(3), filler(4), filler(6), filler(7), filler(8), ch9Has, ch5Return];
    const r4 = await readBookWithEngine({ bookId: 'book-obj', input: makeInput(movedLate), reader });
    expect(r4.report.flags.filter((f) => f.kind === 'object')).toHaveLength(1);
    expect(r4.report.flags.find((f) => f.kind === 'object')!.sec).toBe('s8');
    expect(r4.stats.cacheMisses).toBe(0);
  });

  it('object raises on burned/lost/thrown away, stays silent on puts down, two things sharing a name, lie, flashback, and unclear person', async () => {
    const burned = 'Bram burned the ledger in the hearth.';
    const hasLedger = 'Bram held the ledger open.';
    const setDown = 'Bram set the mug on the shelf.';
    const hasMug = 'Bram held the mug warm in his hands.';
    const brassKey = 'Bram gave the brass key to Nora.';
    const ironKey = 'Sera held the iron key.';
    const bareKey = 'Bram held the key.';
    const lieGive = '“I gave the spyglass to Nora,” Bram lied.';
    const hasSpyglass = 'Bram raised the spyglass.';
    const unclearGive = 'Someone gave the lantern to Nora.';
    const hasLantern = 'Bram held the lantern.';
    const flashbackGive = 'Years before, Bram had given the whistle to Nora.';
    const hasWhistle = 'Bram blew the whistle.';

    const readings: Record<string, SceneReading> = {
      [burned]: {
        events: [{ ...spanOf(burned, burned), change: 'puts down', when: 'now', who: { text: 'Bram', ...spanOf(burned, 'Bram'), person: 'c2' }, what: { text: 'the ledger', ...spanOf(burned, 'the ledger'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: burned.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [hasLedger]: {
        events: [{ ...spanOf(hasLedger, hasLedger), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(hasLedger, 'Bram'), person: 'c2' }, what: { text: 'the ledger', ...spanOf(hasLedger, 'the ledger'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: hasLedger.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [setDown]: {
        events: [{ ...spanOf(setDown, setDown), change: 'puts down', when: 'now', who: { text: 'Bram', ...spanOf(setDown, 'Bram'), person: 'c2' }, what: { text: 'the mug', ...spanOf(setDown, 'the mug'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: setDown.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [hasMug]: {
        events: [{ ...spanOf(hasMug, hasMug), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(hasMug, 'Bram'), person: 'c2' }, what: { text: 'the mug', ...spanOf(hasMug, 'the mug'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: hasMug.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [brassKey]: {
        events: [{ ...spanOf(brassKey, brassKey), change: 'gives', when: 'now', who: { text: 'Bram', ...spanOf(brassKey, 'Bram'), person: 'c2' }, what: { text: 'the brass key', ...spanOf(brassKey, 'the brass key'), person: null }, to: { text: 'Nora', ...spanOf(brassKey, 'Nora'), person: 'c1' }, p: 0.95 }],
        passages: [{ s: 0, e: brassKey.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ironKey]: {
        events: [{ ...spanOf(ironKey, ironKey), change: 'has', when: 'now', who: { text: 'Sera', ...spanOf(ironKey, 'Sera'), person: 'c3' }, what: { text: 'the iron key', ...spanOf(ironKey, 'the iron key'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: ironKey.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [bareKey]: {
        events: [{ ...spanOf(bareKey, bareKey), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(bareKey, 'Bram'), person: 'c2' }, what: { text: 'the key', ...spanOf(bareKey, 'the key'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: bareKey.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [lieGive]: {
        events: [{ ...spanOf(lieGive, lieGive), change: 'gives', when: 'only said', who: { text: 'Bram', ...spanOf(lieGive, 'Bram'), person: 'c2' }, what: { text: 'the spyglass', ...spanOf(lieGive, 'the spyglass'), person: null }, to: { text: 'Nora', ...spanOf(lieGive, 'Nora'), person: 'c1' }, p: 0.95 }],
        passages: [{ s: 0, e: lieGive.length, weather: false, p: 0.9, kind: 'dialogue' }],
        speakers: [],
      },
      [hasSpyglass]: {
        events: [{ ...spanOf(hasSpyglass, hasSpyglass), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(hasSpyglass, 'Bram'), person: 'c2' }, what: { text: 'the spyglass', ...spanOf(hasSpyglass, 'the spyglass'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: hasSpyglass.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [unclearGive]: {
        events: [{ ...spanOf(unclearGive, unclearGive), change: 'gives', when: 'now', who: { text: 'Someone', ...spanOf(unclearGive, 'Someone'), person: null }, what: { text: 'the lantern', ...spanOf(unclearGive, 'the lantern'), person: null }, to: { text: 'Nora', ...spanOf(unclearGive, 'Nora'), person: 'c1' }, p: 0.9 }],
        passages: [{ s: 0, e: unclearGive.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [hasLantern]: {
        events: [{ ...spanOf(hasLantern, hasLantern), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(hasLantern, 'Bram'), person: 'c2' }, what: { text: 'the lantern', ...spanOf(hasLantern, 'the lantern'), person: null }, to: null, p: 0.9 }],
        passages: [{ s: 0, e: hasLantern.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [flashbackGive]: {
        events: [{ ...spanOf(flashbackGive, flashbackGive), change: 'gives', when: 'now', who: { text: 'Bram', ...spanOf(flashbackGive, 'Bram'), person: 'c2' }, what: { text: 'the whistle', ...spanOf(flashbackGive, 'the whistle'), person: null }, to: { text: 'Nora', ...spanOf(flashbackGive, 'Nora'), person: 'c1' }, p: 0.9 }],
        passages: [{ s: 0, e: flashbackGive.length, weather: false, p: 0.95, kind: 'backstory' }],
        speakers: [],
      },
      [hasWhistle]: {
        events: [{ ...spanOf(hasWhistle, hasWhistle), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(hasWhistle, 'Bram'), person: 'c2' }, what: { text: 'the whistle', ...spanOf(hasWhistle, 'the whistle'), person: null }, to: null, p: 0.9 }],
        passages: [{ s: 0, e: hasWhistle.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
    };

    const { reader } = makeFakeReader(readings, { checks: { object: true } });

    // Burned ledger -> raised
    expect((await readBookWithEngine({ bookId: 'o-burn', input: makeInput([burned, hasLedger]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(1);
    // Plain puts down -> silent
    expect((await readBookWithEngine({ bookId: 'o-down', input: makeInput([setDown, hasMug]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
    // Two things sharing head noun ("brass key" & "iron key", then bare "the key") -> silent
    expect((await readBookWithEngine({ bookId: 'o-two', input: makeInput([brassKey, ironKey, bareKey]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
    // Lie ("only said") -> silent
    expect((await readBookWithEngine({ bookId: 'o-lie', input: makeInput([lieGive, hasSpyglass]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
    // Unclear person (person: null) -> silent
    expect((await readBookWithEngine({ bookId: 'o-null', input: makeInput([unclearGive, hasLantern]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
    // Mostly backstory flashback scene -> silent
    expect((await readBookWithEngine({ bookId: 'o-back', input: makeInput([flashbackGive, hasWhistle]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
  });
});

describe('2.4 injury, position, secret, voice, pacing, opening, filter, and second opinion', () => {
  it('injury raises on hurt arm used (including coref pronoun), stays silent when healed, weeks pass, body part unnamed, or unclear she', async () => {
    const hurtArm = 'Nora sprained her arm on the ladder.';
    const hurtUnnamed = 'Nora was hurt in the fall.';
    const healedArm = 'The doctor said Nora’s arm had healed cleanly.';
    const weeksLater = 'Three weeks later, the harbour ice thawed.';
    const usePronoun = 'She hauled the iron chest with both hands.';
    const useUnclear = 'She hauled the oak crate with both hands.';

    const readings: Record<string, SceneReading> = {
      [hurtArm]: {
        events: [{ ...spanOf(hurtArm, hurtArm), change: 'hurt', when: 'now', who: { text: 'Nora', ...spanOf(hurtArm, 'Nora'), person: 'c1' }, what: { text: 'her arm', ...spanOf(hurtArm, 'her arm'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: hurtArm.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [hurtUnnamed]: {
        events: [{ ...spanOf(hurtUnnamed, hurtUnnamed), change: 'hurt', when: 'now', who: { text: 'Nora', ...spanOf(hurtUnnamed, 'Nora'), person: 'c1' }, what: null, to: null, p: 0.95 }],
        passages: [{ s: 0, e: hurtUnnamed.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [healedArm]: {
        events: [{ ...spanOf(healedArm, healedArm), change: 'healed', when: 'now', who: { text: 'Nora', ...spanOf(healedArm, 'Nora'), person: 'c1' }, what: { text: 'arm', ...spanOf(healedArm, 'arm'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: healedArm.length, weather: false, p: 0.9, kind: 'summary' }],
        speakers: [],
      },
      [weeksLater]: {
        events: [],
        passages: [{ s: 0, e: weeksLater.length, weather: false, p: 0.9, kind: 'summary' }],
        speakers: [],
      },
      [usePronoun]: {
        events: [{ ...spanOf(usePronoun, usePronoun), change: 'has', when: 'now', who: { text: 'She', ...spanOf(usePronoun, 'She'), person: 'c1' }, what: { text: 'the iron chest', ...spanOf(usePronoun, 'the iron chest'), person: null }, to: null, p: 0.9 }],
        passages: [{ s: 0, e: usePronoun.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [useUnclear]: {
        events: [{ ...spanOf(useUnclear, useUnclear), change: 'has', when: 'now', who: { text: 'She', ...spanOf(useUnclear, 'She'), person: null }, what: { text: 'the oak crate', ...spanOf(useUnclear, 'the oak crate'), person: null }, to: null, p: 0.9 }],
        passages: [{ s: 0, e: useUnclear.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
    };

    const { reader } = makeFakeReader(readings, { checks: { injury: true } });

    // Hurt arm + coref-resolved "She" using both hands -> raised!
    const rHit = await readBookWithEngine({ bookId: 'inj-1', input: makeInput([hurtArm, usePronoun]), reader });
    expect(rHit.report.flags.filter((f) => f.kind === 'injury')).toHaveLength(1);

    // Healed arm in between -> silent!
    const rHealed = await readBookWithEngine({ bookId: 'inj-2', input: makeInput([hurtArm, healedArm, usePronoun]), reader });
    expect(rHealed.report.flags.filter((f) => f.kind === 'injury')).toHaveLength(0);

    // Weeks passing in between -> silent!
    const rWeeks = await readBookWithEngine({ bookId: 'inj-3', input: makeInput([hurtArm, weeksLater, usePronoun]), reader });
    expect(rWeeks.report.flags.filter((f) => f.kind === 'injury')).toHaveLength(0);

    // Unnamed body part -> silent!
    const rUnnamed = await readBookWithEngine({ bookId: 'inj-4', input: makeInput([hurtUnnamed, usePronoun]), reader });
    expect(rUnnamed.report.flags.filter((f) => f.kind === 'injury')).toHaveLength(0);

    // Unclear "She" (person: null) -> silent!
    const rUnclear = await readBookWithEngine({ bookId: 'inj-5', input: makeInput([hurtArm, useUnclear]), reader });
    expect(rUnclear.report.flags.filter((f) => f.kind === 'injury')).toHaveLength(0);
  });

  it('position raises on sits twice, stands twice, or gives after leaving; stays silent across scene break or intervening move', async () => {
    const sitTwice = 'Bram sat by the fire. He listened quietly. Bram sat on the bench.';
    const sitStandSit = 'Bram sat by the fire. Bram stood by the window. Bram sat on the bench.';
    const leaveGive = 'Bram left the kitchen. Bram handed the key to Nora.';
    const acrossBreak = 'Bram sat by the fire.\n\n***\n\nBram sat on the bench.';

    const mkSit = (text: string, sub: string, person: string | null = 'c2'): SceneEvent => ({
      ...spanOf(text, sub),
      change: 'sits',
      when: 'now',
      who: { text: 'Bram', s: spanOf(text, sub).s, e: spanOf(text, sub).s + 4, person },
      what: null,
      to: null,
      p: 0.95,
    });

    const readings: Record<string, SceneReading> = {
      [sitTwice]: {
        events: [mkSit(sitTwice, 'Bram sat by the fire.'), mkSit(sitTwice, 'Bram sat on the bench.')],
        passages: [{ s: 0, e: sitTwice.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [sitStandSit]: {
        events: [
          mkSit(sitStandSit, 'Bram sat by the fire.'),
          { ...spanOf(sitStandSit, 'Bram stood by the window.'), change: 'stands', when: 'now', who: { text: 'Bram', s: spanOf(sitStandSit, 'Bram stood by the window.').s, e: spanOf(sitStandSit, 'Bram stood by the window.').s + 4, person: 'c2' }, what: null, to: null, p: 0.95 },
          mkSit(sitStandSit, 'Bram sat on the bench.'),
        ],
        passages: [{ s: 0, e: sitStandSit.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [leaveGive]: {
        events: [
          { ...spanOf(leaveGive, 'Bram left the kitchen.'), change: 'leaves', when: 'now', who: { text: 'Bram', s: 0, e: 4, person: 'c2' }, what: null, to: null, p: 0.95 },
          { ...spanOf(leaveGive, 'Bram handed the key to Nora.'), change: 'gives', when: 'now', who: { text: 'Bram', s: spanOf(leaveGive, 'Bram handed the key to Nora.').s, e: spanOf(leaveGive, 'Bram handed the key to Nora.').s + 4, person: 'c2' }, what: { text: 'the key', ...spanOf(leaveGive, 'the key'), person: null }, to: { text: 'Nora', ...spanOf(leaveGive, 'Nora'), person: 'c1' }, p: 0.95 },
        ],
        passages: [{ s: 0, e: leaveGive.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      'Bram sat by the fire.': {
        events: [mkSit('Bram sat by the fire.', 'Bram sat by the fire.')],
        passages: [{ s: 0, e: 21, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      'Bram sat on the bench.': {
        events: [mkSit('Bram sat on the bench.', 'Bram sat on the bench.')],
        passages: [{ s: 0, e: 22, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
    };

    const { reader } = makeFakeReader(readings, { checks: { position: true } });

    expect((await readBookWithEngine({ bookId: 'pos-1', input: makeInput([sitTwice]), reader })).report.flags.filter((f) => f.kind === 'position')).toHaveLength(1);
    expect((await readBookWithEngine({ bookId: 'pos-2', input: makeInput([sitStandSit]), reader })).report.flags.filter((f) => f.kind === 'position')).toHaveLength(0);
    expect((await readBookWithEngine({ bookId: 'pos-3', input: makeInput([leaveGive]), reader })).report.flags.filter((f) => f.kind === 'position')).toHaveLength(1);
    expect((await readBookWithEngine({ bookId: 'pos-4', input: makeInput([acrossBreak]), reader })).report.flags.filter((f) => f.kind === 'position')).toHaveLength(0);
  });

  it('secret and voice also inspect dialogue lines whose speaker the model named (and stay silent when unclear or switch off)', async () => {
    const ch1 = '“The vault cipher is crimson and I will not share it.”';
    const ch2 = 'Bram showed Nora the vault cipher.';
    const speakers: SpeakerMention[] = [{ s: 0, e: ch1.length, person: 'c1', p: 0.92 }];
    const { reader } = makeFakeReader({ [ch1]: { events: [], passages: [{ s: 0, e: ch1.length, weather: false, p: 0.9, kind: 'dialogue' }], speakers } });

    const input = makeInput([ch1, ch2], {
      secrets: [{ id: 'sec1', name: 'vault cipher', words: ['vault cipher'], knowers: [{ id: 'k1', who: 'c1', name: 'Nora Vale', learns: { sec: 's2' } }] }],
      voiceNotes: [{ id: 'vn1', who: 'c1', name: 'Nora Vale', shorten: 'always', avoid: [] }],
    });

    // Switches off -> Part 1 alone misses unattributed quote
    const rOff = await readBookWithEngine({ bookId: 'sv-off', input, reader, checks: DEFAULT_CHECKS });
    expect(rOff.report.flags.some((f) => f.kind === 'secret')).toBe(false);
    expect(rOff.report.flags.some((f) => f.kind === 'voice')).toBe(false);

    // Only secret on -> secret fires, voice stays silent
    const rSecret = await readBookWithEngine({ bookId: 'sv-sec', input, reader, checks: { secret: true } });
    expect(rSecret.report.flags.some((f) => f.kind === 'secret')).toBe(true);
    expect(rSecret.report.flags.some((f) => f.kind === 'voice')).toBe(false);

    // Only voice on -> voice fires, secret stays silent
    const rVoice = await readBookWithEngine({ bookId: 'sv-voi', input, reader, checks: { voice: true } });
    expect(rVoice.report.flags.some((f) => f.kind === 'voice')).toBe(true);
    expect(rVoice.report.flags.some((f) => f.kind === 'secret')).toBe(false);
  });

  it('pacing raises on 400+ consecutive words of backstory/thought/description in a chase-tagged scene and stays silent otherwise', async () => {
    const slowA = Array.from({ length: 210 }, () => 'memory').join(' ') + '.';
    const slowB = Array.from({ length: 210 }, () => 'thought').join(' ') + '.';
    const fast = 'Nora vaulted the iron rail and sprinted for the dock.';
    const chaseText = `${slowA}\n\n${slowB}`;
    const brokenText = `${slowA}\n\n${fast}\n\n${slowB}`;

    const mkPassages = (text: string, kinds: Passage['kind'][]): Passage[] => {
      const parts = text.split('\n\n');
      let pos = 0;
      return parts.map((part, i) => {
        const s = pos;
        const e = s + part.length;
        pos = e + 2;
        return { s, e, weather: false, p: 0.9, kind: kinds[i]! };
      });
    };

    const { reader } = makeFakeReader(
      {
        [chaseText]: { events: [], passages: mkPassages(chaseText, ['backstory', 'thought']), speakers: [] },
        [brokenText]: { events: [], passages: mkPassages(brokenText, ['backstory', 'action', 'thought']), speakers: [] },
      },
      { checks: { pacing: true } },
    );

    // Tagged "chase" with 420 consecutive words -> raised
    const rHit = await readBookWithEngine({
      bookId: 'pace-1',
      input: makeInput([{ content: chaseText, sceneCards: [{ at: 0, tags: ['chase'] }] }]),
      reader,
    });
    expect(rHit.report.flags.filter((f) => f.kind === 'pacing')).toHaveLength(1);
    expect(rHit.report.flags.find((f) => f.kind === 'pacing')!.facts.words).toBe(420);

    // No "chase" tag -> silent
    const rUntagged = await readBookWithEngine({
      bookId: 'pace-2',
      input: makeInput([{ content: chaseText, sceneCards: [{ at: 0, tags: ['quiet'] }] }]),
      reader,
    });
    expect(rUntagged.report.flags.filter((f) => f.kind === 'pacing')).toHaveLength(0);

    // Action interrupts the streak (210 < 400 each side) -> silent
    const rBroken = await readBookWithEngine({
      bookId: 'pace-3',
      input: makeInput([{ content: brokenText, sceneCards: [{ at: 0, tags: ['chase'] }] }]),
      reader,
    });
    expect(rBroken.report.flags.filter((f) => f.kind === 'pacing')).toHaveLength(0);
  });

  it('opening uses Passage.weather when switch is on; filter keeps only model "cut" verdicts above cutLine', async () => {
    const s1 = 'Sleet rattled against the shuttered attic.';
    const s2 = 'Hail bounced off the cobbles.';
    const s3 = 'Nora saw that the hatch was open. Bram noticed that the tide rose. Sera heard the bell ring.';

    const verdicts: FilterVerdict[] = [
      { ...spanOf(s3, 'Nora saw that the hatch was open.'), verb: 'saw', verdict: 'cut', p: 0.85, cutLine: 0.7 },
      { ...spanOf(s3, 'Bram noticed that the tide rose.'), verb: 'noticed', verdict: 'keep', p: 0.9, cutLine: 0.7 },
      { ...spanOf(s3, 'Sera heard the bell ring.'), verb: 'heard', verdict: 'not one', p: 0.92, cutLine: 0.7 },
    ];

    const { reader } = makeFakeReader({
      [s1]: { events: [], passages: [{ s: 0, e: s1.length, weather: true, p: 0.9, kind: 'description' }], speakers: [] },
      [s2]: { events: [], passages: [{ s: 0, e: s2.length, weather: true, p: 0.9, kind: 'description' }], speakers: [] },
      [s3]: { events: [], passages: [{ s: 0, e: s3.length, weather: true, p: 0.9, kind: 'action' }], speakers: [], filters: verdicts },
    });

    const input = makeInput([s1, s2, s3]);
    const res = await readBookWithEngine({ bookId: 'of-1', input, reader, checks: { opening: true, filter: true } });

    expect(res.report.flags.filter((f) => f.kind === 'opening')).toHaveLength(1);
    const filterFlags = res.report.flags.filter((f) => f.kind === 'filter');
    expect(filterFlags).toHaveLength(1);
    expect(filterFlags[0]!.quote).toBe('Nora saw that the hatch was open.');
    expect(filterFlags[0]!.confirmed).toBe(true);
    expect(filterFlags[0]!.basis?.model).toBe('fake-rev-1');
  });

  it('second opinion ranks a rule+model confirmed flag strictly first within its kind', async () => {
    const ch1 = 'Bram gave the compass to Nora.';
    const ch2 = 'Bram held the lantern.';
    const ch3 = 'Bram held the compass.';

    const { reader } = makeFakeReader(
      {
        [ch1]: {
          events: [{ ...spanOf(ch1, ch1), change: 'gives', when: 'now', who: { text: 'Bram', ...spanOf(ch1, 'Bram'), person: 'c2' }, what: { text: 'the compass', ...spanOf(ch1, 'the compass'), person: null }, to: { text: 'Nora', ...spanOf(ch1, 'Nora'), person: 'c1' }, p: 0.95 }],
          passages: [{ s: 0, e: ch1.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
        [ch2]: emptyReading(),
        [ch3]: {
          events: [{ ...spanOf(ch3, ch3), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(ch3, 'Bram'), person: 'c2' }, what: { text: 'the compass', ...spanOf(ch3, 'the compass'), person: null }, to: null, p: 0.95 }],
          passages: [{ s: 0, e: ch3.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
      },
      { checks: { object: true } },
    );

    // Part 1 writer marks BOTH lantern (ch2, higher weight 1/2 = 0.5) and compass (ch3, lower weight 1/3 = 0.33).
    // Model also finds compass in ch3 -> compass becomes confirmed and MUST rank before lantern in pick()!
    const input = makeInput([ch1, ch2, ch3], {
      objects: [
        { id: 'o-lantern', name: 'the lantern', words: ['lantern'], who: 'c2', whoName: 'Bram Holt', from: { sec: 's1' }, until: null },
        { id: 'o-compass', name: 'the compass', words: ['compass'], who: 'c2', whoName: 'Bram Holt', from: { sec: 's1' }, until: null },
      ],
    });

    const res = await readBookWithEngine({ bookId: 'second-op', input, reader });
    const shown = pick(res.report.flags, []).filter((f) => f.kind === 'object');
    expect(shown).toHaveLength(2);
    expect(shown[0]!.sec).toBe('s3');
    expect(shown[0]!.confirmed).toBe(true);
    expect(shown[1]!.sec).toBe('s2');
    expect(shown[1]!.confirmed).toBeFalsy();
  });

  it('matchPersonName enforces whole-word case sensitivity reusing whoIs()', () => {
    const who = whoIs(PEOPLE);
    expect(matchPersonName('Will', PEOPLE, who)?.id).toBe('c4');
    expect(matchPersonName('will', PEOPLE, who)).toBeNull();
    expect(matchPersonName('Grace', PEOPLE, who)?.id).toBe('c5');
    expect(matchPersonName('grace', PEOPLE, who)).toBeNull();
  });
});

describe('Part 2 follow-up fixes (points 1–9)', () => {
  it('1. peopleInScene finds unique first names via calledNames/whoIs and fingerprint changes when a namesake makes it unclear', async () => {
    const onlyFull: Person[] = [{ id: 't1', name: 'Tomas Rill', names: ['Tomas Rill'] }];
    const scene = 'Tomas locked the boathouse door.';

    const found1 = peopleInScene(scene, onlyFull);
    expect(found1.map((p) => p.id)).toEqual(['t1']);
    expect(found1[0]!.matched).toEqual(['Tomas']);

    const fpEmpty = await sceneFingerprint(scene, [], 'rev-1');
    const fpOne = await sceneFingerprint(scene, onlyFull, 'rev-1');
    expect(fpOne.fp).not.toBe(fpEmpty.fp);

    // Adding a second character named "Tomas Vance" makes bare "Tomas" ambiguous -> removed from scene & fingerprint changes
    const twoTomases: Person[] = [...onlyFull, { id: 't2', name: 'Tomas Vance', names: ['Tomas Vance'] }];
    const found2 = peopleInScene(scene, twoTomases);
    expect(found2).toEqual([]);
    const fpTwo = await sceneFingerprint(scene, twoTomases, 'rev-1');
    expect(fpTwo.fp).not.toBe(fpOne.fp);
  });

  it('2. commonest story (has -> gives -> has) raises object flag', async () => {
    const s1 = 'Bram carried the brass compass to the pier.';
    const s2 = 'Bram gave the brass compass to Nora.';
    const s3 = 'Bram pulled the brass compass from his coat.';
    const { reader } = makeFakeReader(
      {
        [s1]: {
          events: [{ ...spanOf(s1, s1), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(s1, 'Bram'), person: 'c2' }, what: { text: 'the brass compass', ...spanOf(s1, 'the brass compass'), person: null }, to: null, p: 0.95 }],
          passages: [{ s: 0, e: s1.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
        [s2]: {
          events: [{ ...spanOf(s2, s2), change: 'gives', when: 'now', who: { text: 'Bram', ...spanOf(s2, 'Bram'), person: 'c2' }, what: { text: 'the brass compass', ...spanOf(s2, 'the brass compass'), person: null }, to: { text: 'Nora', ...spanOf(s2, 'Nora'), person: 'c1' }, p: 0.95 }],
          passages: [{ s: 0, e: s2.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
        [s3]: {
          events: [{ ...spanOf(s3, s3), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(s3, 'Bram'), person: 'c2' }, what: { text: 'the brass compass', ...spanOf(s3, 'the brass compass'), person: null }, to: null, p: 0.95 }],
          passages: [{ s: 0, e: s3.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
      },
      { checks: { object: true } },
    );

    const res = await readBookWithEngine({ bookId: 'p2-common', input: makeInput([s1, s2, s3]), reader });
    const objs = res.report.flags.filter((f) => f.kind === 'object');
    expect(objs).toHaveLength(1);
    expect(objs[0]!.sec).toBe('s3');
    expect(objs[0]!.first?.sec).toBe('s2');
  });

  it('3. things that could have come back stay silent: new holder sets down/loses/gives unclear, unclear giver returns to clear receiver, and earlier has', async () => {
    const give = 'Bram gave the compass to Nora.';
    const noraSetsDown = 'Nora set the compass on the bench.';
    const noraLoses = 'Nora lost the compass in the lane.';
    const noraGivesUnclear = 'Nora gave the compass to a sailor.';
    const unclearReturns = 'Someone handed the compass back to Bram.';
    const earlierHas = 'Bram had taken the compass back before dusk.';
    const bramHas = 'Bram held the compass up.';

    const readings: Record<string, SceneReading> = {
      [give]: {
        events: [{ ...spanOf(give, give), change: 'gives', when: 'now', who: { text: 'Bram', ...spanOf(give, 'Bram'), person: 'c2' }, what: { text: 'the compass', ...spanOf(give, 'the compass'), person: null }, to: { text: 'Nora', ...spanOf(give, 'Nora'), person: 'c1' }, p: 0.95 }],
        passages: [{ s: 0, e: give.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [noraSetsDown]: {
        events: [{ ...spanOf(noraSetsDown, noraSetsDown), change: 'puts down', when: 'now', who: { text: 'Nora', ...spanOf(noraSetsDown, 'Nora'), person: 'c1' }, what: { text: 'the compass', ...spanOf(noraSetsDown, 'the compass'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: noraSetsDown.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [noraLoses]: {
        events: [{ ...spanOf(noraLoses, noraLoses), change: 'puts down', when: 'now', who: { text: 'Nora', ...spanOf(noraLoses, 'Nora'), person: 'c1' }, what: { text: 'the compass', ...spanOf(noraLoses, 'the compass'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: noraLoses.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [noraGivesUnclear]: {
        events: [{ ...spanOf(noraGivesUnclear, noraGivesUnclear), change: 'gives', when: 'now', who: { text: 'Nora', ...spanOf(noraGivesUnclear, 'Nora'), person: 'c1' }, what: { text: 'the compass', ...spanOf(noraGivesUnclear, 'the compass'), person: null }, to: { text: 'a sailor', ...spanOf(noraGivesUnclear, 'a sailor'), person: null }, p: 0.95 }],
        passages: [{ s: 0, e: noraGivesUnclear.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [unclearReturns]: {
        events: [{ ...spanOf(unclearReturns, unclearReturns), change: 'gives', when: 'now', who: { text: 'Someone', ...spanOf(unclearReturns, 'Someone'), person: null }, what: { text: 'the compass', ...spanOf(unclearReturns, 'the compass'), person: null }, to: { text: 'Bram', ...spanOf(unclearReturns, 'Bram'), person: 'c2' }, p: 0.95 }],
        passages: [{ s: 0, e: unclearReturns.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [earlierHas]: {
        events: [{ ...spanOf(earlierHas, earlierHas), change: 'has', when: 'earlier', who: { text: 'Bram', ...spanOf(earlierHas, 'Bram'), person: 'c2' }, what: { text: 'the compass', ...spanOf(earlierHas, 'the compass'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: earlierHas.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [bramHas]: {
        events: [{ ...spanOf(bramHas, bramHas), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(bramHas, 'Bram'), person: 'c2' }, what: { text: 'the compass', ...spanOf(bramHas, 'the compass'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: bramHas.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
    };

    const { reader } = makeFakeReader(readings, { checks: { object: true } });

    for (const [label, mid] of [
      ['sets-down', noraSetsDown],
      ['loses', noraLoses],
      ['gives-unclear', noraGivesUnclear],
      ['unclear-giver-clear-receiver', unclearReturns],
      ['earlier-has', earlierHas],
    ] as const) {
      const res = await readBookWithEngine({ bookId: `p3-${label}`, input: makeInput([give, mid, bramHas]), reader });
      expect(res.report.flags.filter((f) => f.kind === 'object'), label).toHaveLength(0);
    }
  });

  it('4. duplicate sits event read twice from one sentence does not raise position', async () => {
    const s1 = 'Bram sank down onto the bench and sat there quietly.';
    const { reader } = makeFakeReader(
      {
        [s1]: {
          events: [
            { s: 0, e: s1.length, change: 'sits', when: 'now', who: { text: 'Bram', s: 0, e: 4, person: 'c2' }, what: null, to: null, p: 0.92 },
            { s: 0, e: s1.length, change: 'sits', when: 'now', who: { text: 'Bram', s: 0, e: 4, person: 'c2' }, what: null, to: null, p: 0.81 },
          ],
          passages: [{ s: 0, e: s1.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
      },
      { checks: { position: true } },
    );

    const res = await readBookWithEngine({ bookId: 'p4-dup', input: makeInput([s1]), reader });
    expect(res.report.flags.filter((f) => f.kind === 'position')).toHaveLength(0);
  });

  it('5. old wounds (earlier hurt in childhood, "when she was <age>", or years ago) do not make the person hurt now', async () => {
    const oldWound = 'Years ago, in her childhood, Nora had broken her arm falling from an oak.';
    const ageWound = 'Nora had broken her wrist when she was seven.';
    const recentWound = 'Nora had sprained her wrist on the stairs that morning.';
    const useHands = 'Nora hauled the heavy anchor chain with both hands.';

    const { reader } = makeFakeReader(
      {
        [oldWound]: {
          events: [{ ...spanOf(oldWound, oldWound), change: 'hurt', when: 'earlier', who: { text: 'Nora', ...spanOf(oldWound, 'Nora'), person: 'c1' }, what: { text: 'her arm', ...spanOf(oldWound, 'her arm'), person: null }, to: null, p: 0.95 }],
          passages: [{ s: 0, e: oldWound.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
        [ageWound]: {
          events: [{ ...spanOf(ageWound, ageWound), change: 'hurt', when: 'earlier', who: { text: 'Nora', ...spanOf(ageWound, 'Nora'), person: 'c1' }, what: { text: 'her wrist', ...spanOf(ageWound, 'her wrist'), person: null }, to: null, p: 0.95 }],
          passages: [{ s: 0, e: ageWound.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
        [recentWound]: {
          events: [{ ...spanOf(recentWound, recentWound), change: 'hurt', when: 'earlier', who: { text: 'Nora', ...spanOf(recentWound, 'Nora'), person: 'c1' }, what: { text: 'her wrist', ...spanOf(recentWound, 'her wrist'), person: null }, to: null, p: 0.95 }],
          passages: [{ s: 0, e: recentWound.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
        [useHands]: {
          events: [],
          passages: [{ s: 0, e: useHands.length, weather: false, p: 0.9, kind: 'action' }],
          speakers: [],
        },
      },
      { checks: { injury: true } },
    );

    expect((await readBookWithEngine({ bookId: 'p5-old', input: makeInput([oldWound, useHands]), reader })).report.flags.filter((f) => f.kind === 'injury')).toHaveLength(0);
    expect((await readBookWithEngine({ bookId: 'p5-age', input: makeInput([ageWound, useHands]), reader })).report.flags.filter((f) => f.kind === 'injury')).toHaveLength(0);
    expect((await readBookWithEngine({ bookId: 'p5-recent', input: makeInput([recentWound, useHands]), reader })).report.flags.filter((f) => f.kind === 'injury')).toHaveLength(1);
  });

  it('6. brass key and iron key are tracked as two separate objects while bare "key" stays silent', async () => {
    const ch1 = 'Bram gave the brass key to Nora.';
    const ch2 = 'Sera held the iron key.';
    const ch3Brass = 'Bram held the brass key.';
    const ch3Iron = 'Bram held the iron key.';
    const ch3Bare = 'Bram held the key.';

    const readings: Record<string, SceneReading> = {
      [ch1]: {
        events: [{ ...spanOf(ch1, ch1), change: 'gives', when: 'now', who: { text: 'Bram', ...spanOf(ch1, 'Bram'), person: 'c2' }, what: { text: 'the brass key', ...spanOf(ch1, 'the brass key'), person: null }, to: { text: 'Nora', ...spanOf(ch1, 'Nora'), person: 'c1' }, p: 0.95 }],
        passages: [{ s: 0, e: ch1.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch2]: {
        events: [{ ...spanOf(ch2, ch2), change: 'has', when: 'now', who: { text: 'Sera', ...spanOf(ch2, 'Sera'), person: 'c3' }, what: { text: 'the iron key', ...spanOf(ch2, 'the iron key'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: ch2.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch3Brass]: {
        events: [{ ...spanOf(ch3Brass, ch3Brass), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(ch3Brass, 'Bram'), person: 'c2' }, what: { text: 'the brass key', ...spanOf(ch3Brass, 'the brass key'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: ch3Brass.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch3Iron]: {
        events: [{ ...spanOf(ch3Iron, ch3Iron), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(ch3Iron, 'Bram'), person: 'c2' }, what: { text: 'the iron key', ...spanOf(ch3Iron, 'the iron key'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: ch3Iron.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
      [ch3Bare]: {
        events: [{ ...spanOf(ch3Bare, ch3Bare), change: 'has', when: 'now', who: { text: 'Bram', ...spanOf(ch3Bare, 'Bram'), person: 'c2' }, what: { text: 'the key', ...spanOf(ch3Bare, 'the key'), person: null }, to: null, p: 0.95 }],
        passages: [{ s: 0, e: ch3Bare.length, weather: false, p: 0.9, kind: 'action' }],
        speakers: [],
      },
    };

    const { reader } = makeFakeReader(readings, { checks: { object: true } });

    // Brass key contradiction -> raised!
    expect((await readBookWithEngine({ bookId: 'p6-brass', input: makeInput([ch1, ch2, ch3Brass]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(1);
    // Iron key (never given away by Bram) -> silent!
    expect((await readBookWithEngine({ bookId: 'p6-iron', input: makeInput([ch1, ch2, ch3Iron]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
    // Bare "key" (unclear which key) -> silent!
    expect((await readBookWithEngine({ bookId: 'p6-bare', input: makeInput([ch1, ch2, ch3Bare]), reader })).report.flags.filter((f) => f.kind === 'object')).toHaveLength(0);
  });

  it('7. throwing or malformed reader skips only that scene, keeps Part 1 and valid scenes, counts failed, and rejects corrupt cache rows', async () => {
    const s1 = 'Nora saw the lighthouse. [TK check tide]';
    const s2 = 'Bram threw an error here.';
    const s3 = 'Sera returned malformed data here.';
    const s4 = 'Bram sat on the bench. Bram sat on the crate.';

    const flakyReader: SceneReader = {
      revision: 'flaky-1',
      checks: { position: true },
      async readScene(inp) {
        if (inp.secId === 's2') throw new Error('worker crashed');
        if (inp.secId === 's3') {
          return {
            events: [{ s: 0, e: 9999, change: 'not-a-change' as never, when: 'now', who: null, what: null, to: null, p: 2 }],
            passages: [],
            speakers: [],
          };
        }
        if (inp.secId === 's4') {
          return {
            events: [
              { ...spanOf(s4, 'Bram sat on the bench.'), change: 'sits', when: 'now', who: { text: 'Bram', s: 0, e: 4, person: 'c2' }, what: null, to: null, p: 0.9 },
              { ...spanOf(s4, 'Bram sat on the crate.'), change: 'sits', when: 'now', who: { text: 'Bram', s: s4.lastIndexOf('Bram'), e: s4.lastIndexOf('Bram') + 4, person: 'c2' }, what: null, to: null, p: 0.9 },
            ],
            passages: [{ s: 0, e: s4.length, weather: false, p: 0.9, kind: 'action' }],
            speakers: [],
          };
        }
        return emptyReading();
      },
    };

    const res = await readBookWithEngine({ bookId: 'p7-flaky', input: makeInput([s1, s2, s3, s4]), reader: flakyReader });
    expect(res.stats.failed).toBe(2);
    expect(res.stats.cacheMisses).toBe(2);
    // Part 1 leftover flag in s1 AND Part 2 position flag in s4 are BOTH preserved!
    expect(res.report.flags.some((f) => f.kind === 'leftover' && f.sec === 's1')).toBe(true);
    expect(res.report.flags.some((f) => f.kind === 'position' && f.sec === 's4')).toBe(true);
    // Only the 2 valid scenes were cached (failed scenes NOT cached)
    expect(await countBookRowsInIdb('p7-flaky')).toBe(2);

    // Corrupt a cached row directly in IndexedDB and verify cache.get rejects it
    const { fp } = await sceneFingerprint(s1, PEOPLE, 'flaky-1');
    await new Promise<void>((resolve) => {
      const req = indexedDB.open(SCENE_CACHE_DB, 1);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['scenes'], 'readwrite');
        tx.objectStore('scenes').put({
          bookId: 'p7-flaky',
          fp,
          reading: { events: [{ s: -1, e: 5, change: 'bogus', when: 'now', who: null, what: null, to: null, p: 0.5 }], passages: [], speakers: [] },
          savedAt: Date.now(),
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
      };
    });
    expect(await defaultSceneCache.get('p7-flaky', fp, s1)).toBeNull();
  });

  it('8. forgetting a book mid-read stops it and saves nothing afterwards; Agora removal wipes shared book cache', async () => {
    const chapters = ['Nora opened one.', 'Bram opened two.', 'Sera opened three.', 'Will opened four.'];
    let seen = 0;
    const midForgetReader: SceneReader = {
      revision: 'mid-1',
      checks: { position: true },
      async readScene(inp, signal) {
        seen++;
        if (seen === 2) {
          // Forget the book while scene 2 is in flight!
          await forgetBook('book-mid-forget');
        }
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return { events: [], passages: [{ s: 0, e: inp.text.length, weather: false, p: 0.9, kind: 'action' }], speakers: [] };
      },
    };

    const res = await readBookWithEngine({ bookId: 'book-mid-forget', input: makeInput(chapters), reader: midForgetReader });
    expect(res.stats.aborted).toBe(true);
    expect(seen).toBe(2);
    expect(await countBookRowsInIdb('book-mid-forget')).toBe(0);

    // Agora shared book cache uses agora:<agoraBookId> and is wiped by wipeAgoraLocalDatabases / wipeRemovedAgoraBookFromDevice
    const sharedKey = cacheBookIdFor('solo-uuid', 'ag-book-42');
    expect(sharedKey).toBe('agora:ag-book-42');
    const { reader } = makeFakeReader(() => emptyReading(), { checks: { position: true } });
    await readBookWithEngine({ bookId: sharedKey, input: makeInput(['Nora shared a line.']), reader });
    await readBookWithEngine({ bookId: 'solo-uuid', input: makeInput(['Nora kept a solo line.']), reader });
    expect(await countBookRowsInIdb(sharedKey)).toBe(1);
    expect(await countBookRowsInIdb('solo-uuid')).toBe(1);

    await wipeAgoraLocalDatabases('ag-book-42');
    expect(await countBookRowsInIdb(sharedKey)).toBe(0);
    // Solo book cache stays untouched!
    expect(await countBookRowsInIdb('solo-uuid')).toBe(1);
  });

  it('9. IndexedDB cache stores offsets only (no Mention.text prose copies) and reconstructs Mention.text from scene on read', async () => {
    const s1 = 'Bram gave the secret silver astrolabe to Nora.';
    const reading: SceneReading = {
      events: [{
        ...spanOf(s1, s1),
        change: 'gives',
        when: 'now',
        who: { text: 'Bram', ...spanOf(s1, 'Bram'), person: 'c2' },
        what: { text: 'the secret silver astrolabe', ...spanOf(s1, 'the secret silver astrolabe'), person: null },
        to: { text: 'Nora', ...spanOf(s1, 'Nora'), person: 'c1' },
        p: 0.95,
      }],
      passages: [{ s: 0, e: s1.length, weather: false, p: 0.9, kind: 'action' }],
      speakers: [],
    };
    const { fp } = await sceneFingerprint(s1, PEOPLE, 'rev-priv');
    await defaultSceneCache.put('book-priv', fp, reading);

    // Inspect raw stored row directly in IndexedDB: must contain ZERO prose substrings!
    const rawRow = await new Promise<unknown>((resolve) => {
      const req = indexedDB.open(SCENE_CACHE_DB, 1);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(['scenes'], 'readonly');
        const g = tx.objectStore('scenes').get(['book-priv', fp]);
        g.onsuccess = () => {
          db.close();
          resolve(g.result);
        };
      };
    });
    const serialized = JSON.stringify(rawRow);
    expect(serialized).not.toContain('astrolabe');
    expect(serialized).not.toContain('Bram');
    expect(serialized).not.toContain('Nora');

    // Reading back reconstructs Mention.text cleanly from the scene text!
    const loaded = await defaultSceneCache.get('book-priv', fp, s1);
    expect(loaded).not.toBeNull();
    expect(loaded!.events[0]!.who?.text).toBe('Bram');
    expect(loaded!.events[0]!.what?.text).toBe('the secret silver astrolabe');
    expect(loaded!.events[0]!.to?.text).toBe('Nora');
  });
});

describe('2.4 eleven-book parity with all switches off', () => {
  it('behaves identically to Part 1 across all 11 fixture books when every check switch is off', async () => {
    const dir = path.resolve(__dirname, '../../tests/fixtures/books/real');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    expect(files).toHaveLength(11);

    let readerCalls = 0;
    const noisyReader: SceneReader = {
      revision: 'noisy-fake',
      // Every check off by default
      checks: { ...DEFAULT_CHECKS },
      async readScene() {
        readerCalls++;
        return {
          events: [{ s: 0, e: 10, change: 'sits', when: 'now', who: { text: 'X', s: 0, e: 1, person: 'c1' }, what: null, to: null, p: 1 }],
          passages: [{ s: 0, e: 10, weather: true, p: 1, kind: 'backstory' }],
          speakers: [{ s: 0, e: 10, person: 'c1', p: 1 }],
        };
      },
    };

    for (const file of files) {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
      const parsed = readBook(raw);
      expect(parsed.status).toBe('ok');
      if (parsed.status !== 'ok') continue;
      const book = parsed.book;
      const bibleEntries = book.bible?.entries ?? [];
      const people: Person[] = bibleEntries
        .filter((e) => e.type === 'character' && e.name)
        .map((e) => ({ id: e.id, name: e.name, names: [e.name, ...(e.aliases ?? [])].filter(Boolean) }));
      const places = bibleEntries
        .filter((e) => e.type === 'place' && e.name)
        .flatMap((e) => [e.name, ...(e.aliases ?? [])].filter(Boolean));
      const input: Input = {
        sections: book.sections
          .filter((s) => s.kind === 'body' && s.mode !== 'verse')
          .map((s) => ({ id: s.id, label: s.title || s.id, content: s.content })),
        lang: book.meta.language || 'en',
        people,
        names: bibleEntries.flatMap((e) => [e.name, ...(e.aliases ?? [])].filter(Boolean)),
        ...(places.length ? { places } : {}),
        secrets: [],
        stop: STOP,
      };

      const part1 = read(input);
      const part2 = await readBookWithEngine({
        bookId: `parity-${file}`,
        input,
        reader: noisyReader,
        cache: defaultSceneCache,
      });

      expect(part2.stats.skipped).toBe(true);
      expect(part2.report).toEqual(part1);
    }

    expect(readerCalls).toBe(0);
  });
});
