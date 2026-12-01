import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadEpubClosure, reachableDeclarations, EPUB_CLOSURE } from '../src/book/epub/closure.js';
import { epubState } from '../src/book/epub/state.js';
import {
  formatFrameAsContainer,
  renderBookMarkdown,
  renderBookPlainText,
  resolveBookForExport,
} from '../src/book/generators/resolve.js';
import { readBook } from '../src/book/read.js';
import type { BookV1 } from '../src/book/schema.js';
import { readZip, validateEpub } from '../src/housekeeping/packages.js';
import { generateDeterministic } from '../studio/src/generators/deterministic.js';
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

  const frameBlock = formatFrameAsContainer(frame);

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
      bindings: { 'char-hero': boundName.id },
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

test('EPUB builder resolves Covenant bindings, renders chapter epigraphs and insert frames, and passes validateEpub', async () => {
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

  // Bound Covenant character name replaces PlaceholderHero across chapter headings & prose.
  assert.equal(combinedXhtml.includes('PlaceholderHero'), false, 'raw placeholder character name should be replaced');
  assert.ok(combinedXhtml.includes(boundName.display), 'bound name must appear in EPUB XHTML');

  // Epigraph renders beneath the chapter title with attribution.
  assert.ok(combinedXhtml.includes('class="chapter-epigraph'), 'chapter epigraph blockquote must render');
  assert.ok(combinedXhtml.includes(epigraph.text), 'epigraph text must appear in EPUB XHTML');
  assert.ok(combinedXhtml.includes(epigraph.attributedTo), 'epigraph attribution must appear in EPUB XHTML');

  // Inserted frame renders via existing `insert` container class.
  assert.ok(combinedXhtml.includes('class="insert'), 'document frame must render via insert container');
  assert.ok(combinedXhtml.includes(frame.fields[0]!.label), 'frame field label must appear in EPUB XHTML');
});

test('Markdown and Plain Text exports resolve bindings, include epigraphs, and render frames as labelled lines', () => {
  const { book, boundName, epigraph, frame } = buildFixtureBook();
  const resolved = resolveBookForExport(book);

  assert.equal(resolved.sections[0]!.title, `${boundName.display} at the Quay`);
  assert.equal(resolved.sections[0]!.content.includes('PlaceholderHero'), false);
  assert.ok(resolved.sections[0]!.content.includes(boundName.display));

  const md = renderBookMarkdown(book);
  assert.equal(md.includes('PlaceholderHero'), false);
  assert.ok(md.includes(boundName.display));
  assert.ok(md.includes(`> ${epigraph.text}`));
  assert.ok(md.includes(`— ${epigraph.attributedTo}`));
  assert.ok(md.includes(`${frame.fields[0]!.label}: ${frame.fields[0]!.value}`));
  assert.equal(md.includes(':::'), false, 'markdown fallback must not leak raw container fences');

  const txt = renderBookPlainText(book);
  assert.equal(txt.includes('PlaceholderHero'), false);
  assert.ok(txt.includes(boundName.display));
  assert.ok(txt.includes(`“${epigraph.text}”`));
  assert.ok(txt.includes(`— ${epigraph.attributedTo}`));
  assert.ok(txt.includes(`${frame.fields[0]!.label}: ${frame.fields[0]!.value}`));
  assert.equal(txt.includes(':::'), false, 'plain text export must not leak raw container fences');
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
