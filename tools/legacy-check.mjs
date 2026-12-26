#!/usr/bin/env node
/* The final check of a book rescued from a legacy Indian font: every recovered letter is set again in open fonts and held
   against the drawing in the file. It knows no answer; it says which letters look more like others.

     node tools/legacy-check.mjs <file.pdf|file.docx> [--fonts <file|folder>] [--json result.json]

   Prints one line per page (a Word file has no pages: parts of 300 words) with the words that do not match, then the
   letters behind them. src/legacy-check does the work, the same as in the studio's import. Exit code 0 when the check ran, whatever it
   found; 1 when the file could not be read; 2 for a wrong call. */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { tsImport } from "tsx/esm/api";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args.splice(i, 2)[1]; };
const fontsAt = opt("--fonts"), json = opt("--json"), file = args[0];
if (!file || !existsSync(file)) { console.error("usage: node tools/legacy-check.mjs <file.pdf|file.docx> [--fonts <file|folder>] [--json result.json]"); process.exit(2); }
const load = (p) => tsImport(join(root, "src", p), import.meta.url);
const bytes = (p) => new Uint8Array(readFileSync(p)), data = join(root, "src/legacy/data");
const [{ rescueFile }, { FACES, PDFJS }, { penOf }, { ShapeReader }, { LanguageModel }, { readPdf }] = await Promise.all(["legacy-import/index.ts", "legacy-import/parts.ts", "legacy-check/pen.ts", "legacy/shape.ts", "legacy/language.ts", "legacy/pdf.ts"].map(load));

const input = bytes(file), kind = input[0] === 0x25 && input[1] === 0x50 ? "pdf" : input[0] === 0x50 && input[1] === 0x4b ? "docx" : null;
if (!kind) { console.error("only PDF and .docx files are read"); process.exit(1); }
const beside = fontsAt ?? join(dirname(file), basename(file, extname(file)) + ".fonts");
const files = !existsSync(beside) ? [] : statSync(beside).isDirectory() ? readdirSync(beside).filter((f) => /\.(ttf|otf|ttc)$/i.test(f)).map((f) => join(beside, f)) : [beside];
let r;
try {
  r = await rescueFile(kind, input, 1, {
    reader: new ShapeReader(bytes(join(data, "shapes.net"))), models: ["hi", "mr"].map((l) => new LanguageModel(l, bytes(join(data, l + ".lm")))),
    fonts: files.map((f) => ({ name: basename(f, extname(f)), data: bytes(f) })),
    pens: async () => FACES.map((f, i) => { if (!GlobalFonts.registerFromPath(join(root, "client/assets", f), "BeukCheck" + i)) throw new Error("the font " + f + " could not be opened"); return penOf(createCanvas, "BeukCheck" + i); }),
    readPdf: async (b) => { for (const f of PDFJS) await import(pathToFileURL(join(root, "client/assets", f)).href); return readPdf(globalThis.pdfjsLib, b); },
  });
} catch (e) { console.error(`${basename(file)}: could not be read (${e.message})`); process.exit(1); }
if (r.state !== "read") {
  console.error(r.state === "none" ? "no text in a legacy font" : r.why === "nofont" ? `its font (${r.fonts.join(", ")}) is not in the file` : `its letters (${r.fonts.join(", ")}) made no words`);
  process.exit(1);
}
if (json) { const { docx, runs, ...rest } = r; writeFileSync(json, JSON.stringify(rest, null, 1)); }
if (r.checked !== "yes") { console.error("the check could not run"); process.exit(1); }
for (const p of r.check.pages) {
  const n = new Map();
  for (const m of p.misfits) n.set(m.word, (n.get(m.word) ?? 0) + 1);
  console.log(`${kind === "pdf" ? "page" : "part"} ${p.page}: ${p.words} words, ${p.misfits.length} do not match${p.unseen ? `, ${p.unseen} not compared (no drawing in the file)` : ""}${n.size ? ": " + [...n].map(([w, k]) => w + (k > 1 ? ` ×${k}` : "")).join(", ") : ""}`);
}
for (const d of r.check.doubted) console.log(`  ${d.letter} looks more like ${d.like} (${d.font}, ${d.count} times, by ${d.margin})`);
console.log(`${r.check.words} words, ${r.check.misfits} do not match, ${r.check.unseen} not compared; the converter itself is unsure of ${r.unsure}`);
