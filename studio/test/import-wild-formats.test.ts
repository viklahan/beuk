// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { docx, epub, importFile, odt, oh, op, page, rtfDoc, rtfH, rtfP, setupImport, wp, xml, type Got, type Sec } from './import-given';

/* Files from the wild (the import-repair prompt's §D and §E, measured 2026-12-09 on Valhalla's seed-42 set, the
   same manuscript in seven formats): bugs of the normal import, with no repair asked for. Each test makes a small
   invented book in every format the bug was seen in and reads it with 1.0's own readImportFile. V's rulings of
   2026-12-08 apply: Beuk keeps what the writer gives it (soft hyphens kept, a .md file follows the file's look,
   superscript, subscript and strikethrough carried as marks). Every text here is made up for the test. */

const TITLE = 'THE LANTERN QUAY';
const BY = 'by I. M. Invented';
const BODY = 'The tide came in over the stones, and the quay lamps were lit one by one along the harbour wall.';

/** A book's front pages and two chapters, in each format, with the front lines given. */
async function book(fmt: string, front: string[]): Promise<Got> {
  const ch = [['Chapter 1: The First Lamp', BODY], ['Chapter 2: The Second Lamp', BODY]];
  if (fmt === 'docx') return importFile('b.docx', await docx([TITLE, BY, ...front].map((s) => wp(s)).join('') + ch.map(([h, b]) => wp(h!, true) + wp(b!)).join('')), '');
  if (fmt === 'odt') return importFile('b.odt', await odt([TITLE, BY, ...front].map(op).join('') + ch.map(([h, b]) => oh(h!) + op(b!)).join('')), '');
  if (fmt === 'rtf') return importFile('b.rtf', null, rtfDoc([TITLE, BY, ...front].map(rtfP).join('') + ch.map(([h, b]) => rtfH(h!) + rtfP(b!)).join('')));
  const p = (s: string) => '<p>' + xml(s) + '</p>';
  if (fmt === 'html') return importFile('b.html', null, page([TITLE, BY, ...front].map(p).join('') + ch.map(([h, b]) => '<h1>' + xml(h!) + '</h1>' + p(b!)).join('')));
  if (fmt === 'epub') return importFile('b.epub', await epub([{ title: 'Title', body: [TITLE, BY, ...front].map(p).join('') }, ...ch.map(([h, b]) => ({ title: h!, body: '<h1>' + xml(h!) + '</h1>' + p(b!) }))]), '');
  const md = fmt === 'md';
  const text = [TITLE, BY, ...front].join('\n\n') + '\n\n' + ch.map(([h, b]) => (md ? '# ' : '') + h + '\n\n' + b).join('\n\n') + '\n';
  return importFile('b.' + fmt, null, text);
}
const ofType = (g: Got, type: string): Sec[] => g.secs.filter((s) => s.type === type);
/** the book's sections in one line, for a red's message */
const shape = (g: Got) => JSON.stringify(g.secs.map((s) => [s.type, s.title, String(s.content || '').slice(0, 50)]));
const FORMATS = ['docx', 'odt', 'rtf', 'html', 'epub', 'md', 'txt'];

beforeAll(async () => {
  await setupImport('wild-formats');
}, 180_000);

describe('D1: a copyright line written with (c) is the copyright page, never the Dedication', () => {
  for (const fmt of FORMATS)
    it(fmt, async () => {
      const g = await book(fmt, ['Copyright (c) 2026 by I. M. Invented', 'All rights reserved.', 'First Edition']);
      // (an empty Dedication is the new book's own page, there before the import)
      expect(ofType(g, 'dedication').map((s) => String(s.content || '').trim()).filter(Boolean), shape(g)).toEqual([]);
      const cp = ofType(g, 'copyright').map((s) => String(s.content)).join('\n');
      expect(cp).toContain('Copyright (c) 2026 by I. M. Invented');
      expect(cp).toContain('All rights reserved.');
    }, 60_000);
});
