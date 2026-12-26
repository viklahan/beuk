#!/usr/bin/env node
/* Grades how a book PDF is typeset, with the same code as the public page (src/grader/, docs/typeset-grader.md).
 *
 *   node tools/typeset-grade.mjs book.pdf            the grade and the numbers, in words
 *   node tools/typeset-grade.mjs book.pdf --json     everything, every fault with its page and box
 *
 * Reads the vendored pdf.js (client/assets/vendor/). tsx, a dev dependency, runs the TypeScript: `npm ci` first.
 * Exit code: 0 graded, 2 cannot be graded (the reason is printed), 1 failed. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const json = args.includes('--json');
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: node tools/typeset-grade.mjs book.pdf [--json]');
  process.exit(1);
}

const vendor = path.join(root, 'client/assets/vendor');
const pdfjsDir = path.join(vendor, readdirSync(vendor).find((d) => d.startsWith('pdfjs-')));
await import(pathToFileURL(path.join(pdfjsDir, 'pdf.worker.min.mjs')).href); // sets the global pdf.js looks for
const pdfjs = await import(pathToFileURL(path.join(pdfjsDir, 'pdf.min.mjs')).href);
const { gradePdfjs } = await tsImport('../src/grader/index.ts', import.meta.url);

let result;
try {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0, disableFontFace: true, fontExtraProperties: true, useSystemFonts: false }).promise;
  result = await gradePdfjs(doc, pdfjs.OPS);
} catch (err) {
  console.error(`${file}: ${err?.message ?? err}`);
  process.exit(1);
}

if (json) console.log(JSON.stringify({ file: path.basename(file), ...result }, null, 1));
else print(result);
process.exitCode = result.ok ? 0 : 2; // not exit(): into a pipe, that would cut long output short

function print(r) {
  const pct = (s) => `${s.count} of ${s.of} (${(100 * s.share).toFixed(1)}%)`;
  console.log(`== ${file}`);
  if (!r.ok) return console.log(`cannot grade: ${r.reason}: ${r.detail}`);
  const m = r.measures;
  const g = r.grade;
  console.log(`grade ${g.letter} (${g.score} of 100): ${g.parts.map((p) => `${p.key} ${p.score ?? 'not judged'}`).join(', ')}`);
  console.log(`pages ${m.pages}${m.twoUp ? ', two to a sheet' : ''}${m.columns ? ', in columns' : ''}; ${m.setting}; body ${m.body.font} ${m.body.size} pt on ${m.body.leading}; ${m.body.lines} body lines`);
  console.log(`natural word space ${m.space.em} em (from the ${m.space.from})`);
  if (m.setting === 'justified') {
    const w = m.words;
    console.log(`justified lines ${w.lines}: >1.33x ${pct(w.over133)}  >1.5x ${pct(w.over150)}  >2x ${pct(w.over200)}  worst ${w.worst.toFixed(2)}x`);
    const f = m.letters, em = (x) => `${x > 0 ? '+' : ''}${x.toFixed(3)}`, by = (x) => `${x > 0 ? '+' : ''}${(100 * x).toFixed(1)}%`;
    console.log(`  median ${w.median.toFixed(2)}x  p95 ${w.p95.toFixed(2)}x  under 0.8x ${pct(w.under80)}  tightest ${w.tightest.toFixed(2)}x`);
    console.log(`letter fit on those lines: it shows on ${pct(f.marked)}; counts as ${f.asLoose} loose lines`);
    console.log(`  opened or squeezed >0.005em ${pct(f.tracked)}  >0.010em ${pct(f.tracked10)}  from ${em(f.squeezed)} to ${em(f.opened)} em`);
    console.log(`  widened or narrowed >2% ${pct(f.scaled)}  >3% ${pct(f.scaled3)}  from ${by(f.narrowest)} to ${by(f.widest)}`);
    console.log(`  steps between neighbouring lines >0.010em or >4% ${pct(f.jumps)}${f.usual.track || f.usual.scale ? `  (measured from the book's usual ${em(f.usual.track)} em, ${by(f.usual.scale)})` : ''}`);
  }
  console.log(`hyphenated line ends ${pct(m.hyphens.ends)}  ladders of 3+ ${m.hyphens.ladders}  longest ${m.hyphens.longest}`);
  console.log(`paragraphs over a page turn ${m.turns}: widows ${m.widows.one} (2 lines: ${m.widows.two})  orphans ${m.orphans.one} (2 lines: ${m.orphans.two})`);
  console.log(`runts ${pct(m.runts)}`);
  console.log(`running pages that end short ${pct(m.short)}  facing pairs of uneven depth ${pct(m.uneven)}`);
  if (m.grid) console.log(`body lines off the baseline grid ${pct(m.grid)}`);
  for (const s of m.skipped) console.log(`not measured: ${s.what}. ${s.why}`);
  for (const f of r.faults.filter((x) => x.kind === 'loose').sort((a, b) => b.value - a.value).slice(0, 6)) console.log(`  p${f.pdfPage}${f.side ? ` ${f.side}` : ''} ${f.value.toFixed(2)}x ${f.text.slice(0, 70)}`);
}
