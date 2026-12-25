import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compose, HOOK, REPH } from "../src/legacy/compose.js";
import { readDocx } from "../src/legacy/docx.js";
import { rescue } from "../src/legacy/index.js";
import { LanguageModel } from "../src/legacy/language.js";
import { readPdf } from "../src/legacy/pdf.js";
import { ShapeReader } from "../src/legacy/shape.js";
import { looksLatin } from "../src/legacy/solve.js";
import { labelIn, tableNamed } from "../src/legacy/tables.js";
import type { Glyph, GlyphShape, LegacyDocument, LegacyFont } from "../src/legacy/types.js";

/*
 * Books typed in legacy Indian fonts (src/legacy). The font of the fixture is made: letter shapes cut from an open
 * font (SIL OFL) and put in scrambled slots, with a text written for this test. A pass here says the machinery
 * works; it is no measurement on real books.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const data = (f: string) => new Uint8Array(readFileSync(join(root, "src/legacy/data", f)));
const reader = new ShapeReader(data("shapes.net"));
const models = ["hi", "mr"].map((l) => new LanguageModel(l, data(l + ".lm")));
const book = JSON.parse(readFileSync(join(root, "tests/fixtures/legacy-font-book.json"), "utf8")) as {
  shapes: Record<string, { a: number; c: number[][] }>; text: string; typed: number[][][];
};

/** The fixture as a document. `claim` is what the file says each slot means. */
function made(claim: (code: number, i: number) => string): LegacyDocument {
  const shapes = new Map<number, GlyphShape>(), said = new Map<number, string>();
  Object.entries(book.shapes).forEach(([code, s], i) => {
    shapes.set(+code, { advance: s.a / 1000, contours: s.c.map((c) => Float64Array.from(c, (v) => v / 1000)) });
    said.set(+code, claim(+code, i));
  });
  const font: LegacyFont = { id: "f1", name: "Nobody knows it", shapes, said };
  const paragraphs = book.typed.map((p) => p.flatMap((w, i): Glyph[] => [...(i ? [{ font: "f1", code: -1 }] : []), ...w.map((code) => ({ font: "f1", code }))]));
  return { kind: "pdf", fonts: new Map([["f1", font]]), paragraphs, notes: [] };
}
const bare = (s: string) => s.replace(/[⟦⟧]/g, "").trim();
/** Words that differ, place by place; the two texts must have the same number of words. */
function wrongWords(got: string, want: string): string[] {
  const a = bare(got).split(/\s+/), b = want.trim().split(/\s+/);
  assert.equal(a.length, b.length, "words were lost or joined");
  return b.flatMap((w, i) => (w === a[i] ? [] : [`${w} → ${a[i]}`]));
}

test("drawn pieces are joined into spoken order", () => {
  const is = (labels: string[], text: string) => assert.deepEqual(compose(labels), { text, bad: 0 }, labels.join("|"));
  is(["ि", "क", "त", "ा", "ब"], "किताब");
  is(["ि", "स्", "थ", "ि", "त"], "स्थिति");
  is(["क", "म", REPH], "कर्म");
  is(["ि", "म", REPH, "त"], "र्मित");
  is(["ख्", "ा", "ा", "न"], "खान");
  is(["व", HOOK, "ल", "म"], "कलम");
  is(["प", "्र", "े", "म"], "प्रेम");
  is(["अ", "ा", "े"], "ओ");
  assert.ok(compose(["ा", "ा"]).bad > 0, "a sign with no letter is reported");
});

test("a font nobody has mapped is read from its shapes", () => {
  const r = rescue(made(() => ""), reader, models);
  assert.equal(r.solution.language, "hi");
  assert.equal(r.solution.fonts[0].kind, "legacy");
  assert.deepEqual(wrongWords(r.text, book.text), []);
  assert.ok(r.unsure < 0.06 * r.words, `${r.unsure} of ${r.words} words marked`);
});

test("a map that claims Latin letters does not make it a Latin font", () => {
  // accented letters and control codes, and an l where an upright bar is drawn
  const r = rescue(made((code, i) => {
    const s = book.shapes[code], ys = s.c[0].filter((_, k) => k % 2), xs = s.c[0].filter((_, k) => k % 2 === 0);
    const bar = s.c.length === 1 && Math.max(...xs) - Math.min(...xs) < 120 && Math.max(...ys) - Math.min(...ys) > 350;
    return bar ? "l" : String.fromCharCode(0x80 + (i * 37) % 0x80);
  }), reader, models);
  assert.equal(r.solution.fonts[0].kind, "legacy");
  assert.deepEqual(wrongWords(r.text, book.text), []);
});

test("one freak shape does not spoil the font", () => {
  const doc = made(() => "");
  const s = [...doc.fonts.get("f1")!.shapes.values()][3];
  s.contours.push(Float64Array.from([0, -2, 0.05, -2, 0.05, 3, 0, 3]));
  assert.ok(wrongWords(rescue(doc, reader, models).text, book.text).length < 12);
});

test("raw text that is no Latin is told from English", () => {
  assert.ok(looksLatin("The quick brown fox, said Dr. Rao (1987).".split(" ")) > 0.9);
  assert.ok(looksLatin("´É½þÉ®úÉ¹]Å ¶ÉÉºÉxÉ OÉÉ¨É Ê´ÉEòÉºÉ".split(" ")) < 0.3);
});

// "भारत सरकार ने राज्य के किसानों को पानी दिया है" in Kruti Dev 010
const KRUTI = "Hkkjr ljdkj us jkT; ds fdlkuksa dks ikuh fn;k gS vkSj xk¡o esa Ldwy cuk;k";
const HINDI = "भारत सरकार ने राज्य के किसानों को पानी दिया है और गाँव में स्कूल बनाया";

function zip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder(), body: number[] = [], dir: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255], u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), b = enc.encode(text), at = body.length;
    const same = [...u16(20), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(b.length), ...u32(b.length), ...u16(n.length), ...u16(0)];
    body.push(...u32(0x04034b50), ...same, ...n, ...b);
    dir.push(...u32(0x02014b50), ...u16(20), ...same, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at), ...n);
  }
  const count = Object.keys(files).length;
  return Uint8Array.from([...body, ...dir, ...u32(0x06054b50), ...u32(0), ...u16(count), ...u16(count), ...u32(dir.length), ...u32(body.length), ...u16(0)]);
}
const word = (runs: [font: string, text: string][]) => zip({
  "word/document.xml": `<w:document><w:body><w:p>${runs.map(([f, t]) => `<w:r><w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}"/></w:rPr><w:t xml:space="preserve">${t.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:t></w:r>`).join("")}</w:p></w:body></w:document>`,
});

test("a Word file without its font: a known table is tried, and nothing unread leaves unmarked", async () => {
  const known = rescue(await readDocx(word([["Some Name", KRUTI + " "], ["Times New Roman", "Annual Report 1987"]])), reader, models);
  assert.equal(known.solution.fonts[0].kind, "table");
  assert.match(known.solution.fonts[0].note!, /does not carry this font/);
  assert.equal(bare(known.text), HINDI + " Annual Report 1987");
  assert.doesNotMatch(known.text, /⟦(Annual|Report|1987)⟧/);

  const scrambled = KRUTI.replace(/\S/g, (c) => String.fromCharCode(33 + ((c.charCodeAt(0) * 29 + 11) % 94)));
  const none = rescue(await readDocx(word([["Some Name", scrambled]])), reader, models);
  assert.equal(none.solution.fonts[0].kind, "unread");
  for (const w of none.text.trim().split(/\s+/)) if (/[A-Za-z]/.test(w)) assert.match(w, /^⟦.*⟧$/);
});

test("tables: a family shares one, and Windows names of the upper slots are understood", () => {
  assert.equal(tableNamed("ABCDEF+KrutiDev010Bold")?.key, "krutidev");
  assert.equal(tableNamed("Times New Roman"), undefined);
  const t = tableNamed("Kruti Dev 010")!;
  assert.equal(labelIn(t, 0x99), labelIn(t, 0x2122));
});

test("a PDF: text in a font it lacks is kept, false bold counts once, columns are read down", async () => {
  const dir = join(root, "client/assets/vendor/pdfjs-6.4.299");
  await import(pathToFileURL(join(dir, "pdf.worker.min.mjs")).href);
  await import(pathToFileURL(join(dir, "pdf.min.mjs")).href);
  const at = (x: number, y: number, s: string) => `BT /F1 10 Tf ${x} ${y} Td (${s.replace(/[()\\]/g, "\\$&")}) Tj ET\n`;
  let page = at(40, 760, "Heading") + at(40.3, 760, "Heading") + at(40.6, 760, "Heading");
  for (let i = 0; i < 8; i++) page += at(40, 700 - 14 * i, `left column line number ${i} goes on`) + at(320, 700 - 14 * i, `right column line number ${i} goes on`);
  const widths = Array.from({ length: 95 }, () => 500).join(" ");
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
    `<</Length ${page.length}>>stream\n${page}endstream`,
    `<</Type/Font/Subtype/TrueType/BaseFont/TimesNewRomanPSMT/Encoding/WinAnsiEncoding/FirstChar 32/LastChar 126/Widths[${widths}]/FontDescriptor 6 0 R>>`,
    "<</Type/FontDescriptor/FontName/TimesNewRomanPSMT/Flags 32/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 900/Descent -200/CapHeight 700/StemV 80>>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = pdf.length;
  pdf += `xref\n0 7\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size 7/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  const doc = await readPdf((globalThis as { pdfjsLib?: unknown }).pdfjsLib, Uint8Array.from(pdf, (c) => c.charCodeAt(0)));
  const r = rescue(doc, reader, models);
  assert.equal(r.solution.fonts[0].kind, "plain");
  assert.equal(r.text.match(/Heading/g)?.length, 1);
  assert.equal(r.unsure, 0);
  const order = [...r.text.matchAll(/(left|right) column line number (\d)/g)].map((m) => m[1][0] + m[2]).join("");
  assert.equal(order, "l0l1l2l3l4l5l6l7r0r1r2r3r4r5r6r7");
});
