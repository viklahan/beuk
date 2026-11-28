/* Tests only (studio/test/import-arc-copy.test.ts runs it): the real server EPUB build of committed real books
   (tests/fixtures/books/real), as POST /api/epub and an ARC campaign build them (src/book/epub: readBook, epubState,
   studioEpub().build), and the real ARC stamp (src/arc/stamp.ts stampEpub) on that build, for one made-up reader.

   It runs in a child process under the server's own loader (`node --import tsx`, from the repository root): the build
   runs the studio's code in a worker thread, and a worker vitest starts cannot load the server's .ts modules.

   Usage: node --import tsx studio/test/arc-copy-epubs.ts <outDir> <fixture name>[+<variant>]...
   Writes <outDir>/<name>.epub (the build) and <outDir>/<name>-arc.epub (the build, stamped), where <name> is the
   argument as given. A variant first sets the book's copyright text (VARIANTS). Prints nothing. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stampEpub, type ArcStamp } from '../../src/arc/stamp.js';
import { studioEpub } from '../../src/book/epub/build.js';
import { epubState } from '../../src/book/epub/state.js';
import { readBook } from '../../src/book/read.js';

/** The made-up reader every stamped copy here is for. */
export const ARC_READER: ArcStamp = { name: 'Ada Reader', email: 'ada@example.com', publicId: 'pub_ABCDEFGH12', lang: 'en' };

const REAL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'tests', 'fixtures', 'books', 'real');

/** A copyright text a test sets before the build (the book must have a copyright section). */
export const VARIANTS: Record<string, string> = {
  /* a writer's own ARC wording, with no email in its bracket: no stamp line (whole-branch review, Important 2) */
  netgalley: 'Advance Review Copy prepared for NetGalley reviewers (uncorrected proof, not for sale)\n\nCopyright © 2026 April Carooke. All rights reserved.',
};

async function main(): Promise<void> {
  const [out, ...names] = process.argv.slice(2);
  if (!out || !names.length) throw new Error('usage: arc-copy-epubs.ts <outDir> <fixture name>[+<variant>]...');
  mkdirSync(out, { recursive: true });
  for (const name of names) {
    const [fixture, variant] = name.split('+') as [string, string | undefined];
    const raw = (JSON.parse(readFileSync(path.join(REAL, fixture + '.json'), 'utf8')) as { book: { sections: { type: string; content: string }[] } }).book;
    if (variant) {
      const text = VARIANTS[variant];
      const cp = raw.sections.find((s) => s.type === 'copyright');
      if (text === undefined || !cp) throw new Error(`${name}: no such variant, or the book has no copyright section`);
      cp.content = text;
    }
    const read = readBook(raw);
    if (read.status !== 'ok') throw new Error(`${name}: readBook says ${read.status}`);
    const built = await studioEpub().build(epubState(read.book, read.book.exportPlatform), { lang: 'en' });
    writeFileSync(path.join(out, name + '.epub'), built.bytes);
    writeFileSync(path.join(out, name + '-arc.epub'), await stampEpub(built.bytes, ARC_READER));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
