import { beforeAll, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook, exportBook, bodyFragment, sectionByKey, sectionKeys, escKey } from '@book/editor/index.js';
import { readBook } from '@book/read.js';
import { loadClosure, stateFromBook, type Closure, type OlBook, type SceneCard } from '../src/closure/index';
import { chopSplit, chopMerge, chopUndo } from '../src/chapters/chop';
import { createChapterEditor } from '../src/editor/createEditor';
import { attachSceneCardRemap } from '../src/editor/sceneCardRemap';
import { fixtures } from './fixtures';

const t = (k: string) => k;

function makeBook(sections: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Record<string, unknown>;
  f.sections = sections.map((s, i) => ({
    id: `sec-${i + 1}`,
    kind: 'body',
    type: 'chapter',
    title: `Chapter ${i + 1}`,
    subtitle: '',
    number: String(i + 1),
    content: '',
    dropCap: true,
    smallCaps: true,
    included: true,
    plateId: null,
    plateAlt: '',
    backdropId: null,
    backdropStrength: 'whisper',
    htLine1: null,
    htLine2: '',
    tocHeading: null,
    scenes: [],
    ...s,
  }));
  return { ...f, ...extra };
}

describe('BEUK:scenecards — data, normalization, remap, split/merge, editor undo, export isolation', () => {
  let c: Closure;

  beforeAll(async () => {
    const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
    Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
    Range.prototype.getBoundingClientRect = () => rect as DOMRect;
    Element.prototype.scrollIntoView = () => undefined;
    document.elementFromPoint = () => null;
    c = await loadClosure();
  });

  describe('normalizeSceneCards & normalizeSection', () => {
    it('enforces caps, cleans tags, drops empty cards, deduplicates by at, sorts by at, and keeps out-of-range cards', () => {
      const longTitle = 'A'.repeat(200);
      const longSyn = 'B'.repeat(5000);
      const longPov = 'C'.repeat(120);
      const manyTags = Array.from({ length: 40 }, (_, i) => `  Tag ${i}  `);
      manyTags.push('tag 0'); // case-insensitive dup

      const out = c.api.normalizeSceneCards([
        { at: 7, title: 'Orphan scene' }, // out-of-range — must be kept!
        { at: 2, title: '   ', synopsis: '', status: 'bogus', pov: '  ', tags: ['  '] }, // empty — dropped
        { at: -1, title: 'Negative' }, // invalid at — dropped
        { at: 1.9, title: `  ${longTitle}\n\t `, synopsis: longSyn, status: 'draft', pov: ` ${longPov} `, tags: manyTags },
        { at: 1, title: 'Duplicate at 1 should be ignored' },
        { at: 0, status: 'revised' },
      ]);

      expect(out.map((x) => x.at)).toEqual([0, 1, 7]);
      expect(out[0]).toEqual({ at: 0, status: 'revised' });
      expect(out[1]!.title).toHaveLength(120);
      expect(out[1]!.synopsis).toHaveLength(4000);
      expect(out[1]!.pov).toHaveLength(80);
      expect(out[1]!.status).toBe('draft');
      expect(out[1]!.tags).toHaveLength(30);
      expect(out[1]!.tags![0]).toBe('Tag 0');
      expect(out[2]).toEqual({ at: 7, title: 'Orphan scene' });
    });

    it('omits sceneCards on normalizeSection when empty and never touches Section.scenes', () => {
      const secNoCards = c.api.normalizeSection({
        id: 's1',
        content: 'One\n\n***\n\nTwo',
        scenes: [{ at: 0, imageId: 'img-1', name: 'Harbor', caption: 'Cap', alt: 'Alt' }],
        sceneCards: [{ at: 0, title: '   ' }],
      });
      expect('sceneCards' in secNoCards).toBe(false);
      expect(secNoCards.scenes).toEqual([{ at: 0, imageId: 'img-1', name: 'Harbor', caption: 'Cap', alt: 'Alt' }]);

      const secWithCards = c.api.normalizeSection({
        id: 's2',
        content: 'One\n\n***\n\nTwo',
        scenes: [{ at: 0, imageId: 'img-1', name: 'Harbor', caption: 'Cap', alt: 'Alt' }],
        sceneCards: [{ at: 1, title: 'Arrival', tags: ['Harbor'] }],
      });
      expect(secWithCards.sceneCards).toEqual([{ at: 1, title: 'Arrival', tags: ['Harbor'] }]);
      expect(secWithCards.scenes).toEqual([{ at: 0, imageId: 'img-1', name: 'Harbor', caption: 'Cap', alt: 'Alt' }]);
    });

    it('readBook accepts sceneCards, warns over limits, and coerces bad status without losing data', () => {
      const book = makeBook([
        {
          content: 'Alpha\n\n***\n\nBeta',
          sceneCards: [
            { at: 0, title: 'X'.repeat(130), status: 'invalid-status', pov: 'Y'.repeat(90) },
          ],
        },
      ]);
      const res = readBook(book);
      expect(res.status).toBe('ok');
      expect(res.warnings.some((w) => w.code === 'over-limit' && w.path.includes('sceneCards[0].title'))).toBe(true);
      expect(res.warnings.some((w) => w.code === 'over-limit' && w.path.includes('sceneCards[0].pov'))).toBe(true);
      expect(res.warnings.some((w) => w.code === 'bad-enum' && w.path.includes('sceneCards[0].status'))).toBe(true);
    });
  });

  describe('remapSceneCards (pure break-edit remap)', () => {
    const c0: SceneCard = { at: 0, title: 'Dock', synopsis: 'Arrive at dusk.', status: 'draft', pov: 'Mara', tags: ['water'] };
    const c1: SceneCard = { at: 1, title: 'Tavern', synopsis: 'Meet the informant.', status: 'revised', pov: 'Ion', tags: ['spy'] };
    const c2: SceneCard = { at: 2, title: 'Alley', synopsis: 'Ambush in fog.', status: 'final' };

    it('leaves cards untouched when break count is unchanged', () => {
      const oldText = 'Alpha\n\n***\n\nBeta\n\n***\n\nGamma';
      const newText = 'Alpha edited\n\n***\n\nBeta edited\n\n***\n\nGamma edited';
      expect(c.api.remapSceneCards(oldText, newText, [c0, c1, c2])).toEqual([c0, c1, c2]);
    });

    it('keeps card on first half when splitting a scene and shifts later scenes forward', () => {
      const oldText = 'Alpha one\nAlpha two\n\n***\n\nBeta\n\n***\n\nGamma';
      const newText = 'Alpha one\n\n***\n\nAlpha two\n\n***\n\nBeta\n\n***\n\nGamma';
      const res = c.api.remapSceneCards(oldText, newText, [c0, c1, c2]);
      expect(res.map((x) => [x.at, x.title])).toEqual([
        [0, 'Dock'],
        [2, 'Tavern'],
        [3, 'Alley'],
      ]);
    });

    it('shifts all scenes forward when inserting a new scene + break at the very start', () => {
      const oldText = 'Alpha\n\n***\n\nBeta';
      const newText = 'Prologue bit\n\n***\n\nAlpha\n\n***\n\nBeta';
      const res = c.api.remapSceneCards(oldText, newText, [c0, c1]);
      expect(res.map((x) => [x.at, x.title])).toEqual([
        [1, 'Dock'],
        [2, 'Tavern'],
      ]);
    });

    it('shifts later scene forward when inserting a new scene between two existing scenes', () => {
      const oldText = 'Alpha\n\n***\n\nBeta';
      const newText = 'Alpha\n\n***\n\nBridge\n\n***\n\nBeta';
      const res = c.api.remapSceneCards(oldText, newText, [c0, c1]);
      expect(res.map((x) => [x.at, x.title])).toEqual([
        [0, 'Dock'],
        [2, 'Tavern'],
      ]);
    });

    it('keeps existing cards in place when appending a new break at the end', () => {
      const oldText = 'Alpha\n\n***\n\nBeta';
      const newText = 'Alpha\n\n***\n\nBeta\n\n***\n\nGamma';
      const res = c.api.remapSceneCards(oldText, newText, [c0, c1]);
      expect(res.map((x) => [x.at, x.title])).toEqual([
        [0, 'Dock'],
        [1, 'Tavern'],
      ]);
    });

    it('merges cards when deleting a break between two cards (keeps k fields, joins synopses with blank line) and shifts later cards', () => {
      const oldText = 'Alpha\n\n***\n\nBeta\n\n***\n\nGamma';
      const newText = 'Alpha\n\nBeta\n\n***\n\nGamma';
      const res = c.api.remapSceneCards(oldText, newText, [c0, c1, c2]);
      expect(res).toEqual([
        {
          at: 0,
          title: 'Dock',
          synopsis: 'Arrive at dusk.\n\nMeet the informant.',
          status: 'draft',
          pov: 'Mara',
          tags: ['water'],
        },
        {
          at: 1,
          title: 'Alley',
          synopsis: 'Ambush in fog.',
          status: 'final',
        },
      ]);
    });

    it('a merge keeps every field the first card lacks from the second (title, status, POV, tags), never drops them', () => {
      const oldText = 'Alpha\n\n***\n\nBeta';
      const newText = 'Alpha\n\nBeta';
      const bare: SceneCard = { at: 0, synopsis: 'Arrive at dusk.' };
      expect(c.api.remapSceneCards(oldText, newText, [bare, c1])).toEqual([
        { at: 0, synopsis: 'Arrive at dusk.\n\nMeet the informant.', title: 'Tavern', status: 'revised', pov: 'Ion', tags: ['spy'] },
      ]);
    });

    it('keeps the single surviving card when deleting a break where only one side has a card', () => {
      const oldText = 'Alpha\n\n***\n\nBeta\n\n***\n\nGamma';
      const newText = 'Alpha\n\nBeta\n\n***\n\nGamma';
      expect(c.api.remapSceneCards(oldText, newText, [c1, c2])).toEqual([
        { ...c1, at: 0 },
        { ...c2, at: 1 },
      ]);
      expect(c.api.remapSceneCards(oldText, newText, [c0, c2])).toEqual([
        { ...c0, at: 0 },
        { ...c2, at: 1 },
      ]);
    });

    it('keeps out-of-range cards safely out-of-range instead of dropping them', () => {
      const oldText = 'Alpha\n\n***\n\nBeta';
      const newText = 'Alpha\n\nBeta';
      const orphan: SceneCard = { at: 5, title: 'Lost beat' };
      const res = c.api.remapSceneCards(oldText, newText, [c0, orphan]);
      expect(res).toEqual([c0, { at: 4, title: 'Lost beat' }]);
    });

    it('keeps all cards intact when entire chapter text is cleared', () => {
      const oldText = 'Alpha\n\n***\n\nBeta';
      expect(c.api.remapSceneCards(oldText, '', [c0, c1])).toEqual([c0, c1]);
    });
  });

  describe('chapter split, merge, and Undo', () => {
    it('transfers and shifts sceneCards on split (mid-scene and after break) and restores them on Undo', () => {
      const content = 'Scene zero A\n\nScene zero B\n\n***\n\nScene one\n\n***\n\nScene two';
      const cards: SceneCard[] = [
        { at: 0, title: 'Zero' },
        { at: 1, title: 'One' },
        { at: 2, title: 'Two' },
      ];
      const book = makeBook([{ id: 'ch1', content, sceneCards: cards }]);
      const { ydoc } = importBook(book);
      const env = { c, ydoc, t, activeId: 'ch1' };

      // Cut right at "Scene one" (right after the first break)
      const posAfterBreak = content.indexOf('Scene one');
      const done = chopSplit(env, 'ch1', posAfterBreak);
      expect(done).not.toBeNull();

      const afterSplit = exportBook(ydoc).sections as Record<string, unknown>[];
      expect(afterSplit).toHaveLength(2);
      expect(afterSplit[0]!.sceneCards).toEqual([{ at: 0, title: 'Zero' }]);
      expect(afterSplit[1]!.sceneCards).toEqual([
        { at: 0, title: 'One' },
        { at: 1, title: 'Two' },
      ]);

      // Undo split must restore exact original sceneCards
      const undone = chopUndo(env, done!.rec, () => true);
      expect(undone.ok).toBe(true);
      const restored = exportBook(ydoc).sections as Record<string, unknown>[];
      expect(restored).toHaveLength(1);
      expect(restored[0]!.sceneCards).toEqual(cards);
    });

    it('keeps scene card on first half on mid-scene split and shifts later scenes accurately', () => {
      const content = 'Scene zero A\n\nScene zero B\n\n***\n\nScene one';
      const cards: SceneCard[] = [
        { at: 0, title: 'Zero' },
        { at: 1, title: 'One' },
      ];
      const book = makeBook([{ id: 'ch1', content, sceneCards: cards }]);
      const { ydoc } = importBook(book);
      const env = { c, ydoc, t, activeId: 'ch1' };

      const posMidZero = content.indexOf('Scene zero B');
      const done = chopSplit(env, 'ch1', posMidZero);
      expect(done).not.toBeNull();

      const afterSplit = exportBook(ydoc).sections as Record<string, unknown>[];
      expect(afterSplit[0]!.sceneCards).toEqual([{ at: 0, title: 'Zero' }]);
      // In ch2, "Scene zero B" is scene 0 (no card) and "Scene one" is scene 1
      expect(afterSplit[1]!.sceneCards).toEqual([{ at: 1, title: 'One' }]);
    });

    it('appends and shifts second chapter sceneCards on merge and restores both chapters on Undo', () => {
      const book = makeBook([
        {
          id: 'ch1',
          content: 'A0\n\n***\n\nA1',
          sceneCards: [{ at: 0, title: 'A-Zero' }, { at: 1, title: 'A-One' }],
        },
        {
          id: 'ch2',
          content: 'B0\n\n***\n\nB1',
          sceneCards: [{ at: 0, title: 'B-Zero' }, { at: 1, title: 'B-One' }],
        },
      ]);
      const { ydoc } = importBook(book);
      const env = { c, ydoc, t, activeId: 'ch1' };

      const done = chopMerge(env, 'ch1');
      expect(done).not.toBeNull();

      const merged = exportBook(ydoc).sections as Record<string, unknown>[];
      expect(merged).toHaveLength(1);
      expect(merged[0]!.sceneCards).toEqual([
        { at: 0, title: 'A-Zero' },
        { at: 1, title: 'A-One' },
        { at: 2, title: 'B-Zero' },
        { at: 3, title: 'B-One' },
      ]);

      const undone = chopUndo(env, done!.rec, () => true);
      expect(undone.ok).toBe(true);
      const restored = exportBook(ydoc).sections as Record<string, unknown>[];
      expect(restored).toHaveLength(2);
      expect(restored[0]!.sceneCards).toEqual([{ at: 0, title: 'A-Zero' }, { at: 1, title: 'A-One' }]);
      expect(restored[1]!.sceneCards).toEqual([{ at: 0, title: 'B-Zero' }, { at: 1, title: 'B-One' }]);
    });
  });

  describe('editor live break-remap and paired Undo/Redo across two Y.Docs', () => {
    it('remaps sceneCards when a break is deleted in the editor, un-merges on Undo, and re-merges on Redo', () => {
      const initialCards: SceneCard[] = [
        { at: 0, title: 'Opening', synopsis: 'First beat.', status: 'draft' },
        { at: 1, title: 'Turn', synopsis: 'Second beat.', pov: 'Mara' },
        { at: 2, title: 'Exit', synopsis: 'Third beat.' },
      ];
      const book = makeBook([{ id: 'ch1', content: 'Alpha\n\n***\n\nBeta\n\n***\n\nGamma', sceneCards: initialCards }]);
      const { ydoc: spine } = importBook(book);
      const key = sectionKeys(spine)[0]!;
      const sectionMap = sectionByKey(spine, key) as Y.Map<unknown>;
      const frag = bodyFragment(spine, key)!;

      const host = document.createElement('div');
      document.body.appendChild(host);
      const editor = createChapterEditor({
        element: host,
        fragment: frag,
        dir: 'ltr',
        lang: 'en',
        label: 'Chapter 1',
        onRefuse: () => undefined,
      });
      const detach = attachSceneCardRemap(editor, sectionMap, c.api.remapSceneCards);

      // Find the first sceneBreak node and delete it via ProseMirror transaction (local edit)
      let firstBreakFrom = -1;
      let firstBreakTo = -1;
      editor.state.doc.descendants((node, pos) => {
        if (firstBreakFrom < 0 && node.type.name === 'sceneBreak') {
          firstBreakFrom = pos;
          firstBreakTo = pos + node.nodeSize;
        }
      });
      expect(firstBreakFrom).toBeGreaterThan(-1);

      editor.view.dispatch(editor.state.tr.delete(firstBreakFrom, firstBreakTo));

      const afterDelete = sectionMap.get(escKey('sceneCards')) as SceneCard[];
      // the merged card keeps the second card's POV, which the first lacked (a field is never dropped in a merge)
      expect(afterDelete).toEqual([
        { at: 0, title: 'Opening', synopsis: 'First beat.\n\nSecond beat.', status: 'draft', pov: 'Mara' },
        { at: 1, title: 'Exit', synopsis: 'Third beat.' },
      ]);

      // Editor Undo must restore exact pre-edit cards (un-merging synopses & restoring Turn + pov)
      editor.commands.undo();
      expect(sectionMap.get(escKey('sceneCards'))).toEqual(initialCards);

      // Editor Redo must re-apply the remapped cards
      editor.commands.redo();
      expect(sectionMap.get(escKey('sceneCards'))).toEqual(afterDelete);

      detach();
      editor.destroy();
      host.remove();
    });

    it('shifts sceneCards forward when a sceneBreak is inserted in the editor and restores on Undo', () => {
      const initialCards: SceneCard[] = [
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 1, title: 'Turn', synopsis: 'Second beat.' },
      ];
      const book = makeBook([{ id: 'ch1', content: 'Alpha one\n\nAlpha two\n\n***\n\nBeta', sceneCards: initialCards }]);
      const { ydoc: spine } = importBook(book);
      const key = sectionKeys(spine)[0]!;
      const sectionMap = sectionByKey(spine, key) as Y.Map<unknown>;
      const frag = bodyFragment(spine, key)!;

      const host = document.createElement('div');
      document.body.appendChild(host);
      const editor = createChapterEditor({
        element: host,
        fragment: frag,
        dir: 'ltr',
        lang: 'en',
        label: 'Chapter 1',
        onRefuse: () => undefined,
      });
      const detach = attachSceneCardRemap(editor, sectionMap, c.api.remapSceneCards);

      // Insert a sceneBreak node between "Alpha one" and "Alpha two"
      let insertPos = -1;
      editor.state.doc.descendants((node, pos) => {
        if (insertPos < 0 && node.type.name === 'paragraph' && node.textContent === 'Alpha one') {
          insertPos = pos + node.nodeSize;
        }
      });
      expect(insertPos).toBeGreaterThan(0);

      const brkNode = editor.state.schema.nodes.sceneBreak!.create({ raw: '***' });
      editor.view.dispatch(editor.state.tr.insert(insertPos, brkNode));

      expect(sectionMap.get(escKey('sceneCards'))).toEqual([
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 2, title: 'Turn', synopsis: 'Second beat.' },
      ]);

      editor.commands.undo();
      expect(sectionMap.get(escKey('sceneCards'))).toEqual(initialCards);

      detach();
      editor.destroy();
      host.remove();
    });

    it('a card edited after the break was typed keeps its edit through Undo and Redo; the cards still move with the break', () => {
      const initialCards: SceneCard[] = [
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 1, title: 'Turn', synopsis: 'Second beat.' },
      ];
      const book = makeBook([{ id: 'ch1', content: 'Alpha one\n\nAlpha two\n\n***\n\nBeta', sceneCards: initialCards }]);
      const { ydoc: spine } = importBook(book);
      const key = sectionKeys(spine)[0]!;
      const sectionMap = sectionByKey(spine, key) as Y.Map<unknown>;
      const host = document.createElement('div');
      document.body.appendChild(host);
      const editor = createChapterEditor({ element: host, fragment: bodyFragment(spine, key)!, dir: 'ltr', lang: 'en', label: 'Chapter 1', onRefuse: () => undefined });
      const detach = attachSceneCardRemap(editor, sectionMap, c.api.remapSceneCards);
      let insertPos = -1;
      editor.state.doc.descendants((node, pos) => {
        if (insertPos < 0 && node.type.name === 'paragraph' && node.textContent === 'Alpha one') insertPos = pos + node.nodeSize;
      });
      editor.view.dispatch(editor.state.tr.insert(insertPos, editor.state.schema.nodes.sceneBreak!.create({ raw: '***' })));
      expect(sectionMap.get(escKey('sceneCards'))).toEqual([
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 2, title: 'Turn', synopsis: 'Second beat.' },
      ]);
      // the writer then edits a card (the scene bar's dialog or the Outline write the section's sceneCards)
      spine.transact(() => sectionMap.set(escKey('sceneCards'), [
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 2, title: 'The turn', synopsis: 'Second beat, rewritten.', status: 'revised' },
      ]));

      editor.commands.undo();
      expect(sectionMap.get(escKey('sceneCards'))).toEqual([
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 1, title: 'The turn', synopsis: 'Second beat, rewritten.', status: 'revised' },
      ]);
      editor.commands.redo();
      expect(sectionMap.get(escKey('sceneCards'))).toEqual([
        { at: 0, title: 'Opening', synopsis: 'First beat.' },
        { at: 2, title: 'The turn', synopsis: 'Second beat, rewritten.', status: 'revised' },
      ]);

      detach();
      editor.destroy();
      host.remove();
    });
  });

  describe('export isolation & backward compatibility', () => {
    it('produces byte-for-byte identical EPUB, Markdown, standalone HTML, and Read Aloud output with vs. without sceneCards', () => {
      const baseBook = makeBook([
        {
          id: 'ch1',
          title: 'The Salt Road',
          content: 'She stood at the jetty.\n\n***\n\nRain began before noon.',
        },
      ]);
      const withCardsBook = structuredClone(baseBook);
      (withCardsBook.sections as Record<string, unknown>[])[0]!.sceneCards = [
        { at: 0, title: 'SECRET_JETTY_TITLE', synopsis: 'SECRET_SYNOPSIS_NEVER_EXPORTED', status: 'draft', pov: 'SECRET_POV', tags: ['SECRET_TAG'] },
        { at: 1, title: 'SECRET_RAIN_TITLE', synopsis: 'SECRET_RAIN_NOTES', status: 'final' },
      ];

      const runOutputs = (book: Record<string, unknown>) => {
        const st = stateFromBook(c, book);
        c.setState(st);
        const epub = c.api.epubFiles();
        const md = c.api.buildMarkdown();
        const html = c.api.buildStandaloneHtml();
        const aloud = c.api.raCleanText(String((st.sections[0] as Record<string, unknown>).content));
        return { epub, md, html, aloud };
      };

      const a = runOutputs(baseBook);
      const b = runOutputs(withCardsBook);

      expect(b.md).toBe(a.md);
      expect(b.html).toBe(a.html);
      expect(b.aloud).toBe(a.aloud);
      expect(b.epub.length).toBe(a.epub.length);
      for (let i = 0; i < a.epub.length; i++) {
        expect(b.epub[i]!.path).toBe(a.epub[i]!.path);
        /* The two builds run a moment apart, so dcterms:modified (stamped to the second) can differ: masked, as the
           page's own EPUB comparison and the server parity test mask it. Every other byte is compared. */
        const unstamp = (x: unknown) => (typeof x === 'string' && /\.opf$/i.test(a.epub[i]!.path) ? x.replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '') : x);
        expect(unstamp(b.epub[i]!.content)).toEqual(unstamp(a.epub[i]!.content));
      }
      expect(b.md).not.toContain('SECRET_');
      expect(b.html).not.toContain('SECRET_');
    });

    it('old books without sceneCards serialize without adding sceneCards', () => {
      const f = structuredClone(fixtures('real').find((x) => x.name === 'real/salt-road-standalone')!.book) as Record<string, unknown>;
      const { ydoc } = importBook(f);
      const exported = exportBook(ydoc);
      for (const sec of exported.sections as Record<string, unknown>[]) {
        expect('sceneCards' in sec).toBe(false);
      }
    });
  });

  describe('tag registry, olMatches, and olDeleteTag integration', () => {
    it('registers scene card tags in outline.tags, matches status/tag filters through scene cards, and removes + restores on olDeleteTag', () => {
      const book = makeBook([
        {
          id: 'ch1',
          content: 'One\n\n***\n\nTwo',
          sceneCards: [
            { at: 1, title: 'Storm', status: 'revised', tags: ['Weather', 'Climax'] },
          ],
        },
        {
          id: 'ch2',
          content: 'Calm chapter',
          status: 'todo',
        },
      ]);
      const st = stateFromBook(c, book);
      st.outline = c.api.olNormalize(book.outline, st.sections);
      c.setState(st);

      expect((st.outline as OlBook).tags.map((x) => x.name)).toEqual(['Weather', 'Climax']);
      expect(c.api.olBookSet()).toBe(true);

      // Filter by status 'revised' -> matches ch1 via its scene card
      Object.assign(c.api.olUi, { status: ['revised'], tags: [] });
      expect(c.api.olMatches(st.sections[0])).toBe(true);
      expect(c.api.olMatches(st.sections[1])).toBe(false);

      // Filter by tag 'Weather' -> matches ch1 via its scene card
      Object.assign(c.api.olUi, { status: [], tags: ['Weather'] });
      expect(c.api.olMatches(st.sections[0])).toBe(true);
      expect(c.api.olMatches(st.sections[1])).toBe(false);

      // Delete tag 'Weather' -> removed from scene card tags too
      c.api.olDeleteTag('Weather');
      expect((st.sections[0]!.sceneCards as SceneCard[])[0]!.tags).toEqual(['Climax']);
      expect((st.outline as OlBook).tags.map((x) => x.name)).toEqual(['Climax']);
    });
  });
});
