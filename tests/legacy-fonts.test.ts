import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compose, HOOK, DOT, REPH } from "../src/legacy/compose.js";
import { readDocx } from "../src/legacy/docx.js";
import { rescue } from "../src/legacy/index.js";
import { LanguageModel } from "../src/legacy/language.js";
import { layOut, toParagraphs, type Placed, type Rule } from "../src/legacy/layout.js";
import { readPdf } from "../src/legacy/pdf.js";
import { boxOf, frameOf, isBox, isHeadline, isSpeck, joined, picture, ShapeReader, tidy, undotted } from "../src/legacy/shape.js";
import { FontFile } from "../src/legacy/sfnt.js";
import { bowed, looksLatin } from "../src/legacy/solve.js";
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
function made(claim: (code: number, i: number) => string, from = book): LegacyDocument {
  const shapes = new Map<number, GlyphShape>(), said = new Map<number, string>();
  Object.entries(from.shapes).forEach(([code, s], i) => {
    shapes.set(+code, { advance: s.a / 1000, contours: s.c.map((c) => Float64Array.from(c, (v) => v / 1000)) });
    said.set(+code, claim(+code, i));
  });
  const font: LegacyFont = { id: "f1", name: "Nobody knows it", shapes, said };
  const paragraphs = from.typed.map((p) => p.flatMap((w, i): Glyph[] => [...(i ? [{ font: "f1", code: -1 }] : []), ...w.map((code) => ({ font: "f1", code }))]));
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
  is(["ह", "ू", "ॅ", "ं"], "हूँ");
  is(["ब", "ॅ", "ं", "क"], "बॅंक");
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

async function pdfLib(): Promise<unknown> {
  const dir = join(root, "client/assets/vendor/pdfjs-6.4.299");
  await import(pathToFileURL(join(dir, "pdf.worker.min.mjs")).href);
  await import(pathToFileURL(join(dir, "pdf.min.mjs")).href);
  return (globalThis as { pdfjsLib?: unknown }).pdfjsLib;
}
function pdfOf(objects: string[]): Uint8Array {
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = pdf.length, n = objects.length + 1;
  pdf += `xref\n0 ${n}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size ${n}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(pdf, (c) => c.charCodeAt(0));
}

test("a PDF: text in a font it lacks is kept, false bold counts once, columns are read down", async () => {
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
  const doc = await readPdf(await pdfLib(), pdfOf(objects));
  const r = rescue(doc, reader, models);
  assert.equal(r.solution.fonts[0].kind, "plain");
  assert.equal(r.text.match(/Heading/g)?.length, 1);
  assert.equal(r.unsure, 0);
  const order = [...r.text.matchAll(/(left|right) column line number (\d)/g)].map((m) => m[1][0] + m[2]).join("");
  assert.equal(order, "l0l1l2l3l4l5l6l7r0r1r2r3r4r5r6r7");
});

/** A small TrueType font: `glyphs` are the raw records of its letters, codes 33 and up. */
function trueType(glyphs: number[][], symbol?: number[]): Uint8Array {
  const u16 = (n: number) => [(n >> 8) & 255, n & 255], u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
  const n = glyphs.length + 1, loca = [0, 0], glyf: number[] = [];
  for (const g of glyphs) { glyf.push(...g); while (glyf.length % 4) glyf.push(0); loca.push(glyf.length); }
  const map = Array.from({ length: 256 }, (_, c) => (c >= 33 && c < 33 + glyphs.length ? c - 32 : 0));
  const tables: Record<string, number[]> = {
    cmap: symbol // a symbol map says otherwise for codes 33 and up
      ? [...u16(0), ...u16(2), ...u16(1), ...u16(0), ...u32(20), ...u16(3), ...u16(0), ...u32(282), ...u16(0), ...u16(262), ...u16(0), ...map,
        ...u16(6), ...u16(10 + 2 * symbol.length), ...u16(0), ...u16(0xf021), ...u16(symbol.length), ...symbol.flatMap(u16)]
      : [...u16(0), ...u16(1), ...u16(1), ...u16(0), ...u32(12), ...u16(0), ...u16(262), ...u16(0), ...map],
    glyf,
    head: [...u32(0x10000), ...u32(0x10000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(0), ...u16(1000), ...new Array(16).fill(0), ...u16(0), ...u16(0), ...u16(1000), ...u16(1000), ...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0)],
    hhea: [...u32(0x10000), ...u16(800), ...u16(65336), ...u16(0), ...u16(700), ...new Array(22).fill(0), ...u16(n)],
    hmtx: Array.from({ length: n }, () => [...u16(600), ...u16(0)]).flat(),
    loca: loca.flatMap(u32),
    maxp: [...u32(0x10000), ...u16(n), ...u16(100), ...u16(10), ...new Array(4).fill(0), ...u16(1), ...new Array(16).fill(0)],
  };
  const names = Object.keys(tables), out = [...u32(0x10000), ...u16(names.length), ...new Array(6).fill(0)];
  let at = 12 + 16 * names.length;
  for (const t of names) { out.push(...[...t].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(at), ...u32(tables[t].length)); at += (tables[t].length + 3) & ~3; }
  for (const t of names) { out.push(...tables[t]); while (out.length % 4) out.push(0); }
  return Uint8Array.from(out);
}
/** One letter of straight lines as a TrueType record. */
function record(contours: number[][]): number[] {
  const u16 = (n: number) => [(n >> 8) & 255, n & 255];
  const pts = contours.flatMap((c) => c.filter((_, i) => i % 2 === 0).map((x, i) => [x, c[2 * i + 1]]));
  let end = -1;
  const ends = contours.flatMap((c) => u16((end += c.length / 2)));
  const delta = (k: number) => pts.flatMap((p, i) => u16((p[k] - (i ? pts[i - 1][k] : 0)) & 0xffff));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [...u16(contours.length), ...u16(Math.min(...xs) & 0xffff), ...u16(Math.min(...ys) & 0xffff), ...u16(Math.max(...xs)), ...u16(Math.max(...ys)), ...ends, ...u16(0), ...pts.map(() => 1), ...delta(0), ...delta(1)];
}

const DEGENERATE: [string, number[]][] = [
  ["empty", []], ["one point", [0.2, 0.3]], ["two points", [0.2, 0.3, 0.4, 0.5]], ["one point three times", [0.2, 0.3, 0.2, 0.3, 0.2, 0.3]],
  ["a level line", [0, 0.8, 0.3, 0.8, 0.6, 0.8]], ["an upright line", [0.3, 0, 0.3, 0.4, 0.3, 0.8]], ["half a point", [0.1, 0.1, 0.4, 0.1, 0.4, 0.5, 0.2]],
  ["no numbers", [NaN, NaN, NaN, NaN, NaN, NaN]], ["endless", [0, 0, Infinity, 0, 0.3, 0.5]], ["absurdly far", [0, 0, 1e9, 0, 0.3, 1e9]],
];

test("contours that cannot be drawn harm nothing", () => {
  const frame = { top: 0.6, foot: 0 }, good = Float64Array.from([0, 0, 0.5, 0, 0.5, 0.6, 0, 0.6]);
  for (const [name, c] of DEGENERATE) {
    const bad = Float64Array.from(c);
    for (const contours of [[bad], [bad, bad], [good, bad], [bad, good]]) {
      const raw = { contours, advance: 0.5 };
      for (const s of [raw, tidy(raw).shape]) {
        assert.doesNotThrow(() => { isSpeck(s); isBox(s); undotted(s, frame); picture(s, frame); boxOf(s.contours); }, name);
      }
      const clean = tidy(raw).shape;
      assert.equal(clean.contours.length, contours.filter((k) => k === good).length, name);
      assert.doesNotThrow(() => joined(clean, frame, reader), name);
    }
  }
  assert.equal(frameOf([], []), null);
  assert.equal(tidy({ contours: [], advance: NaN }).hurt, true);
});

test("a letter with a damaged drawing costs its own words, not the book", () => {
  // harmless leftovers beside the drawing change nothing
  const doc = made(() => "");
  for (const s of doc.fonts.get("f1")!.shapes.values()) for (const [name, c] of DEGENERATE.slice(0, 7)) if (name !== "half a point") s.contours.push(Float64Array.from(c));
  assert.deepEqual(wrongWords(rescue(doc, reader, models).text, book.text), []);

  // a letter whose drawing is destroyed is marked wherever it stands, and the others are still read
  const hurt = made(() => ""), code = book.typed[0][0][0];
  hurt.fonts.get("f1")!.shapes.set(code, { contours: [Float64Array.from([NaN, 0, 1, 1, 0, 1])], advance: 0.5 });
  const r = rescue(hurt, reader, models), got = r.text.trim().split(/\s+/), want = book.text.trim().split(/\s+/);
  const typed = book.typed.flat();
  assert.equal(got.length, want.length);
  typed.forEach((w, i) => { if (w.includes(code)) assert.match(got[i], /^⟦.*⟧$/); });
  const others = typed.filter((w, i) => !w.includes(code) && bare(got[i]) !== want[i]).length;
  assert.ok(others < 0.03 * want.length, `${others} other words changed`);
  assert.match(r.solution.fonts[0].note!, /1 letters of this font are damaged/);
});

test("a damaged font costs its own words, not the file", () => {
  const doc = made(() => "");
  doc.fonts.set("f2", { id: "f2", name: "Broken", shapes: new Map([[65, { contours: [Float64Array.from([NaN, NaN, NaN, NaN, NaN, NaN])], advance: NaN }]]), said: new Map() });
  doc.paragraphs.push([{ font: "f2", code: 65 }, { font: "f2", code: 65 }], [{ font: "no such font", code: 7 }]);
  const lines = rescue(doc, reader, models).text.trim().split("\n");
  assert.deepEqual(wrongWords(lines.slice(0, -2).join("\n"), book.text), []);
  assert.deepEqual(lines.slice(-2), ["⟦\ufffd⟧", "⟦\ufffd⟧"]);
});

test("a font file with damaged letters gives the rest", () => {
  const square = record([[0, 0, 500, 0, 500, 600, 0, 600]]), cut = [0, 40, 0, 0, 0, 0, 1, 0, 1, 0, 255, 255], loop = [255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x22, 0, 3, 0, 0, 0, 0, 3];
  const font = new FontFile(trueType([square, cut, loop, square]));
  const read = (c: number) => { try { return tidy(font.shape(font.map.get(c)!)).shape.contours.length; } catch { return "damaged"; } };
  assert.equal(read(33), 1);
  assert.equal(read(36), 1);
  for (const c of [34, 35]) assert.ok(read(c) === "damaged" || read(c) === 0);
  for (let n = 0; n < 400; n += 7) { // cut short anywhere, it is refused or read, but never hangs
    try { const f = new FontFile(trueType([square, cut, loop]).slice(0, n)); for (const g of f.map.values()) f.shape(g); } catch (e) { assert.ok(e instanceof Error); }
  }
});

test("a PDF with a damaged font or page still gives the rest, with marks", async () => {
  const square = record([[0, 0, 500, 0, 500, 600, 0, 600]]);
  const bin = (b: Uint8Array) => { const s = String.fromCharCode(...b); return `<</Length ${s.length}/Length1 ${s.length}>>stream\n${s}\nendstream`; };
  const text = "BT /F1 12 Tf 40 700 Td (The first line of the page is plain) Tj 0 -40 Td /F2 12 Tf (!\"#) Tj 0 -40 Td /F1 12 Tf (and so is the last line) Tj ET";
  const page = (k: number) => `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R/F2 6 0 R>>>>/Contents ${k} 0 R>>`;
  const pdf = (file: Uint8Array) => pdfOf([
    "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R 9 0 R]/Count 2>>", page(4), `<</Length ${text.length}>>stream\n${text}\nendstream`,
    "<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>",
    "<</Type/Font/Subtype/TrueType/BaseFont/ABCDEF+Shree/FirstChar 33/LastChar 36/Widths[600 600 600 600]/FontDescriptor 7 0 R>>",
    "<</Type/FontDescriptor/FontName/ABCDEF+Shree/Flags 4/FontBBox[0 0 1000 1000]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80/FontFile2 8 0 R>>",
    bin(file), "<</Type/Nothing/Parent 2 0 R>>",
  ]);
  const whole = trueType([square, [0, 40, 0, 0, 0, 0, 1, 0, 1, 0, 255, 255], square]);
  for (const [name, file] of [["one damaged letter", whole], ["cut short", whole.slice(0, 200)], ["noise", whole.map((v, i) => (i * 89 + v) & 255)]] as const) {
    const doc = await readPdf(await pdfLib(), pdf(file));
    const r = rescue(doc, reader, models);
    assert.match(r.text, /The first line of the page is plain/, name);
    assert.match(r.text, /and so is the last line/, name);
    assert.match(r.text, /⟦/, name);
  }
});

test("a page that cannot be read leaves a mark and a note", async () => {
  const page = (n: number) => {
    if (n === 2) throw new Error("bad page");
    return { view: [0, 0, 595, 842], commonObjs: { get: () => { throw new Error("not there"); } }, cleanup() {}, getOperatorList: async () => ({ fnArray: [1, 2, 3], argsArray: [["f1", 12], [[]], [null]] }) };
  };
  const lib = { OPS: { setFont: 1, showText: 2, showSpacedText: 3 }, getDocument: () => ({ promise: Promise.resolve({ numPages: 3, getPage: async (n: number) => page(n) }), destroy: async () => {} }) };
  const doc = await readPdf(lib, new Uint8Array());
  const r = rescue(doc, reader, models);
  assert.ok(doc.notes.some((n) => /page 2 could not be read \(bad page\)/.test(n)), doc.notes.join(" | "));
  assert.ok((r.text.match(/⟦\ufffd⟧/g) ?? []).length >= 3, r.text);
});

test("a note in the margin does not break the paragraph beside it", async () => {
  const at = (x: number, y: number, size: number, s: string) => `BT /F1 ${size} Tf ${x} ${y} Td (${s}) Tj ET\n`;
  let page = "";
  const line = (i: number) => `line ${i} of a long paragraph that runs from one side to the other side of page`;
  for (let i = 0; i < 6; i++) {
    page += at(180, 700 - 16 * i, 11, line(i));
    if (i < 2) page += at(50, 700 - 11 * i, 8, ["a short title", "of the section"][i]); // typed between the lines
  }
  const doc = await readPdf(await pdfLib(), pdfOf([
    "<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
    `<</Length ${page.length}>>stream\n${page}endstream`, "<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>",
  ]));
  const text = rescue(doc, reader, models).text.trim().replace(/\s+/g, " ");
  assert.equal(text, "a short title of the section " + [0, 1, 2, 3, 4, 5].map(line).join(" "));
});

/** One page in Times, read back as text: each paragraph on its own line. */
async function pageText(drawn: string | string[], extra = ""): Promise<string[]> {
  const pages = [drawn].flat(), kid = (i: number) => 4 + 2 * i;
  const doc = await readPdf(await pdfLib(), pdfOf([
    "<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${pages.map((_, i) => `${kid(i)} 0 R`).join(" ")}]/Count ${pages.length}>>`,
    "<</Type/Font/Subtype/Type1/BaseFont/Times-Roman/Encoding/WinAnsiEncoding>>",
    ...pages.flatMap((p, i) => [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]${extra}/Resources<</Font<</F1 3 0 R>>>>/Contents ${kid(i) + 1} 0 R>>`, `<</Length ${p.length}>>stream\n${p}endstream`]),
  ]));
  return rescue(doc, reader, models).text.trim().split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim());
}
const put = (x: number, y: number, s: string, size = 11) => `BT /F1 ${size} Tf ${x} ${y} Td (${s}) Tj ET\n`;

test("a table is read by where its rows stand, whatever the order they are drawn in", async () => {
  const names = ["North", "South", "East", "West", "Centre", "Coast"], rows = names.map((n, i) => [`${i + 1}`, `${n} district`, `${4100 + 37 * i}`, `${(i + 3) * 11}`]);
  const want = rows.map((r) => r.join(" "));
  const at = [60, 100, 260, 360], y = (i: number) => 700 - 20 * i;
  const cells = rows.map((r, i) => r.map((c, k) => put(at[k], y(i), c)));
  let rules = "0.5 w\n";
  for (let i = 0; i <= rows.length; i++) rules += `50 ${y(i) + 14} m 460 ${y(i) + 14} l S\n`;
  for (const x of [50, 90, 250, 350, 460]) rules += `${x} ${y(0) + 14} m ${x} ${y(rows.length) + 14} l S\n`;
  const lastFirst = [...cells].reverse().map((r) => r.join("")).join("");
  const byColumn = at.map((_, k) => cells.map((r) => r[k]).join("")).join("");
  for (const drawn of [lastFirst, byColumn, rules + lastFirst, byColumn + rules]) assert.deepEqual(await pageText(drawn), want);
});

test("the lines of a cell stay together in a ruled table", async () => {
  const drawn = "0.5 w 50 720 m 460 720 l S 50 680 m 460 680 l S 50 640 m 460 640 l S 50 600 m 460 600 l S 50 600 m 50 720 l S 200 600 m 200 720 l S 460 600 m 460 720 l S\n"
    + put(60, 705, "Repair of the old") + put(210, 705, "The work was finished before the rains") + put(60, 690, "bridge") + put(210, 690, "and paid for")
    + put(60, 665, "New well") + put(210, 665, "Not yet begun") + put(60, 625, "School roof") + put(210, 625, "Half done");
  assert.deepEqual(await pageText(drawn), ["Repair of the old bridge The work was finished before the rains and paid for", "New well Not yet begun", "School roof Half done"]);
});

test("text beside a table, or beside other text, is read one after the other", async () => {
  const prose = Array.from({ length: 9 }, (_, i) => `the ${["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"][i]} line of a text that fills its side`);
  const table = Array.from({ length: 6 }, (_, i) => [`Item ${i + 1}`, `${510 + 9 * i}`]);
  // drawn from the top down across both sides, as a printer that sorts by height does
  const all = [...prose.map((s, i) => ({ y: 700 - 14 * i, s: put(50, 700 - 14 * i, s) })), ...table.flatMap((r, i) => r.map((c, k) => ({ y: 697 - 19 * i, s: put(340 + 90 * k, 697 - 19 * i, c) })))];
  const text = (await pageText(all.sort((a, b) => b.y - a.y).map((l) => l.s).join(""))).join(" ");
  assert.equal(text, [...prose, ...table.map((r) => r.join(" "))].join(" "));
});

/** Lines of made-up words, each word used once. */
function filler(): (n: number) => string {
  let k = 0;
  const part = ["ba", "ce", "di", "fo", "gu", "ha", "ke", "li", "mo", "nu", "pa", "re", "si", "to", "vu"];
  return (n) => Array.from({ length: n }, () => { const i = k++; return part[i % 15] + part[Math.floor(i / 15) % 15] + part[(i * 7 + Math.floor(i / 225)) % 15] + part[(i * 4) % 15]; }).join(" ");
}
/** Widths of the small letters of Times, in thousandths. */
const TIMES: Record<string, number> = { a: 444, b: 500, c: 444, d: 500, e: 444, f: 333, g: 500, h: 500, i: 278, k: 500, l: 278, m: 778, n: 500, o: 500, p: 500, r: 333, s: 389, t: 278, u: 500, v: 500, " ": 250 };
/** A line stretched to its measure by the spaces between its words. */
const justified = (x: number, y: number, s: string, width: number, size = 11) =>
  `BT /F1 ${size} Tf ${((width - [...s].reduce((w, c) => w + TIMES[c], 0) * size / 1000) / (s.split(" ").length - 1)).toFixed(3)} Tw ${x} ${y} Td (${s}) Tj 0 Tw ET\n`;
const box = (x0: number, y0: number, x1: number, y1: number) => `0.5 w ${x0} ${y0} m ${x1} ${y0} l S ${x0} ${y1} m ${x1} ${y1} l S ${x0} ${y0} m ${x0} ${y1} l S ${x1} ${y0} m ${x1} ${y1} l S\n`;
/** The same pieces drawn in order, backwards, and line by line across the page: the text must come out alike. */
async function everyWay(pieces: { x: number; y: number; s: string; size?: number }[], rules: string, want: string) {
  const across = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x);
  for (const order of [pieces, [...pieces].reverse(), across]) assert.equal((await pageText(rules + order.map((p) => put(p.x, p.y, p.s, p.size)).join(""))).join(" "), want);
}

test("verse in two or three columns is read down each column, stanza by stanza", async () => {
  for (const columns of [2, 3]) {
    const words = filler(), at: { x: number; y: number; s: string }[] = [], want: string[] = [];
    for (const i of [0, 1, 2, 3]) { const s = words(columns * 3 + (i % 2)); at.push({ x: 60, y: 780 - 15 * i, s }); want.push(s); }
    for (let c = 0, no = 1; c < columns; c++) for (let v = 0; v < 3; v++, no++) for (let l = 0; l < 4; l++) {
      const s = words([3, 2, 3, 2][(l + v + c) % 4]) + (l === 3 ? ` ||${no}||` : "");
      at.push({ x: 60 + c * (columns === 2 ? 250 : 170), y: 690 - 80 * v - 15 * l, s }); want.push(s);
    }
    await everyWay(at, "", want.join(" "));
  }
});

test("stanzas set left and right in turn are read from the top, each whole", async () => {
  const words = filler(), at: { x: number; y: number; s: string }[] = [];
  for (let v = 0; v < 4; v++) for (let l = 0; l < 4; l++) at.push({ x: v % 2 ? 320 : 60, y: 760 - 52 * v - 15 * l - (v % 2 ? 4 : 0), s: words(3 + (l % 2)) + (l === 3 ? ` ||${v + 1}||` : "") });
  await everyWay(at, "", at.map((p) => p.s).join(" "));
});

test("a ruled box beside a poem or a text comes whole, and not inside it", async () => {
  for (const kind of ["poem", "text"]) {
    const words = filler(), at: { x: number; y: number; s: string }[] = [], tail: typeof at = [];
    for (let l = 0; l < 12; l++) at.push({ x: 60, y: 760 - 15 * l - (kind === "poem" ? 15 * Math.floor(l / 4) : 0), s: words(kind === "poem" ? 3 + (l % 2) : 5) });
    const inside = [0, 1, 2, 3, 4].map((l) => ({ x: 340, y: 742 - 15 * l, s: l ? `(${l}) ${words(3)}` : words(2) }));
    // the paragraph beside the box runs on below it, over the whole width: the box waits for its end
    if (kind === "text") for (let l = 0; l < 3; l++) tail.push({ x: 60, y: 580 - 15 * l, s: words(l === 2 ? 4 : 9) });
    const want = [...at, ...tail, ...inside].map((p) => p.s).join(" ");
    await everyWay([...at, ...inside, ...tail], box(330, 670, 530, 762), want);
  }
});

test("a tall cell comes with the first of the rows it stands beside", async () => {
  const words = filler(), y = [760, 735, 710, 685, 660, 635, 610];
  let rules = box(50, 610, 530, 760) + `200 610 m 200 760 l S 350 610 m 350 760 l S 350 685 m 530 685 l S\n`;
  for (const v of y.slice(1, -1)) rules += `50 ${v} m 350 ${v} l S\n`;
  const at: { x: number; y: number; s: string }[] = [], want: string[] = [];
  for (let r = 0; r < 6; r++) {
    const row = [{ x: 56, y: y[r] - 16, s: words(2) }, { x: 206, y: y[r] - 16, s: words(2) }];
    if (r % 3 === 0) row.push(...[0, 1, 2].map((l) => ({ x: 356, y: y[r] - 16 - 14 * l, s: words(2) })));
    at.push(...row); want.push(...row.map((p) => p.s));
  }
  await everyWay(at, rules, want.join(" "));
});

test("notes in the margin stay whole, outside the paragraphs, on a page of few lines too", async () => {
  const words = filler(), pages: string[] = [], want: string[] = [];
  for (const sections of [4, 1]) {
    let drawn = "", y = 780;
    for (let i = 0; i < sections; i++) {
      // the notes stand close to the text: the space before them is no wider than one between words
      const lines = [0, 1, 2, 3].map((l) => words(l === 3 ? 3 : 7)), note = [words(2), words(1)];
      lines.forEach((t, l) => { drawn += l === 3 ? put(60, y - 15 * l, t) : justified(60, y - 15 * l, t, 335); });
      note.forEach((t, l) => { drawn += put(398.5, y + 2 - 9 * l, t, 7.5); });
      want.push(lines.join(" "), note.join(" ")); y -= 75;
    }
    pages.push(drawn);
  }
  assert.deepEqual(await pageText(pages), want);
});

test("a page set on its side or on its head is read upright", async () => {
  const lines = ["one line of the page goes here", "and the second line follows it", "until the third line ends the page."];
  const turned = { "90": "0 1 -1 0", "180": "-1 0 0 -1", "270": "0 -1 1 0" };
  for (const [deg, m] of Object.entries(turned)) {
    const drawn = lines.map((s, i) => {
      const [x, y] = deg === "90" ? [200 + 16 * i, 100] : deg === "180" ? [500, 300 + 16 * i] : [400 - 16 * i, 700];
      return `BT /F1 11 Tf ${m} ${x} ${y} Tm (${s}) Tj ET\n`;
    }).reverse().join("");
    assert.equal((await pageText(drawn, `/Rotate ${deg}`)).join(" "), lines.join(" "), deg);
  }
});

/** The slot of the fixture's font that draws this piece. */
const slotOf = (() => { let codes: { label: string; code: number }[] | null = null; return (label: string) => (codes ??= rescue(made(() => ""), reader, models).solution.codes).find((c) => c.label === label)!.code; })();

test("a dot drawn before its letter, or after a sign, comes to the right letter", () => {
  assert.equal(compose(["ख", DOT, "ड", "े"]).text, "खड़े".normalize("NFC"));
  assert.equal(compose(["म", "़", "ज", "ा"]).text, "मज़ा".normalize("NFC"), "a letter that takes no dot passes it on");
  assert.equal(compose(["ि", DOT, "ज", "द"]).text, "ज़िद".normalize("NFC"));
  const dot = slotOf("़"), doc = made(() => "");
  for (const p of doc.paragraphs) for (let i = 1; i < p.length; i++) if (p[i].code === dot) [p[i - 1], p[i]] = [p[i], p[i - 1]];
  assert.deepEqual(wrongWords(rescue(doc, reader, models).text, book.text), []);
});

test("the words of a whole book overrule a letter drawn like another", () => {
  const doc = made(() => ""), shapes = doc.fonts.get("f1")!.shapes, slot = slotOf("ट");
  shapes.set(slot, { advance: shapes.get(slot)!.advance, contours: shapes.get(slotOf("ठ"))!.contours });
  assert.deepEqual(wrongWords(rescue(doc, reader, models).text, book.text), []);
});

test("a font's symbol map is believed before its Mac map", () => {
  const letter = record([[0, 0, 300, 0, 300, 600, 0, 600]]);
  assert.deepEqual([33, 34, 35].map((c) => new FontFile(trueType([letter, letter, letter])).map.get(c)), [1, 2, 3]);
  const two = new FontFile(trueType([letter, letter, letter], [3, 1]));
  assert.deepEqual([33, 34, 35].map((c) => two.map.get(c)), [3, 1, 3], "what the symbol map leaves out, the Mac map still says");
});

test("the notes of a Word file are read after its body, once", async () => {
  const p = (t: string) => `<w:p><w:r><w:rPr><w:rFonts w:ascii="Times New Roman"/></w:rPr><w:t>${t}</w:t></w:r></w:p>`;
  const foot = `<w:footnote w:id="1">${p("the first note")}</w:footnote>`, end = `<w:endnote w:id="1">${p("the last note")}</w:endnote>`;
  const text = async (files: Record<string, string>) => rescue(await readDocx(zip(files)), reader, models).text.trim().split("\n");
  const notes = { "word/footnotes.xml": `<w:footnotes>${foot}</w:footnotes>`, "word/endnotes.xml": `<w:endnotes>${end}</w:endnotes>` };
  const want = ["the body of it", "the first note", "the last note"];
  assert.deepEqual(await text({ "word/document.xml": `<w:document><w:body>${p("the body of it")}</w:body></w:document>`, ...notes }), want);
  // an importer may have put the notes into the body already
  assert.deepEqual(await text({ "word/document.xml": `<w:document><w:body>${p("the body of it")}${foot}${end}</w:body></w:document>`, ...notes }), want);
});

test("each word says which letters of the file made it", () => {
  const doc = made(() => ""), r = rescue(doc, reader, models);
  assert.equal(r.made!.map((w) => w.text).join(" "), bare(r.text).replace(/\s+/g, " "));
  assert.deepEqual(r.made!.map((w) => doc.paragraphs[w.paragraph].slice(w.from, w.to).map((g) => g.code)), book.typed.flat());
  assert.equal(r.made!.filter((w) => w.unsure).length, r.unsure);
});

test("a hair of space before a danda is none, and strokes that touch are one dash", () => {
  const doc = made(() => ""), danda = slotOf("।"), dash = 9001;
  doc.fonts.get("f1")!.shapes.set(dash, { advance: 0.3, contours: [Float64Array.from([0, 0.25, 0.3, 0.25, 0.3, 0.32, 0, 0.32])] });
  // set the text on a page: the third danda stands a hair off, and a long dash of four strokes ends the first paragraph
  let seen = 0;
  doc.paragraphs = doc.paragraphs.map((p, k) => {
    let x = 0;
    const out: Glyph[] = [];
    for (const g of p) {
      if (g.code === danda && ++seen === 3) { out.push({ font: "f1", code: -1, x, y: 0, size: 1, gap: true }); x += 0.2; }
      out.push({ ...g, x, y: 0, size: 1 });
      x += g.code === -1 ? 0.3 : doc.fonts.get("f1")!.shapes.get(g.code)!.advance;
    }
    if (!k) { out.push({ font: "f1", code: -1, x, y: 0, size: 1 }); for (let i = 0; i < 4; i++) out.push({ font: "f1", code: dash, x: x + 0.3 + 0.3 * i, y: 0, size: 1 }); }
    return out;
  });
  assert.ok(seen >= 3);
  const [first, ...rest] = book.text.split("\n");
  assert.deepEqual(wrongWords(rescue(doc, reader, models).text, [first + " —", ...rest].join("\n")), []);
});

test("a small part of a font stands on the line of its large part", () => {
  // the file has cut the font in two: the dot above and the signs that hang below are in a part of their own
  const doc = made(() => ""), whole = doc.fonts.get("f1")!, few = ["ं", "ु", "ू", "्"].map(slotOf);
  doc.fonts.set("f2", { ...whole, id: "f2", shapes: new Map(few.map((c) => [c, whole.shapes.get(c)!])), said: new Map() });
  for (const p of doc.paragraphs) for (const g of p) if (few.includes(g.code)) g.font = "f2";
  const r = rescue(doc, reader, models), [a, b] = ["f1", "f2"].map((id) => r.solution.fonts.find((f) => f.id === id)!.frame!);
  assert.ok(Math.abs(a.top - b.top) < 0.02 && Math.abs(a.foot - b.foot) < 0.02, JSON.stringify([a, b]));
  assert.deepEqual(wrongWords(r.text, book.text), []);
});

test("Sanskrit verse quoted in a Hindi book: strange words do not unsay clear letters", () => {
  // the verse holds long vocalic r, nga-gha, nya-ca and nya-ja, a double danda of two bars, and a visarga typed as a
  // colon; in the last paragraph a ra with its e is one piece, drawn like the sign of the rupee
  const verse = JSON.parse(readFileSync(join(root, "tests/fixtures/legacy-font-verse.json"), "utf8")) as typeof book;
  const doc = made(() => "", verse), r = rescue(doc, reader, models);
  assert.deepEqual(wrongWords(r.text, verse.text), []);
  assert.doesNotMatch(r.text, /[₹:]/);
});

test("two bars are a double danda, not the box of a missing letter; a bit of headline is no letter", () => {
  const bar = (x0: number, y0: number, x1: number, y1: number) => Float64Array.from([x0, y0, x1, y0, x1, y1, x0, y1]);
  assert.ok(isBox({ advance: 0.6, contours: [bar(0.05, 0, 0.55, 0.7), bar(0.1, 0.05, 0.5, 0.65)] }));
  assert.ok(!isBox({ advance: 0.5, contours: [bar(0.1, -0.1, 0.18, 0.7), bar(0.3, -0.1, 0.38, 0.7)] }));
  const frame = { top: 0.61, foot: 0 };
  assert.ok(isHeadline({ advance: 0, contours: [bar(-0.03, 0.54, 0.1, 0.61)] }, frame));
  assert.ok(!isHeadline({ advance: 0, contours: [bar(-0.2, 0.7, -0.1, 0.8)] }, frame), "a dot over the line");
  assert.ok(!isHeadline({ advance: 0.3, contours: [bar(0.02, 0.25, 0.28, 0.32)] }, frame), "a hyphen");
});

test("a danda pushed to the end of the line of verse has no space before it", () => {
  // the file holds the writer's spaces; what stands before the dandas is only room, half an em of it
  const doc = made(() => ""), danda = slotOf("।");
  doc.paragraphs = doc.paragraphs.map((p) => {
    let x = 0;
    return p.flatMap((g): Glyph[] => {
      const out: Glyph[] = g.code === danda ? [{ font: "f1", code: -1, x, y: 0, size: 1, gap: true }] : [];
      if (g.code === danda) x += 0.5;
      out.push({ ...g, x, y: 0, size: 1 });
      x += g.code === -1 ? 0.3 : doc.fonts.get("f1")!.shapes.get(g.code)!.advance;
      return out;
    });
  });
  assert.deepEqual(wrongWords(rescue(doc, reader, models).text, book.text), []);
});

/** Lines of text set by hand, as the second look at a page sees them: every letter says what it reads as. */
const setLines = (at: { x: number; y: number; s: string; gap?: number }[], size = 11): Placed[] =>
  at.flatMap(({ x, y, s, gap = 0.3 }) => [...s].flatMap((c): Placed[] => {
    const wide = (c === " " ? gap : 0.45) * size, g = { font: "f", code: c.codePointAt(0)!, x, y, end: x + wide, ink: x + wide * 0.95, size, page: 1, space: c === " ", say: c };
    x += wide;
    return [g];
  }));
const readLines = (placed: Placed[], rules: Rule[] = []) => {
  const { lines, notes } = layOut(placed, rules);
  return toParagraphs(lines, notes).map((p) => p.map((g) => (g.code === -1 ? " " : String.fromCodePoint(g.code))).join("")).join(" ").replace(/\s+/g, " ").trim();
};

test("second look: verse in two columns whose lines share their baselines goes by its dandas and numbers", () => {
  const verse = (n: number) => [`कमल नयन सम सदन ${n} मन।`, `सुमन चरण रज सरस भजन।`, `पवन सदन गत नगर नमन।`, `भजन करत नर सकल॥`];
  const at: { x: number; y: number; s: string }[] = [], plain: typeof at = [];
  for (const c of [0, 1]) for (const v of [0, 1]) verse(2 * c + v).forEach((s, l) => {
    plain.push({ x: 60 + 160 * c, y: 700 - 15 * (4 * v + l), s });
    at.push({ x: 60 + 160 * c, y: 700 - 15 * (4 * v + l), s: l === 3 ? `भजन करत नर॥${2 * c + v + 1}॥` : s });
  });
  for (const set of [plain, at]) assert.equal(readLines(setLines([...set].sort((a, b) => b.y - a.y || a.x - b.x))), set.map((p) => p.s).join(" "));
});

test("second look: one verse stretched to full width is not two columns, whatever stands over it", () => {
  // the wide spaces fall nearly under each other, and the line above ends in a double danda too
  const rows: [number, string][][] = [[[40, "धरण कर लय भजन नमन॥५॥"]], [[52, "बदन पइठ पन सकल सम"], [211, "बहर नगर नमन गत आव।"]],
    [[52, "मग बद तह सरस कमल"], [205, "सर सकल सदन रज नव॥"]], [[52, "मह सरनह जह रजत मन"], [206, "लग कमल चरण तब पठव।"]],
    [[52, "बध बल मरम भजन जल"], [201, "तर मन कहत सब पव॥६॥"]]];
  const at = rows.flatMap((r, i) => r.map(([x, s]) => ({ x, y: 700 - 20 * i, s, gap: 0.45 })));
  at.unshift({ x: 40, y: 720, s: "नगर पवन कमल नयन सुमन चरण सदन भजन करत", gap: 0.3 });
  assert.equal(readLines(setLines(at, 14)), at.map((p) => p.s).join(" "));
});

const WORDS = "कमल नयन सम सदन मन सुमन चरण रज सरस भजन गगन पवन गत नगर करत नर सकल जल रजत घर अचल धरण करवट नमक खबर परवत शहर बचपन अदरक मखमल".split(" ");
/** Names and addresses that wrap, their lines set out to `wide`; the last line of each is short. */
const entries = (x: number, wide: number, seed: number, lines: number[]) => {
  const out: { x: number; y: number; s: string; gap?: number }[] = [];
  let w = seed;
  for (const n of lines) for (let l = 0; l < n; l++) {
    const own: string[] = [], room = (l < n - 1 ? wide : 0.6 * wide) / 11, long = () => own.join("").length * 0.45;
    while (long() + own.length * 0.3 < room - 2) own.push(WORDS[(w += 7) % WORDS.length]);
    out.push({ x, y: 700 - 14 * out.length, s: own.join(" "), ...(l < n - 1 ? { gap: (room - long()) / (own.length - 1) } : {}) });
  }
  return out;
};

test("two lists of names whose lines share one grid, with hardly a gutter between, are read one after the other", () => {
  const left = entries(60, 200, 0, [2, 3, 1, 2, 2, 3, 1, 2]), right = entries(267, 200, 4, [3, 2, 2, 1, 3, 2, 2, 1]);
  const at = [...left, ...right].sort((a, b) => b.y - a.y || a.x - b.x);
  assert.equal(readLines(setLines(at)), [...left, ...right].map((p) => p.s).join(" "));
});

test("the page numbers of a list of contents stay with their entries", () => {
  const at: { x: number; y: number; s: string; gap?: number }[] = [];
  // justified, so that the spaces of one line are not those of the next
  let y = 720;
  for (const [i, n] of [1, 3, 2, 1, 3, 2, 1, 3, 2].entries()) for (let l = 0; l < n; l++, y -= 15) {
    at.push({ x: 60, y, s: Array.from({ length: l < n - 1 ? 11 : 4 }, (_, k) => WORDS[(i * 11 + l * 5 + k * 3) % WORDS.length]).join(" "), gap: 0.26 + 0.05 * ((i * 3 + l * 2) % 4) });
    if (l === n - 1) at.push({ x: 440, y, s: String(3 + 9 * i) });
  }
  assert.equal(readLines(setLines(at)), at.map((p) => p.s).join(" "));
});

test("a small note close beside the text is not cut into its lines", () => {
  const text = entries(60, 330, 3, [6, 5, 5, 4]), note = ["नगर पवन", "सदन गत", "कमल"];
  const small = (from: number) => setLines(note.map((s, i) => ({ x: 397, y: text[from].y - 1 - 10 * i, s })), 8);
  const got = readLines([...setLines(text), ...small(0), ...small(11)]);
  assert.equal(got.split(note.join(" ")).length, 3, got);
  assert.equal(got.replaceAll(note.join(" "), "").replace(/\s+/g, " ").trim(), text.map((p) => p.s).join(" "));
});

test("strokes that outline the letters rule no table", () => {
  const at = [0, 1, 2, 3, 4, 5].map((i) => ({ x: 60, y: 700 - 15 * i, s: "नगर पवन कमल नयन सुमन चरण" }));
  const placed = setLines(at), rules: Rule[] = placed.filter((g) => !g.space && g.y < 680).flatMap((g) => [0, 0.4].flatMap((d): Rule[] => [
    { level: true, at: g.y - 1 + d * 25, from: g.x, to: g.end }, { level: false, at: g.x + d * 11, from: g.y - 1, to: g.y + 9 }]));
  const { lines } = layOut(placed, rules);
  assert.equal(lines.length, at.length);
  assert.ok(lines.every((l) => !l.cells && !l.apart), "taken for a table");
  assert.equal(readLines(placed, rules), at.map((p) => p.s).join(" "));
});

test("a solid disc is a bullet; the bow with a dot is the chandrabindu in Hindi", () => {
  const doc = made(() => ""), disc = 9002, round = Array.from({ length: 32 }, (_, i) => (i * Math.PI) / 16).flatMap((a) => [0.35 + 0.25 * Math.cos(a), 0.3 + 0.25 * Math.sin(a)]);
  doc.fonts.get("f1")!.shapes.set(disc, { advance: 0.7, contours: [Float64Array.from(round)] });
  for (const p of doc.paragraphs) p.unshift({ font: "f1", code: disc }, { font: "f1", code: -1 });
  const text = bare(rescue(doc, reader, models).text);
  assert.equal(text.match(/•/g)?.length, doc.paragraphs.length);
  assert.deepEqual(wrongWords(text.replaceAll("• ", ""), book.text), []);
  assert.equal(bowed("यहॉं ऑंख मॅं"), "यहाँ ऑंख मँ");
});

test("the number of a stanza between dandas stands apart from the line's own stop", () => {
  const doc = made(() => ""), danda = slotOf("।"), p = doc.paragraphs[0].slice(0, 8);
  let x = 0;
  const wide = (g: Glyph) => (g.code === -1 ? 0.3 : doc.fonts.get("f1")!.shapes.get(g.code)!.advance);
  const stop = [danda, danda, -1, danda].map((code): Glyph => ({ font: "f1", code, ...(code === -1 ? { gap: true } : {}) }));
  doc.paragraphs.push([...p, ...stop].map((g) => { const out = { ...g, x, y: 0, size: 1 }; x += g.gap ? 0.8 : wide(g); return out; }));
  assert.match(bare(rescue(doc, reader, models).text), /।। ।$/);
});

test("stanzas set now left, now further in, each below the one before, are one column; each line of verse is a line", () => {
  for (const [inset, end] of [[70, "॥"], [130, "॥"], [130, ""], [170, "॥"]] as const) for (const size of [2, 4]) {
    const words = ["कमल नयन सम सदन मन", "सुमन चरण रज सरस भजन गगन", "पवन सदन गत नगर", "भजन करत नर सकल जलधर", "रजत सरस घर"];
    const at: { x: number; y: number; s: string }[] = [];
    for (let v = 0, y = 720; v < 6; v++, y -= 9) for (let l = 0; l < size; l++, y -= 15) at.push({ x: v % 2 ? 60 + inset : 60, y, s: words[(v + 2 * l) % 5] + (l % 2 ? end : end && "।") });
    const { lines, notes } = layOut(setLines(at), []);
    const got = toParagraphs(lines, notes).map((p) => p.map((g) => (g.code === -1 ? " " : String.fromCodePoint(g.code))).join(""));
    assert.deepEqual(got, at.map((p) => p.s), `${inset} ${end} ${size}`);
  }
});

test("a frame beside verse comes whole, before or after it, its label first, however it is drawn", async () => {
  // a rounded frame: four sides and four curves; stroked, or filled as one coloured panel
  const rounded = (x0: number, y0: number, x1: number, y1: number, r: number, end: string) => `1 w 0.9 0.95 1 rg ${x0 + r} ${y0} m ${x1 - r} ${y0} l ${x1} ${y0} ${x1} ${y0} ${x1} ${y0 + r} c ${x1} ${y1 - r} l ${x1} ${y1} ${x1} ${y1} ${x1 - r} ${y1} c ${x0 + r} ${y1} l ${x0} ${y1} ${x0} ${y1} ${x0} ${y1 - r} c ${x0} ${y0 + r} l ${x0} ${y0} ${x0} ${y0} ${x0 + r} ${y0} c h ${end} 0 g\n`;
  for (const end of ["S", "f", "B"]) for (const r of [4, 14]) for (const off of [0, 1.5, 6]) {
    const words = filler(), verse: { x: number; y: number; s: string }[] = [];
    for (let l = 0; l < 16; l++) verse.push({ x: 60, y: 760 - 15 * l - 8 * Math.floor(l / 4), s: words(3 + (l % 2)) });
    const top = 750, inside = [0, 1, 2, 3, 4, 5].map((l) => ({ x: 335, y: 730 - off - 15 * l, s: l % 2 ? words(3) : `${l / 2 + 1}. ${words(3)}` }));
    const label = { x: 350, y: top - 4, s: words(2) }, all = [...verse, ...inside, label].sort((a, b) => b.y - a.y || a.x - b.x);
    const got = (await pageText(rounded(322, 640, 530, top, r, end) + all.map((p) => put(p.x, p.y, p.s)).join(""))).join(" ");
    const poem = verse.map((p) => p.s).join(" "), frame = [label, ...inside].map((p) => p.s).join(" ");
    assert.ok(got === `${poem} ${frame}` || got === `${frame} ${poem}`, `${end} ${r} ${off}: ${got}`);
  }
});

test("a sign before the items of a list is a bullet, and no control character ever comes out", () => {
  for (const said of ["\u0083", "\uf0d1", "\u0007"]) {
    const doc = made(() => "");
    const square = { advance: 0.6, contours: [Float64Array.from([0.1, 0.1, 0.1, 0.6, 0.5, 0.6, 0.5, 0.1])] };
    doc.fonts.set("f2", { id: "f2", name: "Signs", shapes: new Map([[5, square], [6, square]]), said: new Map([[5, said], [6, "\u0091"]]) });
    for (const p of doc.paragraphs) p.unshift({ font: "f2", code: 5 }, { font: "f2", code: -1 });
    doc.paragraphs[0].push({ font: "f2", code: 6 });
    const { text } = rescue(doc, reader, models);
    assert.equal(text.match(/^•/gm)?.length, doc.paragraphs.length);
    assert.doesNotMatch(text, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\ue000-\uf8ff]/);
  }
});

test("a piece of a letter that looks like a mark is no mark inside a word", () => {
  const doc = made(() => ""), piece = 9003, tta = slotOf("ट");
  const bar = [[0.1, 0.25, 0.1, 0.75, 0.18, 0.75, 0.18, 0.25], [0.1, 0, 0.1, 0.1, 0.18, 0.1, 0.18, 0]];
  doc.fonts.get("f1")!.shapes.set(piece, { advance: 0.28, contours: bar.map((c) => Float64Array.from(c)) });
  let put = 0;
  doc.paragraphs = doc.paragraphs.map((p) => p.flatMap((g, i) => (g.code === tta && p[i + 1] && p[i + 1].code !== -1 ? (put++, [g, { ...g, code: piece }]) : [g])));
  assert.ok(put >= 2, `only ${put}`);
  assert.doesNotMatch(rescue(doc, reader, models).text, /[\u0900-\u0963][!|][\u0900-\u0963]/);
});

test("words with a hair of space between them come apart where the words say so", () => {
  const doc = made(() => "");
  const want = book.text.trim().split("\n");
  for (const [n, p] of doc.paragraphs.slice(0, 6).entries()) {
    // before the first small word (का, से) that follows a longer one; words of two letters are left as they stand
    const words = want[n].split(" "), k = words.findIndex((w, i) => i > 0 && /^(का|के|को|से|था)$/.test(w) && (words[i - 1].match(/[क-ह]/g)?.length ?? 0) >= 2);
    const at = p.flatMap((g, i) => (g.code === -1 ? [i] : []))[k - 1];
    doc.paragraphs.push(p.flatMap((g, i) => (i === at ? [] : i === at + 1 ? [{ ...g, thin: true }] : [g])));
  }
  const got = bare(rescue(doc, reader, models).text).split("\n");
  assert.deepEqual(got.slice(0, want.length), want);
  // फिरसे stands in the word lists as one word too, so it is left as it was set
  assert.deepEqual(got.slice(want.length), want.slice(0, 6).map((l) => l.replace("फिर से", "फिरसे")));
});

test("the number of a sub-section beside a note does not cut the note; the coloured cells of a ruled table are no boxes", () => {
  const note = ["परवत शहर", "अचल धरण", "खबर नमक", "सदन बचपन"], full = "कमल नयन सम सदन मन सुमन चरण रज सरस भजन गगन पवन गत";
  const text: { x: number; y: number; s: string }[] = [];
  for (let s = 0; s < 4; s++) for (const [l, t] of [`${s + 1}. (1) ${full}`, `(2) ${full} नगर`, `${full} करत नर`, `(3) ${full}`, "सकल जल"].entries()) text.push({ x: 60, y: 760 - 90 * s - 15 * l, s: t });
  const small = [0, 1, 2, 3].flatMap((s) => setLines(note.map((n, l) => ({ x: 430, y: 760 - 90 * s - 10 * l, s: n })), 9));
  const got = readLines([...setLines(text), ...small]);
  assert.equal(got.split(note.join(" ")).length, 5, got);
  assert.equal(got.replaceAll(note.join(" "), "").replace(/\s+/g, " ").trim(), text.map((p) => p.s).join(" "));

  const rows = [0, 1, 2, 3].map((r) => [WORDS[r], [WORDS[r + 5], WORDS[r + 9]], WORDS[r + 14]] as const), at: typeof text = [], rules: Rule[] = [];
  rows.forEach(([a, b, c], r) => {
    const top = 700 - 40 * r;
    at.push({ x: 65, y: top - 12, s: a }, { x: 165, y: top - 12, s: b[0] }, { x: 165, y: top - 27, s: b[1] }, { x: 265, y: top - 12, s: c });
    rules.push({ level: true, at: top, from: 60, to: 360 });
    if (r % 2) rules.push({ level: true, at: top, from: 60, to: 160, panel: top - 40 });
  });
  rules.push({ level: true, at: 540, from: 60, to: 360 }, ...[60, 160, 260, 360].map((x): Rule => ({ level: false, at: x, from: 540, to: 700 })));
  assert.equal(readLines(setLines(at), rules), rows.flat(2).join(" "));
});

test("an act: a note in the type of the text, close beside its clause, never goes into a sentence of it", () => {
  const parts = [["5अ. ", 4, ["परवत शहर", "अचल [धरण", "खबर नमक]"]], ["2[5ब. ", 3, ["सदन बचपन", "मखमल घर"]], ["5क. ", 5, ["धरण करवट", "रजत सुमन", "1936 चा", "सकल नर"]], ["5ड. ", 3, ["मखमल", "अचल मन"]]] as const;
  for (const side of [1, -1]) for (const near of [6, 9]) for (const pitch of [11.6, 14, 15]) {
    const at: { x: number; y: number; s: string; gap?: number }[] = [], notes: typeof at = [], text: string[] = [], x = side > 0 ? 60 : 150 + near;
    let y = 760, seed = 0;
    for (const [no, n, note] of parts) {
      const own = entries(x, 330, (seed += 5), [n]);
      own.forEach((l, i) => {
        const s = i ? l.s : no + l.s.slice(no.length).trimStart(), long = [...s].filter((c) => c !== " ").length * 0.45;
        at.push({ x, y: y - 15 * i, s, gap: i < n - 1 ? (30 - long) / (s.split(" ").length - 1) : 0.3 });
        text.push(s);
      });
      note.forEach((s, i) => notes.push({ x: side > 0 ? 390 + near : 60, y: y - pitch * i, s }));
      y -= 15 * Math.max(n, note.length) + 3;
    }
    let got = readLines(setLines([...at, ...notes].sort((a, b) => b.y - a.y || a.x - b.x)));
    for (const [, , note] of parts) { assert.ok(got.includes(note.join(" ")), `${side} ${near} ${pitch}: ${note.join(" ")} | ${got}`); got = got.replace(note.join(" "), " "); }
    assert.equal(got.replace(/\s+/g, " ").trim(), text.join(" "), `${side} ${near} ${pitch}`);
  }
});

test("the contents of an act: a number with a letter stays with its title, under the heading of the column", () => {
  for (const head of ["धाराएं", "धाराएं :", "कलमे"]) for (const own of ["19क.", "5अ.", "[7ख.]"]) for (const at0 of [0, 1, 3]) {
    const at = [{ x: 60, y: 760, s: head }], titles = [9, 5, 13, 3, 15, 7, 11, 4, 14, 8].map((n, i) => ({ s: Array.from({ length: n }, (_, k) => WORDS[(i * 5 + k * 7) % WORDS.length]).join(" ") }));
    titles.forEach((t, i) => at.push({ x: 60, y: 743 - 15 * i, s: i === at0 ? own : `${19 + i}.` }, { x: 90, y: 743 - 15 * i, s: `${t.s}.` }));
    assert.equal(readLines(setLines(at)), at.map((p) => p.s).join(" "));
  }
});

test("the number word in brackets that hangs before a clause stays on its own line, footnote mark or not", () => {
  const small = (x: number, y: number) => setLines([{ x, y, s: "3" }], 7);
  for (const room of [2, 6, 14]) for (const lines of [[1, 1, 1, 1, 1, 1], [3, 1, 6, 1, 2, 4], [1, 4, 1, 1, 5, 1]]) for (const mark of [-1, 0, 2, 5]) {
    const labels = ["(चौदह)", "(पन्द्रह)", "(सोलह)", "(सत्रह)", "(अठारह)", "(उन्नीस)"], x = 60 + 12 + 8 * 0.45 * 11 + room, placed: Placed[] = [], want: string[] = [];
    let y = 760;
    lines.forEach((n, i) => {
      const own = entries(x, 340, 5 * i, [n]), at = i === mark ? 60 : 72;
      if (i === mark) placed.push(...small(at - 4, y + 3.5));
      placed.push(...setLines([{ x: at, y, s: (i === mark ? "‘" : "") + labels[i] }]), ...setLines(own.map((l, k) => ({ ...l, y: y - 15 * k }))));
      want.push((i === mark ? "3‘" : "") + labels[i], ...own.map((l) => l.s)); y -= 15 * n;
    });
    assert.equal(readLines(placed).replace(/ /g, ""), want.join("").replace(/ /g, ""), `${room} ${lines} ${mark}`);
  }
});

test("the first word of a line that stands where the numbers of a list hang is no note", () => {
  const at = [{ x: 60, y: 760, s: "मखमलघर" }, { x: 94, y: 760, s: "कमल नयन सदन गगन पवन रजत अचल मन" }];
  for (let i = 0; i < 7; i++) at.push({ x: 60, y: 744 - 16 * i, s: `${i + 1}.` }, { x: 94, y: 744 - 16 * i, s: Array.from({ length: 6 + ((i * 3) % 7) }, (_, k) => WORDS[(i * 5 + k * 7) % WORDS.length]).join(" ") });
  for (const more of [[], [{ x: 24, y: 746 - 32, s: "नमक" }]]) assert.match(readLines(setLines([...at, ...more])), /^मखमलघर कमल नयन सदन/);
});

test("the names of the speakers in a play stay with what they say, line by line", () => {
  const speech = entries(130, 360, 2, [1, 1, 3, 1, 1, 1, 2, 1, 1, 4]), at: typeof speech = [], names = ["शलय–", "करण–"];
  let turn = 0;
  speech.forEach((l, i) => { if (i === 0 || !speech[i - 1].gap) at.push({ x: 60, y: l.y, s: names[turn++ % 2] }); at.push(l); });
  // one speech fills its line to the end
  for (const l of at) if (l.x === 130 && l.y < 640 && l.y > 600) l.gap = (360 / 11 - [...l.s].filter((c) => c !== " ").length * 0.45) / (l.s.split(" ").length - 1);
  assert.equal(readLines(setLines(at)), at.map((p) => p.s).join(" "));
});

test("the bullets of a list stay with their items where a word stands in the margin between them", () => {
  const items = entries(150, 360, 2, [3, 2, 1, 2, 2, 1]), at: typeof items = [];
  items.forEach((l, i) => { if (!i || !items[i - 1].gap) at.push({ x: 132, y: l.y, s: "•" }); at.push(l); });
  const second = items.findIndex((l, i) => i > 0 && !items[i - 1].gap), got = readLines(setLines([...at, { x: 60, y: items[second].y - 20, s: "मखमल बचपन" }]));
  assert.equal(got.replace(/मखमल बचपन /, ""), at.map((p) => p.s).join(" "));
});

test("a few words in the margin beside a few lines do not cut the paragraphs into lines", () => {
  const body = entries(144, 390, 3, [5, 4, 4]).map((l) => ({ ...l, y: l.y - 40 }));
  const words = [{ x: 60, y: 764, s: "नगर" }, { x: 50, y: 746, s: "मखमल" }, { x: 98, y: 730, s: "घर" }];
  const { lines, notes } = layOut(setLines([...words, ...body].sort((a, b) => b.y - a.y || a.x - b.x)), []);
  assert.equal(toParagraphs(lines, notes).filter((p) => p.length > 40).length, 3);
});

test("an item of a list begins a paragraph though the item before it fills its line", () => {
  const lines = entries(60, 400, 5, [6]).slice(0, 5), more = entries(60, 400, 9, [3]).map((l) => ({ ...l, y: l.y - 14 * 12 }));
  for (const marks of [["•", "•", "•", "•", "•"], ["१.", "२.", "३.", "४.", "५."], ["1.", "2.", "3.", "4.", "5."]]) {
    const at = lines.map((l, i) => ({ ...l, s: marks[i] + l.s.slice(marks[i].length) }));
    const { lines: laid, notes } = layOut(setLines([...at, ...more]), []);
    assert.equal(toParagraphs(laid, notes).length, 6);
  }
});
