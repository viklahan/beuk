/** A Word file's letters: which character in which font, and the fonts it carries inside. */
import type { Glyph, LegacyDocument, LegacyFont } from "./types.js";
import { FontFile } from "./sfnt.js";

/** The files of a zip, inflated with the platform's own decompressor (browser and Node alike). */
export async function unzip(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let e = data.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a .docx file (no zip directory)");
  const out = new Map<string, Uint8Array>();
  let p = v.getUint32(e + 16, true);
  for (let i = v.getUint16(e + 10, true); i > 0; i--) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), full = v.getUint32(p + 24, true);
    const n = v.getUint16(p + 28, true), x = v.getUint16(p + 30, true), c = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(data.subarray(p + 46, p + 46 + n));
    p += 46 + n + x + c;
    if (!/\.(xml|rels|odttf|ttf|otf)$/i.test(name)) continue;
    if (full > 80e6) throw new Error(`${name} is too large to read`);
    const from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const raw = data.slice(from, from + size);
    if (method === 0) out.set(name, raw);
    else if (method === 8) {
      const s = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      // a damaged part (a font, a style list) is left out; whoever needs it says that it is missing
      try { out.set(name, new Uint8Array(await new Response(s).arrayBuffer())); } catch { /* as if it were not there */ }
    }
  }
  return out;
}

interface Tag { name: string; attrs: string; open: boolean; close: boolean; text: string }
/** Tags in order, each with the text that follows it: all the XML this needs. */
function* tags(xml: string): Generator<Tag> {
  const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>([^<]*)/g;
  for (let m; (m = re.exec(xml)); ) yield { name: m[2], attrs: m[3], open: !m[1], close: !!m[1] || !!m[4], text: m[5] };
}
const letter = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "\ufffd");
const plain = (s: string) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) =>
  h ? letter(parseInt(h, 16)) : d ? letter(+d) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[n] ?? m);
const attr = (t: Tag, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(t.attrs);
  return m ? plain(m[1] ?? m[2]) : undefined;
};

interface Fonts { ascii?: string; high?: string }
interface Style { based?: string; fonts: Fonts }

function readFonts(t: Tag, into: Fonts): void {
  const a = attr(t, "w:ascii"), h = attr(t, "w:hAnsi");
  if (a) into.ascii = a;
  if (h ?? a) into.high = h ?? a;
}

export async function readDocx(data: Uint8Array, extra: { name: string; data: Uint8Array }[] = []): Promise<LegacyDocument> {
  const zip = await unzip(data);
  const text = (n: string) => { const b = zip.get(n); return b ? new TextDecoder().decode(b) : ""; };
  const main = text("word/document.xml");
  if (!main) throw new Error("not a Word document (no word/document.xml)");
  const notes: string[] = [];

  // the fonts it carries, unscrambled with their key
  const files: { name: string; file: FontFile }[] = [];
  const rels = new Map<string, string>();
  for (const t of tags(text("word/_rels/fontTable.xml.rels"))) if (t.name === "Relationship" && t.open) rels.set(attr(t, "Id") ?? "", attr(t, "Target") ?? "");
  let current = "";
  for (const t of tags(text("word/fontTable.xml"))) {
    if (t.name === "w:font" && t.open) current = attr(t, "w:name") ?? "";
    if (!/^w:embed/.test(t.name) || !t.open) continue;
    const target = rels.get(attr(t, "r:id") ?? "");
    const raw = target ? zip.get("word/" + target.replace(/^\/?(word\/)?/, "")) : undefined;
    if (!raw) { notes.push(`the font ${current} is named as embedded but is not in the file`); continue; }
    const key = (attr(t, "w:fontKey") ?? "").replace(/[^0-9a-f]/gi, "");
    const b = raw.slice();
    if (key.length === 32) for (let i = 0; i < 32 && i < b.length; i++) b[i] ^= parseInt(key.substr(30 - 2 * (i % 16), 2), 16);
    try { files.push({ name: current, file: new FontFile(b) }); }
    catch (e) { notes.push(`the embedded font ${current} could not be read (${(e as Error).message})`); }
  }
  for (const x of extra) {
    try { files.push({ name: x.name, file: new FontFile(x.data) }); }
    catch (e) { notes.push(`the font file ${x.name} could not be read (${(e as Error).message})`); }
  }

  // styles, so that a run with no font of its own finds one
  const styles = new Map<string, Style>();
  const base: Fonts = {};
  let normal = "";
  {
    let s: Style | null = null, defaults = false;
    for (const t of tags(text("word/styles.xml"))) {
      if (t.name === "w:rPrDefault") defaults = t.open && !t.close;
      if (t.name === "w:style") {
        s = null;
        if (t.open) { s = { fonts: {} }; const id = attr(t, "w:styleId") ?? ""; styles.set(id, s); if (attr(t, "w:type") === "paragraph" && attr(t, "w:default") === "1") normal = id; }
      }
      if (s && t.name === "w:basedOn") s.based = attr(t, "w:val");
      if (t.name === "w:rFonts" && t.open) { if (s) readFonts(t, s.fonts); else if (defaults) readFonts(t, base); }
    }
  }
  const styled = (id: string | undefined, depth = 0): Fonts => {
    const s = id ? styles.get(id) : undefined;
    if (!s || depth > 20) return {};
    return { ...styled(s.based, depth + 1), ...s.fonts };
  };

  const fonts = new Map<string, LegacyFont>();
  const paragraphs: Glyph[][] = [];
  const fontNamed = (name: string): LegacyFont => {
    let f = fonts.get(name);
    if (!f) { f = { id: name, name, shapes: new Map(), said: new Map() }; fonts.set(name, f); }
    return f;
  };
  const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
  const put = (para: Glyph[], name: string, ch: number) => {
    if (ch === 32 || ch === 0xa0 || ch === 9 || ch === 10) { if (para.length && para[para.length - 1].code !== -1) para.push({ font: name, code: -1 }); return; }
    const f = fontNamed(name);
    if (!f.said.has(ch)) f.said.set(ch, String.fromCodePoint(ch));
    para.push({ font: name, code: ch });
  };

  let para: Glyph[] = [], run: Fonts = {}, pStyle: string | undefined, rStyle: string | undefined;
  let inRunProps = false, inParaProps = false, inText = false, skip = 0;
  const outer: { para: Glyph[]; pStyle: string | undefined }[] = [];
  // footnotes and endnotes stand in files of their own, and are read after the body
  const parts = [main];
  if (!/<w:(foot|end)note\s/.test(main)) for (const n of ["word/footnotes.xml", "word/endnotes.xml"]) parts.push(text(n));
  for (const part of parts) for (const t of tags(part)) {
    // text a tracked change took out, and the second copy of a text box, are not the book
    if (t.name === "w:del" || t.name === "mc:Fallback" || t.name === "w:instrText") { if (t.open && !t.close) skip++; else if (!t.open) skip--; }
    if (skip > 0) continue;
    if (t.name === "w:p") {
      if (t.open) { if (para.length || inParaProps) outer.push({ para, pStyle }); para = []; pStyle = undefined; }
      if (t.close) {
        while (para.length && para[para.length - 1].code === -1) para.pop();
        if (para.length) paragraphs.push(para);
        const o = outer.pop();
        para = o?.para ?? []; pStyle = o?.pStyle;
      }
    } else if (t.name === "w:pPr") inParaProps = t.open && !t.close;
    else if (t.name === "w:pStyle") pStyle = attr(t, "w:val");
    else if (t.name === "w:r" && t.open) { run = {}; rStyle = undefined; }
    else if (t.name === "w:rPr") inRunProps = t.open && !t.close;
    else if (t.name === "w:rStyle") rStyle = attr(t, "w:val");
    else if (t.name === "w:rFonts" && inRunProps && !inParaProps) readFonts(t, run);
    else if (t.name === "w:t" || t.name === "w:tab" || t.name === "w:br" || t.name === "w:cr" || t.name === "w:sym" || t.name === "w:noBreakHyphen") {
      const f = { ...base, ...styled(pStyle ?? normal), ...styled(rStyle), ...run };
      const low = f.ascii ?? f.high ?? "Times New Roman", high = f.high ?? low;
      inText = t.name === "w:t" && t.open && !t.close;
      if (t.name === "w:sym") {
        if (t.open) { const c = parseInt(attr(t, "w:char") ?? "", 16); if (c) put(para, attr(t, "w:font") ?? high, c >= 0xf000 && c <= 0xf0ff ? c - 0xf000 : c); }
      } else if (t.name === "w:noBreakHyphen") put(para, low, 45);
      else if (t.name !== "w:t") { if (t.open) put(para, low, 32); }
      else if (inText) for (const c of plain(t.text)) {
        let ch = c.codePointAt(0)!;
        if (ch >= 0xf000 && ch <= 0xf0ff) ch -= 0xf000;
        put(para, ch < 128 ? low : high, ch);
      }
    }
  }

  // outlines for the codes in use, from the file that knows most of them
  for (const f of fonts.values()) {
    const own = files.filter((x) => same(x.name, f.name) || same(x.file.name, f.name));
    let best: FontFile | null = null, most = 0;
    for (const { file } of own) {
      let n = 0;
      for (const c of f.said.keys()) if (file.map.has(c)) n++;
      if (n > most) { most = n; best = file; }
    }
    if (best) for (const c of f.said.keys()) { const g = best.map.get(c); if (g === undefined) continue; try { f.shapes.set(c, best.shape(g)); } catch { (f.damaged ??= new Set()).add(c); } }
  }
  return { kind: "docx", fonts, paragraphs, notes };
}
