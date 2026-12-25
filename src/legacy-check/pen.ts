/** Sets text in an open font on a canvas: the browser's own (OffscreenCanvas) or, on a server, a stand-in for it. */
import { ABOVE, BODY, HEIGHT } from "./match.js";
import type { Pen } from "./judge.js";

/* The little of a canvas this needs, so that it runs without the browser's types. */
interface Ink { font: string; clearRect(x: number, y: number, w: number, h: number): void; fillText(t: string, x: number, y: number): void; measureText(t: string): { width: number }; getImageData(x: number, y: number, w: number, h: number): { data: ArrayLike<number> } }
export type MakeCanvas = (w: number, h: number) => { getContext(kind: "2d", o?: { willReadFrequently?: boolean }): unknown };

const WIDE = 360, LEFT = 30, TRY = 200;

/** `family` must be loaded. The size is chosen so that its headline and foot fall on the rows the pictures are compared on. */
export function penOf(canvas: MakeCanvas, family: string, weight = 400): Pen {
  const face = (px: number) => `${weight} ${px}px "${family}"`;
  const big = canvas(600, 600).getContext("2d", { willReadFrequently: true }) as Ink;
  big.font = face(TRY);
  big.fillText("क", 100, 400);
  const d = big.getImageData(0, 0, 600, 600).data;
  let top = 600, foot = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 128) { const y = ((i >> 2) / 600) | 0; if (y < top) top = y; if (y + 1 > foot) foot = y + 1; }
  if (!(foot > top)) throw new Error(`the font ${family} draws nothing`);
  const k = BODY / (foot - top), base = Math.round(ABOVE + (400 - top) * k);
  const g = canvas(WIDE, HEIGHT).getContext("2d", { willReadFrequently: true }) as Ink;
  g.font = face(TRY * k);
  return (text) => {
    const w = Math.min(WIDE, Math.ceil(g.measureText(text).width) + 2 * LEFT);
    g.clearRect(0, 0, WIDE, HEIGHT);
    g.fillText(text, LEFT, base);
    const q = g.getImageData(0, 0, w, HEIGHT).data, ink = new Float32Array(w * HEIGHT);
    for (let i = 0; i < ink.length; i++) ink[i] = q[i * 4 + 3] / 255;
    return { w, ink };
  };
}
