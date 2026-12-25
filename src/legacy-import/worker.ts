/**
 * The page's worker for books in legacy Indian fonts (client/assets/legacyrescue.js, made by tools/legacy-import/build.mjs).
 *
 * It is started only for a file whose text looks like one, and only then fetches what it needs (assets/legacy/).
 *   { id, kind, bytes, gibberish, password } -> { id, stage, done } … then { id, ok, result } or { id, ok: false }
 */
import { LanguageModel } from "../legacy/language.js";
import { readPdf } from "../legacy/pdf.js";
import { ShapeReader } from "../legacy/shape.js";
import type { Pen } from "../legacy-check/judge.js";
import { penOf, type MakeCanvas } from "../legacy-check/pen.js";
import { FACES, PDFJS } from "./parts.js";
import { rescueFile, type Env } from "./index.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
const me = globalThis as any;
const here = (p: string) => new me.URL(p, me.location.href).href as string;
async function data(name: string): Promise<Uint8Array> {
  const r = await me.fetch(here("legacy/" + name));
  if (!r.ok) throw new Error(`${name}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
let parts: Promise<Pick<Env, "reader" | "models">> | null = null;
const load = () => (parts ??= Promise.all([data("shapes.net"), data("hi.lm"), data("mr.lm")]).then(([s, hi, mr]) => ({ reader: new ShapeReader(s), models: [new LanguageModel("hi", hi), new LanguageModel("mr", mr)] })));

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

async function pdf(bytes: Uint8Array, password?: string) {
  for (const f of PDFJS) await import(/* @vite-ignore */ here(f));
  const lib = me.pdfjsLib;
  return readPdf({ OPS: lib.OPS, getDocument: (o: object) => lib.getDocument({ ...o, password }) }, bytes);
}

me.onmessage = async (e: { data: { id: number; kind: "docx" | "pdf"; bytes: Uint8Array; gibberish: number; password?: string } }) => {
  const { id, kind, bytes, gibberish, password } = e.data;
  let last = -1;
  try {
    me.postMessage({ id, stage: "load", done: 0 });
    const env: Env = { ...(await load()), pens: loadPens, readPdf: (b) => pdf(b, password), progress: (stage, done) => {
      const now = (stage === "check" ? 101 : 0) + Math.floor(Math.max(0, Math.min(1, done)) * 100);
      if (now > last) { last = now; me.postMessage({ id, stage, done: (now % 101) / 100 }); }
    } };
    me.postMessage({ id, ok: true, result: await rescueFile(kind, bytes, gibberish, env) });
  } catch (err) { me.postMessage({ id, ok: false, error: String((err as Error)?.message ?? err) }); }
};
