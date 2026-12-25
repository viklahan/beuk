/**
 * A Word file typed in a legacy font, rewritten in Unicode in place.
 *
 * Only the letters change: every heading, note, table, picture and style stays as it was, so the file then goes through
 * the import every Word file goes through. The converter reads the text; here each of its words is put back into the
 * very characters it came from.
 */
import { readDocx, unzip } from "../legacy/docx.js";
import type { LegacyDocument } from "../legacy/types.js";
import type { Placed } from "./words.js";
import { replaceInZip } from "./zip.js";

/** One letter of the file: its place in the XML, or the whole element that stands for it (a symbol, a hyphen, a break). */
interface Spot { from: number; to: number; element: boolean; code: number }
export interface OpenDocx { doc: LegacyDocument; zip: Map<string, Uint8Array>; bytes: Uint8Array; xml: string; spots: Spot[][]; parts: { name: string; from: number; to: number; start: number }[] }

const NOTES = ["word/footnotes.xml", "word/endnotes.xml"];
const dec = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : "");
const enc = (s: string) => new TextEncoder().encode(s);

/** The letters of the XML in the order the converter's reader takes them (src/legacy/docx.ts): the same tags, the same
 *  text left out. openDocx holds the two against each other, letter by letter. */
function spotsOf(xml: string): Spot[][] {
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>([^<]*)/g;
  const out: Spot[][] = [], outer: Spot[][] = [];
  let para: Spot[] = [], props = false, skip = 0;
  const put = (code: number, from: number, to: number, element: boolean) => {
    if (code === 32 || code === 0xa0 || code === 9 || code === 10) { if (para.length && para[para.length - 1].code !== -1) para.push({ from, to, element, code: -1 }); return; }
    para.push({ from, to, element, code });
  };
  for (let m; (m = re.exec(xml)); ) {
    const name = m[2], open = !m[1], close = !!m[1] || !!m[4], start = m.index, tagEnd = m.index + m[0].length - m[5].length;
    if (name === "w:del" || name === "mc:Fallback" || name === "w:instrText") { if (open && !close) skip++; else if (!open) skip--; }
    if (skip > 0) continue;
    if (name === "w:p") {
      if (open) { if (para.length || props) outer.push(para); para = []; }
      if (close) { while (para.length && para[para.length - 1].code === -1) para.pop(); if (para.length) out.push(para); para = outer.pop() ?? []; }
    } else if (name === "w:pPr") props = open && !close;
    else if (name === "w:sym") { if (open) { const c = parseInt(/\sw:char\s*=\s*["']([0-9a-f]+)/i.exec(m[3])?.[1] ?? "", 16); if (c) put(c >= 0xf000 && c <= 0xf0ff ? c - 0xf000 : c, start, tagEnd, true); } }
    else if (name === "w:noBreakHyphen") put(45, start, tagEnd, true);
    else if (name === "w:tab" || name === "w:br" || name === "w:cr") { if (open) put(32, start, tagEnd, true); }
    else if (name === "w:t" && open && !close) {
      const one = /&(?:#x([0-9a-f]+)|#(\d+)|(\w+));|[\s\S]/giu;
      for (let c; (c = one.exec(m[5])); ) {
        const named = c[3] ? ({ amp: 38, lt: 60, gt: 62, quot: 34, apos: 39 } as Record<string, number>)[c[3]] : undefined;
        let code = c[1] ? parseInt(c[1], 16) : c[2] ? +c[2] : named ?? c[0].codePointAt(0)!;
        if (c[3] && named === undefined) { for (let k = 0; k < c[0].length; k++) put(c[0].charCodeAt(k), tagEnd + c.index + k, tagEnd + c.index + k + 1, false); continue; }
        if (code >= 0xf000 && code <= 0xf0ff) code -= 0xf000;
        put(code, tagEnd + c.index, tagEnd + c.index + c[0].length, false);
      }
    }
  }
  return out;
}

/** The body and the notes as one document, so that all of the book helps to read each part of it. */
export async function openDocx(bytes: Uint8Array, fonts: { name: string; data: Uint8Array }[] = []): Promise<OpenDocx> {
  const zip = await unzip(bytes);
  const main = dec(zip.get("word/document.xml")), cut = main.lastIndexOf("</w:body>");
  if (cut < 0) throw new Error("not a Word document (no body)");
  const parts: OpenDocx["parts"] = [{ name: "word/document.xml", from: 0, to: cut, start: 0 }];
  let xml = main.slice(0, cut);
  for (const name of NOTES) {
    const x = dec(zip.get(name)), a = /<w:(?:foot|end)notes\b[^>]*>/.exec(x), b = x.search(/<\/w:(?:foot|end)notes>/);
    if (!a || b < 0) continue;
    const from = a.index + a[0].length;
    parts.push({ name, from, to: b, start: xml.length });
    xml += x.slice(from, b);
  }
  xml += main.slice(cut);
  const doc = await readDocx(replaceInZip(bytes, new Map([["word/document.xml", enc(xml)]])), fonts);
  const spots = spotsOf(xml);
  const agree = spots.length === doc.paragraphs.length && spots.every((p, i) => p.length === doc.paragraphs[i].length && p.every((s, k) => s.code === doc.paragraphs[i][k].code));
  if (!agree) throw new Error("the letters of this Word file could not be lined up with its text");
  return { doc, zip, bytes, xml, spots, parts };
}

/** The file with its legacy words in Unicode. */
export function rewriteDocx(d: OpenDocx, words: Placed[]): Uint8Array {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const edits: { from: number; to: number; text: string }[] = [];
  const edit = (s: Spot, text: string) => edits.push({ from: s.from, to: s.to, text: s.element ? (text ? `<w:t xml:space="preserve">${esc(text)}</w:t>` : "") : esc(text) });
  for (const w of words) {
    if (w.kind === "plain") continue;
    const p = d.spots[w.paragraph];
    for (let i = w.from; i < w.to; i++) edit(p[i], i === w.from ? w.text : "");
  }
  // a letter the converter takes for a space is a space
  d.doc.paragraphs.forEach((p, i) => p.forEach((g, k) => { const s = d.spots[i][k]; if (g.code === -1 && s.code !== -1) edit(s, " "); }));
  edits.sort((a, b) => a.from - b.from);
  const out = new Map<string, Uint8Array>();
  for (const part of d.parts) {
    const whole = dec(d.zip.get(part.name)), shift = part.from - part.start, stop = part.start + (part.to - part.from);
    let text = whole.slice(0, part.from), at = part.from;
    for (const e of edits) {
      if (e.from < part.start || e.from >= stop) continue;
      text += whole.slice(at, e.from + shift) + e.text; at = e.to + shift;
    }
    text += whole.slice(at);
    out.set(part.name, enc(boxes(text)));
  }
  return replaceInZip(d.bytes, out);
}

/** A text box stands twice in a Word file, for new readers and for old ones; the old copy is given the new one's text. */
function boxes(xml: string): string {
  const inner = /(<w:txbxContent\b[^>]*>)([\s\S]*?)(<\/w:txbxContent>)/g;
  return xml.replace(/(<mc:Choice\b[\s\S]*?<\/mc:Choice>)([\s\S]*?)(<mc:Fallback\b[\s\S]*?<\/mc:Fallback>)/g, (all, now: string, between: string, old: string) => {
    const texts = [...now.matchAll(inner)].map((m) => m[2]);
    if (!texts.length || texts.length !== [...old.matchAll(inner)].length) return all;
    let i = 0;
    return now + between + old.replace(inner, (_, a: string, __, b: string) => a + texts[i++] + b);
  });
}
