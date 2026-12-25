/**
 * A small book typed in an old Indian font, made for the tests: our own text (tests/fixtures/legacy-font-book.json),
 * letters cut from an open font (Tiro Devanagari Hindi, SIL OFL) and put on scrambled codes, as a Word file that
 * carries its font and as a PDF. Nobody's document and nobody's font. A pass on it says the machinery works; it is no
 * measurement on real books.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const book = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures/legacy-font-book.json"), "utf8")) as {
  shapes: Record<string, { a: number; c: number[][] }>; text: string; typed: number[][][];
};
export const FONT = "Shree-Test-0001";
/** Two chapters: a heading is two words of the first line under it. */
export const CHAPTERS = [{ from: 0, to: 5, head: [2, 4] }, { from: 5, to: 11, head: [0, 2] }];
export const lines = book.text.trim().split("\n");
export const headOf = (c: (typeof CHAPTERS)[number]) => lines[c.from].split(" ").slice(...c.head).join(" ");

const u16 = (n: number) => [(n >> 8) & 255, n & 255], u32 = (n: number) => [...u16(n >>> 16), ...u16(n & 0xffff)];
function record(contours: number[][]): number[] {
  const round = contours.map((c) => c.map(Math.round)), pts = round.flatMap((c) => c.filter((_, i) => i % 2 === 0).map((x, i) => [x, c[2 * i + 1]]));
  let end = -1;
  const ends = round.flatMap((c) => u16((end += c.length / 2)));
  const delta = (k: number) => pts.flatMap((p, i) => u16((p[k] - (i ? pts[i - 1][k] : 0)) & 0xffff));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [...u16(contours.length), ...u16(Math.min(...xs) & 0xffff), ...u16(Math.min(...ys) & 0xffff), ...u16(Math.max(...xs) & 0xffff), ...u16(Math.max(...ys) & 0xffff), ...ends, ...u16(0), ...pts.map(() => 1), ...delta(0), ...delta(1)];
}
const codes = Object.keys(book.shapes).map(Number);

/** The font as a TrueType file. */
export function fontFile(): Uint8Array {
  const loca = [0, 0], glyf: number[] = [], n = codes.length + 1;
  for (const c of codes) { glyf.push(...record(book.shapes[c].c)); while (glyf.length % 4) glyf.push(0); loca.push(glyf.length); }
  // a Windows symbol map, as these fonts have: the codes at F000 and up
  const seg = [...codes].sort((a, b) => a - b).map((c) => [0xf000 + c, codes.indexOf(c) + 1]);
  const segs = [...seg, [0xffff, 0]], cnt = segs.length, two = 2 * 2 ** Math.floor(Math.log2(cnt));
  const sub4 = [...u16(4), ...u16(16 + 8 * cnt), ...u16(0), ...u16(2 * cnt), ...u16(two), ...u16(Math.log2(two / 2)), ...u16(2 * cnt - two), ...segs.flatMap((s) => u16(s[0])), ...u16(0), ...segs.flatMap((s) => u16(s[0])),
    ...segs.flatMap((s) => u16((s[1] - s[0]) & 0xffff)), ...segs.flatMap(() => u16(0))];
  const name = [...FONT], names = [1, 4, 6].map((id) => [...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(name.length * 2), ...u16(0)]);
  const tables: Record<string, number[]> = {
    "OS/2": [...u16(4), ...u16(500), ...u16(400), ...u16(5), ...u16(0), ...new Array(20).fill(0), ...u16(0), ...new Array(10).fill(0), ...new Array(16).fill(0), 84, 69, 83, 84, ...u16(64), ...u16(0xf020), ...u16(0xf0ff), ...u16(900), ...u16(65236), ...u16(0), ...u16(1000), ...u16(400), ...u32(0x80000000), ...u32(0), ...u16(500), ...u16(700), ...u16(0), ...u16(32), ...u16(1)],
    cmap: [...u16(0), ...u16(1), ...u16(3), ...u16(0), ...u32(12), ...sub4],
    glyf,
    head: [...u32(0x10000), ...u32(0x10000), ...u32(0), ...u32(0x5f0f3cf5), ...u16(0), ...u16(1000), ...new Array(16).fill(0), ...u16(0), ...u16(65136), ...u16(1200), ...u16(1100), ...u16(0), ...u16(8), ...u16(2), ...u16(1), ...u16(0)],
    hhea: [...u32(0x10000), ...u16(900), ...u16(65236), ...u16(0), ...u16(1200), ...new Array(22).fill(0), ...u16(n)],
    hmtx: [...u16(300), ...u16(0), ...codes.flatMap((c) => [...u16(Math.round(book.shapes[c].a)), ...u16(Math.round(Math.min(...book.shapes[c].c.flatMap((k) => k.filter((_, i) => i % 2 === 0)))) & 0xffff)])],
    loca: loca.flatMap(u32),
    maxp: [...u32(0x10000), ...u16(n), ...u16(400), ...u16(10), ...new Array(4).fill(0), ...u16(1), ...new Array(16).fill(0)],
    name: [...u16(0), ...u16(3), ...u16(6 + 36), ...names.flat(), ...name.flatMap((c) => u16(c.charCodeAt(0)))],
    post: [...u32(0x30000), ...new Array(28).fill(0)],
  };
  const list = Object.keys(tables), out = [...u32(0x10000), ...u16(list.length), ...new Array(6).fill(0)];
  let at = 12 + 16 * list.length;
  for (const t of list) { out.push(...[...t].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(at), ...u32(tables[t].length)); at += (tables[t].length + 3) & ~3; }
  for (const t of list) { for (const b of tables[t]) out.push(b); while (out.length % 4) out.push(0); }
  return Uint8Array.from(out);
}

const latin = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join("");

/** The book as a PDF: large headings, justified nowhere, lines of about sixty letters, a page number under each page. */
export function legacyPdf(): Uint8Array {
  const wide = (w: number[]) => w.reduce((a, c) => a + book.shapes[c].a / 1000, 0), hex = (w: number[]) => w.map((c) => c.toString(16).padStart(2, "0")).join("");
  const pages: string[] = [];
  for (const ch of CHAPTERS) {
    let y = 700, s = "";
    const line = (ws: number[][], x: number, size: number) => { for (const w of ws) { s += `BT /F1 ${size} Tf ${x.toFixed(2)} ${y} Td <${hex(w)}> Tj ET\n`; x += (wide(w) + 0.28) * size; } };
    line(book.typed[ch.from].slice(...ch.head), 72, 24); y -= 50;
    for (let p = ch.from; p < ch.to; p++) {
      let row: number[][] = [], x = 90;
      const flush = (first: boolean) => { line(row, first ? 90 : 72, 13); y -= 21; row = []; };
      let first = true;
      for (const w of book.typed[p]) {
        const add = (wide(w) + 0.28) * 13;
        if (x + add > 520) { flush(first); first = false; x = 72; }
        row.push(w); x += add;
      }
      flush(first);
    }
    s += `BT /F2 10 Tf 290 40 Td (${pages.length + 1}) Tj ET\n`;
    pages.push(s);
  }
  const font = latin(fontFile()), widths = Array.from({ length: 224 }, (_, i) => Math.round(book.shapes[i + 32]?.a ?? 0)).join(" ");
  const stream = (s: string, more = "") => `<</Length ${s.length}${more}>>stream\n${s}\nendstream`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>", `<</Type/Pages/Kids[${pages.map((_, i) => `${7 + 2 * i} 0 R`).join(" ")}]/Count ${pages.length}>>`,
    `<</Type/Font/Subtype/TrueType/BaseFont/ABCDEF+${FONT}/FirstChar 32/LastChar 255/Widths[${widths}]/FontDescriptor 4 0 R>>`,
    `<</Type/FontDescriptor/FontName/ABCDEF+${FONT}/Flags 4/FontBBox[0 -400 1200 1100]/ItalicAngle 0/Ascent 900/Descent -300/CapHeight 700/StemV 80/FontFile2 5 0 R>>`,
    stream(font, `/Length1 ${font.length}`),
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
    ...pages.flatMap((p, i) => [`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 6 0 R>>>>/Contents ${8 + 2 * i} 0 R>>`, stream(p)]),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const p = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = pdf.length, n = objects.length + 1;
  pdf += `xref\n0 ${n}\n0000000000 65535 f \n${offsets.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer<</Size ${n}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(pdf, (c) => c.charCodeAt(0));
}

/** A zip with nothing packed. */
export function zip(files: Record<string, string | Uint8Array>): Uint8Array {
  const le16 = (n: number) => [n & 255, (n >> 8) & 255], le32 = (n: number) => [...le16(n & 0xffff), ...le16(n >>> 16)];
  const crc = (b: Uint8Array) => { let c = ~0; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const enc = new TextEncoder(), body: number[] = [], dir: number[] = [];
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), b = typeof text === "string" ? enc.encode(text) : text, at = body.length;
    const same = [...le16(20), ...le16(0), ...le16(0), ...le32(0), ...le32(crc(b)), ...le32(b.length), ...le32(b.length), ...le16(n.length), ...le16(0)];
    body.push(...le32(0x04034b50), ...same, ...n); for (const v of b) body.push(v);
    dir.push(...le32(0x02014b50), ...le16(20), ...same, ...le16(0), ...le16(0), ...le16(0), ...le32(0), ...le32(at), ...n);
  }
  const count = Object.keys(files).length;
  return Uint8Array.from([...body, ...dir, ...le32(0x06054b50), ...le32(0), ...le16(count), ...le16(count), ...le32(dir.length), ...le32(body.length), ...le16(0)]);
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const xmlText = (ws: number[][]) => ws.map((w) => String.fromCharCode(...w)).join(" ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const run = (text: string, more = "") => `<w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}"/>${more}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;

/** The book as a Word file: Heading 1s, a bold word, a footnote, an English line; with its font inside, or without. */
export function legacyDocx(embed = true): Uint8Array {
  let body = "";
  CHAPTERS.forEach((ch, c) => {
    body += `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run(xmlText(book.typed[ch.from].slice(...ch.head)))}</w:p>`;
    for (let p = ch.from; p < ch.to; p++) {
      const ws = book.typed[p], note = p === 0 ? '<w:r><w:footnoteReference w:id="2"/></w:r>' : "";
      body += p === 1 ? `<w:p>${run(xmlText(ws.slice(0, 2)) + " ")}${run(xmlText(ws.slice(2, 3)), "<w:b/>")}${run(" " + xmlText(ws.slice(3)))}</w:p>` : `<w:p>${run(xmlText(ws))}${note}</w:p>`;
    }
    if (c === 0) body += '<w:p><w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/></w:rPr><w:t>Printed at the old press, 1987.</w:t></w:r></w:p>';
  });
  const files: Record<string, string | Uint8Array> = {
    "[Content_Types].xml": '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/></Types>',
    "_rels/.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels": '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/></Relationships>',
    "word/document.xml": `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`,
    "word/styles.xml": `<?xml version="1.0"?><w:styles ${W}><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`,
    "word/footnotes.xml": `<?xml version="1.0"?><w:footnotes ${W}><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="2"><w:p><w:r><w:footnoteRef/></w:r>${run(" " + xmlText(book.typed[1].slice(0, 5)))}</w:p></w:footnote></w:footnotes>`,
    "word/fontTable.xml": `<?xml version="1.0"?><w:fonts ${W}><w:font w:name="${FONT}">${embed ? '<w:embedRegular r:id="rId1" w:fontKey="{00000000-0000-0000-0000-000000000000}"/>' : ""}</w:font></w:fonts>`,
  };
  if (embed) {
    files["word/_rels/fontTable.xml.rels"] = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/></Relationships>';
    files["word/fonts/font1.odttf"] = fontFile(); // the key is all noughts: hidden and plain are the same bytes
  }
  return zip(files);
}
/** What the footnote says. */
export const NOTE = lines[1].split(" ").slice(0, 5).join(" ");
