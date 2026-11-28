import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ARC_META_PROPERTY, ARC_OPF_PREFIX, StampError, stampEpub } from '../src/arc/stamp.js';
import { studioEpub } from '../src/book/epub/build.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import { BookV1 } from '../src/book/schema.js';
import { readZip, validateEpub } from '../src/housekeeping/packages.js';
import { renderSnapshot } from '../src/shares/render.js';
import { fixturePath } from './book-fixtures.js';

/* An imported advance review copy stays one (design 2026-11-28, V's option "B"), server side. The import itself is
   1.0's code and is tested through it (studio/test/import-arc-copy.test.ts: a real stamped build imported, exported
   again in every format, imported again; every other EPUB imports as main did). Here: the book format keeps the
   reader's id (meta.arcRecipient), the server's own EPUB build writes it back under the prefix the stamp declares,
   the reading copy (/read) prints the stamp line, and the stamp still refuses a copy that names a reader. */

type Rec = Record<string, unknown>;
type Sec = { type: string; content: string };
const ID = 'pub_ABCDEFGH12';
const LINE = 'Advance Review Copy prepared for Ada Reader (ada@example.com)';
const RIGHTS = 'Copyright © 2026 April Carooke. All rights reserved.';
const OPF = 'OEBPS/package.opf';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const lantern = (): Rec & { meta: Rec; sections: Sec[] } =>
  (JSON.parse(readFileSync(fixturePath('real', 'lantern-coast-book-one.json'), 'utf8')) as { book: Rec & { meta: Rec; sections: Sec[] } }).book;
/** real/lantern-coast-book-one as an ARC copy comes in: the id, and the stamp line first on its copyright page. */
function arcBook(): Rec & { meta: Rec; sections: Sec[] } {
  const b = lantern();
  b.meta.arcRecipient = ID;
  b.sections.find((s) => s.type === 'copyright')!.content = LINE + '\n\n' + RIGHTS;
  return b;
}
async function build(raw: unknown): Promise<Buffer> {
  const read = readBook(raw);
  assert.equal(read.status, 'ok');
  return (await studioEpub().build(epubState(read.book, read.book.exportPlatform), { lang: 'en' })).bytes;
}
const entry = (bytes: Buffer, name: string) => {
  const e = readZip(bytes).find((x) => x.name === name);
  assert.ok(e, name + ' is in the package');
  return e.data.toString('utf8');
};
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const failed = (b: Buffer) => validateEpub(readZip(b)).filter((c) => c.status !== 'pass').map((c) => c.id);

let arcEpub: Buffer;
let plainEpub: Buffer;
before(async () => {
  arcEpub = await build(arcBook());
  const plain = lantern();
  plain.sections.find((s) => s.type === 'copyright')!.content = LINE + '\n\n' + RIGHTS;
  plainEpub = await build(plain);
});

test('the book format keeps meta.arcRecipient: a read, a second read, the schema', () => {
  const first = readBook(arcBook());
  assert.equal(first.status, 'ok');
  assert.equal((first.book.meta as Rec).arcRecipient, ID);
  assert.equal(first.warnings.filter((w) => w.path.includes('arcRecipient')).length, 0);
  const again = readBook(JSON.parse(JSON.stringify(first.book)));
  assert.equal((again.book.meta as Rec).arcRecipient, ID);
  assert.ok(BookV1.safeParse(first.book).success, 'the schema takes it');
  /* a book without it reads without it */
  assert.equal(Object.hasOwn(readBook(lantern()).book.meta, 'arcRecipient'), false);
  /* a value that is not a string is not usable: removed from the book, kept in preserved[], and said */
  const bad = lantern();
  bad.meta.arcRecipient = 42;
  const r = readBook(bad);
  assert.equal(Object.hasOwn(r.book.meta, 'arcRecipient'), false);
  assert.deepEqual(r.preserved.filter((p) => p.path === 'meta.arcRecipient'), [{ path: 'meta.arcRecipient', raw: 42, used: undefined }]);
  assert.ok(r.warnings.some((w) => w.path === 'meta.arcRecipient'));
});

test("the server's EPUB build writes the id back once, under the prefix the stamp declares; nothing else in the package moves", () => {
  const opf = entry(arcEpub, OPF);
  assert.match(opf, /<package [^>]*\bprefix="beuk: https:\/\/beuk\.studio\/ns\/arc#"/);
  assert.equal(count(opf, `prefix="${ARC_OPF_PREFIX}"`), 1);
  assert.equal(count(opf, `<meta property="${ARC_META_PROPERTY}">${ID}</meta>`), 1);
  assert.ok(opf.indexOf(ARC_META_PROPERTY) < opf.indexOf('</metadata>'), 'inside <metadata>');
  /* the same book without the id: its package has neither, and is otherwise the same package */
  const plainOpf = entry(plainEpub, OPF);
  assert.equal(plainOpf.includes('beuk:'), false);
  assert.equal(plainOpf.includes('prefix='), false);
  const untimed = (s: string) => s.replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '');
  assert.equal(untimed(opf).replace(` prefix="${ARC_OPF_PREFIX}"`, '').replace(`    <meta property="${ARC_META_PROPERTY}">${ID}</meta>\n`, ''), untimed(plainOpf));
  for (const e of readZip(arcEpub)) if (e.name !== OPF) assert.ok(e.data.equals(readZip(plainEpub).find((x) => x.name === e.name)!.data), e.name + ' is the same');
  /* the copyright page is the book's own text: the stamp line first */
  const page = entry(arcEpub, 'OEBPS/Text/copyright.xhtml');
  assert.match(page, /<div class="copyright"><p[^>]*>Advance Review Copy prepared for Ada Reader \(ada@example\.com\)<\/p>/);
  assert.deepEqual(failed(arcEpub), failed(plainEpub), "Beuk's own package checks: as valid as the same book without the id");
});

test("the studio's code names the same prefix and property as the stamp (one source of truth, two languages)", () => {
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  assert.equal(/const ARC_OPF_PREFIX = "([^"]*)";/.exec(html)?.[1], ARC_OPF_PREFIX);
  assert.equal(/const ARC_META_PROPERTY = "([^"]*)";/.exec(html)?.[1], ARC_META_PROPERTY);
});

test('a copy that already names its reader is not stamped again (kept, controller ruling 2026-11-28)', async () => {
  await assert.rejects(stampEpub(arcEpub, { name: 'Bea Reader', email: 'bea@example.com', publicId: 'pub_ZZZZZZZZ99', lang: 'en' }), StampError);
  // (the ARC panel refuses to start an ARC for such a book: tests/arc-campaign.test.ts)
});

test('the reading copy (/read) prints the stamp line: it renders the copyright text the book holds', () => {
  const { snapshot } = renderSnapshot(arcBook(), 'The Lantern Coast');
  const cp = snapshot.sections.filter((s) => s.type === 'copyright');
  assert.equal(cp.length, 1);
  assert.match(cp[0]!.html, /<p[^>]*>Advance Review Copy prepared for Ada Reader \(ada@example\.com\)<\/p>/);
  assert.ok(cp[0]!.html.indexOf('Advance Review Copy') < cp[0]!.html.indexOf('All rights reserved'));
});
