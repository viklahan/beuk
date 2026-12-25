#!/usr/bin/env node
/* Legacy Indian fonts to Unicode, from the command line.

     node tools/legacy-rescue.mjs <file.pdf|file.docx> [--out text.txt] [--report report.json] [--fonts <file|folder>]
          [--pages 1-20]

   The text goes to --out, or to standard output. Words it is unsure of stand in ⟦ ⟧. --fonts names the book's own font
   files for a Word file that does not carry them; a folder called <file>.fonts beside the file is found by itself. */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join, basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const out = opt("--out"), report = opt("--report"), fontsAt = opt("--fonts"), dump = opt("--dump"), pages = opt("--pages");
const file = args[0];
if (!file || !existsSync(file)) {
  console.error("usage: node tools/legacy-rescue.mjs <file.pdf|file.docx> [--out text.txt] [--report report.json] [--fonts <file|folder>]");
  process.exit(2);
}
const load = (p) => tsImport(join(root, "src/legacy", p), import.meta.url);
const bytes = (p) => new Uint8Array(readFileSync(p));
const [{ rescue }, { ShapeReader }, { LanguageModel }] = await Promise.all([load("index.ts"), load("shape.ts"), load("language.ts")]);
const data = join(root, "src/legacy/data");
const reader = new ShapeReader(bytes(process.env.LEGACY_SHAPES ?? join(data, "shapes.net")));
const models = ["hi", "mr"].map((l) => new LanguageModel(l, bytes(join(data, l + ".lm"))));

const input = bytes(file);
let doc;
if (input[0] === 0x25 && input[1] === 0x50) {
  const dir = join(root, "client/assets/vendor/pdfjs-6.4.299");
  await import(join(dir, "pdf.worker.min.mjs"));
  await import(join(dir, "pdf.min.mjs"));
  const { readPdf } = await load("pdf.ts");
  doc = await readPdf(globalThis.pdfjsLib, input, pages ? { from: +pages.split("-")[0], to: +(pages.split("-")[1] ?? pages) } : undefined);
} else if (input[0] === 0x50 && input[1] === 0x4b) {
  const { readDocx } = await load("docx.ts");
  const beside = fontsAt ?? join(dirname(file), basename(file, extname(file)) + ".fonts");
  const files = !existsSync(beside) ? [] : statSync(beside).isDirectory() ? readdirSync(beside).filter((f) => /\.(ttf|otf|ttc)$/i.test(f)).map((f) => join(beside, f)) : [beside];
  doc = await readDocx(input, files.map((f) => ({ name: basename(f, extname(f)), data: bytes(f) })));
} else {
  console.error("only PDF and .docx files are read; an old .doc or .rtf must be saved as .docx or PDF first");
  process.exit(2);
}
const result = rescue(doc, reader, models);
if (out) writeFileSync(out, result.text); else process.stdout.write(result.text);
if (dump) writeFileSync(dump, JSON.stringify(result.solution));
if (report) writeFileSync(report, JSON.stringify({ file: basename(file), words: result.words, unsure: result.unsure, language: result.solution.language, notes: doc.notes, fonts: result.solution.fonts, codes: result.solution.codes.filter((c) => !c.fixed).map(({ candidates, ...c }) => c) }, null, 1));
