import 'fake-indexeddb/auto';
import { createHash } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { importBook } from '../../src/book/editor/index';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure, type StoreAudit } from '../src/closure/index';
import { exportReset, exportRun } from '../src/export/state';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleRelease, styleReset, styleRun } from '../src/style/session';
import { fixtures } from './fixtures';

/* Cover picture: move and zoom (docs/superpowers/specs/2026-11-27-cover-art-pan-zoom-design.md).

   The pins: every call 1.0's cover painters make on a canvas, recorded (a 2D context that writes down each method
   call with its arguments and each property it is given), for covers that carry no picture placement — the writer's
   art (landscape and portrait), a stock photo, duotone over art, the built-in duotone scene, solid, gradient — on
   the front cover (the maker's preview size and the e-book render), and on the print wrap (paperback and dust
   jacket). Each log's SHA-256 was recorded on the code BEFORE the placement existed (main 3dcabd1). Equal logs mean
   the same pixels: the canvas was told exactly the same things in the same order. A cover with no new fields must
   still produce exactly these logs. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;

/* ---- the recording context ---- */
let log: unknown[] = [];
let canvasSeq = 0;
const tagOf = (v: unknown): unknown => {
  if (v && typeof v === 'object') {
    const o = v as Rec;
    if (typeof o.__tag === 'string') return o.__tag;
    if (o instanceof HTMLCanvasElement) {
      const cv = o as HTMLCanvasElement & { __id?: number };
      if (cv.__id == null) cv.__id = ++canvasSeq;
      return `canvas#${cv.__id}:${cv.width}x${cv.height}`;
    }
    if (o.data instanceof Uint8ClampedArray) return `imagedata:${o.width}x${o.height}:` + createHash('sha256').update(o.data as Uint8ClampedArray).digest('hex').slice(0, 16);
    if (Array.isArray(v)) return v.map(tagOf);
    return JSON.stringify(v);
  }
  return v;
};
function recordingCtx(canvas: HTMLCanvasElement): unknown {
  let gradSeq = 0;
  const target: Rec = {
    canvas,
    measureText: (s: string) => {
      log.push(['measureText', s]);
      return { width: String(s).length * 10 };
    },
    getImageData: (x: number, y: number, w: number, h: number) => {
      log.push(['getImageData', x, y, w, h]);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < data.length; i++) data[i] = (i * 37 + 11) & 255; // deterministic stand-in pixels
      return { data, width: w, height: h };
    },
  };
  const grad = (kind: string) => (...args: unknown[]) => {
    const tag = `${kind}#${++gradSeq}`;
    log.push([kind, ...args.map(tagOf), '->', tag]);
    return { __tag: tag, addColorStop: (o: number, col: string) => log.push([tag + '.addColorStop', o, col]) };
  };
  target.createLinearGradient = grad('createLinearGradient');
  target.createRadialGradient = grad('createRadialGradient');
  return new Proxy(target, {
    get: (o, k) => {
      if (k in o) return o[k as string];
      return (...args: unknown[]) => {
        log.push([String(k), ...args.map(tagOf)]);
        return undefined;
      };
    },
    set: (o, k, v) => {
      log.push(['=', String(k), tagOf(v)]);
      return true;
    },
  });
}
const fakeImage = (tag: string, w: number, h: number) => ({ __tag: tag, naturalWidth: w, naturalHeight: h, width: w, height: h });

beforeAll(async () => {
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    const self = this as HTMLCanvasElement & { __ctx?: unknown };
    if (!self.__ctx) self.__ctx = recordingCtx(this);
    return self.__ctx as never;
  } as never;
  (globalThis as unknown as { Path2D: unknown }).Path2D = class {};
  (window as unknown as { lucide: unknown }).lucide = { icons: {} };
});
beforeEach(() => styleRelease());
afterEach(() => {
  desk.ydoc = null;
  exportReset();
});
const onDesk = (doc: Rec) => {
  const y = new Y.Doc();
  importBook(doc, y);
  desk.ydoc = y;
  desk.active = null;
  styleReset();
  exportReset();
  return y;
};
const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
const run = <T>(fn: (a: Closure['api']) => T): T => styleRun((cc) => fn(cc.api))!;
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

type Recipe = Rec & { wrap: Rec; elements: Record<string, Rec> };
/** The pinned covers: none of them carries a picture placement. */
function pinRecipes(a: Closure['api']): Record<string, Recipe> {
  const base = () => a.defaultCoverRecipe() as unknown as Recipe;
  const mk = (over: Rec) => Object.assign(base(), over) as Recipe;
  const out: Record<string, Recipe> = {
    'art-landscape': mk({ bgType: 'image', bgImageId: 'pin-land', layout: 'classic', title: 'The Lantern Coast', author: 'A Writer', tagline: 'Salt and patience' }),
    'art-portrait-free': mk({ bgType: 'image', bgImageId: 'pin-tall', layout: 'free', title: 'Free', subtitle: 'Placed by hand', author: 'A Writer' }),
    photo: mk({ bgType: 'photo', bgImageId: 'pin-photo', layout: 'banded', title: 'A Stock Photo', author: 'A Writer' }),
    'duotone-art': mk({ bgType: 'duotone', bgImageId: 'pin-square', bgColor: '#18262e', bgColor2: '#dcb96f', title: 'Two Inks', author: 'A Writer' }),
    'duotone-scene': mk({ bgType: 'duotone', bgImageId: null, title: 'Harbour', author: 'A Writer' }),
    solid: mk({ bgType: 'solid', bgColor: '#3b2f63', layout: 'framed', title: 'Solid', author: 'A Writer' }),
    gradient: mk({ bgType: 'gradient', bgColor: '#1e3a5f', bgColor2: '#c9a959', layout: 'editorial', title: 'Gradient', author: 'A Writer' }),
  };
  out['art-portrait-free']!.elements.title!.pos = { x: 0.3, y: 0.5 };
  return out;
}
function putPictures(a: Closure['api']): void {
  const cache = a.coverImgCache as unknown as Rec;
  cache['pin-land'] = fakeImage('img:land', 3000, 2000);
  cache['pin-tall'] = fakeImage('img:tall', 1000, 3000);
  cache['pin-photo'] = fakeImage('img:photo', 1800, 1200);
  cache['pin-square'] = fakeImage('img:square', 1200, 1200);
}
function canvasOf(w: number, h: number): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return cv;
}
/** The logs of every pinned render, hashed. */
function renderLogs(a: Closure['api'], recipes: Record<string, Recipe>): Record<string, string> {
  const out: Record<string, string> = {};
  const capture = (name: string, paint: () => unknown) => {
    log = [];
    canvasSeq = 0;
    const ret = paint();
    out[name] = sha([log, tagOf(ret)]);
  };
  for (const [name, r] of Object.entries(recipes)) {
    const n = a.normalizeCoverRecipe(structuredClone(r)) as Recipe;
    capture(`front-800:${name}`, () => a.drawCoverTo(canvasOf(800, 1280), n));
    capture(`front-ebook:${name}`, () => a.renderCoverCanvas(n, a.COVER_EBOOK_W, a.COVER_EBOOK_H));
  }
  for (const name of ['art-landscape', 'photo', 'duotone-art', 'solid']) {
    const n = a.normalizeCoverRecipe(structuredClone(recipes[name])) as Recipe;
    n.wrap = Object.assign(a.wrapDefaults(), { trim: '6x9', pages: 300, paper: 'white', blurb: 'A blurb.', quote: 'A quote.', imprint: 'Imprint' });
    capture(`wrap-paperback:${name}`, () => {
      const d = a.wrapDims(n);
      return a.drawWrapTo(canvasOf(Math.round(d.totalW * 60), Math.round(d.totalH * 60)), n, { guides: true });
    });
    n.wrap = Object.assign(a.wrapDefaults(), { trim: '6x9', pages: 300, binding: 'jacket', hcSpine: 0.75 });
    capture(`wrap-jacket:${name}`, () => {
      const d = a.wrapDims(n);
      return a.drawWrapTo(canvasOf(Math.round(d.totalW * 60), Math.round(d.totalH * 60)), n, {});
    });
  }
  return out;
}

/* Recorded on main 3dcabd1, before the placement code existed; re-recorded on 4754d609 after feat/indic-script-fonts' font-stack change (the stack names the eight Indic Noto Serif faces, the book's own script's face first). The difference was proved to be the stack text only: a copy of this test that hashed each output after rewriting every run of the ten script-face names (any order, any quoting) back to main's 'Noto Serif Devanagari', 'Amiri' matched every value recorded before, 22/22 (254 runs rewritten in the canvas font strings), with no script-face name left outside a rewritten run. Re-recorded again on fix/wrap-spine-factors (2026-11-30): the eight wrap pins only, as the wrap now uses KDP's white factor 0.002252 (was 0.0025) - the paperback spine is narrower, and the jacket (template spine) returns dims whose factor field changed; the 14 front-cover pins are unchanged. The PR records the check that put the old factor back and compared with the old pins. */
const PINS: Record<string, string> = {
  'front-800:art-landscape': '1b591f398149c6418f376254a0e564e38ea962bcffcbb8f459f1a4729eafd615',
  'front-800:art-portrait-free': 'b661aa0cdd4cd9a6ae9ecc8f5fb212dbdaeede37842f8da501e625b4c47474c7',
  'front-800:duotone-art': 'd2b13e728a084bae6b95f18071412710402dd085cf9dc48e285f7789e33df131',
  'front-800:duotone-scene': 'e7bbdb3f369e80af73cc76dd1bdfc49a5e1d4397ecf181f8236ff688a8db3679',
  'front-800:gradient': 'cbcc9c737082cbe565d246af6aeca59c30817b4685b65bce3028c306032e1eb9',
  'front-800:photo': '34384ed17dc4f30b5b2b68396f876f4fa035cf75d90025214d8221de8e05f1f7',
  'front-800:solid': '156fb0af6590ee507c87091267611995f268477430d95d3fa5eef05224a96ea2',
  'front-ebook:art-landscape': '71c42b007026ca90ec51f2d7ce23512bd0de05739db190281ff181d8b109f36e',
  'front-ebook:art-portrait-free': '88f725028bb191ad45f7cd95dacbc280bf8db0ac001459f1757b6976098ad40d',
  'front-ebook:duotone-art': '2adfd9d1065946cb0eb2c2c89646db06e49143c93fd3b2426d941476d836f365',
  'front-ebook:duotone-scene': '880eb09facb3ea6c392a8f6fd9584c95e0238eb0684f3ac62251ef3e61cb95fc',
  'front-ebook:gradient': '9c8dd8496dc50e506c6803c4defabeeea8b9a69aafa8e0bc317ee871e3df21d9',
  'front-ebook:photo': 'b90e5fc5c1a8999e2ca1944ed9dfd77e4b0d80063f90f6d6059b150c22540e6b',
  'front-ebook:solid': 'f5b572d6aff1af1eaec0a55877d8a8396a48f22eb05f5653ae7b8a841935b181',
  'wrap-jacket:art-landscape': '228ac8558884c0884be1cf0795eee88ea25f0f58844119c8b3f6f9a4d6e1a338',
  'wrap-jacket:duotone-art': '9abd5c8dcb5c95475bec0c93fab2c91b82b54ca163e0692cd4395b445c1b9b21',
  'wrap-jacket:photo': '8acb7b96914c52916d22be2866bdcd85667c1dd10e1039929becefed7c27509b',
  'wrap-jacket:solid': 'dcfaa36a47e9112e26a8ca703a90e94a1d06d90fd320b514aeb1558c7f57cd9c',
  'wrap-paperback:art-landscape': 'cc4dbe22451c8075bdb5011b43a66cdaa1d9b4fad6acc17384d3d82e204124a8',
  'wrap-paperback:duotone-art': '18880330c496d8d5fc83676c30d9fd55a00f176ad8de45d105acb27fee0bd339',
  'wrap-paperback:photo': '658d407fd817ede3e1776fe3a5933ea7d74bc1cf0445343a847ac5a985e58c5c',
  'wrap-paperback:solid': '8c8183e4a984dd85903a960791c0a5cb8416ed31ea01bdf68789f2cfa5a12ffb',
};

describe('cover picture placement: covers without it render exactly as before', () => {
  it('the canvas calls of every pinned cover are the ones recorded before the placement existed', () => {
    onDesk(LANTERN());
    const got = run((a) => {
      putPictures(a);
      return renderLogs(a, pinRecipes(a));
    });
    expect(got).toEqual(PINS);
  });
});

describe('cover picture placement: the maths (1.0 coverArtPlace, coverArtRect, coverArtPpi)', () => {
  it('absent placement is centred at 1×; values are held to 0–1 and 1–3×; junk falls back to the centre', () => {
    const a = c.api;
    expect(a.COVER_ZOOM_MAX).toBe(3);
    expect(a.coverArtPlace({})).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    expect(a.coverArtPlace(null)).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    expect(a.coverArtPlace({ bgFocus: { x: -0.4, y: 7 }, bgZoom: 12 })).toEqual({ x: 0, y: 1, zoom: 3 });
    expect(a.coverArtPlace({ bgFocus: { x: 'left', y: 0.25 }, bgZoom: 0.3 })).toEqual({ x: 0.5, y: 0.25, zoom: 1 });
    expect(a.coverArtPlace({ bgFocus: { x: 0.1, y: 0.9 }, bgZoom: 'big' })).toEqual({ x: 0.1, y: 0.9, zoom: 1 });
  });

  it('the centred 1× rectangle is exactly the old centred cover-crop', () => {
    const a = c.api;
    for (const [iw, ih, W, H] of [[3000, 2000, 800, 1280], [1000, 3000, 1600, 2560], [37, 91, 1800, 2700], [1200, 1200, 1650, 2550]] as const) {
      const scale = Math.max(W / iw, H / ih);
      const dw = iw * scale, dh = ih * scale;
      expect(a.coverArtRect(iw, ih, W, H, a.coverArtPlace({}))).toEqual({ x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh, scale });
      expect(a.coverArtRect(iw, ih, W, H)).toEqual(a.coverArtRect(iw, ih, W, H, a.coverArtPlace({})));
    }
  });

  it('no placement leaves a gap: the picture always covers the whole cover, at every focus and zoom', () => {
    const a = c.api;
    let n = 0;
    for (const [iw, ih] of [[3000, 2000], [1000, 3000], [800, 1280], [50, 40], [4000, 400]] as const)
      for (const x of [0, 0.01, 0.37, 0.5, 0.99, 1])
        for (const y of [0, 0.5, 1])
          for (const zoom of [1, 1.01, 1.7, 2.5, 3]) {
            const r = a.coverArtRect(iw, ih, 800, 1280, { x, y, zoom });
            expect(r.x).toBeLessThanOrEqual(1e-9);
            expect(r.y).toBeLessThanOrEqual(1e-9);
            expect(r.x + r.w).toBeGreaterThanOrEqual(800 - 1e-9);
            expect(r.y + r.h).toBeGreaterThanOrEqual(1280 - 1e-9);
            n++;
          }
    expect(n).toBe(450);
  });

  it('zoom scales the drawn picture by its factor; focus 0 / 1 puts the picture\'s edge on the cover\'s edge', () => {
    const a = c.api;
    const one = a.coverArtRect(3000, 2000, 800, 1280, { x: 0.5, y: 0.5, zoom: 1 });
    const two = a.coverArtRect(3000, 2000, 800, 1280, { x: 0.5, y: 0.5, zoom: 2 });
    expect(two.w / one.w).toBeCloseTo(2, 12);
    expect(two.h / one.h).toBeCloseTo(2, 12);
    expect(two.h).toBeCloseTo(2560, 9); // a landscape picture fills the height at 1×
    const left = a.coverArtRect(3000, 2000, 800, 1280, { x: 0, y: 0, zoom: 2 });
    const right = a.coverArtRect(3000, 2000, 800, 1280, { x: 1, y: 1, zoom: 2 });
    expect([left.x + 0, left.y + 0]).toEqual([0, 0]); // (W - dw) × 0 is -0: the same edge
    expect(right.x + right.w).toBeCloseTo(800, 9);
    expect(right.y + right.h).toBeCloseTo(1280, 9);
  });

  it('print sharpness: the picture\'s pixels per inch on the print cover follow the zoom', () => {
    const a = c.api;
    expect(a.COVER_SOFT_PPI).toBe(200);
    expect(a.coverArtPpi(3000, 4500, 6, 9, a.coverArtPlace({}))).toBeCloseTo(500, 9);
    expect(a.coverArtPpi(3000, 4500, 6, 9, a.coverArtPlace({ bgZoom: 2 }))).toBeCloseTo(250, 9);
    expect(a.coverArtPpi(3000, 4500, 6, 9, a.coverArtPlace({ bgZoom: 3 }))).toBeCloseTo(500 / 3, 9);
    // a landscape picture on a portrait cover is limited by its height: 2000 px over 9 in
    expect(a.coverArtPpi(3000, 2000, 6, 9, a.coverArtPlace({}))).toBeCloseTo(2000 / 9, 9);
    expect(a.coverArtPpi(0, 2000, 6, 9)).toBe(0);
  });

  it('normalizeCoverRecipe keeps the placement only when the recipe has one, held to range', () => {
    onDesk(LANTERN());
    run((a) => {
      const plain = a.normalizeCoverRecipe(a.defaultCoverRecipe()) as Rec;
      expect('bgFocus' in plain || 'bgZoom' in plain).toBe(false);
      const kept = a.normalizeCoverRecipe(Object.assign(a.defaultCoverRecipe(), { bgFocus: { x: 0.2, y: 0.9 }, bgZoom: 2.5 })) as Rec;
      expect([kept.bgFocus, kept.bgZoom]).toEqual([{ x: 0.2, y: 0.9 }, 2.5]);
      const held = a.normalizeCoverRecipe(Object.assign(a.defaultCoverRecipe(), { bgFocus: { x: -3, y: 4 }, bgZoom: 40 })) as Rec;
      expect([held.bgFocus, held.bgZoom]).toEqual([{ x: 0, y: 1 }, 3]);
      const junk = a.normalizeCoverRecipe(Object.assign(a.defaultCoverRecipe(), { bgFocus: 'centre', bgZoom: null })) as Rec;
      expect('bgFocus' in junk || 'bgZoom' in junk).toBe(false);
      // a normalized recipe without the fields reads back key for key as before (the same keys, the same order)
      expect(Object.keys(plain)).toEqual(Object.keys(a.normalizeCoverRecipe(structuredClone(plain)) as Rec));
    });
  });

  it('a placed cover draws the picture where coverArtRect says, on the front cover and on the wrap\'s front panel only', () => {
    onDesk(LANTERN());
    run((a) => {
      putPictures(a);
      const r = Object.assign(a.defaultCoverRecipe(), { bgType: 'image', bgImageId: 'pin-land', title: '', subtitle: '', author: '', tagline: '', series: '', bgFocus: { x: 0.1, y: 0.8 }, bgZoom: 2 });
      const n = a.normalizeCoverRecipe(r) as Recipe;
      log = [];
      a.drawCoverTo(canvasOf(800, 1280), n);
      const draws = log.filter((e) => Array.isArray(e) && e[0] === 'drawImage') as unknown[][];
      const want = a.coverArtRect(3000, 2000, 800, 1280, { x: 0.1, y: 0.8, zoom: 2 });
      expect(draws).toEqual([['drawImage', 'img:land', want.x, want.y, want.w, want.h]]);
      // the wrap: the sheet-wide background stays centred; the front panel is the placed front cover
      n.wrap = Object.assign(a.wrapDefaults(), { trim: '6x9', pages: 300, paper: 'white' });
      const d = a.wrapDims(n);
      const W = Math.round(d.totalW * 60), H = Math.round(d.totalH * 60);
      log = [];
      a.drawWrapTo(canvasOf(W, H), n, {});
      const wd = log.filter((e) => Array.isArray(e) && e[0] === 'drawImage' && e[1] === 'img:land') as unknown[][];
      const sheet = a.coverArtRect(3000, 2000, W, H);
      const pw = Math.max(2, Math.round(d.layout.panelW * (W / d.totalW))), ph = Math.max(2, Math.round(d.layout.panelH * (W / d.totalW)));
      const front = a.coverArtRect(3000, 2000, pw, ph, { x: 0.1, y: 0.8, zoom: 2 });
      expect(wd).toEqual([['drawImage', 'img:land', sheet.x, sheet.y, sheet.w, sheet.h], ['drawImage', 'img:land', front.x, front.y, front.w, front.h]]);
    });
  });
});

describe('review of PR #66: fixes', () => {
  it('fix 6: a null or a string focus or zoom is no value — centred, 1× (Number(null) is 0, an edge)', () => {
    const a = c.api;
    expect(a.coverArtPlace({ bgFocus: { x: null, y: null }, bgZoom: null })).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    expect(a.coverArtPlace({ bgFocus: { x: null, y: 0.2 }, bgZoom: '2' })).toEqual({ x: 0.5, y: 0.2, zoom: 1 });
    expect(a.coverArtPlace({ bgFocus: { x: '0', y: false }, bgZoom: true })).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    onDesk(LANTERN());
    run((api) => {
      const n = (over: Rec) => api.normalizeCoverRecipe(Object.assign(api.defaultCoverRecipe(), over)) as Rec;
      expect(n({ bgFocus: { x: null, y: 0.3 } }).bgFocus).toEqual({ x: 0.5, y: 0.3 });
      const none = n({ bgFocus: { x: null, y: null }, bgZoom: null });
      expect('bgFocus' in none || 'bgZoom' in none).toBe(false);
      const str = n({ bgFocus: { x: '0.1', y: '0.9' }, bgZoom: '2' });
      expect('bgFocus' in str || 'bgZoom' in str).toBe(false);
    });
  });

  it('fix 2: when the zoomed front panel carries fewer DPI than the sheet but still enough, the passing row quotes the front (the lowest)', () => {
    onDesk(LANTERN());
    // a picture that declares 12000 × 9000 in its PNG header (imagePixelSize reads the header)
    const ihdr = Buffer.alloc(25);
    ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4, 'latin1'); ihdr.writeUInt32BE(12000, 8); ihdr.writeUInt32BE(9000, 12); ihdr[16] = 8; ihdr[17] = 6;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82])]).toString('base64');
    const got = exportRun((cc) => {
      const st = cc.getState() as unknown as Rec & { coverRecipe: Rec; images: Rec[] };
      const art = st.images.find((i) => i.id === st.coverRecipe.bgImageId)!;
      art.mediaType = 'image/png';
      art.data = png;
      const row = (zoom?: number) => {
        if (zoom) { st.coverRecipe.bgZoom = zoom; st.coverRecipe.bgFocus = { x: 0.5, y: 0.5 }; } else { delete st.coverRecipe.bgZoom; delete st.coverRecipe.bgFocus; }
        return (cc.api.storeAudit({ store: 'kdp', binding: 'paperback', ink: 'bw_white' }) as StoreAudit).groups.cover.find((r) => r.id === 'cdpi')!;
      };
      const d = cc.api.wrapDims(st.coverRecipe);
      const sheet = Math.min(12000 / d.totalW, 9000 / d.totalH);
      const front = (z: number) => cc.api.coverArtPpi(12000, 9000, d.layout.panelW, d.layout.panelH, { x: 0.5, y: 0.5, zoom: z });
      // the largest zoom that keeps the front at or over 300 DPI, below the sheet's
      let z = 3;
      while (z > 1 && front(z) < 300) z = Math.round((z - 0.05) * 100) / 100;
      return { plain: row(), zoomed: row(z), z, sheet, frontDpi: front(z) };
    })!;
    expect(got.frontDpi).toBeGreaterThanOrEqual(300);
    expect(got.frontDpi).toBeLessThan(got.sheet);
    expect(got.plain.status).toBe('pass');
    expect(got.plain.evidence).toContain(`${Math.floor(got.sheet)} DPI`);
    expect(got.zoomed.status).toBe('pass');
    expect(got.zoomed.evidence).toContain(`${Math.floor(got.frontDpi)} DPI there`);
    expect(got.zoomed.evidence).toContain(`${Math.round(got.z * 100)}%`);
    expect(got.zoomed.evidence).not.toContain(`${Math.floor(got.sheet)} DPI`);
  });
});
