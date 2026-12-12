import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadEpubClosure, reachableDeclarations, EPUB_CLOSURE } from '../src/book/epub/closure.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import type { BookV1 } from '../src/book/schema.js';
import { readZip, validateEpub } from '../src/housekeeping/packages.js';
import { generateDeterministic } from '../studio/src/generators/deterministic.js';
import { formatFrameAsContainer } from '../studio/src/generators/frames.js';
import type { EpigraphItem, FrameItem, NameItem } from '../src/generators/types.js';

const STUDIO_PATH = path.resolve(import.meta.dirname, '..', 'client', 'index.html');
const CLIENT_DIR = path.resolve(import.meta.dirname, '..', 'client');
const STUDIO_HTML = readFileSync(STUDIO_PATH, 'utf8');

function buildFixtureBook(): { book: BookV1; boundName: NameItem; epigraph: EpigraphItem; frame: FrameItem } {
  const [boundName] = generateDeterministic({
    kind: 'names',
    count: 1,
    language: 'en',
    nameKind: 'person',
    gender: 'f',
    seed: 'builder-name-1',
  }).items as NameItem[];
  const [epigraph] = generateDeterministic({
    kind: 'epigraphs',
    count: 1,
    language: 'en',
    seed: 'builder-ep-1',
  }).items as EpigraphItem[];
  const [frame] = generateDeterministic({
    kind: 'frames',
    count: 1,
    language: 'en',
    frameKind: 'telegram',
    era: '1920s',
    seed: 'builder-frame-1',
  }).items as FrameItem[];

  const frameBlock = formatFrameAsContainer(frame, 'Telegram');

  const res = readBook({
    version: 1,
    meta: { title: 'The Salt Ledger', author: 'J. Tester', lang: 'en' },
    bible: {
      entries: [
        { id: 'char-hero', kind: 'character', name: 'PlaceholderHero', notes: 'Lead navigator' },
      ],
    },
    generated: {
      names: [boundName],
      epigraphs: [epigraph],
      frames: [frame],
    },
    sections: [
      {
        id: 'sec-ch1',
        type: 'chapter',
        title: 'PlaceholderHero at the Quay',
        included: true,
        epigraph: { text: epigraph.text, attributedTo: epigraph.attributedTo },
        content: `PlaceholderHero studied the tide chart.\n\n${frameBlock}`,
      },
      {
        id: 'sec-ch2',
        type: 'chapter',
        title: 'Second Crossing',
        included: true,
        content: 'Later that evening, PlaceholderHero signed the log.',
      },
    ],
  });
  assert.equal(res.status, 'ok');
  return { book: res.book, boundName, epigraph, frame };
}

test('EPUB closure covers every declaration reachable from EPUB_ROOTS after Generators edits', () => {
  const reached = reachableDeclarations(STUDIO_HTML);
  const declared = new Set(EPUB_CLOSURE);
  const missing = reached.filter((name) => !declared.has(name));
  assert.deepEqual(missing, [], `EPUB_CLOSURE is missing: ${missing.join(', ')}`);
});

test('EPUB builder prints the manuscript as it is, renders chapter epigraphs and insert frames, and passes validateEpub', async () => {
  const { book, boundName, epigraph, frame } = buildFixtureBook();
  const sandbox = loadEpubClosure(STUDIO_HTML, CLIENT_DIR);
  const state = epubState(book, 'generic');

  const { bytes, filename } = await sandbox.build(state, { lang: 'en' });
  assert.ok(bytes.length > 500);
  assert.ok(filename.endsWith('.epub'));

  const entries = readZip(bytes);
  const checks = validateEpub(entries);
  const failed = checks.filter((c) => c.status !== 'pass');
  assert.deepEqual(failed, [], `EPUB validation failures: ${failed.map((f) => `${f.id}: ${f.detail}`).join('; ')}`);

  const byName = new Map(entries.map((e) => [e.name, e.data.toString('utf8')]));
  const css = [...byName.entries()].find(([k]) => k.endsWith('.css'))?.[1] ?? '';
  assert.ok(css.includes('.chapter-epigraph'), 'stylesheet must define .chapter-epigraph');

  const xhtmls = [...byName.entries()].filter(([k]) => k.endsWith('.xhtml')).map(([, v]) => v);
  const combinedXhtml = xhtmls.join('\n');

  // The EPUB prints the manuscript: an accepted name is never put in a character's place at export (V's ruling A).
  assert.ok(combinedXhtml.includes('tide chart.') && combinedXhtml.includes('PlaceholderHero signed the log.') && combinedXhtml.includes('PlaceholderHero at the Quay'), "the manuscript's own words (a chapter's first letters may sit in a drop cap's markup)");
  assert.equal(combinedXhtml.includes(boundName.display), false, "an accepted name is not printed in a character's place");

  // Epigraph renders beneath the chapter title with attribution.
  assert.ok(combinedXhtml.includes('class="chapter-epigraph'), 'chapter epigraph blockquote must render');
  assert.ok(combinedXhtml.includes(epigraph.text), 'epigraph text must appear in EPUB XHTML');
  assert.ok(combinedXhtml.includes(epigraph.attributedTo), 'epigraph attribution must appear in EPUB XHTML');

  // Inserted frame renders via existing `insert` container class.
  assert.ok(combinedXhtml.includes('class="insert'), 'document frame must render via insert container');
  assert.ok(combinedXhtml.includes(frame.fields[0]!.label), 'frame field label must appear in EPUB XHTML');
});

test('Book without generated items builds clean EPUB with zero epigraph markup', async () => {
  const res = readBook({
    version: 1,
    meta: { title: 'Plain Book', author: 'A. Writer', lang: 'en' },
    sections: [
      { id: 'sec-1', type: 'chapter', title: 'Chapter One', included: true, content: 'A quiet room.' },
    ],
  });
  assert.equal(res.status, 'ok');
  assert.equal('generated' in res.book, false);

  const sandbox = loadEpubClosure(STUDIO_HTML, CLIENT_DIR);
  const { bytes } = await sandbox.build(epubState(res.book, 'generic'), { lang: 'en' });
  const entries = readZip(bytes);
  const failed = validateEpub(entries).filter((c) => c.status !== 'pass');
  assert.deepEqual(failed, []);

  const combinedXhtml = entries
    .filter((e) => e.name.endsWith('.xhtml'))
    .map((e) => e.data.toString('utf8'))
    .join('\n');
  assert.equal(combinedXhtml.includes('chapter-epigraph'), false);
});
