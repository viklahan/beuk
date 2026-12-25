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
import { boxOf, frameOf, isBox, isSpeck, joined, picture, ShapeReader, tidy, undotted } from "../src/legacy/shape.js";
import { FontFile } from "../src/legacy/sfnt.js";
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
function trueType(glyphs: number[][]): Uint8Array {
  const u16 = (n: number) => [(n >> 8) & 255, n & 255], u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
  const n = glyphs.length + 1, loca = [0, 0], glyf: number[] = [];
  for (const g of glyphs) { glyf.push(...g); while (glyf.length % 4) glyf.push(0); loca.push(glyf.length); }
  const map = Array.from({ length: 256 }, (_, c) => (c >= 33 && c < 33 + glyphs.length ? c - 32 : 0));
  const tables: Record<string, number[]> = {
    cmap: [...u16(0), ...u16(1), ...u16(1), ...u16(0), ...u32(12), ...u16(0), ...u16(262), ...u16(0), ...map],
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
