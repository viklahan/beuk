import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sanitizeHtml } from '../src/shares/sanitize.js';
import { renderSnapshot } from '../src/shares/render.js';
import { renderReaderPage } from '../src/shares/reader.js';

/* BEUK:tracking (V, 2026-12-10; docs/superpowers/specs/2026-12-10-letter-spacing-design.md) — letter spacing on
   chosen words, stored as "{trk:STEP|WORDS}", is set on the beta-reader's copy as the studio sets it: a span classed by
   its step, kept by the sanitiser, its spacing in the page's own CSS. "\{trk:" is the writer's characters. A share
   without a span is set exactly as before. Every text here is made up. */

const BS = String.fromCharCode(92);
const doc = (content: string) => ({
  meta: { title: 'Spaced', author: 'A. Writer', language: 'en' },
  sections: [{ id: 'sec-t', kind: 'body', type: 'chapter', number: '1', title: 'Spaced', content }],
});
const html = (content: string): string => sanitizeHtml(renderSnapshot(doc(content), 'x').snapshot.sections.map((s) => s.html).join(''));
const page = (content: string): string => {
  const { snapshot } = renderSnapshot(doc(content), 'x');
  return renderReaderPage({ nonce: 'n', token: 'tok', snapshot, chapter: 0, allowComments: false, readerNameRequired: false, lang: 'en' });
};

test('render unit: each step is a span classed by its step, kept by the sanitiser, with no style and no syntax', () => {
  for (const k of ['tight', 'snug', 'open', 'wide', 'display']) {
    const h = html('A {trk:' + k + '|two words} here.');
    assert.match(h, new RegExp('A <span class="trk trk-' + k + '">two words</span> here\\.'), k);
    assert.equal(h.includes('{trk'), false, k);
    assert.equal(h.includes('style='), false, k);
  }
});

test('render unit: nesting, the escape, malformed forms, a crossing span', () => {
  assert.match(html('{trk:wide|**a** *b* <s>c</s>}'), /<span class="trk trk-wide"><strong>a<\/strong> <em>b<\/em> <s>c<\/s><\/span>/);
  assert.match(html('**{trk:open|a}**'), /<strong><span class="trk trk-open">a<\/span><\/strong>/);
  const esc = html('Typed ' + BS + '{trk:wide|x} as words.');
  assert.match(esc, /Typed \{trk:wide\|x\} as words\./);
  assert.equal(esc.includes(BS), false, 'a backslash was set');
  for (const t of ['{trk:huge|x}', '{trk:wide|}', '{trk:wide|a{b}']) assert.equal(html(t).includes('class="trk'), false, t);
  assert.match(html('{trk:wide|a *b} c*'), /\{trk:wide\|a <em>b\} c<\/em>/);
  // a note mark inside the span is still the note's
  assert.match(html('{trk:wide|x[^1]}\n\n[^1]: A note.'), /<span class="trk trk-wide">x<a class="noteref"[^>]*><sup>\[1\]<\/sup><\/a><\/span>/);
});

test('reader page: the spacing rules ride only on a page that holds a span; any other page is as it was', () => {
  const spaced = page('A {trk:wide|wide} word.');
  assert.match(spaced, /\.rd-page \.trk-wide\{letter-spacing:\.12em\}/);
  assert.match(spaced, /\.rd-page \.trk-tight\{letter-spacing:-\.02em\}/);
  const plain = page('A plain word, and ' + BS + '{trk:wide|x} typed.');
  assert.equal(plain.includes('trk-'), false);
  assert.equal(plain, page('A plain word, and ' + BS + '{trk:wide|x} typed.'));
});
