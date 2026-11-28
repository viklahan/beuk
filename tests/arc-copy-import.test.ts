import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isArcCopy } from '../src/arc/campaigns.js';
import { ARC_META_PROPERTY, ARC_OPF_PREFIX, ARC_PUBLIC_ID_RE, ARC_STAMP_RE, isArcCopyEpub, StampError, stampEpub, stampLineOf } from '../src/arc/stamp.js';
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

/* Controller ruling 2026-11-28 (concern 1): a book known by its line alone (an ARC copy whose package named no
   reader, so the import gave it no id) is still an ARC copy. The stamp's sentence is one rule: ARC_STAMP_RE in
   src/arc/stamp.ts, built from the stamp's own words (arc.stamp); the studio's importer holds the same rule as a
   literal (client/index.html BEUK:arccopy), and the first test here holds the two equal. */
const BEA = { name: 'Bea Reader', email: 'bea@example.com', publicId: 'pub_ZZZZZZZZ99', lang: 'en' as const };

test("the stamp's sentence is one rule: the server's, made from the stamp's own words, and the studio's are the same", async () => {
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  const lit = /const ARC_STAMP_RE = \/(.+)\/([a-z]*);/.exec(html);
  assert.ok(lit, 'the studio declares ARC_STAMP_RE');
  assert.equal(lit[1], ARC_STAMP_RE.source);
  assert.equal(lit[2], ARC_STAMP_RE.flags);
  /* it reads the line the stamp writes: the real stamp on a book with no line yet */
  const normal = lantern();
  const stamped = entry(await stampEpub(await build(normal), BEA), 'OEBPS/Text/copyright.xhtml');
  const para = /<p class="beuk-arc-stamp"[^>]*>([\s\S]*?)<\/p>/.exec(stamped)![1]!.replace(/<[^>]+>/g, '');
  assert.deepEqual(stampLineOf(para), { name: 'Bea Reader', email: 'bea@example.com' });
  /* the whole paragraph and nothing else: the name is all before the last " (" */
  assert.deepEqual(stampLineOf(LINE), { name: 'Ada Reader', email: 'ada@example.com' });
  assert.deepEqual(stampLineOf('Advance Review Copy prepared for Ann (Annie) Lee (ann@example.com)'), { name: 'Ann (Annie) Lee', email: 'ann@example.com' });
  assert.deepEqual(stampLineOf('  Advance Review Copy prepared for\n Ada   Reader (ada@example.com) '), { name: 'Ada Reader', email: 'ada@example.com' });
  for (const not of ['Note: ' + LINE, LINE + ' Thank you.', LINE.toLowerCase(), 'Advance Review Copy prepared for Ada Reader', '', RIGHTS]) assert.equal(stampLineOf(not), null, JSON.stringify(not));
});

test('a copy whose copyright page already carries the line is not stamped again (no second line), even with no id', async () => {
  assert.equal(entry(plainEpub, OPF).includes(ARC_META_PROPERTY), false, 'this copy names no reader in its package');
  await assert.rejects(stampEpub(plainEpub, BEA), (e: unknown) => e instanceof StampError && /already carries/.test(e.message));
  /* a normal book is stamped as before: its own copyright text, the sentence inside a paragraph (not the whole of
     it), and a paragraph on another page */
  const normal = lantern();
  normal.sections.find((s) => s.type === 'copyright')!.content = RIGHTS + '\n\nNote: ' + LINE + ' was the old wording.';
  const ded = normal.sections.find((s) => s.type === 'dedication')!;
  ded.content = LINE;
  const out = readZip(await stampEpub(await build(normal), BEA));
  const page = out.find((e) => e.name === 'OEBPS/Text/copyright.xhtml')!.data.toString('utf8');
  assert.equal(count(page, 'class="beuk-arc-stamp"'), 1);
  assert.ok(page.includes('Advance Review Copy prepared for <bdi>Bea Reader</bdi>'));
});

/* Whole-branch review 2026-11-28, Important 1 and 2 (controller rulings): ONE rule everywhere. A book, or an EPUB, is
   an ARC copy when it carries a reader id of the stamp's own shape, or when ANY paragraph of its copyright page (of a
   copyright section's own text) is exactly the stamp's sentence, whose bracket holds one email address. The
   campaign refusal (isArcCopy, then the built EPUB by isArcCopyEpub), the stamp's refusal (stampEpub) and the
   studio's import all read that rule. */
const WRITERS_OWN = [
  'Advance Review Copy prepared for NetGalley reviewers (uncorrected proof, not for sale)',
  'Advance Review Copy prepared for reviewers (not for resale)',
  'Advance Review Copy prepared for the press (proof@uncorrected)',
  'Advance Review Copy prepared for Ada (ada @example.com)',
  'Advance Review Copy prepared for Ada (ada@@example.com)',
  'Advance Review Copy prepared for Ada (a@b@example.com)',
  'Advance Review Copy prepared for Ada (ada@example.)',
  'Advance Review Copy prepared for Ada (ada@.example.com)',
  'Advance Review Copy prepared for Ada (@example.com)',
];

test("the sentence's bracket holds one email address, and the id has the stamp's shape: the studio's rules are the same", () => {
  for (const w of WRITERS_OWN) assert.equal(stampLineOf(w), null, w);
  assert.deepEqual(stampLineOf(LINE), { name: 'Ada Reader', email: 'ada@example.com' });
  assert.deepEqual(stampLineOf('Advance Review Copy prepared for Ann (Annie) Lee (ann+arc@mail.example.co.uk)'), { name: 'Ann (Annie) Lee', email: 'ann+arc@mail.example.co.uk' });
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  const lit = /const ARC_PUBLIC_ID_RE = \/(.+)\/([a-z]*);/.exec(html);
  assert.ok(lit, 'the studio declares ARC_PUBLIC_ID_RE');
  assert.equal(lit[1], ARC_PUBLIC_ID_RE.source);
  assert.equal(lit[2], ARC_PUBLIC_ID_RE.flags);
  for (const ok of [ID, 'a'.repeat(64), 'abc-DEF_9']) assert.equal(ARC_PUBLIC_ID_RE.test(ok), true, ok);
  for (const bad of ['x', 'a'.repeat(65), 'pub ABCDEFGH', 'pub_ABCDEF"<', '']) assert.equal(ARC_PUBLIC_ID_RE.test(bad), false, bad);
});

/** Does the real stamp refuse this build? */
const refused = async (bytes: Buffer) => stampEpub(bytes, BEA).then(() => false, (e: unknown) => { assert.ok(e instanceof StampError, String(e)); return true; });

test('one rule for a book and its EPUB: the campaign refuses exactly the books the stamp would refuse', async () => {
  const cases: { label: string; content: string; id?: unknown; arc: boolean }[] = [
    { label: 'the line first', content: LINE + '\n\n' + RIGHTS, arc: true },
    { label: 'the line as the second paragraph', content: RIGHTS + '\n\n' + LINE, arc: true },
    { label: 'the line set in italics', content: RIGHTS + '\n\n*' + LINE + '*', arc: true },
    { label: 'a valid id, no line', content: RIGHTS, id: ID, arc: true },
    { label: 'the sentence inside a longer paragraph', content: RIGHTS + '\n\nNote: ' + LINE + ' was the old wording.', arc: false },
    { label: "a writer's own ARC wording (no email)", content: WRITERS_OWN[0] + '\n\n' + RIGHTS, arc: false },
    { label: 'an id of another shape, no line', content: RIGHTS, id: 'not an id!', arc: false },
    { label: 'a normal copyright page', content: RIGHTS, arc: false },
  ];
  for (const c of cases) {
    const b = lantern();
    b.sections.find((s) => s.type === 'copyright')!.content = c.content;
    if (c.id !== undefined) b.meta.arcRecipient = c.id;
    const bytes = await build(b);
    const stamp = await refused(bytes);
    assert.equal(stamp, c.arc, c.label + ': the stamp');
    assert.equal(isArcCopyEpub(bytes), c.arc, c.label + ': the EPUB');
    assert.equal(isArcCopy(b) || isArcCopyEpub(bytes), c.arc, c.label + ': the campaign');
    // the book's own check never refuses a book the stamp would take (it only answers before the build)
    if (isArcCopy(b)) assert.equal(stamp, true, c.label + ': isArcCopy says ARC, so must the stamp');
    // an id of another shape is never written into the package
    if (c.id === 'not an id!') assert.equal(entry(bytes, OPF).includes(ARC_META_PROPERTY), false);
  }
  // the book's own check: any paragraph of an included copyright section
  const doc = (content: string, extra: Rec = {}) => ({ meta: {}, sections: [{ type: 'copyright', content, ...extra }] });
  assert.equal(isArcCopy(doc(RIGHTS + '\n\n' + LINE)), true);
  assert.equal(isArcCopy(doc(RIGHTS + '\n\n' + LINE, { included: false })), false, 'a copyright page left out of the book is not in its EPUB');
  assert.equal(isArcCopy(doc(WRITERS_OWN[0])), false);
  assert.equal(isArcCopy({ meta: { arcRecipient: 'x' }, sections: [] }), false, 'an id of another shape is not an id');
});
