import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { LanguageModel } from "../src/legacy/language.js";
import { unzip } from "../src/legacy/docx.js";
import { rescue } from "../src/legacy/index.js";
import { readPdf } from "../src/legacy/pdf.js";
import { ShapeReader } from "../src/legacy/shape.js";
import { check } from "../src/legacy-check/index.js";
import { syllablesOf, wordsOf } from "../src/legacy-check/cut.js";
import type { Pen } from "../src/legacy-check/judge.js";
import { leanOf } from "../src/legacy-check/match.js";
import { penOf } from "../src/legacy-check/pen.js";
import { doubtOf } from "../src/legacy-check/verdict.js";
import { openDocx } from "../src/legacy-import/docx.js";
import { rescueFile, type Env } from "../src/legacy-import/index.js";
import { FACES, PDFJS } from "../src/legacy-import/parts.js";
import { GAP, placeWords } from "../src/legacy-import/words.js";
import { replaceInZip } from "../src/legacy-import/zip.js";
// @ts-expect-error — a plain ES module, no type declarations
import { generate } from "../tools/legacy-import/build.mjs";
import { book, CHAPTERS, FONT, headOf, legacyDocx, legacyPdf, lines, NOTE, zip } from "./legacy-fixture.js";

/*
 * Books typed in old Indian fonts on their way into Beuk (src/legacy-import, src/legacy-check). The book is made for
 * these tests (tests/legacy-fixture.ts): an open font's letters on scrambled codes, a text of our own. A pass says the
 * machinery works; it is no measurement on real books.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bytes = (p: string) => new Uint8Array(readFileSync(join(root, p)));
const pens = FACES.map((f, i): Pen => { assert.ok(GlobalFonts.registerFromPath(join(root, "client/assets", f), "LegacyTest" + i), f); return penOf(createCanvas as never, "LegacyTest" + i); });
const env: Env = {
  reader: new ShapeReader(bytes("src/legacy/data/shapes.net")), models: ["hi", "mr"].map((l) => new LanguageModel(l, bytes(`src/legacy/data/${l}.lm`))), pens: async () => pens,
  readPdf: async (b) => { for (const f of PDFJS) await import(pathToFileURL(join(root, "client/assets", f)).href); return readPdf((globalThis as { pdfjsLib?: unknown }).pdfjsLib, b); },
};
const text = async (docx: Uint8Array, part = "word/document.xml") => new TextDecoder().decode((await unzip(docx)).get(part));
const said = (xml: string) => [...xml.matchAll(/<w:p>([\s\S]*?)<\/w:p>/g)].map((m) => [...m[1].matchAll(/<w:t[^>]*>([^<]*)/g)].map((t) => t[1]).join("").trim()).filter(Boolean);

test("a Word file: its words come back in Unicode where they stood, headings, bold, note and English line as they were", async () => {
  const before = legacyDocx(), r = await rescueFile("docx", before, 0.7, env);
  assert.equal(r.state, "read");
  assert.equal(r.language, "hi");
  assert.deepEqual(r.fonts, [FONT]);
  const xml = await text(r.docx!), old = await text(before);
  const want = [headOf(CHAPTERS[0]), ...lines.slice(0, 5), "Printed at the old press, 1987.", headOf(CHAPTERS[1]), ...lines.slice(5)];
  assert.deepEqual(said(xml), want);
  assert.deepEqual(said(await text(r.docx!, "word/footnotes.xml")), [NOTE], "the note is rescued too");
  const bare = (x: string) => x.replace(/(<w:t[^>]*>)[^<]*/g, "$1");
  assert.equal(bare(xml), bare(old), "nothing but letters changed");
  assert.equal(xml.match(/<w:b\/>[\s\S]*?<w:t[^>]*>([^<]*)/)?.[1], lines[1].split(" ")[2], "the bold word is the bold word");
  const a = await unzip(before), b = await unzip(r.docx!);
  assert.deepEqual([...b.keys()].sort(), [...a.keys()].sort());
  for (const n of a.keys()) if (!/document\.xml$|footnotes\.xml$/.test(n)) assert.deepEqual(b.get(n), a.get(n), n);
});

test("a PDF: its lines come back in Unicode at their places, large headings large", async () => {
  const r = await rescueFile("pdf", legacyPdf(), 0.7, env);
  assert.equal(r.state, "read");
  const heads = r.runs!.filter((o) => o.size > 20);
  assert.deepEqual(heads.map((h) => [h.page, h.s]), CHAPTERS.map((c, i) => [i + 1, headOf(c)]));
  const body = r.runs!.filter((o) => o.size < 20 && o.size > 12);
  assert.equal(body.map((o) => o.s).join(" "), lines.join(" "));
  assert.ok(body.every((o) => o.x >= 71 && o.x + o.w < 540 && o.y > 50 && o.y < 700 && o.w > 5));
  assert.ok(r.runs!.some((o) => o.s === "2" && o.page === 2), "the page number, in its ordinary font");
});

test("what cannot be read is refused, and what is no old font is left alone", async () => {
  const none = await rescueFile("docx", legacyDocx(false), 0.7, env);
  assert.deepEqual([none.state, none.why, none.docx], ["unreadable", "nofont", undefined]);
  const plain = zip({ "word/document.xml": `<w:document><w:body>${"<w:p><w:r><w:t>The quick brown fox jumps over the lazy dog, said the printer.</w:t></w:r></w:p>".repeat(8)}</w:body></w:document>` });
  assert.equal((await rescueFile("docx", plain, 0.25, env)).state, "none");
});

test("a word nothing is known of stands as a gap, never as its codes", async () => {
  const W = (f: string, t: string) => `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
  // Kruti Dev 010, by its published table; two words in a font nobody knows and the file does not hold
  const kruti = "Hkkjr ljdkj us jkT; ds fdlkuksa dks ikuh fn;k gS vkSj xk¡o esa Ldwy cuk;k ";
  const file = zip({ "word/document.xml": `<w:document><w:body><w:p>${W("Kruti Dev 010", kruti.repeat(3))}${W("Nobody Knows", "§¨©ª «¬®¯")}</w:p></w:body></w:document>` });
  const r = await rescueFile("docx", file, 0.7, env);
  assert.equal(r.state, "read");
  const out = said(await text(r.docx!))[0];
  assert.ok(out.startsWith("भारत सरकार ने राज्य के किसानों को पानी दिया है और गाँव में स्कूल बनाया"), out.slice(0, 90));
  assert.ok(out.endsWith(`${GAP} ${GAP}`), out.slice(-30));
  assert.equal(r.unread, 2);
  assert.equal(r.check!.unseen, r.check!.words, "no drawings in the file: nothing is said to have been compared");
});

test("what the converter leaves out or joins does not stop the book: a rule of dashes, a word over a line end", async () => {
  const P = (t: string) => `<w:p><w:r><w:rPr><w:rFonts w:ascii="Kruti Dev 010" w:hAnsi="Kruti Dev 010"/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;
  const kruti = "Hkkjr ljdkj us jkT; ds fdlkuksa dks ikuh fn;k gS vkSj xk¡o esa Ldwy cuk;k";
  const r = await rescueFile("docx", zip({ "word/document.xml": `<w:document><w:body>${P(kruti)}${P(kruti)}${P("&amp;".repeat(24))}${P(kruti)}</w:body></w:document>` }), 0.7, env);
  assert.equal(r.state, "read");
  const one = "भारत सरकार ने राज्य के किसानों को पानी दिया है और गाँव में स्कूल बनाया";
  assert.deepEqual(said(await text(r.docx!)), [one, one, one], "the rule is no text, and what follows it stands where it stood");

  // two halves on two lines, as the converter gives them in a book that sets its hyphens close: नाटक-कादंबरी
  const g = (code: number) => ({ font: "F", code }), label = ["ना", "ट", "क", "-", "का", "दं", "ब", "री"];
  const doc = { kind: "pdf", fonts: new Map(), paragraphs: [[g(0), g(1), g(2), g(3), { font: "F", code: -1, turn: true }, g(4), g(5), g(6), g(7)]] };
  const solution = { codes: label.map((l, code) => ({ font: "F", code, label: l })), fonts: [{ id: "F", kind: "solved" }] };
  const placed = placeWords(doc as never, { text: "", words: 1, unsure: 1, solution, made: [{ paragraph: 0, from: 0, to: 9, text: "नाटक-कादंबरी", unsure: true }] } as never);
  assert.deepEqual(placed.map((w) => [w.from, w.to, w.text, w.unsure, w.kind]), [[0, 4, "नाटक-", true, "legacy"], [5, 9, "कादंबरी", true, "legacy"]]);
});

test("the check: a right book passes, a letter read as another is found, with the letter it is", async () => {
  const d = await openDocx(legacyDocx()), known = (w: string) => env.models.some((m) => m.word(w) !== null);
  const good = rescue(d.doc, env.reader, env.models), placed = placeWords(d.doc, good);
  const clean = check(d.doc, good.solution, placed, pens, known);
  assert.equal(clean.misfits, 0, JSON.stringify(clean.doubted));
  assert.equal(clean.pages.reduce((a, p) => a + p.words, 0), clean.words);
  let found = 0;
  const slips = [["त्", "न्"], ["क", "फ"], ["स्", "म्"], ["ह", "ड"]];
  for (const [is, read] of slips) {
    const codes = good.solution.codes.map((c) => (c.label === is ? { ...c, label: read } : c));
    const r = check(d.doc, { ...good.solution, codes }, placed, pens, known);
    if (r.doubted.some((x) => x.letter === read && x.like === is)) found++;
  }
  assert.equal(found, slips.length);
});

test("words are cut where drawings can be cut, and lose nothing", async () => {
  const d = await openDocx(legacyDocx()), r = rescue(d.doc, env.reader, env.models);
  for (const w of wordsOf(d.doc, r.solution.codes)) assert.equal(syllablesOf(w).map((y) => y.text).join(""), w.text);
});

test("the verdict: every open font must agree, and another key for the rival's letter speaks against it", () => {
  const e = { own: [0.4, 0.4, 0.4], rivals: [{ label: "ढ", far: [0.3, 0.3, 0.3] }] };
  assert.ok(doubtOf(e).margin > 0.05);
  assert.equal(doubtOf(e).label, "ढ");
  assert.ok(doubtOf({ ...e, rivals: [{ label: "ढ", far: [0.3, 0.3, 0.42] }] }).margin < 0, "one font does not agree");
  assert.ok(doubtOf({ ...e, rivals: [{ label: "ढ", far: [0.35, 0.35, 0.35], held: { apart: 0.3, far: [0.1, 0.1, 0.1] } }] }).margin < 0, "the book has its own ढ, drawn unlike this");
});

test("a leaning font is measured by its stems", () => {
  const bar = (lean: number) => ({ contours: [[0, 0, 0.08, 0, 0.08 + lean * 0.7, 0.7, lean * 0.7, 0.7]] });
  assert.equal(leanOf([bar(0)]), 0);
  assert.ok(Math.abs(leanOf([bar(0.2)]) - 0.2) < 0.01);
});

test("a zip with a file replaced keeps the others byte for byte", async () => {
  const z = zip({ "a.xml": "one", "b/c.xml": "two" }), out = await unzip(replaceInZip(z, new Map([["b/c.xml", new TextEncoder().encode("three, longer")]])));
  assert.deepEqual([...out].map(([n, b]) => [n, new TextDecoder().decode(b)]), [["a.xml", "one"], ["b/c.xml", "three, longer"]]);
});

test("the worker and its data are what the sources make now (run `npm run legacy` if this fails)", async () => {
  assert.deepEqual(((await generate(false)) as { file: string; stale: boolean }[]).filter((f) => f.stale).map((f) => f.file), []);
  const js = readFileSync(join(root, "client/assets/legacyrescue.js"), "utf8");
  assert.match(js, /MIT License/);
  assert.ok(!js.includes(root));
  for (const f of ["OFL-NotoSansDevanagari.txt", "OFL-Halant.txt"]) assert.match(readFileSync(join(root, "client/assets/legacy", f), "utf8"), /SIL Open Font License, Version 1\.1/);
});

/* the page's own half: which files it asks about at all */
const html = readFileSync(join(root, "client/index.html"), "utf8");
const from = html.indexOf("const LEGACY_FEW"), to = html.indexOf("/* A Word file's text by the font its runs name");
const { legacyShare } = new Function(html.slice(from, to) + "; return { legacyShare };")() as { legacyShare: (m: Map<string, string>) => number };

test("the page asks about nonsense and about nothing else: no worker for a book in any of the interface's languages", () => {
  const by = new Map<string, string>();
  for (const f of readdirSync(join(root, "src/i18n/strings"))) {
    const s = (JSON.parse(readFileSync(join(root, "src/i18n/strings", f), "utf8")) as { strings?: Record<string, Record<string, unknown>> }).strings ?? {};
    for (const l of Object.keys(s)) by.set(l, (by.get(l) ?? "") + " " + Object.values(s[l]).filter((x) => typeof x === "string").join(" "));
  }
  assert.equal(by.size, 15);
  for (const [l, t] of by) assert.ok(legacyShare(new Map([["Georgia", t]])) < 0.05, `${l}: ${legacyShare(new Map([["Georgia", t]]))}`);
  const typed = book.typed.map((p) => p.map((w) => String.fromCharCode(...w)).join(" ")).join(" ");
  assert.ok(legacyShare(new Map([["x", typed]])) > 0.5);
  assert.ok(legacyShare(new Map([["x", "Hkkjr ljdkj us jkT; ds fdlkuksa dks ikuh fn;k gS vkSj xk¡o esa Ldwy cuk;k ".repeat(2)]])) > 0.4);
  assert.equal(legacyShare(new Map([["Courier New", "a<b x=1; fooBar() q{z} ".repeat(20)]])), 0, "a typewriter font is code, not an old book");
});

test("the page: a file with nothing old in it goes the way it always went; an old one is refused or rewritten, never raw", () => {
  const read = html.slice(html.indexOf("async function legacyRescue("), html.indexOf("const legacyFonts ="));
  assert.match(read, /if \(share < LEGACY_ASK\) return null;/);
  assert.match(read, /if \(r\.state === "none"\) return null;/);
  assert.match(read, /if \(r\.state !== "read"\) throw importRefusal/);
  assert.equal([...html.matchAll(/new Worker\("assets\/legacyrescue\.js"\)/g)].length, 1);
  assert.ok(!/<(?:script|link)[^>]*legacy/.test(html), "nothing of it is loaded with the page");
});
