/**
 * The page's worker for books in legacy Indian fonts (client/assets/legacyrescue.js, made by tools/legacy-import/build.mjs).
 *
 * It is started only for a file whose text looks like one, and only then fetches what it needs (assets/legacy/).
 *   { id, kind, bytes, gibberish, password } -> { id, stage, done } … then { id, ok, result } or { id, ok: false }
 *
 * /old-fonts starts it too, under a policy of its own that lets it fetch those files and nothing else
 * (src/routes/old-fonts-page.ts), and asks to be shown the first pages ({ …, root, show, quick, fonts }):
 *   root    where the files stand, when the worker does not stand beside them
 *   quick   a PDF longer than the pages to show is read that far only, and without the final check: the answer says
 *           whole: false, and the page asks again for the whole book
 */
import { LanguageModel } from "../legacy/language.js";
import { readPdf } from "../legacy/pdf.js";
import { ShapeReader } from "../legacy/shape.js";
import type { LegacyDocument } from "../legacy/types.js";
import type { Pen } from "../legacy-check/judge.js";
import { penOf, type MakeCanvas } from "../legacy-check/pen.js";
import { FACES, PDFJS } from "./parts.js";
import { rescueFile, type Env } from "./index.js";
import type { Show } from "./show.js";
import { opensWithin } from "./zip.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
const me = globalThis as any;
let root: string = me.location.href;
const here = (p: string) => new me.URL(p, root).href as string;
/** What the converter's data weighs, near enough for a bar. */
const WEIGHT = 5_200_000;
async function data(name: string, got: (bytes: number) => void): Promise<Uint8Array> {
  const r = await me.fetch(here("legacy/" + name));
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const from = r.body.getReader(); ; ) {
    const { done, value } = await from.read();
    if (done) break;
    parts.push(value); size += value.length; got(value.length);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}
let parts: Promise<Pick<Env, "reader" | "models">> | null = null;
const load = (got: (bytes: number) => void) => (parts ??= Promise.all([data("shapes.net", got), data("hi.lm", got), data("mr.lm", got)]).then(([s, hi, mr]) => ({ reader: new ShapeReader(s), models: [new LanguageModel("hi", hi), new LanguageModel("mr", mr)] })));

let pens: Promise<Pen[]> | null = null;
/** The fonts of the check. A browser that cannot draw in a worker, or lacks a font, goes without: the report says so. */
const loadPens = () => (pens ??= (async () => {
  if (!me.OffscreenCanvas || !me.FontFace || !me.fonts) return [];
  const make: MakeCanvas = (w, h) => new me.OffscreenCanvas(w, h);
  return await Promise.all(FACES.map(async (f, i) => {
    const family = "BeukCheck" + i, face = new me.FontFace(family, `url(${here(f)})`);
    me.fonts.add(await face.load());
    return penOf(make, family);
  }));
})().catch(() => []));

interface Seen { pages: number; views: Map<number, number[]>; read(done: number): void }
/** The most pages /old-fonts takes in one file, and the most a Word file may unpack to. */
const PAGES = 1500, UNPACKED = 200e6;

async function pdf(bytes: Uint8Array, password?: string, seen?: Seen, only?: { from: number; to: number }) {
  for (const f of PDFJS) await import(/* @vite-ignore */ here(f)).catch((err) => { throw Object.assign(new Error(String(err)), { name: "NotLoaded" }); });
  const lib = me.pdfjsLib;
  return readPdf({ OPS: lib.OPS, getDocument: (o: object) => {
    const task = lib.getDocument({ ...o, password });
    if (!seen) return task;
    return { destroy: () => task.destroy(), promise: task.promise.then((d: any) => {
      seen.pages = d.numPages;
      if (d.numPages > PAGES) throw Object.assign(new Error(`${d.numPages} pages`), { name: "TooLong" });
      const last = Math.min(d.numPages, only?.to ?? Infinity);
      return { numPages: d.numPages, getPage: async (n: number) => {
        const page = await d.getPage(n);
        seen.views.set(n, page.view);
        seen.read(n / last);
        return page;
      } };
    }) };
  } }, bytes, only);
}
/** The first page after `from` with any text at all; asked without opening its pictures. 0: none, the file is a scan. */
async function textAfter(bytes: Uint8Array, from: number, password: string | undefined, step: (done: number) => void): Promise<number> {
  const task = me.pdfjsLib.getDocument({ data: bytes, password, verbosity: 0, useWasm: false, disableFontFace: true, useSystemFonts: false });
  try {
    const d = await task.promise;
    for (let n = from + 1; n <= d.numPages; n++) {
      step(n / d.numPages);
      const page = await d.getPage(n);
      try { if ((await page.getTextContent()).items.some((i: any) => i.str?.trim())) return n; } finally { page.cleanup(); }
    }
    return 0;
  } finally { await task.destroy(); }
}
const written = (d: LegacyDocument) => d.paragraphs.some((p) => p.some((g) => g.code !== -1 && !d.fonts.get(g.font)?.damaged?.has(g.code)));

interface Ask { id: number; kind: "docx" | "pdf"; bytes: Uint8Array; gibberish: number; password?: string; root?: string; show?: Show; quick?: boolean; fonts?: Env["fonts"] }
me.onmessage = async (e: { data: Ask }) => {
  const { id, kind, bytes, gibberish, password, show, quick, fonts } = e.data;
  if (e.data.root) root = new me.URL(e.data.root, me.location.href).href;
  let last = -1, got = 0;
  const tell = (stage: string, done: number) => me.postMessage({ id, stage, done });
  try {
    tell("load", 0);
    let step = 0;
    const tools = await load((n) => { got += n; const now = Math.floor((got / WEIGHT) * 50); if (show && now > step) { step = now; tell("load", Math.min(1, now / 50)); } })
      .catch((err) => { throw Object.assign(new Error(String(err?.message ?? err)), { name: "NotLoaded" }); });
    const seen: Seen = { pages: 0, views: new Map(), read: (done) => tell("read", done) };
    let whole = true;
    const env: Env = { ...tools, fonts, pens: loadPens, readPdf: (b) => pdf(b, password), progress: (stage, done) => {
      const now = (stage === "check" ? 101 : 0) + Math.floor(Math.max(0, Math.min(1, done)) * 100);
      if (now > last) { last = now; tell(stage, (now % 101) / 100); }
    } };
    if (show) {
      env.show = show; env.views = seen.views;
      if (kind === "docx" && !(await opensWithin(bytes, UNPACKED))) throw Object.assign(new Error("unpacks to too much"), { name: "TooLong" });
      env.readPdf = async (b) => {
        if (!quick) return pdf(b, password, seen);
        // pdf.js takes the bytes it is given for itself
        let doc = await pdf(b.slice(), password, seen, { from: 1, to: show.pages });
        if (!written(doc) && seen.pages > show.pages) {
          const from = await textAfter(b.slice(), show.pages, password, seen.read);
          if (from) doc = await pdf(b, password, seen, { from, to: from + show.pages - 1 });
        }
        whole = seen.pages <= show.pages;
        if (!whole) env.pens = async () => [];
        return doc;
      };
    }
    const result = await rescueFile(kind, bytes, gibberish, env);
    me.postMessage(show ? { id, ok: true, result, whole, pages: seen.pages } : { id, ok: true, result });
  } catch (err) { me.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err), name: String((err as Error)?.name ?? "") }); }
};
