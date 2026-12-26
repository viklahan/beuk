// Generated from src/typeset/ by `npm run typeset`; never edit here.
var beukTypeset = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all2) => {
    for (var name in all2)
      __defProp(target, name, { get: all2[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/typeset/dom/adapter.ts
  var adapter_exports = {};
  __export(adapter_exports, {
    LONG_DATA: () => LONG_DATA,
    pageGeometry: () => pageGeometry,
    typeset: () => typeset,
    typesetCss: () => typesetCss
  });

  // src/typeset/bidi.ts
  var CLASSES = [
    "Z9SBSWBZeB3SWO2T3O5PCPC2EaCO6LqO6LqO4Z6BZqCOT4O4LO2ZO2T2E2OLO3ELO5LnOLvOLchO2L7OeL2OeL5O9LOhM34L4O2L8OL5O2LOL32OL3wM7L",
    "74OL2O2TLM19RMRM2RM2RML8RrL4R6LbN6O2AT2ACAO2MbA1cMlNaTN2A3MA2tM7NOM6A2M2OM4A2EaAkLA2MAuMrL2A2hMbALeR17M9R2O4RL2MRoM4RM",
    "9RM3RM5L2RfLRpM3L2RLAbL5AvLN2L6M8A16MoNMwL1jMLML4M8L4ML3M7LaM2LtML1mML4M4L8MLkM2LeT2L7TL2ML2M2L1lML4M2L4M2L2M3L3MLuM2L",
    "3MLbM2L1lML4M5LM2L4MLkM2LdTL8M6LML1mML2MLM4L8ML7M2LbM2LuML1pMLcML11O6TOL5ML3ML1jMLM3L5M3LM4L7M2LbM2LkO7L2ML1mMLfM2LkM2",
    "LsM2L1lM2L4M4L8MLkM2LtML20ML7M3LML2iML2M7L4TL7M8L2qML2M9LbM7L21M2LrMLMLMO4L1fMeLM5LM2L5MbLM10L9ML2uM4LM6LM2L2M2LpM2L4M",
    "3LgM4LdML2M2L6MLfMLjjM3L1cOaL2uOLhrWLqO2L39M3LtM2LuM2LuM2L1sM2LM7L8ML2MbL7TLMLiOaL6ObM3ZML39M2LyML3aM3L4M2L9ML6M3L4OL3",
    "O2L48OyLnM2L2ML1mMLM7LMLML2M8L6MaL2ML1cMvL1dM4L1cMLM5LML5ML14M9LcM2LwM4L2M2LM3L1kMLM2L3MLM3L1mM8L2M2L48M3LMdLM7L4ML6ML",
    "3M2L5iM1sLcdOLO3LbO3LdO3LdO3LdO2LWbZ3LROoWBX5CT5OfCOqWZ5LX4Z6EL3E6P2O3LEaP2O3LhTxLfMxLfO2LO4LO2LaOLO3L5O6LOLOLOL4TLbO2",
    "L4O5L5O4L2OgL15O3L4O3mPTO82L1xOqLO41LpObLlO14EkL26OciLO9fL74OhgL2OwLO2xL6dO6L4M3L7O7L3jML2oMwO2mLyOqLO2hLcO5yLqOgWO4L3",
    "OpL9M4L2OL5O2L5O3L2hM2O2L3OL2iOL5gO10LbOL19O2L1dOgLsO3L1eOfLcO4L4nO4L2rO2LvOL534O1sLh3kO1jL92O3L2nM4OMaO2LuM2L28M2LeOy",
    "L2uOL3dML3ML4MLpM2LO4MLbT2L1mO4L24M2LqMiLdML12M8LpMbL1aM3L1cML2M4L2M2L13ML1vM6L2M2L2M2LcML8ML1bML1fMLM3L2M2L5M2LML16M2",
    "L8ML37O2L3dML2ML4MLfn3RMRaPRdLR5LRLR2LR2LRaA37LgAa3OiA1sL2A1iL7OLwAdO3MgOaL6MgOwCOCLOCO9TO2P2O3LOT2OL4A5LA3rL2ZLO2T3O5",
    "PCPC2EaCO6LqO6LqObL3eT2O3T2LO7LaO5L77OL1qO25L3OdL3OL2kML6aMErL3eM5Lw5R6L2RLR18LR2L3RL2RnLR20L8R9L1cRjLR2L5RxL3ORqL5RL1",
    "sR1kL4RkL2R1bM3LM2L5M4R4LR3LRtL2M3L4MR9L7R9L7R1sLwR11M2L4RcL9R1iL3O7RmL2RrL5RqL7R4LcR7L28R21L1jR1fLdR1fL7R6A10M4L8NaL8",
    "6NvLR16LM2RL2R2L23M3R14L8AmMbA9LmRiM4R4L12RsLkRnLaML1iMfLbOkLaML2M2LaM3L1dM4L2M2L7ML1pM3L10M5LM8L1qMLcM2L1gM9LaM4L2ML2",
    "nM3L2MLM2L6ML2ML4dML3M8LlM2L1lM2L3ML11M7L3M5L5fM8L2M3LMLnML2cM6LML4M2LM2L6mM4L6M2LM2LrM2L2dM8L2MLM2LvOdL1qMLML2M6LML2t",
    "M3L2M4LM5L77M9LM2L74M2LML4ML40M4L2M2L4MLwM6L2M2L14M6L2M4L8ML9M6L2M3L1aMdLM2LbaM7LM6L2cMmL2M7LM2LM2L3eM6L3MLM2LM7LML20M",
    "2L3MLML9nM2LbM2L1gM5L5MLML42O8T4OhL40eML6MfLasaM5L1nM7Lt4ML1rM4L27OLMLf5kM2LZ4L3mkM1aL2MnLf4M3L9Z8M8L2M7LuM4L1nO2LlO1u",
    "M3OL56O2fLp0OL1lOL1lOL1lOL1lOLaE1eLe8M1jL4M1eL8MLeMLmM5LMfL11sM7LMhL2M7LM2LM5L2sML4gM7LafML1pM4LfTLdoM4LlsR5hL2R9M7L15",
    "R1wM7RL4RaL4R2LltA1wL24A1pL5eA4LArLA2LAL2ALAaLA4LALAL6AL4ALALALA3LA2LAL2ALALALALALA2LAL2A4LA7LA4LA4LALAaLAhL5A3LA5LAhL",
    "1gO2L7iO18L4O2sLcOfL2OfLOfLO11LaEbO5LvOL1mO6L1pOL4yO6L4aOrcL4OhL3OdL3O3bL4O2nL6OcL4OLfOcL4O1kL8OaL6O14L8OuL2O2L26O9gLc",
    "OeL2OdL3O9L7O1aLO7L8OeL4O9L7O9L7O43LO1jL11EaLgvlzZLuZ2oL3kM6o"
  ].join("");
  var PAIRS = "()[]{}༺༻༼༽᚛᚜⁅⁆⁽⁾₍₎⌈⌉⌊⌋〈〉❨❩❪❫❬❭❮❯❰❱❲❳❴❵⟅⟆⟦⟧⟨⟩⟪⟫⟬⟭⟮⟯⦃⦄⦅⦆⦇⦈⦉⦊⦋⦌⦍⦐⦏⦎⦑⦒⦓⦔⦕⦖⦗⦘⧘⧙⧚⧛⧼⧽⸢⸣⸤⸥⸦⸧⸨⸩⹕⹖⹗⹘⹙⹚⹛⹜〈〉《》「」『』【】〔〕〖〗〘〙〚〛﹙﹚﹛﹜﹝﹞（）［］｛｝｟｠｢｣";
  var ends = null;
  var kinds = "";
  function classOf(cp) {
    if (!ends) {
      ends = [];
      let at = 0;
      for (const m of CLASSES.matchAll(/([A-Z])([0-9a-z]*)/g)) {
        at += m[2] ? parseInt(m[2], 36) : 1;
        ends.push(at);
        kinds += m[1];
      }
    }
    let lo = 0, hi = ends.length;
    while (lo < hi) {
      const mid = lo + hi >> 1;
      if (ends[mid] > cp) hi = mid;
      else lo = mid + 1;
    }
    return kinds[lo] ?? "L";
  }
  var RTL = /[\u0590-\u08ff\u200f\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u;
  var rightToLeft = (text) => RTL.test(text);
  var explicitMarks = (text) => /[\u2028-\u202e\u2066-\u2069]/.test(text);
  var SIGNS = ` \\t\\n\\r\\f\\u00a0\\u00ad\\u200c\\u200d.,;:!?/'"\\u2013\\u2014\\u2018-\\u201e\\u2026\\u2010-`;
  var RIGHT = "\\u0590-\\u08ff\\ufb1d-\\ufdff\\ufe70-\\ufeff";
  var ONE_WAY = [
    new RegExp(`^(?=[^]*(?![${RIGHT}])[\\p{Lu}\\p{Ll}\\p{Lo}])(?:(?![${RIGHT}])\\p{L}|[\\u0300-\\u036f${SIGNS}])+$`, "u"),
    new RegExp(`^(?=[^]*(?=[${RIGHT}])\\p{Lo})(?:(?=[${RIGHT}])[\\p{L}\\p{Mn}]|[\\u0300-\\u036f\\u060c\\u061b\\u061f\\u06d4${SIGNS}])+$`, "u")
  ];
  var oneWay = (line, base) => !/[\u{10800}-\u{10fff}\u{1e800}-\u{1efff}]/u.test(line) && ONE_WAY[base].test(line);
  function bidiLevels(text, base) {
    const n = text.length, own = base ? "R" : "L", levels = new Uint8Array(n).fill(base);
    const at = [], t = [];
    for (let i = 0; i < n; i++) {
      const cp = text.codePointAt(i), c = classOf(cp), wide = cp > 65535;
      if (c !== "Z" && c !== "X") {
        at.push(i);
        t.push(c);
        if (wide) {
          at.push(i + 1);
          t.push(c === "P" || c === "C" ? "O" : c);
        }
      }
      if (wide) i += 1;
    }
    const m = t.length, first = t.slice();
    let strong = own, before = own;
    for (let k = 0; k < m; k++) {
      if (t[k] === "M") t[k] = before;
      before = t[k];
      if (t[k] === "E" && strong === "A") t[k] = "N";
      if (t[k] === "R" || t[k] === "L" || t[k] === "A") strong = t[k];
    }
    for (let k = 0; k < m; k++) if (t[k] === "A") t[k] = "R";
    for (let k = 1; k + 1 < m; k++) if (t[k - 1] === t[k + 1] && (t[k] === "P" && t[k - 1] === "E" || t[k] === "C" && (t[k - 1] === "E" || t[k - 1] === "N"))) t[k] = t[k - 1];
    for (let k = 0; k < m; k++) {
      if (t[k] !== "T") continue;
      let z = k;
      while (z < m && t[z] === "T") z += 1;
      const c = t[k - 1] === "E" || t[z] === "E" ? "E" : "O";
      for (; k < z; k++) t[k] = c;
      k -= 1;
    }
    for (let k = 0; k < m; k++) if (t[k] === "P" || t[k] === "C") t[k] = "O";
    strong = own;
    for (let k = 0; k < m; k++) {
      if (t[k] === "R" || t[k] === "L") strong = t[k];
      else if (t[k] === "E" && strong === "L") t[k] = "L";
    }
    const side = (c) => c === "E" || c === "N" ? "R" : c === "L" || c === "R" ? c : "";
    const open = [], pairs = [];
    for (let k = 0; k < m; k++) {
      if (first[k] !== "O" || t[k] !== "O") continue;
      const p = PAIRS.indexOf(text[at[k]]);
      if (p < 0) continue;
      const kind = p >> 1 === CJK ? ANGLE : p >> 1;
      if (!(p & 1)) {
        if (open.length === 63) break;
        open.push([k, kind]);
        continue;
      }
      for (let o = open.length - 1; o >= 0; o--) if (open[o][1] === kind) {
        pairs.push([open[o][0], k]);
        open.length = o;
        break;
      }
    }
    pairs.sort((a, b) => a[0] - b[0]);
    for (const [a, z] of pairs) {
      let found = "";
      for (let k = a + 1; k < z; k++) {
        const s = side(t[k]);
        if (s === own) {
          found = own;
          break;
        }
        if (s) found = s;
      }
      if (!found) continue;
      if (found !== own) {
        let k = a - 1;
        while (k >= 0 && !side(t[k])) k -= 1;
        if ((k < 0 ? own : side(t[k])) !== found) found = own;
      }
      for (const b of [a, z]) {
        t[b] = found;
        for (let k = b + 1; k < m && first[k] === "M"; k++) t[k] = found;
      }
    }
    for (let k = 0; k < m; k++) {
      if (side(t[k])) continue;
      let z = k;
      while (z < m && !side(t[z])) z += 1;
      const a = k ? side(t[k - 1]) : own, b = z < m ? side(t[z]) : own;
      for (; k < z; k++) t[k] = a === b ? a : own;
      k -= 1;
    }
    for (let k = 0; k < m; k++) levels[at[k]] = base ? t[k] === "R" ? 1 : 2 : t[k] === "L" ? 0 : t[k] === "R" ? 1 : 2;
    for (let i = 1, k = 0; i < n; i++) {
      while (k < m && at[k] < i) k += 1;
      if (at[k] !== i) levels[i] = levels[i - 1];
    }
    return levels;
  }
  var ANGLE = PAIRS.indexOf("〈") >> 1;
  var CJK = PAIRS.indexOf("〈") >> 1;
  function lineLevels(text, levels, from, to, base) {
    const out = levels.slice(from, to);
    for (let k = to - 1; k >= from && /[\s\u00ad\u200b]/.test(text[k]); k--) out[k - from] = base;
    return out;
  }
  function turns(line, want, mark, base) {
    const n = line.length, alone = lineLevels(line + mark, bidiLevels(line + mark, base), 0, n + mark.length, base);
    let end = n;
    while (end && /[\s\u00ad\u200b]/.test(line[end - 1])) end -= 1;
    let same = !mark || !end || alone[n] === want[end - 1];
    for (let k = 0; k < end && same; k++) same = alone[k] === want[k];
    if (same) return [];
    const out = [];
    for (let level = 2; level > base; level--) {
      for (let k = 0; k < end; k++) {
        if (want[k] < level) continue;
        let z = k;
        while (z < end && want[z] >= level) z += 1;
        out.push({ from: k, to: z === end && mark ? n : z, rtl: level === 1 });
        k = z;
      }
    }
    return out;
  }

  // src/typeset/config.ts
  var DEFAULTS = {
    wordSpace: { min: 0.7, good: 1.5 },
    letterFlex: 5e-3,
    glyphScale: 0.02,
    hang: 1,
    hyphens: { on: true, minWord: 5, minCapital: 8, maxRun: 2, strained: true },
    pages: { on: true, orphans: 3, widows: 3, last: 2, maxShort: 2, minLastPage: 5 }
  };
  var num = (v, lo, hi, def) => typeof v === "number" && v >= lo && v <= hi ? v : def;
  var int = (v, lo, hi, def) => Number.isInteger(v) ? num(v, lo, hi, def) : def;
  var flag = (v, def) => typeof v === "boolean" ? v : def;
  var part = (v) => v && typeof v === "object" ? v : {};
  function typesetOptions(asked) {
    const a = part(asked), ws = part(a.wordSpace), hy = part(a.hyphens), pg = part(a.pages), d = DEFAULTS;
    return {
      wordSpace: { min: num(ws.min, 0.6, 1, d.wordSpace.min), good: num(ws.good, 1.1, 3, d.wordSpace.good) },
      letterFlex: num(a.letterFlex, 0, 5e-3, d.letterFlex),
      glyphScale: num(a.glyphScale, 0, 0.02, d.glyphScale),
      hang: num(a.hang, 0, 1.5, d.hang),
      hyphens: {
        on: flag(hy.on, d.hyphens.on),
        minWord: int(hy.minWord, 4, 20, d.hyphens.minWord),
        minCapital: int(hy.minCapital, 4, 99, d.hyphens.minCapital),
        maxRun: int(hy.maxRun, 1, 9, d.hyphens.maxRun),
        strained: flag(hy.strained, d.hyphens.strained)
      },
      pages: {
        on: flag(pg.on, d.pages.on),
        orphans: int(pg.orphans, 1, 6, d.pages.orphans),
        widows: int(pg.widows, 1, 6, d.pages.widows),
        last: int(pg.last, 1, 6, d.pages.last),
        maxShort: int(pg.maxShort, 0, 4, d.pages.maxShort),
        minLastPage: int(pg.minLastPage, 1, 12, d.pages.minLastPage)
      }
    };
  }

  // src/typeset/hyphenate.ts
  var SERBIAN = Object.fromEntries("а=a б=b в=v г=g д=d ђ=đ е=e ж=ž з=z и=i ј=j к=k л=l љ=lj м=m н=n њ=nj о=o п=p р=r с=s т=t ћ=ć у=u ф=f х=h ц=c ч=č џ=dž ш=š".split(" ").map((x) => x.split("=")));
  function throughLatin(latin) {
    return (word) => {
      const w = word.toLowerCase();
      if (!Object.hasOwn(SERBIAN, w[0])) return latin(word);
      const ends2 = /* @__PURE__ */ new Map();
      let s = "";
      for (let i = 0; i < w.length; i++) {
        if (!Object.hasOwn(SERBIAN, w[i])) return [];
        s += SERBIAN[w[i]];
        ends2.set(s.length, i + 1);
      }
      return latin(s).map((q) => ends2.get(q) ?? 0).filter((q) => q >= 2 && w.length - q >= 2);
    };
  }
  function compilePatterns(f) {
    const left = Math.max(2, f.left), right = Math.max(2, f.right);
    const map = /* @__PURE__ */ new Map();
    let longest = 0;
    for (const p of f.patterns.split(" ")) {
      if (!p) continue;
      let letters = "";
      const weights = [0];
      for (const ch of p) {
        if (ch >= "0" && ch <= "9") weights[weights.length - 1] = Number(ch);
        else {
          letters += ch;
          weights.push(0);
        }
      }
      map.set(letters, weights);
      longest = Math.max(longest, letters.length);
    }
    const known = /* @__PURE__ */ new Map();
    for (const x of f.exceptions.split(" ")) {
      if (!x) continue;
      const at = [];
      let n = 0;
      for (const ch of x) {
        if (ch === "-") at.push(n);
        else n += 1;
      }
      known.set(x.replace(/-/g, ""), at);
    }
    const memo = /* @__PURE__ */ new Map();
    const stubs = /* @__PURE__ */ new Map();
    const h = (word) => {
      const w = word.toLowerCase();
      if (w.length !== word.length) return [];
      let out2 = memo.get(w);
      if (out2) return out2;
      const fixed = known.get(w);
      const all2 = fixed ? fixed.filter((q) => q >= left && w.length - q >= 2) : [];
      if (!fixed) {
        const s = "." + w + ".";
        const v = new Array(s.length + 1).fill(0);
        for (let i = 0; i < s.length; i++) {
          for (let k = 1; k <= longest && i + k <= s.length; k++) {
            const p = map.get(s.slice(i, i + k));
            if (p) {
              for (let j = 0; j <= k; j++) if (p[j] > v[i + j]) v[i + j] = p[j];
            }
          }
        }
        for (let q = left; q <= w.length - 2; q++) if (v[q + 1] % 2) all2.push(q);
      }
      out2 = all2.filter((q) => w.length - q >= right);
      if (out2.length < all2.length) stubs.set(w, all2.filter((q) => w.length - q < right));
      memo.set(w, out2);
      return out2;
    };
    const out = f.serbian ? throughLatin(h) : h;
    if (f.capitals) out.capitals = true;
    if (!f.serbian && right > 2) out.stubs = (word) => {
      h(word);
      return stubs.get(word.toLowerCase()) ?? [];
    };
    return out;
  }
  var COMPILED = /* @__PURE__ */ new WeakMap();
  var Hyphenators = class {
    constructor(patterns) {
      this.patterns = patterns;
    }
    patterns;
    made = /* @__PURE__ */ new Map();
    /** The hyphenator for a language tag, or null when no patterns were handed over for it. */
    for(tag) {
      const t = tag.trim().toLowerCase();
      let h = this.made.get(t);
      if (h === void 0) {
        const f = Object.hasOwn(this.patterns, t) ? this.patterns[t] : null;
        h = f ? COMPILED.get(f) ?? compilePatterns(f) : null;
        if (f && h) COMPILED.set(f, h);
        this.made.set(t, h);
      }
      return h;
    }
  };

  // src/typeset/lines.ts
  var LINE = 10;
  var RUN2 = 6e3;
  var RUN_OVER = 2e12;
  var HYPHEN_BEFORE_LAST = 5e3;
  var CONTRAST = 12e3;
  var RUNT = 4e4;
  var WIDE = 3e4;
  var RAGGED = 8;
  var WORST = 4e11;
  var NO_SPACE = 6e11;
  var OVERFULL = 1e13;
  var HAIR = 0.25;
  var LEAST_GAP = 0.165;
  var OPEN_FROM = 1.3;
  var CLOSE_FROM = 0.85;
  var STIFF = 0.4;
  var CLOSE = 0.2;
  var look = (ratio, u, flexes) => flexes ? u < -0.3 ? 0 : u <= 0.3 ? 1 : u <= 0.8 ? 2 : 3 : ratio < 0.9 ? 0 : ratio <= 1.25 ? 1 : ratio <= 1.6 ? 2 : 3;
  function atFlex(p, o, a, b, room, u) {
    const scale = p.scalable === false ? 1 : 1 + o.glyphScale * u, letter = o.letterFlex * p.em * u;
    const space = (room / scale - (b.end - a.next) - letter * (b.lettersEnd - a.lettersNext)) / (b.spacesEnd - a.spacesNext);
    return { u, scale, letter, space, ratio: scale * (p.space + space + letter) / p.space };
  }
  function fitLine(p, o, a, b, width, first) {
    const natural = b.end - a.next;
    const n = b.spacesEnd - a.spacesNext;
    const last = b.forced;
    if (!p.justify) {
      const slack = width - natural;
      if (slack < -0.05) return null;
      const cost2 = RAGGED * (last ? natural < 2.5 * p.em && !first ? RUNT / 4 : 0 : (LINE + 100 * (slack / (4 * p.em)) ** 2) ** 2);
      return { cost: cost2, space: 0, letter: 0, scale: 1, u: 0, ratio: 1, look: 1, over: false };
    }
    const room = width + b.hangEnd + (first ? 0 : a.hangStart);
    const d = room - natural;
    if (last && d >= HAIR) {
      return { cost: natural < 2.2 * p.em && !first ? RUNT : 0, space: 0, letter: 0, scale: 1, u: 0, ratio: 1, look: 1, over: false };
    }
    const c = b.lettersEnd - a.lettersNext;
    const flex = o.letterFlex * p.em;
    if (n <= 0) {
      const u2 = c && flex ? Math.max(-1, Math.min(1, d / (c * flex))) : 0, letter2 = u2 * flex;
      const left = d - letter2 * c;
      if (left < -0.05) return null;
      return { cost: left > 0.5 ? NO_SPACE + left * 1e6 : LINE * LINE, space: 0, letter: letter2, scale: 1, u: u2, ratio: 1, look: left > 0.5 ? 3 : 1, over: false };
    }
    const most = c * flex + (p.scalable === false ? 0 : o.glyphScale) * room;
    const spaces = (n * STIFF * p.space) ** 2;
    const set = (u2) => atFlex(p, o, a, b, room, u2);
    let at = set(most ? Math.max(-1, Math.min(1, d * most / (spaces + most * most))) : 0);
    if (most && (at.ratio > OPEN_FROM && at.u < 1 || at.ratio < CLOSE_FROM && at.u > -1)) {
      const goal = at.ratio > OPEN_FROM ? OPEN_FROM : CLOSE_FROM, all2 = set(goal === OPEN_FROM ? 1 : -1);
      if (goal === OPEN_FROM ? all2.ratio < at.ratio - 1e-9 : all2.ratio > at.ratio + 1e-9) {
        const part2 = (at.ratio - goal) / (at.ratio - all2.ratio);
        at = part2 >= 1 ? all2 : set(at.u + part2 * (all2.u - at.u));
      }
    }
    const { u, scale, letter, space, ratio } = at;
    if (ratio < o.wordSpace.min - 1e-6) return null;
    if (d < -0.05 && scale * (p.space + space + 2 * letter) < Math.min(p.space, LEAST_GAP * p.em) - 1e-6) return null;
    const r = ratio > 1 ? (ratio - 1) / (o.wordSpace.good - 1) : (1 - ratio) / CLOSE;
    const cost = (LINE + 100 * r * r * r) ** 2 + (ratio > 1.47 ? WIDE : 0);
    return { cost: cost < WORST ? cost : WORST + Math.min(ratio, 100) * 1e9, space, letter, scale, u, ratio, look: look(ratio, u, most > 0), over: false };
  }
  function pairCost(prevRun, prevLook, prevHyphen, b, fitLook, maxRun) {
    let c = 0;
    if ((b.hyphen || b.dash) && prevHyphen) c += prevRun + 1 > maxRun ? RUN_OVER : RUN2;
    if (b.forced && prevHyphen) c += HYPHEN_BEFORE_LAST;
    if (Math.abs(fitLook - prevLook) > 1) c += CONTRAST;
    return c;
  }
  function compose(p, o, reach = 4e7, tier = 2) {
    const bs = p.breaks;
    const N = bs.length;
    const maxRun = o.hyphens.maxRun;
    const nodes = new Array(N);
    nodes[0] = [{ cost: 0, lines: 0, run: 0, look: 1, at: 0, prev: null, fit: null }];
    const widthOf = (line) => p.widths[Math.min(line, p.widths.length - 1)];
    const widest = Math.max(...p.widths);
    let start = 0;
    for (let j = 1; j < N; j++) {
      const b = bs[j];
      if ((b.tier ?? 0) > tier) {
        nodes[j] = [];
        continue;
      }
      const out = [];
      const add = (s) => {
        for (let k = 0; k < out.length; k++) {
          const t = out[k];
          if (t.lines === s.lines && t.run === s.run && t.look === s.look) {
            if (s.cost < t.cost) out[k] = s;
            return;
          }
        }
        out.push(s);
      };
      let tried = false;
      for (let i = j - 1; i >= start; i--) {
        const from = nodes[i];
        if (from.length) {
          const a = bs[i];
          let w = NaN, fit = null;
          let any = false;
          for (const s of from) {
            const width = widthOf(s.lines);
            if (width !== w) {
              w = width;
              fit = fitLine(p, o, a, b, width, s.lines === 0);
            }
            let f = fit;
            if (!f && !tried) f = { cost: OVERFULL + (b.end - a.next) * 1e4, space: 0, letter: 0, scale: 1, u: 0, ratio: 1, look: 1, over: true };
            if (!f) continue;
            any = true;
            const run = b.hyphen || b.dash ? Math.min(s.run + 1, maxRun + 1) : 0;
            add({
              cost: s.cost + f.cost + b.penalty * b.penalty + pairCost(s.run, s.look, s.run > 0, b, f.look, maxRun),
              lines: s.lines + 1,
              run,
              look: f.look,
              at: j,
              prev: s,
              fit: f
            });
          }
          tried = true;
          if (!any && b.end - a.next > widest * 1.15 + 2 * p.em) {
            start = i + 1;
            break;
          }
        }
        if (bs[i].forced) {
          start = i;
          break;
        }
      }
      let low = Infinity;
      for (const s of out) low = Math.min(low, s.cost);
      nodes[j] = out.filter((s) => {
        if (s.cost > low + reach) return false;
        for (const t of out) {
          if (t === s || t.lines !== s.lines) continue;
          const worse = (t.look === s.look ? 0 : CONTRAST) + (t.run <= s.run ? 0 : RUN_OVER + RUN2 + HYPHEN_BEFORE_LAST);
          if (t.cost + worse < s.cost) return false;
        }
        return true;
      });
    }
    const min = p.minLines ?? 1;
    const ends2 = nodes[N - 1];
    const settings = /* @__PURE__ */ new Map();
    let best = -1, bestCost = Infinity;
    const byLines = /* @__PURE__ */ new Map();
    for (const s of ends2) {
      const cost = s.cost + (s.lines < min ? OVERFULL : 0);
      const t = byLines.get(s.lines);
      if (!t || cost < t.cost) byLines.set(s.lines, { ...s, cost });
    }
    for (const s of byLines.values()) if (s.cost < bestCost || s.cost === bestCost && s.lines < best) {
      bestCost = s.cost;
      best = s.lines;
    }
    for (const lines of [...byLines.keys()].sort((x, y) => x - y)) {
      const s = byLines.get(lines);
      if (s.cost > bestCost + reach) continue;
      const list = [], us = [];
      for (let t = s; t && t.prev; t = t.prev) {
        list.push({ from: t.prev.at, to: t.at, space: t.fit.space, letter: t.fit.letter, scale: t.fit.scale, ratio: t.fit.ratio, hyphen: bs[t.at].hyphen, over: t.fit.over });
        us.push(t.fit.u);
      }
      list.reverse();
      evenOut(p, o, list, us.reverse());
      settings.set(lines, { cost: s.cost, lines: list });
    }
    return { best, settings };
  }
  var NEAR = 1.2;
  function evenOut(p, o, lines, us) {
    if (!p.justify) return;
    const ease = (k, beside) => {
      const l = lines[k], u = us[beside] + NEAR;
      if (us[k] <= u + 1e-9 || !l.space) return;
      const a = p.breaks[l.from], b = p.breaks[l.to];
      if (b.spacesEnd === a.spacesNext) return;
      const room = p.widths[Math.min(k, p.widths.length - 1)] + b.hangEnd + (k ? a.hangStart : 0);
      const at = atFlex(p, o, a, b, room, u);
      us[k] = u;
      l.space = at.space;
      l.letter = at.letter;
      l.scale = at.scale;
      l.ratio = at.ratio;
    };
    for (let k = 1; k < lines.length; k++) ease(k, k - 1);
    for (let k = lines.length - 2; k >= 0; k--) ease(k, k + 1);
  }
  function composeSparing(p, o, reach = 4e7) {
    const asks = (l, limit) => l.over ? 100 : l.ratio > limit ? 1 + (l.ratio > 3 ? 1 : 0) + (l.ratio > 5 ? 2 : 0) + (l.ratio > 8 ? 4 : 0) : 0;
    let done = compose(p, o, reach, 0);
    for (const [tier, limit] of [[1, 1.5], [2, 2]]) {
      if (!p.breaks.some((b) => b.tier === tier)) continue;
      const bad = (s) => s.lines.reduce((n, l) => n + asks(l, limit), 0);
      if (!bad(done.settings.get(done.best))) continue;
      const more = compose(p, o, reach, tier);
      const settings = new Map(done.settings);
      for (const [k, s] of more.settings) {
        const had = settings.get(k);
        if (had ? bad(s) < bad(had) : k === more.best) settings.set(k, s);
      }
      let best = done.best;
      for (const [k, s] of settings) if (s.cost < settings.get(best).cost) best = k;
      done = { best, settings };
    }
    return done;
  }

  // src/typeset/notes.ts
  function pageNotes(carry, own, r) {
    const capLines = Math.max(2, Math.floor((r.cap - r.sep) / r.line));
    const linesOf = (n) => Math.max(1, Math.round(r.heights[n] / r.line));
    const onGrid = (n) => Math.abs(r.heights[n] - linesOf(n) * r.line) < r.line * 0.3;
    const carryLeft = carry.reduce((k, c) => k + linesOf(c.note) - c.from, 0);
    const ownLines = own.reduce((k, n) => k + linesOf(n), 0);
    const needs = (c) => c.from ? 0 : onGrid(c.note) ? Math.min(2, linesOf(c.note)) : linesOf(c.note);
    let waiting = carry.reduce((k, c) => k + needs(c), 0);
    const least = waiting + Math.min(2, carry.reduce((k, c) => k + (c.from ? linesOf(c.note) - c.from : 0), 0));
    const carryCap = own.length ? Math.max(Math.min(2, carryLeft), waiting ? least : 0, capLines - ownLines) : capLines;
    const frags = [];
    const next = [];
    let used = 0, depth = 0, displaced = false;
    const place = (note, from, room, isOwn) => {
      const lines = linesOf(note), left = lines - from;
      if (left <= room) {
        const h = from === 0 ? r.heights[note] : left * r.line;
        frags.push({ note, from, to: lines, h, whole: from === 0 });
        used += left;
        depth += h;
      } else if (room >= Math.min(2, left) && onGrid(note)) {
        frags.push({ note, from, to: from + room, h: room * r.line, whole: false });
        used += room;
        depth += room * r.line;
        next.push({ note, from: from + room });
      } else {
        next.push({ note, from });
        if (isOwn && from === 0) displaced = true;
      }
    };
    let carryUsed = 0;
    let blocked = false;
    for (const c of carry) {
      const before = used;
      const all2 = Math.min(capLines - used, carryCap - carryUsed);
      waiting -= needs(c);
      const room = Math.max(all2 - waiting, Math.min(all2, c.from ? 2 : needs(c)));
      if (blocked || room <= 0) next.push(c);
      else place(c.note, c.from, room, false);
      carryUsed += used - before;
      const last = next[next.length - 1];
      if (last && last.note === c.note && !last.from && needs(c) <= capLines) blocked = true;
    }
    for (const n of own) {
      if (blocked) {
        next.push({ note: n, from: 0 });
        displaced = true;
        continue;
      }
      const had = next.length;
      place(n, 0, capLines - used, true);
      if (next.length > had && next[next.length - 1].from === 0) blocked = true;
    }
    return { frags, area: frags.length ? depth + r.sep : 0, displaced, continued: frags.length > 0 && frags[0].from > 0, carry: next };
  }

  // src/typeset/pages.ts
  var COST = {
    uneven: 6e6,
    // facing pages that end a line apart
    short: 4e4,
    // a page one line short (its pair with it)
    few: 1e6,
    // two lines of a paragraph alone at a page's foot or head
    title: 2e5,
    // a line that reads as a title left at a page's foot: under what a stray or a gaping line costs, or a hole
    turn: 6e4,
    // a hyphen at the foot of a right-hand page
    hyphenFoot: 5e3,
    // … of a left-hand one
    lastPage: 3e4,
    // each line a last page is under the fewest wanted, squared
    give: 3e4,
    // a space moved by all it may
    noteGap: 2e4,
    // a line's worth of white above the notes, squared
    displaced: 3e7,
    // a note that cannot begin on its reference's page
    loose: 4e7,
    // a page that cannot be filled at all (what follows does not divide and does not fit)
    hole: 2e5,
    // … and each line it is short: little, so no paragraph is set badly to fill a hole by a line
    deep: 2e6
    // … and each line past the first, up to `deepest`: two lines alone (`few`) cost less than a hole a line deeper
  };
  var deepest = 8;
  var EPS = 0.35;
  var unfilled = (lines) => COST.loose * Math.min(1, Math.max(0.2, lines) ** 2) + COST.hole * lines + COST.deep * (Math.min(deepest, Math.max(0, lines - 1)) + Math.max(0, lines - 1 - deepest) / 4);
  function paginate(items, setup, o) {
    const { height, pitch } = setup;
    const full = Math.floor((height + EPS) / pitch) * pitch;
    const base = items.map((it) => it.variants.reduce((b, v, k) => v.cost < it.variants[b].cost ? k : b, 0));
    const refsBefore = [0];
    items.forEach((it, i) => refsBefore.push(refsBefore[i] + (it.variants[0].notes ?? []).reduce((a, b) => a + b, 0)));
    const allNotes = setup.notes ? setup.notes.heights.map((_, i) => i) : [];
    const buckets = items.map(() => /* @__PURE__ */ new Map());
    const finals = [];
    const keyOf = (s) => s.v + "|" + (s.verso ? 1 : 0) + "|" + s.short + "|" + s.carry.map((c) => c.note + "." + c.from).join(",");
    const push = (s) => {
      if (s.item >= items.length) {
        finals.push(s);
        return;
      }
      const b = buckets[s.item];
      let m = b.get(s.line);
      if (!m) {
        m = /* @__PURE__ */ new Map();
        b.set(s.line, m);
      }
      const k = keyOf(s), had = m.get(k);
      if (!had || s.cost < had.cost) m.set(k, s);
    };
    push({ cost: 0, item: 0, v: -1, line: 0, verso: setup.verso, short: -1, carry: [], prev: null, picks: null, end: null });
    const expand = (st) => {
      let combos = [{ extra: 0, cost: 0, picks: null, reach: 0 }];
      let h = 0, stretch = 0, shrink = 0;
      let closed = false;
      let spare = null;
      const keep = (s) => {
        if (!spare || s.cost < spare.cost) spare = s;
      };
      const startRefs = refsBefore[st.item] + (st.line ? (items[st.item].variants[st.v].notes ?? []).slice(0, st.line).reduce((a, b) => a + b, 0) : 0);
      const memo = /* @__PURE__ */ new Map();
      const notesTo = (refs) => {
        if (!setup.notes || refs === startRefs && !st.carry.length) return null;
        let n = memo.get(refs);
        if (n === void 0) {
          n = pageNotes(st.carry, allNotes.slice(startRefs, refs), setup.notes);
          memo.set(refs, n);
        }
        return n;
      };
      const close = (item, v, line, depth, extraCost, refs, kind, beside = 0) => {
        const notes = notesTo(refs);
        const room = notes && notes.area ? height - notes.area : height;
        const open = kind === "page" || kind === "end";
        const displaced = notes && notes.displaced ? COST.displaced : 0;
        for (const c of combos) {
          const d = depth + c.extra;
          const reach = beside ? Math.max(c.reach, beside + c.extra) : c.reach;
          if (d - shrink > room + EPS || reach > room + EPS) continue;
          const out = (need2) => reach > 0 && reach + Math.max(0, need2) > room + EPS;
          const to = (cost, need2, short2, matched) => ({
            cost: st.cost + c.cost + extraCost + displaced + cost,
            item,
            v,
            line,
            verso: !st.verso,
            short: st.verso ? matched : -1,
            carry: notes ? notes.carry : [],
            prev: st,
            picks: c.picks,
            end: { depth: d + need2, need: need2, short: short2, open, notes }
          });
          const give = (need2) => Math.abs(need2) <= EPS ? 0 : COST.give * (need2 / (need2 > 0 ? stretch : shrink)) ** 2;
          if (open) {
            const need2 = Math.min(0, room - d);
            const lines = d / pitch, want = o.pages.minLastPage;
            let cost = give(need2);
            if (kind === "end") {
              if (lines < want && st.prev) cost += COST.lastPage * Math.ceil(want - lines) ** 2;
              if (notes && notes.carry.length) cost += COST.loose;
            }
            push(to(cost, need2, 0, -1));
            closed = true;
            continue;
          }
          if (kind === "avoid") {
            const lines = Math.max(0, (full - d) / pitch);
            if (!out(Math.min(0, room - d))) keep(to(COST.loose * 20 + COST.hole * lines, Math.min(0, room - d), lines, -1));
            continue;
          }
          if (notes && notes.area) {
            const need2 = Math.min(0, room - d), gap = Math.max(0, room - d) / pitch;
            if (out(need2)) continue;
            if (gap <= 3) {
              push(to(give(need2) + COST.noteGap * gap * gap + (st.verso ? 0 : st.short > 0 ? COST.uneven * st.short : 0), need2, 0, 0));
              closed = true;
            } else keep(to(unfilled(gap), 0, 0, 0));
            continue;
          }
          let any = false;
          for (let s = 0; s <= o.pages.maxShort; s++) {
            let need2 = full - s * pitch - d;
            if (Math.abs(need2) <= EPS) need2 = 0;
            else if (need2 > stretch + EPS || need2 < -shrink - EPS) continue;
            if (out(need2)) continue;
            let cost = give(need2) + (s ? COST.short * s ** 2.7 : 0);
            if (!st.verso && st.short >= 0 && Math.abs(st.short - s) > 0.05) cost += COST.uneven * Math.abs(st.short - s);
            push(to(cost, need2, s, s));
            any = true;
          }
          if (any) {
            closed = true;
            continue;
          }
          const need = Math.max(-shrink, Math.min(stretch, full - d));
          if (d + need > room + EPS || out(need)) continue;
          const short = Math.max(0, Math.round((full - d - need) / pitch * 10) / 10);
          const facing = !st.verso && st.short >= 0 ? COST.uneven * Math.abs(st.short - short) : 0;
          keep(to(unfilled(short) + facing, need, short, short));
        }
      };
      let j = st.item;
      let since = 2;
      for (; j < items.length; j++) {
        const it = items[j];
        const first = j === st.item;
        if (!first) {
          close(j, -1, 0, h + it.foot, since < 2 && it.breakBefore === "auto" ? COST.title : 0, refsBefore[j], it.breakBefore);
          if (it.breakBefore === "page") break;
        }
        const from = first ? st.line : 0;
        if (from) h += it.splitHead;
        else if (first) {
          h += it.head + (it.sink ? it.before : 0);
          if (it.sink) {
            stretch += it.stretch;
            shrink += it.shrink;
          }
        } else {
          h += it.before;
          stretch += it.stretch;
          shrink += it.shrink;
        }
        const beside = it.beside && !from ? h + it.beside : 0;
        const vs = from ? [st.v] : it.variants.map((_, k) => k);
        const baseCost = it.variants[base[j]].cost;
        if (!it.whole) {
          for (const v of vs) {
            const va = it.variants[v];
            let refs = refsBefore[j] + (va.notes ?? []).slice(0, from).reduce((a, b) => a + b, 0);
            for (let l = from + 1; l < va.lines; l++) {
              refs += va.notes ? va.notes[l - 1] : 0;
              const depth = h + (l - from) * it.lineHeight + it.splitFoot;
              if (depth - shrink + combos[0].extra > height + EPS) break;
              const above = l, below = va.lines - l;
              if (above < (it.least ?? 0) || above < Math.min(it.orphans, o.pages.last) || below < Math.min(it.widows, o.pages.last)) continue;
              let cost = from ? 0 : va.cost - baseCost;
              if (above < it.orphans) cost += COST.few;
              if (below < it.widows) cost += COST.few;
              if (va.hyphens && va.hyphens[l - 1]) cost += st.verso ? COST.hyphenFoot : COST.turn;
              close(j, v, l, depth, cost, refs, "auto", beside);
            }
          }
        }
        if (it.leads && !from) since = 0;
        else since += it.whole && it.lineHeight > 1.5 * pitch ? 2 : it.variants[base[j]].lines;
        if (beside) for (const c of combos) c.reach = Math.max(c.reach, beside + c.extra);
        const baseLines = it.variants[from ? st.v : base[j]].lines - from;
        h += baseLines * it.lineHeight;
        if (vs.length > 1) {
          const next = /* @__PURE__ */ new Map();
          for (const c of combos) for (const v of vs) {
            const extra = Math.round((c.extra + (it.variants[v].lines - baseLines) * it.lineHeight) * 100) / 100;
            const cost = c.cost + it.variants[v].cost - baseCost;
            const had = next.get(extra);
            if (!had || cost < had.cost) next.set(extra, { extra, cost, picks: { item: j, v, prev: c.picks }, reach: c.reach });
          }
          combos = [...next.values()].sort((p, q) => p.extra - q.extra);
          if (combos.length > 15) combos = combos.filter((c) => Math.abs(c.extra) <= 5.01 * pitch);
        } else combos = combos.map((c) => ({ extra: c.extra, cost: c.cost, picks: { item: j, v: vs[0], prev: c.picks }, reach: c.reach }));
        if (h + combos[0].extra - shrink > height + EPS) break;
      }
      if (j >= items.length) close(items.length, -1, 0, h + (setup.tail ?? 0), 0, refsBefore[items.length], "end");
      if (!closed && spare) push(spare);
    };
    for (let i = 0; i < items.length; i++) {
      const b = buckets[i];
      const done = /* @__PURE__ */ new Set();
      for (; ; ) {
        let line = Infinity;
        for (const l of b.keys()) if (!done.has(l) && l < line) line = l;
        if (line === Infinity) break;
        done.add(line);
        for (const s of b.get(line).values()) expand(s);
      }
    }
    if (!finals.length) return null;
    let last = finals[0];
    for (const s of finals) if (s.cost < last.cost) last = s;
    const chain = [];
    for (let s = last; s; s = s.prev) chain.push(s);
    chain.reverse();
    const chosen = base.slice();
    const pages = [];
    for (let k = 1; k < chain.length; k++) {
      const s = chain[k], from = chain[k - 1], end = s.end;
      for (let p = s.picks; p; p = p.prev) if (!(p.item === from.item && from.line)) chosen[p.item] = p.v;
      if (s.line) chosen[s.item] = s.v;
      pages.push({ item: from.item, line: from.line, give: [], depth: end.depth, short: end.short, open: end.open, notes: end.notes });
    }
    for (let k = 0; k < pages.length; k++) {
      const to = chain[k + 1];
      const end = to.end, room = end.notes && end.notes.area ? height - end.notes.area : height;
      let y = 0, reach = end.depth;
      for (let i = pages[k].item; i < items.length && (i < to.item || i === to.item && to.line); i++) {
        const it = items[i], first = i === pages[k].item, from = first ? pages[k].line : 0;
        y += from ? it.splitHead : first ? it.head + (it.sink ? it.before : 0) : it.before;
        if (it.beside && !from) reach = Math.max(reach, y + it.beside);
        y += ((i === to.item && to.line ? to.line : it.variants[chosen[i]].lines) - from) * it.lineHeight;
      }
      pages[k].give = spreadGive(items, chosen, pages[k], to.item, to.line, end.need, pitch, end.open || end.notes && end.notes.area ? Math.max(0, room - reach) : null);
      pages[k].depth += pages[k].give.reduce((a, g) => a + g.by, 0) - end.need;
    }
    return { cost: last.cost, chosen, pages };
  }
  function spreadGive(items, chosen, page, toItem, toLine, need, pitch, free = null) {
    const gaps = [];
    const groups = [];
    let y = 0, open = [];
    const end = toLine ? toItem : toItem - 1;
    for (let i = page.item; i <= end && i < items.length; i++) {
      const it = items[i];
      const first = i === page.item, from = first ? page.line : 0;
      if (from) y += it.splitHead;
      else {
        y += (first ? it.head : 0) + (first && !it.sink ? 0 : it.before);
        if ((!first || it.sink) && (it.stretch || it.shrink)) {
          open.push(gaps.length);
          gaps.push({ item: i, stretch: it.stretch, shrink: it.shrink });
        }
      }
      const text = !it.whole && Math.abs(it.lineHeight - pitch) < 0.05;
      if (open.length && text) {
        groups.push({ gaps: open, y, text });
        open = [];
      }
      y += ((i === toItem && toLine ? toLine : it.variants[chosen[i]].lines) - from) * it.lineHeight;
    }
    if (open.length) groups.push({ gaps: open, y, text: false });
    if (!gaps.length) return [];
    const by = new Array(gaps.length).fill(0);
    const share = (g, amount) => {
      const cap = g.reduce((a, k) => a + (amount > 0 ? gaps[k].stretch : gaps[k].shrink), 0);
      if (cap > 0) for (const k of g) by[k] += amount * (amount > 0 ? gaps[k].stretch : gaps[k].shrink) / cap;
    };
    const within = (g, amount) => amount <= g.reduce((a, k) => a + gaps[k].stretch, 0) + EPS && -amount <= g.reduce((a, k) => a + gaps[k].shrink, 0) + EPS;
    if (free != null && Math.abs(need) > EPS) free = null;
    let left = need, moved = 0, even = true;
    const amounts = [];
    groups.forEach((g, k) => {
      let a;
      if (k === groups.length - 1 && free == null) a = left;
      else if (!g.text) a = 0;
      else {
        const at = g.y + moved;
        const up = Math.ceil((at - EPS) / pitch) * pitch - at, down = up - pitch;
        a = Math.abs(down) < up && within(g.gaps, down) ? down : up;
      }
      if (!within(g.gaps, a)) even = false;
      amounts.push(a);
      left -= a;
      moved += a;
    });
    if (free != null && moved > free) even = false;
    if (even) groups.forEach((g, k) => share(g.gaps, amounts[k]));
    else if (Math.abs(need) > EPS) share(gaps.map((_, k) => k), need);
    return gaps.map((g, k) => ({ item: g.item, by: by[k] })).filter((g) => Math.abs(g.by) > 0.01);
  }

  // src/typeset/text.ts
  var HANG_END = {
    "-": 0.5,
    "‐": 0.55,
    "‑": 0.5,
    ",": 0.55,
    ".": 0.55,
    ";": 0.3,
    ":": 0.3,
    "!": 0.1,
    "?": 0.08,
    "’": 0.4,
    "”": 0.35,
    "'": 0.4,
    '"': 0.35,
    "»": 0.2,
    "“": 0.35,
    "‘": 0.4,
    "›": 0.2,
    "–": 0.15,
    "،": 0.5,
    "؛": 0.3,
    "۔": 0.5,
    "।": 0.2,
    "—": 0.08,
    "…": 0.1
  };
  var HANG_START = { "‘": 0.35, "“": 0.35, "'": 0.35, '"': 0.35, "«": 0.2, "„": 0.35, "‚": 0.35, "»": 0.2, "‹": 0.2, "—": 0.05 };
  var CLOSING = /[।॥᱾᱿꯫۔؟،؛!?:;»”’)\]…]/;
  var SPACE = /[ \t\n\r\f]/;
  var LETTER = /\p{L}/u;
  var SHY = "­";
  var NBSP = " ";
  var PENALTY = { hyphen: 50, shortStub: 85, capital: 120, soft: 40, dash: 10, compound: 40, enDash: 30, slash: 60, ellipsis: 60, strandedMark: 2e3, last: 650, stub: 500, akshara: 125 };
  var TIER = (penalty) => penalty === PENALTY.last || penalty === PENALTY.stub ? 2 : penalty === PENALTY.capital || penalty === PENALTY.akshara ? 1 : 0;
  var INDIC = /[\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}]/u;
  function aksharas(w) {
    let n = 0, joins = false;
    for (const c of w) {
      if (/[\p{M}\u200c\u200d]/u.test(c)) {
        joins = /[\u094d\u09cd\u0a4d\u0acd\u0b4d\u0c4d\u0ccd\u0d4d\u0dca]/.test(c) || joins && c === "‍";
        continue;
      }
      if (!joins) n += 1;
      joins = false;
    }
    return n;
  }
  var DATED = /^(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|MRZ|MAI|OKT|DEZ|FEV|AVR|ENE|ABR|AGO|DIC|SET|OUT|GEN|MAG|GIU|LUG|OTT|MRT|MEI|DES|MAJ|MON|TUE|WED|THU|FRI|SAT|SUN|UTC|GMT|[IVX]{3})$/;
  function isCode(word) {
    const m = /^[(["'“‘«„‚¿¡]*([A-Z]{3}(?:[-‐]\d{2,3}[-‐][A-Z]{3})+(?:[-‐]\d{2,3})?)[)\]"'”’».,;:!?।]*$/.exec(word);
    const names = m?.[1].match(/[A-Z]{3}/g) ?? [];
    return names.length > 1 && new Set(names).size === names.length && !names.some((p) => DATED.test(p));
  }
  function wordBreaks(word, o, hyphenatorAt) {
    const found = /* @__PURE__ */ new Map();
    const put = (at, hyphen, penalty) => {
      if (at <= 0 || at >= word.length) return;
      const had = found.get(at);
      if (!had || penalty < had[2]) found.set(at, [at, hyphen, penalty]);
    };
    const next = (i) => word[i] ?? "";
    const opens = (c) => LETTER.test(c) || /[\p{N}“‘«"'(\[¿¡]/u.test(c);
    let softened = false;
    const code = isCode(word);
    for (let i = 0; i < word.length; i++) {
      const c = word[i];
      if (c === SHY) {
        put(i + 1, true, PENALTY.soft);
        softened = true;
        continue;
      }
      if (c === "—" || c === "―") {
        if (next(i + 1) !== c && opens(next(i + 1)) && i > 0) put(i + 1, false, PENALTY.dash);
        continue;
      }
      if (c === "–") {
        if (LETTER.test(next(i + 1)) && i > 0) put(i + 1, false, PENALTY.enDash);
        continue;
      }
      if (c === "-" || c === "‐") {
        const before = word.slice(0, i), after = word.slice(i + 1);
        if (/\p{L}[\p{M}\u200c\u200d]*$/u.test(before) && /^\p{L}[\p{M}\u200c\u200d]*\p{L}/u.test(after)) put(i + 1, false, PENALTY.compound);
        else if (code) put(i + 1, false, PENALTY.last);
        else if (word[i - 1] === "-" && next(i + 1) !== "-" && opens(next(i + 1))) put(i + 1, false, PENALTY.dash);
        continue;
      }
      if (c === "/") {
        if (i > 0 && LETTER.test(next(i + 1))) put(i + 1, false, PENALTY.slash);
        continue;
      }
      if (c === "…") {
        if (i > 0 && LETTER.test(next(i + 1))) put(i + 1, false, PENALTY.ellipsis);
        continue;
      }
    }
    if (o.hyphens.on && !softened && !/[_@/\\]|\d/.test(word)) {
      const joined = /[-‐‑]/.test(word);
      for (const m of word.matchAll(/\p{L}[\p{L}\p{M}\u200c\u200d]*/gu)) {
        const w = m[0];
        const h = hyphenatorAt(m.index);
        if (!h || w.length < o.hyphens.minWord || joined && (!o.hyphens.strained || w.length < 7)) continue;
        const capital = w[0] !== w[0].toLowerCase();
        if (w.slice(1) !== w.slice(1).toLowerCase()) continue;
        const name = capital && !h.capitals, brief = name && w.length < o.hyphens.minCapital;
        if (brief && (!o.hyphens.strained || w.length < Math.min(6, o.hyphens.minCapital))) continue;
        const stub = INDIC.test(w) ? (q) => aksharas(w.slice(0, q)) < 2 || aksharas(w.slice(q)) < 2 : () => false;
        for (const q of h(w)) put(m.index + q, true, joined || brief ? PENALTY.last : stub(q) ? PENALTY.akshara : name ? PENALTY.capital : q < 3 || w.length - q < 3 ? PENALTY.shortStub : PENALTY.hyphen);
        if (o.hyphens.strained && !joined && !name && w.length > 5) for (const q of h.stubs?.(w) ?? []) put(m.index + q, true, PENALTY.stub);
      }
    }
    return [...found.values()].sort((x, y) => x[0] - y[0]);
  }
  function prepare(runs, o, measure) {
    const chars = [];
    const runOf = [];
    const startOf = [];
    runs.forEach((r, k) => {
      startOf.push(chars.length);
      if (r.kind === "text") for (let i2 = 0; i2 < r.text.length; i2++) {
        chars.push(r.text[i2]);
        runOf.push(k);
      }
      else {
        chars.push("");
        runOf.push(k);
      }
    });
    const total = chars.length;
    const zero = { spacesEnd: 0, spacesNext: 0, lettersEnd: 0, lettersNext: 0, hangEnd: 0, hangStart: 0 };
    const breaks = [{ end: 0, next: 0, ...zero, penalty: 0, hyphen: false, forced: false }];
    const at = [0];
    let x = 0, spaces = 0, letters = 0;
    const isSpace = (i2) => runs[runOf[i2]].kind === "text" && SPACE.test(chars[i2]);
    const skip = (i2) => {
      while (i2 < total && isSpace(i2)) i2 += 1;
      return i2;
    };
    const span = (a, b) => {
      let w = 0, s = 0, l = 0;
      for (let i2 = a; i2 < b; ) {
        const k = runOf[i2], r = runs[k];
        if (r.kind !== "text") {
          w += r.kind === "box" ? r.width ?? 0 : 0;
          i2 += 1;
          continue;
        }
        const e = Math.min(b, startOf[k] + r.text.length);
        const t = r.text.slice(i2 - startOf[k], e - startOf[k]);
        w += measure(r.style, t);
        for (const c of t) {
          if (c === NBSP) s += 1;
          if (r.flexible && c !== SHY) l += 1;
        }
        i2 = e;
      }
      return [w, s, l];
    };
    const hangOf = (i2, table) => {
      const c = chars[i2], share = c && Object.hasOwn(table, c) ? table[c] : 0;
      return share ? share * o.hang * measure(runs[runOf[i2]].style, c) : 0;
    };
    let i = skip(0);
    at[0] = 0;
    while (i < total) {
      let e = i;
      while (e < total && !isSpace(e) && runs[runOf[e]].kind !== "break") e += 1;
      if (e > i) {
        const cuts = [];
        let text = "";
        for (let k = i; k < e; k++) text += chars[k] || "￼";
        const inner = wordBreaks(text, o, (q) => runs[runOf[i + q]].hyphenate);
        const chances = /* @__PURE__ */ new Set();
        for (let k = i; k < e; k++) if (runs[runOf[k]].kind === "chance" && k > i && k + 1 < e) chances.add(k + 1 - i);
        for (const c of inner) if (!chances.has(c[0])) cuts.push(c);
        for (const q of chances) cuts.push([q, false, 0]);
        cuts.sort((p, q) => p[0] - q[0]);
        const [ww, ws, wl] = span(i, e);
        for (const [q, hyphen, penalty] of cuts) {
          const [aw, as, al] = span(i, i + q);
          const [bw, bs, bl] = span(i + q, e);
          const r = runs[runOf[i + q - 1]];
          const hy = r.hyphenChar ?? "‐";
          const hw = hyphen ? measure(r.style, hy) : 0;
          breaks.push({
            end: x + aw + hw,
            next: x + ww - bw,
            spacesEnd: spaces + as,
            spacesNext: spaces + ws - bs,
            lettersEnd: letters + al + (hyphen && r.flexible ? 1 : 0),
            lettersNext: letters + wl - bl,
            penalty,
            tier: TIER(penalty),
            hyphen,
            forced: false,
            hangEnd: hyphen ? (HANG_END[hy] ?? 0) * o.hang * hw : hangOf(i + q - 1, HANG_END),
            hangStart: hangOf(i + q, HANG_START),
            ...hyphen ? { mark: hy } : /[-‐]/.test(chars[i + q - 1]) ? { dash: true } : {}
          });
          at.push(i + q);
        }
        x += ww;
        spaces += ws;
        letters += wl;
      }
      const lastChar = e - 1;
      let n = skip(e);
      const forced = n < total && runs[runOf[n]].kind === "break";
      const b = {
        end: x,
        next: x,
        spacesEnd: spaces,
        spacesNext: spaces,
        lettersEnd: letters,
        lettersNext: letters,
        penalty: 0,
        hyphen: false,
        forced: forced || n >= total,
        hangEnd: e > i ? hangOf(lastChar, HANG_END) : 0,
        hangStart: 0
      };
      if (forced) n = skip(n + 1);
      else if (n > e && n < total) {
        const r = runs[runOf[e]];
        x += measure(r.style, " ");
        spaces += 1;
        if (r.flexible) letters += 1;
        b.next = x;
        b.spacesNext = spaces;
        b.lettersNext = letters;
      }
      if (n < total) b.hangStart = hangOf(n, HANG_START);
      if (!b.forced && n < total && CLOSING.test(chars[n])) {
        let k = n;
        while (k < total && !isSpace(k) && CLOSING.test(chars[k])) k += 1;
        if (k >= total || isSpace(k)) b.penalty = PENALTY.strandedMark;
      }
      if (n >= total) b.forced = true;
      breaks.push(b);
      at.push(n);
      i = n;
    }
    return { breaks, at };
  }
  var JOINED = /[\u0591-\u05c7\p{Script=Arabic}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Meetei_Mayek}]/u;
  var joinedScript = (text) => JOINED.test(text);
  function foreignScript(text) {
    const m = /[\p{L}\p{M}]/u.test(text) ? /(?![\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Oriya}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Ol_Chiki}\p{Script=Meetei_Mayek}\p{Script=Common}\p{Script=Inherited}])\p{L}/u.exec(text) : null;
    if (!m) return null;
    const names = ["Thai", "Han", "Hiragana", "Katakana", "Hangul", "Armenian", "Georgian", "Ethiopic", "Khmer", "Lao", "Myanmar", "Tibetan"];
    for (const n of names) if (new RegExp("\\p{Script=" + n + "}", "u").test(m[0])) return n;
    return "other";
  }
  function longWordBreaks(word, h, o, wide) {
    const inside = (q) => q >= 3 && word.length - q >= 3;
    const address = /:\/\/|[/@_\\]|\p{N}/u.test(word);
    const out = /* @__PURE__ */ new Map();
    if (address) {
      for (const m of word.matchAll(/[/\\:&=@]+(?=[^/\\:&=@])/g)) if (inside(m.index + m[0].length)) out.set(m.index + m[0].length, false);
      for (const m of word.matchAll(/[^/\\:&=@.?#_~%+,-](?=[.?#_~%+,-])/g)) if (inside(m.index + 1)) out.set(m.index + 1, false);
    } else {
      const how = { ...o, hyphens: { ...o.hyphens, on: true, minCapital: 5, strained: false } };
      for (const [q, hyphen] of wordBreaks(word, how, () => h)) if (inside(q)) out.set(q, hyphen);
    }
    const joined = joinedScript(word), stops = [0, ...[...out.keys()].sort((a, b) => a - b), word.length];
    let letters = null;
    for (let k = 0; k + 1 < stops.length; k++) {
      const a = stops[k], b = stops[k + 1];
      if (!wide(a, b)) continue;
      letters ??= [...new Intl.Segmenter(void 0, { granularity: "grapheme" }).segment(word)].map((x) => x.index).filter((q) => !/[\u1c78-\u1c7d]/.test(word[q]));
      let from = a;
      letters.forEach((q, n) => {
        if (q <= a || q >= b || !inside(q)) return;
        if (joined) {
          if (!wide(from, letters[n + 1] ?? b)) return;
          from = q;
        }
        out.set(q, !address && !joined && /[\p{L}\p{M}]/u.test(word[q - 1]) && LETTER.test(word[q]));
      });
    }
    return [...out].sort((a, b) => a[0] - b[0]);
  }

  // src/typeset/dom/adapter.ts
  var PX = { px: 1, in: 96, pt: 96 / 72, pc: 16, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 };
  var BLEED = 4;
  var get = (proto, name, of) => Object.getOwnPropertyDescriptor(proto, name).get.call(of);
  var rootOf = () => get(Document.prototype, "documentElement", document);
  var all = (el, sel) => Array.from(Element.prototype.querySelectorAll.call(el, sel));
  var lengthOf = (v) => {
    const m = /^(-?[\d.]+)(px|in|pt|pc|cm|mm|q)?$/i.exec(v.trim());
    if (!m || !m[2] && Number(m[1]) !== 0) return null;
    return Number(m[1]) * (m[2] ? PX[m[2].toLowerCase()] : 1);
  };
  function pageGeometry() {
    const base = {}, left = {}, right = {}, named = /* @__PURE__ */ new Map();
    for (const sheet of Array.from(document.styleSheets)) {
      for (const rule of Array.from(sheet.cssRules)) {
        if (!(rule instanceof CSSPageRule)) continue;
        const sel = rule.selectorText.trim().toLowerCase();
        let into = sel === "" ? base : sel === ":left" ? left : sel === ":right" ? right : null;
        const name = /^([^:\s]+)(:left|:right)?$/.exec(rule.selectorText.trim());
        if (name) {
          const own = named.get(name[1]) ?? { base: {}, left: {}, right: {} };
          named.set(name[1], own);
          into = name[2] ? name[2] === ":left" ? own.left : own.right : own.base;
        }
        const st = rule.style;
        for (const p of ["size", "margin-top", "margin-right", "margin-bottom", "margin-left"]) {
          const v = st.getPropertyValue(p);
          if (!v) continue;
          if (!into) return "page-size";
          into[p] = v;
        }
      }
    }
    const size = (base.size ?? "").split(/\s+/).map(lengthOf);
    if (size.length !== 2 || !size[0] || !size[1]) return "page-size";
    const side = (over) => {
      const m = (p) => lengthOf(over[p] ?? base[p] ?? "");
      return { top: m("margin-top"), bottom: m("margin-bottom"), start: m("margin-left"), end: m("margin-right") };
    };
    const l = side(left), r = side(right);
    if ([l.top, l.bottom, l.start, l.end, r.top, r.bottom, r.start, r.end].some((v) => v == null)) return "page-margins";
    const width = size[0] - l.start - l.end, height = size[1] - l.top - l.bottom;
    if (Math.abs(width - (size[0] - r.start - r.end)) > 0.01 || l.top !== r.top || l.bottom !== r.bottom) return "page-margins";
    if (width < 60 || height < 60) return "page-size";
    let hang = Math.min(l.start, l.end, r.start, r.end) >= BLEED * 2;
    const same = [], odd = [];
    for (const [name, own] of named) {
      const differs = ["left", "right"].some((k) => {
        const v = side({ ...k === "left" ? left : right, ...own.base, ...own[k] }), w = k === "left" ? l : r;
        return ["top", "bottom", "start", "end"].some((p) => v[p] == null || Math.abs(v[p] - w[p]) > 0.01);
      }) || [own.base, own.left, own.right].some((x) => x.size && x.size.split(/\s+/).map(lengthOf).some((v, k) => v == null || Math.abs(v - size[k]) > 0.01));
      (differs ? odd : same).push(name);
    }
    if (odd.length) hang = false;
    return { width, height, top: l.top, left: { start: l.start, end: l.end }, right: { start: r.start, end: r.end }, hang, same, odd };
  }
  function typesetCss(g) {
    const px2 = (v) => Math.round(v * 1e3) / 1e3 + "px";
    return [
      ".bk-l { display: block; white-space: nowrap; text-indent: 0; text-align-last: justify; hyphens: manual; -webkit-hyphens: manual; }",
      ".bk-l * { white-space: inherit; }",
      // (a <wbr> breaks even a line that may not: a hair of rounding made two of one)
      ".bk-l wbr { display: none; }",
      // letter spacing turns ligatures off, and only this keeps them (measured)
      '.bk-f { font-feature-settings: "liga" 1, "clig" 1; }',
      ".bk-l.bk-e, .bk-r .bk-l { text-align-last: auto; }",
      '.bk-h::after { content: "\\2010"; }',
      '.bk-m::after { content: "-"; }',
      ".bk-p { break-before: page !important; page-break-before: always !important; }",
      ".bk-b { display: block; height: 0; margin: 0; padding: 0; }",
      ".bk-j { text-align-last: justify; }",
      ...g.hang ? [
        `@page :left { margin-left: ${px2(g.left.start - BLEED)}; margin-right: ${px2(g.left.end - BLEED)}; }`,
        `@page :right { margin-left: ${px2(g.right.start - BLEED)}; margin-right: ${px2(g.right.end - BLEED)}; }`,
        // (a named page's own margins go before those of every left or right page)
        ...g.same.flatMap((n) => [`@page ${n}:left { margin-left: ${px2(g.left.start - BLEED)}; margin-right: ${px2(g.left.end - BLEED)}; }`, `@page ${n}:right { margin-left: ${px2(g.right.start - BLEED)}; margin-right: ${px2(g.right.end - BLEED)}; }`]),
        `@page { @top-left { padding-left: ${BLEED}px; } @bottom-left { padding-left: ${BLEED}px; } @top-right { padding-right: ${BLEED}px; } @bottom-right { padding-right: ${BLEED}px; } }`,
        `body { padding-left: ${BLEED}px !important; padding-right: ${BLEED}px !important; }`
      ] : []
    ].join("\n");
  }
  var Measurer = class {
    constructor(root) {
      this.root = root;
      this.host = document.createElement("div");
      this.host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden";
      this.probe = document.createElement("span");
      this.host.append(this.probe, this.ctx.canvas);
      root.append(this.host);
    }
    root;
    styles = [];
    byKey = /* @__PURE__ */ new Map();
    byElement = /* @__PURE__ */ new Map();
    widths = [];
    ctx = document.createElement("canvas").getContext("2d");
    current = -1;
    host;
    probe;
    done() {
      this.host.remove();
    }
    /** The style an element gives its text. */
    of(el, css) {
      const had = this.byElement.get(el);
      if (had !== void 0) return had;
      const f = [css.fontStyle, css.fontWeight, css.fontStretch, css.fontSize, css.fontFamily].join(" ");
      const more = [css.fontVariantCaps, css.fontKerning, css.letterSpacing, css.wordSpacing, css.textTransform].join("|");
      const rare = [css.fontFeatureSettings, css.fontVariantNumeric, css.fontVariantLigatures, css.fontVariantEastAsian, css.fontVariantPosition, css.fontVariantAlternates, css.fontVariationSettings, css.fontSizeAdjust].join("|");
      const lang = el.closest("[lang]")?.getAttribute("lang") ?? "";
      const key = f + "|" + more + "|" + rare + "|" + lang;
      let id = this.byKey.get(key);
      if (id === void 0) {
        id = this.styles.length;
        const plain = [css.fontFeatureSettings, css.fontVariantNumeric, css.fontVariantLigatures, css.fontVariantEastAsian, css.fontVariantPosition ?? "normal", css.fontVariantAlternates ?? "normal", css.fontVariationSettings].every((v) => v === "normal" || v === void 0) && (css.fontSizeAdjust === void 0 || css.fontSizeAdjust === "none") && css.fontStretch === "100%";
        const live = this.freeze(css);
        this.styles.push({ css: live, lang, key, upper: css.textTransform === "uppercase" ? 1 : css.textTransform === "lowercase" ? 2 : 0, plain, hyphenChar: "‐" });
        this.widths.push(/* @__PURE__ */ new Map());
        this.byKey.set(key, id);
        this.styles[id].hyphenChar = this.hyphenOf(id);
      }
      this.byElement.set(el, id);
      return id;
    }
    freeze(css) {
      const s = document.createElement("span").style;
      for (const p of ["font-style", "font-weight", "font-stretch", "font-size", "font-family", "font-variant-caps", "font-kerning", "letter-spacing", "word-spacing", "text-transform", "font-feature-settings", "font-variant-numeric", "font-variant-ligatures", "font-variant-east-asian", "font-variant-position", "font-variation-settings", "font-size-adjust"]) {
        const v = css.getPropertyValue(p);
        if (v) s.setProperty(p, v);
      }
      return s;
    }
    byLayout(id, text, extra = "") {
      this.probe.style.cssText = this.styles[id].css.cssText + ";position:absolute;white-space:pre;text-indent:0;" + extra;
      this.probe.lang = this.styles[id].lang;
      this.probe.textContent = text;
      return this.probe.getBoundingClientRect().width;
    }
    /** The hyphen the browser ends a divided word with in this type: U+2010 where the font has it, else a hyphen-minus. */
    hyphenOf(id) {
      const alone = this.byLayout(id, "i", "width:min-content;white-space:normal;hyphens:manual;");
      const drawn = this.byLayout(id, "i­i", "width:min-content;white-space:normal;hyphens:manual;") - alone;
      const near = (c) => Math.abs(this.byLayout(id, "i" + c, "") - this.byLayout(id, "i", "") - drawn);
      return near("‐") <= near("-") + 0.02 ? "‐" : "-";
    }
    hyphenChar(id) {
      return this.styles[id].hyphenChar;
    }
    measure = (id, text) => {
      const m = this.widths[id];
      let w = m.get(text);
      if (w !== void 0) return w;
      const st = this.styles[id];
      if (st.plain) {
        if (this.current !== id) {
          const c = this.ctx;
          this.ctx.canvas.lang = st.lang;
          if ("lang" in c) c.lang = st.lang || "inherit";
          c.font = [st.css.fontStyle, st.css.fontWeight, st.css.fontSize, st.css.fontFamily].join(" ");
          c.fontKerning = st.css.fontKerning || "auto";
          c.fontVariantCaps = st.css.fontVariantCaps || "normal";
          c.letterSpacing = st.css.letterSpacing === "normal" || !st.css.letterSpacing ? "0px" : st.css.letterSpacing;
          c.wordSpacing = st.css.wordSpacing || "0px";
          this.current = id;
        }
        w = this.ctx.measureText(st.upper === 1 ? text.toUpperCase() : st.upper === 2 ? text.toLowerCase() : text).width;
      } else w = this.byLayout(id, text);
      m.set(text, w);
      return w;
    };
  };
  var WORST_SETTING = 12e5;
  var Unsupported = class extends Error {
  };
  var num2 = (v) => parseFloat(v) || 0;
  var AVOID = /^avoid/;
  var HEADING = /^H[1-6]$/i;
  var FORCE = /^(page|left|right|recto|verso|always|all)$/;
  var INLINE_BOX = /* @__PURE__ */ new Set(["inline-block", "inline-flex", "inline-grid", "inline-table"]);
  var Reader = class {
    constructor(section, page, o, m, lang, refs, firsts = "") {
      this.section = section;
      this.page = page;
      this.o = o;
      this.m = m;
      this.lang = lang;
      this.refs = refs;
      this.firsts = firsts;
    }
    section;
    page;
    o;
    m;
    lang;
    refs;
    firsts;
    blocks = [];
    css(el) {
      return getComputedStyle(el);
    }
    read() {
      this.top = this.section.getBoundingClientRect().top;
      this.container(this.section, []);
      if (!this.blocks.length) throw new Unsupported("empty");
      this.gaps();
      this.titles();
      this.openings();
      return this.blocks;
    }
    /** The chapter openings taller than a page, which must be divided. */
    tallOpenings = [];
    /** An opening is one piece: where it has to be divided, its number, title and subtitle stay together and only what
     *  comes after them (an ornament, the foot of the frame) goes on. It moves up its page for that if it must. */
    openings() {
      for (const el of this.tallOpenings) {
        const from = this.blocks.findIndex((b2) => el.contains(b2.el));
        if (from < 0) continue;
        let title = -1, last = from;
        for (let i = from; i < this.blocks.length && el.contains(this.blocks[i].el); i++) {
          const b2 = this.blocks[i];
          if (title < 0 && HEADING.test(b2.el.tagName)) title = i;
          if (title >= 0) b2.item.leads = false;
          if (/\p{L}|\d/u.test(b2.el.textContent)) last = i;
        }
        if (title < 0 || last === from) continue;
        const height = (i) => this.blocks[i].item.lineHeight * Math.max(...this.blocks[i].item.variants.map((v) => v.lines));
        const stack = (a) => {
          let h = height(a);
          for (let i = a + 1; i <= last; i++) h += this.blocks[i].item.before + height(i);
          return h;
        };
        const b = this.blocks[from], over = (b.item.sink ? b.item.before : b.item.head) + stack(from) - this.page.height + 0.5;
        const within = this.blocks.slice(from + 1, last + 1).reduce((h, x) => h + x.item.shrink, 0);
        if (over > 0 && !(b.item.sink && over <= b.margin + within)) {
          if (last > title && stack(title) <= this.page.height) throw new Unsupported("opening");
          continue;
        }
        if (over > 0) b.item.shrink = Math.max(b.item.shrink, Math.min(over, b.margin));
        for (let i = from; i <= last; i++) {
          const it = this.blocks[i].item;
          if (i > from && it.breakBefore === "auto") it.breakBefore = "avoid";
          it.least = Math.max(...it.variants.map((v) => v.lines));
        }
      }
    }
    /** The lines that read as a title of what follows them, though they are ordinary paragraphs: "NOTE 3", a line all in
     *  capitals or small capitals, a line centred on its own, one all in bold; and the one line a framed box opens with. A
     *  short paragraph all in bold over a table, a list, a picture or a centred formula is its heading and stays with it
     *  (the book marks the captions of tables and formulas itself, "keep-next"; this is for what bears no mark). Never speech, nor
     *  the name under a letter ("Your servant, / COMTE DE WARDES"), which belongs to what stands above it. */
    titles() {
      const centred = (b) => !!b && !!b.single && this.css(b.el).textAlign === "center";
      this.blocks.forEach((b, i) => {
        const next = this.blocks[i + 1], before = this.blocks[i - 1];
        if (!next || next.item.breakBefore !== "auto") return;
        const bold = b.el.tagName === "P" && Math.min(...b.item.variants.map((v) => v.lines)) <= 3 && this.allBold(b.el);
        if (bold && this.headed(b, next)) {
          next.item.breakBefore = "avoid";
          return;
        }
        if (!b.single && !bold) return;
        if (b.opens.some((e) => e !== b.el && e.contains(next.el) && num2(this.css(e).borderTopWidth) > 0)) {
          next.item.breakBefore = "avoid";
          return;
        }
        const text = b.el.textContent.replaceAll(SHY2, "").replace(/\s+/g, " ").trim(), align = this.css(b.el).textAlign;
        if (align === "right" || align === "end" || !/\p{L}{2}|\p{L}.*\d/u.test(text)) return;
        if (/["\u201c\u201d\u201e\u00ab\u00bb\u2039\u203a]|^['\u2018\u2010-\u2015-]|[,;!\u2026\u2010-\u2015-]$/.test(text)) return;
        if (before && /,\W*$/.test(before.el.textContent)) return;
        b.item.leads = /^\p{L}+\.? (?:\d+|[IVXLC]+)\.?$/u.test(text) || text === text.toUpperCase() && text !== text.toLowerCase() || bold || this.smallCaps(b.el) || centred(b) && !centred(before) && !centred(next);
      });
    }
    /** Whether the block after a bold paragraph is a thing with a heading, and not more text. */
    headed(b, next) {
      const box = [next.el, ...next.opens].find((e) => !e.contains(b.el) && (/^(?:TABLE|UL|OL|DL|FIGURE|IMG|SVG)$/i.test(e.tagName) || !!e.querySelector("table, img, svg")));
      return !!box || this.css(next.el).textAlign === "center" && this.css(b.el).textAlign !== "center";
    }
    allBold(el) {
      let any = false;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!/\p{L}/u.test(n.data)) continue;
        if (num2(this.css(n.parentElement).fontWeight) < 600) return false;
        any = true;
      }
      return any && num2(this.css(this.section).fontWeight) < 600;
    }
    smallCaps(el) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (/\p{L}/u.test(n.data) && !/small-caps|uppercase/.test(this.css(n.parentElement).fontVariantCaps + this.css(n.parentElement).textTransform)) return false;
      }
      return true;
    }
    top = 0;
    floats = [];
    /** How far down the last drop cap reaches, and the room it takes from the lines beside it. */
    capOf = null;
    cap = null;
    /** How far below its paragraph's top the box of a cap just read reaches. */
    capBox = 0;
    /** What stands between an element and its children: 'text' (a paragraph), 'blocks' or 'mixed'. */
    inside(el) {
      let text = false, blocks = false;
      for (const n of Array.from(el.childNodes)) {
        if (n.nodeType === 3) {
          if (/[^ \t\n\r\f]/.test(n.data)) text = true;
          continue;
        }
        if (n.nodeType !== 1) continue;
        const css = this.css(n);
        if (css.display === "none" || css.position === "absolute" || css.position === "fixed") continue;
        if (css.float !== "none") {
          if (css.display === "block" && !blocks && !text && n.tagName !== "SPAN") blocks = true;
          else if (n.tagName === "SPAN") text = true;
          continue;
        }
        if (css.display === "inline" || INLINE_BOX.has(css.display)) text = true;
        else blocks = true;
      }
      return text && blocks ? "mixed" : text ? "text" : blocks ? "blocks" : "nothing";
    }
    container(el, opens) {
      let first = true;
      for (const n of Array.from(el.children)) {
        if (n instanceof HTMLFormElement) throw new Unsupported("form");
        const css = this.css(n);
        if (css.display === "none" || css.position === "absolute" || css.position === "fixed") continue;
        if (css.float !== "none") {
          this.floats.push(n);
          continue;
        }
        this.node(n, css, first ? opens.concat([n]) : [n]);
        first = false;
      }
    }
    node(el, css, opens) {
      const before = this.blocks.length;
      const turned = css.transform !== "none" || css.rotate !== "none" || css.scale !== "none" || css.translate !== "none";
      const whole = AVOID.test(css.breakInside) && el.getBoundingClientRect().height <= this.page.height;
      if (AVOID.test(css.breakInside) && !whole && el.querySelector("h1, h2, h3, h4, h5, h6")) this.tallOpenings.push(el);
      if (AVOID.test(css.breakInside) && !whole) el.style.setProperty("break-inside", "auto", "important");
      if (css.display === "table" && !turned && css.writingMode === "horizontal-tb" && !whole && el.getBoundingClientRect().height > this.page.height * 0.3 && this.rows(el, opens)) {
        this.blocks[this.blocks.length - 1].closes.unshift(el);
        return;
      }
      const flow = (css.display === "block" || css.display === "list-item" || css.display === "flow-root") && !turned && css.columnCount === "auto" && css.columnWidth === "auto" && (css.overflow === "visible" || css.overflowY === "visible") && css.writingMode === "horizontal-tb" && !whole && !(el instanceof HTMLImageElement) && !(el instanceof SVGElement) && css.contain === "none";
      const inside = flow ? this.inside(el) : "nothing";
      if (turned) this.straighten(el);
      if (inside === "mixed") this.gather(el);
      if (inside === "blocks" || inside === "mixed") {
        this.container(el, opens);
      } else {
        const r = el.getBoundingClientRect();
        if (!r.height && inside === "nothing") {
          this.empty.push(el);
          return;
        }
        this.leaf(el, css, opens, inside === "text");
      }
      if (this.blocks.length > before) this.blocks[this.blocks.length - 1].closes.unshift(el);
    }
    /** A table long enough to be divided, row by row; its head rows are printed again on every page it goes on to. False
     *  when it is not one the engine can divide (it stays one block). */
    rows(table, opens) {
      let head = null;
      const rows = [], lead = [];
      for (const g of Array.from(table.children)) {
        const d = this.css(g).display;
        if (d === "none" || d === "table-column-group" || d === "table-column") continue;
        if (d === "table-caption" && this.css(g).captionSide === "top" && !rows.length) lead.push(g);
        else if (d === "table-header-group" && !head && !rows.length) {
          head = g;
          lead.push(g);
        } else if (d === "table-row-group") {
          for (const t of Array.from(g.children)) {
            if (this.css(t).display !== "table-row") return false;
            rows.push(t);
          }
        } else return false;
      }
      const tall = rows.some((t) => t.getBoundingClientRect().height > this.page.height * 0.45);
      const few = rows.length < 4 || tall;
      if (rows.length < 2 || few && table.getBoundingClientRect().height <= this.page.height * 0.45) return false;
      const high = head ? head.getBoundingClientRect().height : 0, again = high > this.page.height / 4 - 1 ? 0 : high;
      if (rows.some((t, k) => t.getBoundingClientRect().height + (k ? again : high) > this.page.height)) return false;
      if (head) head.style.setProperty("break-inside", "avoid", "important");
      let held = 0;
      rows.forEach((t, k) => {
        const first = t === t.parentElement.firstElementChild;
        this.leaf(t, this.css(t), k ? first ? [t.parentElement, t] : [t] : opens.concat(lead, first ? [t.parentElement, t] : [t]), false);
        const b = this.blocks[this.blocks.length - 1];
        b.closes.unshift(...t === t.parentElement.lastElementChild ? [t.parentElement, t] : [t]);
        b.joined = held > 0 || !few && (k === 1 || k === rows.length - 1);
        b.thead = k ? again : 0;
        held = Math.max(held - 1, ...Array.from(t.children).map((c) => (c.rowSpan || 1) - 1));
      });
      return true;
    }
    /** Loose text, line breaks or anchors between blocks: each stretch of them gets a box of its own, which is what CSS
     *  makes of it anyway. Without it one stray <br> between two paragraphs made a whole chapter one uncuttable block. */
    gather(el) {
      let run = [];
      const shut = () => {
        const seen = (n) => n.nodeType === 3 ? /[^ \t\n\r\f]/.test(n.data) : n.nodeType === 1;
        const nodes = run;
        run = [];
        if (!nodes.some(seen)) return;
        const box = document.createElement("bk-a");
        box.style.display = "block";
        nodes[0].before(box);
        box.append(...nodes);
      };
      for (const n of Array.from(el.childNodes)) {
        let block = false;
        if (n.nodeType === 1) {
          const c = this.css(n);
          block = c.display !== "none" && c.display !== "inline" && !INLINE_BOX.has(c.display) || c.float !== "none" || c.position === "absolute" || c.position === "fixed";
          if (c.display === "none") {
            if (run.length) run.push(n);
            continue;
          }
        }
        if (block) shut();
        else run.push(n);
      }
      shut();
    }
    /** A turned insert takes the room it has unturned, but is measured as it is drawn: it stands straight until its
     *  section has been set and checked. */
    straighten(el) {
      if (!el.style) return;
      const names = ["transform", "rotate", "scale", "translate"];
      const had = names.map((n) => [n, el.style.getPropertyValue(n), el.style.getPropertyPriority(n)]);
      for (const n of names) el.style.setProperty(n, "none", "important");
      this.undo.push(() => {
        for (const [n, v, p] of had) if (v) el.style.setProperty(n, v, p);
        else el.style.removeProperty(n);
        if (!el.getAttribute("style")) el.removeAttribute("style");
      });
    }
    undo = [];
    /** What holds nothing, since the last block. */
    empty = [];
    /** A picture that stands taller than the page, with its caption, would be cut in two: it is made smaller to fit. */
    fit(el) {
      const over = el.getBoundingClientRect().height - this.page.height;
      if (over <= 0.5) return;
      const pictures = el instanceof HTMLImageElement ? [el] : Array.from(el.querySelectorAll("img"));
      if (pictures.length !== 1) return;
      const img = pictures[0], high = img.getBoundingClientRect().height, to = high - over - 1;
      if (to < high * 0.4) return;
      for (const [k, v] of [["max-height", Math.floor(to) + "px"], ["width", "auto"], ["height", "auto"]]) img.style.setProperty(k, v, "important");
    }
    leaf(el, css, opens, text) {
      if (!text) this.fit(el);
      const r = el.getBoundingClientRect();
      const item = {
        before: 0,
        stretch: 0,
        shrink: 0,
        breakBefore: "auto",
        head: 0,
        foot: 0,
        splitHead: 0,
        splitFoot: 0,
        lineHeight: r.height,
        whole: true,
        orphans: 1,
        widows: 1,
        variants: [{ lines: 1, cost: 0 }]
      };
      const b = { kind: "box", el, item, opens, closes: [], lead: null, para: null, starts: [], margin: 0, met: opens, metAbove: [], empty: this.empty, under: 0, beside: false, joined: false, thead: 0, again: 0 };
      this.empty = [];
      if (this.floats.length) {
        b.lead = this.floats[0];
        const ends2 = this.floats.map((f) => f.getBoundingClientRect().bottom - r.top), room = this.page.height - (this.blocks.length ? 0 : r.top - this.top);
        const reach = Math.max(...ends2) <= room ? Math.max(...ends2) : ends2[0];
        if (reach <= room) item.beside = Math.max(0, reach);
        this.floats = [];
      }
      if (text) this.text(b, css, r);
      if (text && !b.para && this.capOf !== el) for (const f of all(el, "*")) {
        const c = this.css(f);
        if (c.float !== (css.direction === "rtl" ? "right" : "left")) continue;
        const q = f.getBoundingClientRect(), bottom = q.bottom + num2(c.marginBottom);
        this.capBox = Math.max(this.capBox, q.bottom - r.top);
        if (bottom > r.bottom + 0.01) {
          this.capOf = f;
          this.cap = { bottom, width: q.width + num2(c.marginLeft) + num2(c.marginRight) };
        }
        break;
      }
      if (this.capBox) {
        item.beside = Math.max(item.beside ?? 0, Math.min(this.capBox, this.page.height));
        this.capBox = 0;
      }
      if (item.whole) {
        item.lineHeight = r.height;
        if (this.refs.size) {
          const n = all(el, "[id]").filter((x) => this.refs.has(x.id)).length;
          if (n) item.variants[0].notes = [n];
        }
        if (r.height > this.page.height + 0.5) throw new Unsupported("tall");
        if (css.display === "table" && r.height > this.page.height * 0.45 && !AVOID.test(css.breakInside)) el.style.setProperty("break-inside", "avoid", "important");
        if (b.kind === "box" && r.height > this.page.height * 0.45 && css.display !== "table-row" && css.display !== "table" && !AVOID.test(css.breakInside) && !(css.overflow !== "visible" && css.overflow !== "clip") && css.display !== "block") throw new Unsupported(css.display);
        if (b.kind === "box" && css.columnCount !== "auto" && r.height > this.page.height * 0.45) throw new Unsupported("columns");
      }
      b.beside = !!this.cap && this.cap.bottom > r.top + 0.5 && !el.contains(this.capOf);
      this.blocks.push(b);
    }
    text(b, css, r) {
      const el = b.el, item = b.item;
      const padTop = num2(css.borderTopWidth) + num2(css.paddingTop), padBottom = num2(css.borderBottomWidth) + num2(css.paddingBottom);
      const height = r.height - padTop - padBottom;
      const lh = num2(css.lineHeight);
      if (!lh || height <= 0) return;
      const n = Math.round(height / lh);
      const even = n > 0 && (Math.abs(height - n * lh) < 0.6 || Math.abs(height / n - lh) <= 1 / 64 + 1e-3);
      const row = even ? height / n : lh;
      b.single = n === 1 && /^(?:P|DIV|BK-A)$/.test(el.tagName);
      const setKept = () => {
        if (n < 2) return;
        b.kind = "kept";
        b.starts = this.nativeLines(el);
        if (b.starts.length !== n && !even) {
          b.starts = [];
          return;
        }
        item.whole = false;
        item.lineHeight = height / b.starts.length;
        item.orphans = Math.max(2, num2(css.orphans));
        item.widows = Math.max(2, num2(css.widows));
        const v = { lines: b.starts.length, cost: 0 };
        if (b.starts.some((s) => !s)) {
          item.whole = true;
          b.kind = "box";
          return;
        }
        if (!keepsOrder(el, b.starts)) {
          item.whole = true;
          b.kind = "box";
          return;
        }
        if (this.refs.size) v.notes = this.notesByTop(el, r.top + padTop, item.lineHeight, v.lines);
        item.variants = [v];
      };
      if (!even || css.whiteSpace !== "normal") return setKept();
      const align = css.textAlign === (css.direction === "rtl" ? "right" : "left") ? "start" : css.textAlign;
      const justify = align === "justify";
      if (!justify && align !== "start") return setKept();
      if (n === 1 && !justify) {
        if (this.refs.size) {
          const k = all(el, "[id]").filter((x) => this.refs.has(x.id)).length;
          if (k) item.variants[0].notes = [k];
        }
        return;
      }
      const para = this.para(el, css, r, padTop, justify);
      if (!para) return setKept();
      b.para = para.para;
      b.kind = "para";
      item.whole = false;
      item.lineHeight = row;
      if (para.para.floatLines) item.least = para.para.floatLines + 1;
      item.orphans = Math.max(2, num2(css.orphans));
      item.widows = Math.max(2, num2(css.widows));
      item.variants = para.para.settings.map((s) => {
        const v = { lines: s.lines.length, cost: s.cost, hyphens: s.lines.map((l) => l.hyphen) };
        if (para.refs.length) {
          v.notes = s.lines.map(() => 0);
          let k = 0;
          for (const at of para.refs) {
            while (k < s.lines.length - 1 && para.at[s.lines[k].to] <= at) k += 1;
            v.notes[k] += 1;
          }
        }
        return v;
      });
    }
    /** The runs of a paragraph, or null when something stands in it the engine has no rule for. */
    para(el, css, r, padTop, justify) {
      const runs = [];
      const nodes = [];
      const refs = [];
      let total = 0;
      let float = null;
      const base = css.letterSpacing;
      let joined = false, isolated = !/^(?:normal|embed|isolate)$/.test(css.unicodeBidi);
      const out = /* @__PURE__ */ new WeakSet();
      const put = (run, node) => {
        runs.push(run);
        nodes.push(node);
        total += run.kind === "text" ? run.text.length : 1;
      };
      if (this.firsts && el.closest(this.firsts)) return null;
      const walk = (parent, pcss) => {
        if (!/^(?:none|uppercase|lowercase)$/.test(pcss.textTransform)) return false;
        const style2 = this.m.of(parent, pcss);
        const flexible2 = pcss.letterSpacing === base && (base === "normal" || base === "0px");
        const auto = pcss.getPropertyValue("hyphens") === "auto";
        for (const n of Array.from(parent.childNodes)) {
          if (n.nodeType === 3) {
            const text = n.data;
            if (!text) continue;
            if (foreignScript(text)) return false;
            if (joinedScript(text)) joined = true;
            put({ kind: "text", text, style: style2, flexible: flexible2, hyphenate: auto ? this.lang(parent) : null, hyphenChar: this.m.hyphenChar(style2) }, n);
            continue;
          }
          if (n.nodeType !== 1) continue;
          const e = n, c = this.css(e);
          if (e instanceof HTMLBRElement) {
            put({ kind: "break", text: "", style: style2, flexible: flexible2, hyphenate: null }, e);
            continue;
          }
          if (e.tagName === "WBR") {
            put({ kind: "chance", text: "", style: style2, flexible: flexible2, hyphenate: null }, e);
            continue;
          }
          if (c.display === "none" || c.position === "absolute" || c.position === "fixed") {
            out.add(e);
            continue;
          }
          if (c.float !== "none") {
            if (float || total > 3 || c.float !== (css.direction === "rtl" ? "right" : "left")) return false;
            float = { el: e, css: c };
            out.add(e);
            continue;
          }
          if (this.refs.has(e.id)) refs.push(total);
          if (c.display === "inline" && !(e instanceof HTMLImageElement) && !(e instanceof SVGElement)) {
            if (c.whiteSpace !== "normal" || c.direction !== css.direction) return false;
            if (c.unicodeBidi !== "normal") isolated = true;
            const edge = (w) => {
              if (Math.abs(w) > 0.01) put({ kind: "box", text: "", width: w, style: style2, flexible: false, hyphenate: null }, e);
            };
            const open = num2(c.marginLeft) + num2(c.borderLeftWidth) + num2(c.paddingLeft), shut = num2(c.marginRight) + num2(c.borderRightWidth) + num2(c.paddingRight);
            if (Math.abs(open) > 0.01 || Math.abs(shut) > 0.01) return false;
            edge(open);
            if (!walk(e, c)) return false;
            continue;
          }
          if (INLINE_BOX.has(c.display) || e instanceof HTMLImageElement || e instanceof SVGElement) {
            put({ kind: "box", text: "", width: e.getBoundingClientRect().width + num2(c.marginLeft) + num2(c.marginRight), style: style2, flexible: false, hyphenate: null }, e);
            continue;
          }
          return false;
        }
        return true;
      };
      if (!walk(el, css) || !runs.length) return null;
      if (joined) for (const r2 of runs) r2.flexible = false;
      let bidi = null;
      if (css.direction === "rtl" || runs.some((r2) => rightToLeft(r2.text))) {
        const text = runs.map((r2) => r2.kind === "text" ? r2.text.replace(/[\t\n\r\f]/g, " ") : r2.kind === "break" ? "\n" : r2.kind === "box" ? BOX : "​").join("");
        const base2 = css.direction === "rtl" ? 1 : 0, levels = levelsOf(text, base2);
        if (isolated || explicitMarks(text) || levels.some((v, k2) => v !== base2 && text[k2] === BOX)) return null;
        bidi = { base: base2, text, levels, at: [], boxes: new WeakSet(nodes.filter((_, k2) => runs[k2].kind !== "text")), out };
      }
      const flexible = !joined && (base === "normal" || base === "0px") && css.fontFeatureSettings === "normal" && css.fontVariantLigatures === "normal";
      const scalable = runs.every((r2) => r2.kind === "text" ? r2.flexible : (r2.width ?? 0) < num2(css.fontSize));
      const { breaks, at } = prepare(runs, this.o, this.m.measure);
      if (bidi) bidi.at = at;
      if (breaks.length < 2) return null;
      for (const k2 of breaks) {
        k2.hangEnd = Math.min(k2.hangEnd, BLEED - 0.1);
        k2.hangStart = Math.min(k2.hangStart, BLEED - 0.1);
      }
      const lh = num2(css.lineHeight);
      const width = r.width - num2(css.borderLeftWidth) - num2(css.borderRightWidth) - num2(css.paddingLeft) - num2(css.paddingRight);
      const indent = css.textIndent.endsWith("%") ? num2(css.textIndent) / 100 * width : num2(css.textIndent);
      let floatLines = 0, capWidth = 0;
      if (float) {
        const f = float.el.getBoundingClientRect(), fc = float.css;
        const low = f.bottom + num2(fc.marginBottom) - r.top - padTop;
        floatLines = Math.max(1, Math.ceil(low / lh - 0.01));
        capWidth = f.width + num2(fc.marginLeft) + num2(fc.marginRight);
        this.capOf = float.el;
        this.capBox = f.bottom - r.top - padTop;
        this.cap = { bottom: r.top + padTop + low, width: capWidth };
        if (r.height - padTop < low - 0.5) return null;
      } else {
        const low = this.cap ? this.cap.bottom - r.top - padTop : 0;
        if (low > 0.5) {
          floatLines = Math.max(1, Math.ceil(low / lh - 0.01));
          capWidth = this.cap.width;
          if (r.height - padTop < low - 0.5) return null;
        }
      }
      const widths = [];
      for (let k2 = 0; k2 < floatLines; k2++) widths.push(width - capWidth - (k2 ? 0 : indent));
      if (!floatLines) widths.push(width - indent);
      widths.push(width);
      const style = this.m.of(el, css);
      const done = composeSparing({ breaks, widths, space: this.m.measure(style, " "), em: num2(css.fontSize), justify, scalable: scalable && flexible && css.direction !== "rtl", minLines: floatLines || 1 }, this.o);
      const cap = done.settings.get(done.best).cost + WORST_SETTING;
      const settings = [...done.settings.entries()].filter(([k2, s]) => Math.abs(k2 - done.best) <= 2 && s.cost <= cap).sort((x, y) => x[0] - y[0]).map(([, s]) => s);
      if (settings.some((s) => s.lines.some((l) => l.over))) return null;
      const starts = [];
      let k = 0;
      for (const run of runs) {
        starts.push(k);
        k += run.kind === "text" ? run.text.length : 1;
      }
      const places = at.map((c) => {
        let lo = 0, hi = runs.length - 1;
        while (lo < hi) {
          const mid = lo + hi + 1 >> 1;
          if (starts[mid] <= c) lo = mid;
          else hi = mid - 1;
        }
        const run = runs[lo], node = nodes[lo];
        if (run.kind === "text") return { node, offset: Math.min(c - starts[lo], run.text.length) };
        const p = node.parentNode, i = Array.prototype.indexOf.call(p.childNodes, node);
        return { node: p, offset: c > starts[lo] ? i + 1 : i };
      });
      return { para: { breaks, places, settings, justify, flexible, letterBase: num2(base), wordBase: num2(css.wordSpacing), widths, indent, floatLines, capWidth, bidi }, at, refs };
    }
    notesByTop(el, top, lh, lines) {
      const out = new Array(lines).fill(0);
      for (const x of all(el, "[id]")) if (this.refs.has(x.id)) out[Math.max(0, Math.min(lines - 1, Math.floor((x.getBoundingClientRect().bottom - top - 1) / lh)))] += 1;
      return out;
    }
    /** Where each line the browser set starts. */
    nativeLines(el) {
      const out = [{ node: el, offset: 0 }];
      let low = -Infinity;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const re = /[^ \t\n\r\f]+/g;
        for (let w = re.exec(n.data); w; w = re.exec(n.data)) {
          range.setStart(n, w.index);
          range.setEnd(n, w.index + w[0].length);
          const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0);
          rects.forEach((q, k) => {
            const mid = (q.top + q.bottom) / 2;
            if (low === -Infinity) {
              low = q.bottom;
              return;
            }
            if (mid > low) {
              low = q.bottom;
              if (k === 0) {
                out.push({ node: n, offset: w.index });
                return;
              }
              let a = w.index, b = w.index + w[0].length;
              while (a < b) {
                const m = a + b >> 1;
                range.setStart(n, m);
                range.setEnd(n, m + 1);
                const c = range.getBoundingClientRect();
                if ((c.top + c.bottom) / 2 > q.top) b = m;
                else a = m + 1;
              }
              out.push({ node: n, offset: a });
            } else low = Math.max(low, Math.min(q.bottom, low + 1));
          });
        }
      }
      return out;
    }
    /** The spaces between the items, and what a page break between or inside them adds. */
    gaps() {
      const pitch = this.pitch();
      const clone = (el) => {
        let head = 0, foot = 0;
        for (let e = el; e && e !== this.section; e = e.parentElement) {
          const c = this.css(e);
          if (c.getPropertyValue("box-decoration-break") !== "clone" && c.getPropertyValue("-webkit-box-decoration-break") !== "clone") continue;
          head += num2(c.paddingTop) + num2(c.borderTopWidth);
          foot += num2(c.paddingBottom) + num2(c.borderBottomWidth);
        }
        return { head, foot };
      };
      const contentOf = (b) => {
        const r = b.el.getBoundingClientRect();
        if (b.item.whole) return { top: r.top, bottom: r.bottom };
        const c = this.css(b.el);
        return { top: r.top + num2(c.borderTopWidth) + num2(c.paddingTop), bottom: r.bottom - num2(c.borderBottomWidth) - num2(c.paddingBottom) };
      };
      let opening = false;
      let prev = null, prevBox = { top: 0, bottom: this.top };
      for (const b of this.blocks) {
        const box = contentOf(b), it = b.item, outer = b.opens[0].getBoundingClientRect().top;
        it.before = box.top - prevBox.bottom;
        it.head = box.top - outer;
        if (!it.whole) {
          const c = clone(b.el);
          it.splitHead = c.head;
          it.splitFoot = c.foot;
        }
        const parent = b.opens[0].parentElement, around = clone(parent);
        b.met = b.opens.slice(0, meeting(b.opens.map((e) => e.getBoundingClientRect().top)));
        if (prev) b.metAbove = prev.closes.slice(0, meeting(prev.closes.map((e) => e.getBoundingClientRect().bottom)));
        const closeBottom = prev ? prev.closes[0].getBoundingClientRect().bottom : this.top;
        it.head += around.head + b.thead;
        b.again = around.head + b.thead;
        b.under = around.foot;
        it.foot = prev ? closeBottom - prevBox.bottom + around.foot : 0;
        b.margin = outer - closeBottom;
        const before = b.opens.map((e) => this.css(e).breakBefore), after = prev ? prev.closes.map((e) => e.classList.contains("keep-next") ? "avoid" : this.css(e).breakAfter) : [];
        const marks = before.concat(after);
        it.breakBefore = prev && (marks.some((v) => FORCE.test(v)) || this.pageName(prev.el) !== this.pageName(b.el)) ? "page" : b.beside || b.joined || marks.some((v) => AVOID.test(v)) ? "avoid" : "auto";
        if (prev && it.breakBefore === "page") b.margin = this.ownMargin(b.met);
        if (!prev || it.breakBefore === "page") {
          opening = true;
          it.sink = true;
          it.before = b.margin + it.head;
          it.head = 0;
          b.again = 0;
        }
        if (!b.lead && b.margin > 0.12 * pitch) {
          it.stretch = Math.min(0.55 * b.margin, 0.95 * pitch);
          it.shrink = opening ? 0 : 0.25 * b.margin;
        }
        const over = it.sink && it.whole ? it.before + it.lineHeight - this.page.height + 0.5 : 0;
        if (over > 0 && over <= b.margin) it.shrink = Math.max(it.shrink, over);
        opening = !!it.sink && it.whole;
        prev = b;
        prevBox = box;
      }
      if (prev) this.tail = Math.max(0, prev.closes[0].getBoundingClientRect().bottom - prevBox.bottom);
    }
    /** What stands under the last block: the padding of the boxes that end with it. */
    tail = 0;
    /** The margin above an element that starts a page: its own and those of what opens with it, as they collapse. */
    ownMargin(opens) {
      let up = 0, down = 0;
      for (const e of opens) {
        const c = this.css(e), v = num2(c.marginTop);
        up = Math.max(up, v);
        down = Math.min(down, v);
      }
      return up + down;
    }
    /** The named page an element is on (`page: plateleaf`): a change of name is a page break, as if asked for. */
    pageName(el) {
      for (let e = el; e; e = e === this.section ? null : e.parentElement) {
        const v = this.css(e).getPropertyValue("page");
        if (v && v !== "auto") return v;
      }
      return "";
    }
    pitchMemo = 0;
    pitch() {
      if (!this.pitchMemo) this.pitchMemo = commonPitch([this.blocks]) || num2(this.css(this.section).lineHeight) || 16;
      return this.pitchMemo;
    }
  };
  function commonPitch(sections) {
    const n = /* @__PURE__ */ new Map();
    for (const s of sections) for (const b of s) if (b.kind === "para") n.set(b.item.lineHeight, (n.get(b.item.lineHeight) ?? 0) + b.item.variants[0].lines);
    let best = 0, most = 0;
    for (const [k, v] of n) if (v > most) {
      most = v;
      best = k;
    }
    return best;
  }
  function outward(p, within) {
    let { node, offset } = p;
    while (node !== within) {
      const parent = node.parentNode;
      const len = node.nodeType === 3 ? node.length : node.childNodes.length;
      const i = Array.prototype.indexOf.call(parent.childNodes, node);
      if (offset === 0) {
        offset = i;
        node = parent;
      } else if (offset === len) {
        offset = i + 1;
        node = parent;
      } else break;
    }
    return { node, offset };
  }
  var BOX = "￼";
  function levelsOf(text, base) {
    const out = new Uint8Array(text.length).fill(base);
    let from = 0;
    for (const part2 of text.split("\n")) {
      out.set(bidiLevels(part2, base), from);
      from += part2.length + 1;
    }
    return out;
  }
  function setOrder(line, q, from, to, mark) {
    const text = q.text.slice(from, to);
    const list = text.endsWith("\n") ? turns(text.slice(0, -1), lineLevels(q.text, q.levels, from, to - 1, q.base), mark, q.base) : turns(text, lineLevels(q.text, q.levels, from, to, q.base), mark, q.base);
    for (const t of list) {
      const nodes = [];
      let n = 0;
      const walk = (e) => {
        for (let c = e.firstChild; c; c = c.nextSibling) {
          if (q.out.has(c)) continue;
          if (q.boxes.has(c)) n += 1;
          else if (c.nodeType === 3) {
            nodes.push([c, n]);
            n += c.length;
          } else if (c.nodeType === 1) walk(c);
        }
      };
      walk(line);
      if (n !== to - from) throw new Error(`order: ${n} characters for ${to - from}`);
      const place = (at, end) => {
        const [node, k] = nodes.find(([x, k2]) => end ? at > k2 && at <= k2 + x.length : at >= k2 && at < k2 + x.length);
        return outward({ node, offset: at - k }, line);
      };
      const a = place(t.from, false), z = place(t.to, true), range = tailRange;
      range.setStart(a.node, a.offset);
      range.setEnd(z.node, z.offset);
      const top = range.commonAncestorContainer, whole = top.nodeType === 3 ? top.parentNode : top;
      const headCut = a.node !== top && a.node !== whole, tail = [];
      for (let e = z.node; e && e !== whole; e = e.parentNode) if (e.nodeType === 1) tail.push(e);
      const s = document.createElement("span");
      s.className = "bk-d";
      s.style.cssText = `direction:${t.rtl ? "rtl" : "ltr"};unicode-bidi:isolate-override`;
      s.append(range.extractContents());
      if (headCut) for (let e = s.firstChild; e && e.nodeType === 1 && e.className !== "bk-d"; e = e.firstChild) e.removeAttribute("id");
      for (const e of tail) e.removeAttribute("id");
      range.insertNode(s);
    }
  }
  function keepsOrder(el, cuts) {
    const css = getComputedStyle(el), all2 = el.textContent;
    if (css.direction !== "rtl" && !rightToLeft(all2)) return true;
    if (explicitMarks(all2) || !/^(?:normal|embed|isolate)$/.test(css.unicodeBidi)) return false;
    let text = "";
    const at = [];
    const walk = (e) => {
      let i = 0;
      for (let c = e.firstChild; ; c = c.nextSibling, i++) {
        for (const p of cuts) if (p.node === e && p.offset === i) at.push(text.length);
        if (!c) return true;
        if (c.nodeType === 3) {
          for (const p of cuts) if (p.node === c) at.push(text.length + p.offset);
          text += c.data.replace(/[\t\r\f]/g, " ").replace(/\n/g, getComputedStyle(e).whiteSpace.startsWith("pre") ? "\n" : " ");
        } else if (c instanceof HTMLBRElement) text += "\n";
        else if (c.nodeType === 1) {
          const q = getComputedStyle(c);
          if (q.display === "none" || q.position === "absolute" || q.position === "fixed" || q.float !== "none") continue;
          if (q.display !== "inline" || c instanceof HTMLImageElement || c instanceof SVGElement) text += BOX;
          else if (q.unicodeBidi !== "normal" || q.direction !== css.direction || !walk(c)) return false;
        }
      }
    };
    if (!walk(el) || at.length < cuts.length) return false;
    const base = css.direction === "rtl" ? 1 : 0, whole = levelsOf(text, base);
    const same = (from, to) => {
      const want = lineLevels(text, whole, from, to, base), got = lineLevels(text.slice(from, to), levelsOf(text.slice(from, to), base), 0, to - from, base);
      return want.every((v, k) => v === got[k]);
    };
    return at.every((c) => same(0, c) && same(c, text.length));
  }
  var tailRange;
  function takeTail(el, from) {
    const at = outward(from, el);
    if (at.node.nodeType === 3 && at.node.parentNode === el) {
      const f = document.createDocumentFragment();
      f.append(at.node.splitText(at.offset));
      for (let n = at.node.nextSibling; n; n = at.node.nextSibling) f.append(n);
      return f;
    }
    const range = tailRange;
    range.setStart(at.node, at.offset);
    range.setEnd(el, el.childNodes.length);
    const cut = at.node !== el;
    const frag = range.extractContents();
    if (cut) for (let n = frag.firstChild; n && n.nodeType === 1; n = n.firstChild) {
      n.removeAttribute("id");
      if (n === at.node) break;
    }
    return frag;
  }
  var px = (v) => String(Math.round(v * 1e6) / 1e6) + "px";
  function tagged(el) {
    if (el.tagName === "P" && !el.hasAttribute("role")) el.setAttribute("role", "paragraph");
  }
  function writePara(b, setting, breaksAt, hang, stats, scaled) {
    const p = b.para, el = b.el;
    const lines = setting.lines;
    const spans = new Array(lines.length);
    const hold = document.createElement("div");
    hold.append(...Array.from(el.childNodes));
    for (let k = lines.length - 1; k >= 0; k--) {
      const l = lines[k];
      const s = document.createElement("span");
      s.className = "bk-l";
      const at = p.places[l.from];
      if (k) s.append(takeTail(hold, at.node === el ? { node: hold, offset: at.offset } : at));
      else s.append(...Array.from(hold.childNodes));
      spans[k] = s;
      const last = k === lines.length - 1 || p.breaks[l.to].forced;
      if (p.bidi) setOrder(s, p.bidi, k ? p.bidi.at[l.from] : 0, k === lines.length - 1 ? p.bidi.text.length : p.bidi.at[l.to], l.hyphen ? p.breaks[l.to].mark === "-" ? "-" : "‐" : "");
      if (l.hyphen) {
        let t = s;
        for (; ; ) {
          let c = t.lastChild;
          while (c && c.nodeType === 3 && !c.data) c = c.previousSibling;
          if (c && c.nodeType === 1) t = c;
          else break;
        }
        t.classList.add(p.breaks[l.to].mark === "-" ? "bk-m" : "bk-h");
      }
      let css = "";
      const indent = (k ? 0 : p.indent) - (hang && k && p.justify ? p.breaks[l.from].hangStart : 0);
      if (Math.abs(indent) > 5e-3) css += "text-indent:" + px(indent) + ";";
      const natural = last && !l.space && !l.letter;
      if (natural) s.className += " bk-e";
      else if (p.justify) {
        if (hang && p.breaks[l.to].hangEnd > 0.01) css += "margin-inline-end:" + px(-p.breaks[l.to].hangEnd) + ";";
        css += "word-spacing:" + px(p.wordBase + l.space - (l.space < 0 ? 0.02 : 0.05)) + ";";
        const a = p.breaks[l.from], z = p.breaks[l.to], full = p.widths[Math.min(k, p.widths.length - 1)] + (hang ? z.hangEnd + (k ? a.hangStart : 0) : 0);
        const stand = Math.abs(l.scale - 1) > 2e-4 ? full * (1 - 1 / l.scale) / (z.lettersEnd - a.lettersNext) : 0;
        if (stand) scaled.push({ span: s, x: k < p.floatLines ? p.capWidth + indent : indent, room: full, by: stand });
        if (p.flexible && Math.abs(l.letter + stand) > 1e-4) {
          css += "letter-spacing:" + px(l.letter + stand) + ";";
          s.className += " bk-f";
        }
        stats.justified += 1;
        if (l.ratio > 1.5) stats.over15 += 1;
        if (l.ratio > 2) stats.over2 += 1;
      }
      if (l.hyphen) stats.hyphens += 1;
      if (breaksAt.has(k)) s.className += " bk-p";
      if (css) s.style.cssText = css;
      stats.lines += 1;
    }
    if (!p.justify) el.classList.add("bk-r");
    tagged(el);
    el.append(...spans);
  }
  function writeKept(b, breaksAt) {
    const el = b.el, css = getComputedStyle(el);
    const justify = css.textAlign === "justify";
    const parts = [];
    for (const k of breaksAt.slice().sort((x, y) => y - x)) {
      const frag = takeTail(el, b.starts[k]);
      const s = document.createElement("span");
      s.style.cssText = "display:block;text-indent:0";
      s.className = "bk-p";
      s.append(frag);
      parts.unshift(s);
    }
    const head = document.createElement("span");
    head.style.cssText = "display:block";
    while (el.firstChild) head.append(el.firstChild);
    parts.unshift(head);
    tagged(el);
    if (justify) for (const s of parts.slice(0, -1)) s.classList.add("bk-j");
    el.append(...parts);
  }
  function meeting(at) {
    let n = 1;
    while (n < at.length && Math.abs(at[n] - at[0]) < 0.01) n += 1;
    return n;
  }
  function setSpace(b, value) {
    for (const e of b.metAbove) e.style.marginBottom = "0px";
    for (const e of b.empty) {
      e.style.marginTop = "0px";
      e.style.marginBottom = "0px";
    }
    for (const e of b.met) e.style.marginTop = "0px";
    b.opens[0].style.marginTop = px(value);
  }
  function firstsOf() {
    const out = [];
    const walk = (rules) => {
      for (const q of Array.from(rules)) {
        if (q instanceof CSSStyleRule) {
          for (const x of q.selectorText.split(",")) if (/::?first-l(?:ine|etter)/i.test(x)) out.push(x.replace(/::?first-l(?:ine|etter)/gi, "").trim() || "*");
        } else if ("cssRules" in q) walk(q.cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
    const all2 = out.join(",");
    try {
      document.querySelector(all2 || "*");
      return all2;
    } catch {
      return "*";
    }
  }
  function textOutside(el, width, by) {
    const box = el.getBoundingClientRect(), rtl = getComputedStyle(el).direction === "rtl";
    const low = (rtl ? box.right - width : box.left) - by, high = (rtl ? box.right : box.left + width) + by;
    const out = [], range = document.createRange();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!/\S/.test(n.data)) continue;
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width && (r.right > high || r.left < low)) out.push(n);
    }
    return out;
  }
  function holdLongWords(el, g, o, langOf) {
    const size = num2(getComputedStyle(document.body).fontSize), divided = /* @__PURE__ */ new Set();
    if (el.scrollWidth <= g.width + 0.5) return [];
    const across = el.getBoundingClientRect().width;
    for (const x of all(el, "img, svg")) {
      const css = getComputedStyle(x), r = x.getBoundingClientRect();
      if (r.width <= across * 0.5 || css.position === "absolute" || css.position === "fixed" || x.parentElement.closest("svg")) continue;
      let e = x.parentElement;
      while (e !== el && getComputedStyle(e).display === "inline") e = e.parentElement;
      const box = getComputedStyle(e), first = r.left - e.getBoundingClientRect().left - num2(box.paddingLeft) - num2(css.marginLeft);
      const room = e.clientWidth - num2(box.paddingLeft) - num2(box.paddingRight) - num2(css.marginLeft) - num2(css.marginRight) - (first > 0 && first < 100 ? first : 0);
      if (r.width <= room + 0.5 || room < 20) continue;
      x.style.boxSizing = "border-box";
      x.style.maxWidth = "none";
      x.style.width = px(Math.floor(room));
      x.style.height = px(r.height * Math.floor(room) / r.width);
    }
    for (let pass = 0; pass < 3 && el.scrollWidth > g.width + 0.5; pass++) {
      const blocks = /* @__PURE__ */ new Map();
      for (const t of textOutside(el, g.width, 0.5)) {
        let e = t.parentElement;
        while (e !== el && getComputedStyle(e).display.startsWith("inline")) e = e.parentElement;
        if (e !== el && e instanceof HTMLElement) blocks.set(e, [...blocks.get(e) ?? [], t]);
      }
      for (const [e, texts] of blocks) {
        const css = getComputedStyle(e), room = e.clientWidth - num2(css.paddingLeft) - num2(css.paddingRight), type = num2(css.fontSize);
        const r = document.createRange();
        r.selectNodeContents(e);
        const fits = room / r.getBoundingClientRect().width;
        if (pass === 0) {
          if (type > size * 1.15 && fits > 0.5 && type * fits >= size) e.style.fontSize = px(Math.floor(type * fits * 0.99 * 100) / 100);
          continue;
        }
        if (!/^(?:normal|pre-wrap|pre-line)$/.test(css.whiteSpace)) continue;
        if (pass === 2) {
          e.style.overflowWrap = "anywhere";
          continue;
        }
        if (!(e.textContent ?? "").includes(SHY2)) divided.add(e);
        for (const t of texts) divideLong(t, room - 0.4 * type, o, langOf(t.parentElement));
        if (css.getPropertyValue("hyphens") === "none") e.style.setProperty("hyphens", "manual");
      }
    }
    return [...divided];
  }
  function sweepHyphens(blocks) {
    const r = document.createRange();
    const below = (a, b) => b.bottom > a.bottom + a.height / 4;
    for (const e of blocks) {
      const texts = [], walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);
      const at = (t, i) => {
        r.setStart(t, i);
        r.setEnd(t, i + 1);
        return r.getBoundingClientRect();
      };
      const idle = [];
      for (const t of texts) {
        const set = t.parentElement.closest(".bk-l");
        for (let i = t.data.indexOf(SHY2); i >= 0; i = t.data.indexOf(SHY2, i + 1)) {
          if (set || !i || i + 1 >= t.data.length || !below(at(t, i - 1), at(t, i + 1))) idle.push([t, i]);
        }
      }
      for (const [t, i] of idle.reverse()) t.deleteData(i, 1);
    }
  }
  var SHY2 = "­";
  function divideLong(t, room, o, h) {
    const r = document.createRange();
    const wide = (a, b) => {
      r.setStart(t, a);
      r.setEnd(t, b);
      return Array.from(r.getClientRects()).some((q) => q.width > room);
    };
    const cuts = [];
    for (const m of t.data.matchAll(/[^ \t\n\r\f]+/g)) {
      if (m[0].includes(SHY2) || !wide(m.index, m.index + m[0].length)) continue;
      for (const [q, hyphen] of longWordBreaks(m[0], h, o, (a, b) => wide(m.index + a, m.index + b))) cuts.push([m.index + q, hyphen]);
    }
    for (const [q, hyphen] of cuts.reverse()) {
      if (hyphen) t.insertData(q, SHY2);
      else t.splitText(q).before(document.createElement("wbr"));
    }
  }
  function tooWide(el, g, rtl) {
    const most = Math.ceil(g.width) + BLEED;
    if (el.scrollWidth <= most) return null;
    const box = el.getBoundingClientRect(), out = BLEED + 0.5;
    const over = all(el, "*").filter((x) => {
      const r = x.getBoundingClientRect();
      return rtl ? r.left < box.right - g.width - out : r.right > box.left + g.width + out;
    });
    const bare = over.filter((x) => getComputedStyle(x).position === "absolute" && !(x.textContent ?? "").trim() && !(x instanceof HTMLImageElement) && !x.firstElementChild);
    const was = bare.map((x) => x.getAttribute("style"));
    for (const x of bare) x.style.display = "none";
    const width = el.scrollWidth;
    const clear = bare.length > 0 && bare.length === over.length && width <= most && !textOutside(el, g.width, out).length;
    bare.forEach((x, k) => {
      if (was[k] === null) x.removeAttribute("style");
      else x.setAttribute("style", was[k]);
    });
    return clear ? "backdrop" : width;
  }
  function typeset(req) {
    const t0 = performance.now();
    const o = typesetOptions(req.options);
    const report = { off: null, css: "", sections: [], left: [], blanks: [], starts: {}, stats: { lines: 0, justified: 0, over15: 0, over2: 0, hyphens: 0, paragraphs: 0, kept: 0, reset: 0, uneven: 0, short: 0 } };
    const off = (why) => {
      report.off = why;
      return report;
    };
    const root = rootOf();
    const body = Array.from(root.children).find((e) => e instanceof HTMLBodyElement);
    if (!body) return off("no-body");
    const g = pageGeometry();
    tailRange = document.createRange();
    if (typeof g === "string") return off(g);
    if (!g.hang) o.hang = 0;
    const bodyCss = getComputedStyle(body);
    if (bodyCss.writingMode !== "horizontal-tb") return off("writing-mode:" + bodyCss.writingMode);
    const lang = root.lang || "";
    const foreign = bookScript(body);
    if (foreign) return off("script:" + foreign);
    const words = new Hyphenators(req.patterns ?? {});
    const sheet = document.createElement("style");
    sheet.textContent = typesetCss({ ...g, hang: false }) + `
html { width: ${g.width}px !important; } body { width: ${g.width}px !important; margin: 0 !important; padding: 0 !important; }
body { display: grid !important; grid-template-columns: ${g.width}px !important; align-items: start !important; }
body > section { display: flow-root; grid-area: 1 / 1; min-width: 0; }`;
    root.append(sheet);
    const native = new NativeHyphens(body);
    const firsts = firstsOf();
    const longOf = (el) => {
      const tag = el.closest("[lang]")?.lang || lang;
      return words.for(tag) ?? (tag ? native.for(tag) : null);
    };
    const langOf = (el) => o.hyphens.on ? longOf(el) : null;
    if (o.hyphens.on) learnWords(body, new Set(req.sections.filter((s) => !s.skip).map((s) => s.id)), (tag) => !words.for(tag), lang, native, o.hyphens.minWord);
    const m = new Measurer(body);
    const secs = /* @__PURE__ */ new Map();
    for (const e of Array.from(body.children)) if (e.tagName === "SECTION") secs.set(e.id, e);
    const read = /* @__PURE__ */ new Map();
    const tails = /* @__PURE__ */ new Map();
    const undo = /* @__PURE__ */ new Map();
    const tall = /* @__PURE__ */ new Map();
    const given = /* @__PURE__ */ new Map();
    const divided = /* @__PURE__ */ new Map();
    const rtl = bodyCss.direction === "rtl";
    for (const s of req.sections) {
      const el = secs.get(s.id);
      if (!el) continue;
      tall.set(s.id, el.getBoundingClientRect().height);
      const w = tooWide(el, g, rtl);
      if (w) given.set(s.id, w);
    }
    for (const s of req.sections) {
      const el = secs.get(s.id);
      if (s.skip || !el) {
        report.left.push({ id: s.id, reason: s.skip || "missing" });
        continue;
      }
      try {
        if (!FORCE.test(getComputedStyle(el).breakBefore) && el !== body.querySelector("section")) throw new Unsupported("runs-on");
        if (g.odd.length && [el, ...all(el, "*")].some((x) => g.odd.includes(getComputedStyle(x).getPropertyValue("page")))) throw new Unsupported("page-size");
        if (s.notes) {
          if (s.notes.heights.some((h) => h == null)) throw new Unsupported("note");
          for (const x of atFoot(el, s.notes.notes)) x.style.display = "none";
        }
        for (const x of all(el, "h1, h2, h3, h4, h5, h6, .chapter-subtitle")) if (getComputedStyle(x).getPropertyValue("hyphens") === "auto") x.style.setProperty("hyphens", "manual");
        divided.set(s.id, holdLongWords(el, g, o, longOf));
        if (typeof tooWide(el, g, rtl) === "number") throw new Unsupported("wide");
        const reader = new Reader(el, g, o, m, langOf, new Set(s.notes ? s.notes.refs : []), firsts);
        read.set(s.id, reader.read());
        tails.set(s.id, reader.tail);
        undo.set(s.id, reader.undo);
      } catch (e) {
        if (!(e instanceof Unsupported)) console.error("typeset: " + s.id, e);
        report.left.push(e instanceof Unsupported ? { id: s.id, reason: e.message } : { id: s.id, reason: "error", detail: String(e?.stack ?? e).slice(0, 300) });
      }
    }
    m.done();
    native.done();
    if (bodyCss.getPropertyValue("hyphens") === "auto" && o.hyphens.on && !words.for(lang) && !native.divided.has(lang)) report.undivided = lang.replace(/[^\w-]/g, "").slice(0, 12) || "none";
    const t1 = performance.now();
    const pitch = commonPitch([...read.values()]) || num2(bodyCss.lineHeight);
    let next = req.side === "verso" ? 1 : 0;
    for (const s of req.sections) {
      if (!secs.has(s.id)) continue;
      let start = next;
      if (s.start === "recto" && start % 2 === 1 || s.start === "verso" && start % 2 === 0) {
        start += 1;
        report.blanks.push(s.id);
      }
      report.starts[s.id] = start;
      const blocks = read.get(s.id);
      if (!blocks) {
        next = start + (s.pages ?? Math.max(1, Math.ceil((tall.get(s.id) - 1) / g.height)));
        continue;
      }
      const el = secs.get(s.id);
      const items = blocks.map((b) => b.item);
      const room = s.notes ? { heights: s.notes.heights, line: s.notes.line, sep: s.notes.sep, cap: s.notes.cap } : void 0;
      const held = divided.get(s.id), text = held.length ? el.textContent.replaceAll(SHY2, "") : el.textContent;
      const scaled = [];
      let paged = null, bad = null;
      try {
        paged = o.pages.on ? paginate(items, { height: g.height, pitch, verso: start % 2 === 1, tail: tails.get(s.id), notes: room }, o) : null;
        if (paged) {
          write(blocks, paged, g, o, report.stats, scaled);
          sweepHyphens(held);
          bad = check(el, blocks, paged, g, text) ?? (typeof tooWide(el, g, rtl) === "number" ? { reason: "wide", detail: "" } : null);
        }
      } catch (e) {
        bad = { reason: "error", detail: String(e?.stack ?? e).slice(0, 300) };
      }
      if (!paged && !bad) {
        report.left.push({ id: s.id, reason: "pages" });
        next = start + (s.pages ?? 1);
        continue;
      }
      if (!paged || bad || paged.pages[paged.pages.length - 1].notes?.carry.length) {
        report.left.push({ id: s.id, reason: bad?.reason ?? "long-note", detail: bad?.detail });
        next = start + (s.pages ?? paged?.pages.length ?? 1);
        continue;
      }
      for (const f of undo.get(s.id)) f();
      if (s.notes) for (const x of atFoot(el, s.notes.notes)) {
        x.style.removeProperty("display");
        if (!x.getAttribute("style")) x.removeAttribute("style");
      }
      paged.pages.forEach((p, k) => {
        if (p.short && !p.open) report.stats.short += 1;
        const right = paged.pages[k + 1];
        if ((start + k) % 2 === 1 && right && !right.open && !p.open && !(p.notes && p.notes.area) && !(right.notes && right.notes.area) && Math.abs(right.short - p.short) > 0.05) report.stats.uneven += 1;
      });
      const refPages = [];
      if (s.notes) paged.pages.forEach((p, k) => {
        const to = paged.pages[k + 1], a = countRefs(items, paged, p.item, p.line), b = to ? countRefs(items, paged, to.item, to.line) : s.notes.refs.length;
        for (let r = a; r < b; r++) refPages[r] = k;
      });
      report.sections.push({ id: s.id, ...pack(el.outerHTML), pages: paged.pages.length, start, refPages, scaled: placed(scaled, blocks, paged, el), notes: paged.pages.map((p) => p.notes) });
      next = start + paged.pages.length;
    }
    const set = new Set(report.sections.map((s) => s.id));
    const wide = [], small = [];
    for (const [id, el] of secs) {
      const w = set.has(id) ? tooWide(el, g, rtl) : given.get(id);
      if (w === "backdrop") wide.push(id);
      else if (w && !set.has(id)) small.push(`body > section#${CSS.escape(id)} { zoom: ${(Math.floor(g.width / w * 1e4) / 1e4).toFixed(4)}; }`);
    }
    sheet.remove();
    report.css = typesetCss({ ...g, hang: o.hang > 0 });
    if (wide.length) report.css += "\n" + wide.map((id) => "body > section#" + CSS.escape(id)).join(",") + ` { overflow-x: clip; margin-inline: -${BLEED}px; padding-inline: ${BLEED}px; }`;
    if (small.length) report.css += "\n" + small.join("\n");
    report.margins = [g.left.start, g.right.start, g.top];
    report.stats.readMs = Math.round(t1 - t0);
    report.stats.setMs = Math.round(performance.now() - t1);
    return report;
  }
  var LONG_DATA = /data:[^"'()\s<>]{2000,}/g;
  function pack(html) {
    let packed = 0;
    return { html: html.replace(LONG_DATA, () => "" + packed++ + ""), packed };
  }
  function atFoot(el, ids) {
    return all(el, ".endnotes.fn-page").flatMap((x) => {
      const own = all(x, ".endnote"), go = own.filter((n) => ids.includes(n.id));
      return go.length === own.length ? [x] : go;
    });
  }
  function countRefs(items, paged, item, line) {
    let n = 0;
    for (let i = 0; i < item; i++) n += (items[i].variants[0].notes ?? []).reduce((a, b) => a + b, 0);
    if (line) n += (items[item].variants[paged.chosen[item]].notes ?? []).slice(0, line).reduce((a, b) => a + b, 0);
    return n;
  }
  function write(blocks, paged, g, o, stats, scaled) {
    const inside = /* @__PURE__ */ new Map();
    for (const p of paged.pages) if (p.line) inside.set(p.item, (inside.get(p.item) ?? []).concat([p.line]));
    const give = /* @__PURE__ */ new Map();
    for (const p of paged.pages) {
      let lost = 0;
      for (const x of p.give) {
        const want = blocks[x.item].margin + x.by + lost, got = Math.floor(want * 64 + 1e-6) / 64;
        lost = want - got;
        give.set(x.item, got);
      }
    }
    for (const [i, to] of give) setSpace(blocks[i], to);
    paged.pages.forEach((p, k) => {
      if (!k || p.line || blocks[p.item].item.breakBefore === "page") return;
      const b = blocks[p.item];
      if (b.lead) {
        const d = document.createElement("div");
        d.className = "bk-b bk-p";
        d.setAttribute("aria-hidden", "true");
        b.lead.before(d);
      } else b.opens[0].classList.add("bk-p");
      setSpace(b, 0);
    });
    blocks.forEach((b, i) => {
      const cuts = inside.get(i) ?? [];
      if (b.kind === "para") {
        const s = b.para.settings[paged.chosen[i]];
        let best = b.para.settings[0];
        for (const x of b.para.settings) if (x.cost < best.cost) best = x;
        stats.paragraphs += 1;
        if (s !== best) stats.reset += 1;
        writePara(b, s, new Set(cuts), o.hang > 0, stats, scaled);
      } else if (b.kind === "kept") {
        stats.kept += 1;
        if (cuts.length) writeKept(b, cuts);
      }
    });
  }
  function check(el, blocks, paged, g, text) {
    if (el.textContent !== text && el.textContent.replaceAll(SHY2, "") !== text) return { reason: "text", detail: "" };
    const lineOf = (b, line, end) => {
      if (!line && !end) return b.opens[0].getBoundingClientRect();
      const kids = b.el.children;
      if (b.kind === "para") return kids[end ? line - 1 : line].getBoundingClientRect();
      return b.el.getBoundingClientRect();
    };
    const name = (b) => `${b.kind} ${b.el.tagName.toLowerCase()}.${(b.el.getAttribute("class") ?? "").split(/\s+/)[0]}`;
    for (const b of blocks) {
      if (b.kind !== "para") continue;
      for (const s of Array.from(b.el.children)) if (s.scrollWidth > s.clientWidth + BLEED) return { reason: "width", detail: `${name(b)}: ${s.scrollWidth} in ${s.clientWidth}: ${(s.textContent ?? "").slice(0, 60)}` };
    }
    const moved = order(el, blocks);
    if (moved) return { reason: "order", detail: moved };
    for (let k = 0; k < paged.pages.length; k++) {
      const p = paged.pages[k], to = paged.pages[k + 1];
      const b = blocks[p.item];
      if (p.line && b.kind !== "para") continue;
      const sink = !p.line && b.item.sink ? b.margin + (p.give.find((x) => x.item === p.item)?.by ?? 0) : 0;
      const top = lineOf(b, p.line, false).top - sink - (p.line || b.item.sink ? 0 : b.thead);
      const last = to ? blocks[to.line ? to.item : to.item - 1] : blocks[blocks.length - 1];
      if (to && to.line && last.kind !== "para") continue;
      const bottom = to && to.line ? lineOf(last, to.line, true).bottom : last.closes[0].getBoundingClientRect().bottom;
      const worn = (p.line ? b.item.splitHead : b.item.sink ? 0 : b.again - b.thead) + (to ? to.line ? last.item.splitFoot : blocks[to.item].under : 0);
      const deep = bottom - top + worn, room = g.height - (p.notes ? p.notes.area : 0);
      const said = () => `page ${k + 1} of ${paged.pages.length}: ${deep.toFixed(1)} in ${room.toFixed(1)}, planned ${p.depth.toFixed(1)}; from ${name(b)} to ${name(last)}`;
      if (deep > room + 0.5) return { reason: "overflow", detail: said() };
      if (to && Math.abs(deep - p.depth) > 1.5) return { reason: "depth", detail: said() };
    }
    return null;
  }
  var RUNS = /(?:(?=[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}])\p{L}[\p{M}\u200c\u200d]*[ \t\n]*)+|(?:(?![\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff\u{10800}-\u{10fff}\u{1e800}-\u{1efff}])\p{L}[\p{M}\u200c\u200d]*[ \t\n]*)+|(?:\p{Nd}\p{M}*)+|[^\s\u00ad\u200b-\u200f]\p{M}*/gu;
  function order(el, blocks) {
    const asked = /* @__PURE__ */ new Set();
    const paras = blocks.filter((b) => {
      if (!b.para?.bidi) return false;
      let any = false;
      for (const l of Array.from(b.el.children)) if (!oneWay(l.textContent, b.para.bidi.base) || l.querySelector(".bk-d")) {
        asked.add(l);
        any = true;
      }
      return any;
    });
    if (!paras.length) return null;
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;contain:strict;visibility:hidden";
    const aside = /* @__PURE__ */ new WeakSet();
    const whole = paras.map((b) => {
      const c = b.el.cloneNode(true), own = all(b.el, "*");
      all(c, "*").forEach((e, k) => {
        if (b.para.bidi.out.has(own[k])) aside.add(e).add(own[k]);
      });
      c.style.cssText += `;display:block;position:static;width:0;margin:0;padding:0;text-indent:0;text-align:start;direction:${b.para.bidi.base ? "rtl" : "ltr"}`;
      for (const s of all(c, ".bk-d")) s.replaceWith(...Array.from(s.childNodes));
      for (const s of all(c, ".bk-h, .bk-m")) s.classList.remove("bk-h", "bk-m");
      for (const s of Array.from(c.children)) {
        s.className = "";
        s.style.cssText = "display:inline;white-space:nowrap";
        if (s.nextSibling) s.after(document.createElement("wbr"));
      }
      host.append(c);
      return c;
    });
    el.append(host);
    const range = document.createRange();
    const places = (line) => {
      const out = [], w = document.createTreeWalker(line, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (n) => n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : aside.has(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
      const at = (n, x, y) => {
        range.setStart(n, x);
        range.setEnd(n, y);
        const r = range.getBoundingClientRect();
        out.push(r.width ? r.left + r.width / 2 : NaN);
      };
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        for (const m of n.data.matchAll(RUNS)) {
          const run = m[0].trimEnd(), [first] = /^.\p{M}*/su.exec(run);
          at(n, m.index, m.index + first.length);
          if (first.length < run.length) at(n, m.index + /\P{M}\p{M}*$/su.exec(run).index, m.index + run.length);
        }
      }
      return out;
    };
    try {
      for (let i = 0; i < paras.length; i++) {
        const lines = Array.from(paras[i].el.children), as = Array.from(whole[i].children).filter((x) => x.tagName !== "WBR");
        for (let k = 0; k < lines.length; k++) {
          if (!asked.has(lines[k])) continue;
          const got = places(lines[k]), want = places(as[k]);
          const by = want.map((_, j) => j).filter((j) => !Number.isNaN(want[j]) && !Number.isNaN(got[j])).sort((x, y) => want[x] - want[y]);
          if (got.length !== want.length || by.some((j, m) => m > 0 && got[j] < got[by[m - 1]] - 0.3 && want[j] > want[by[m - 1]] + 0.3)) return `line ${k + 1} of ${lines.length}: ${(lines[k].textContent ?? "").slice(0, 80)}`;
        }
      }
      return null;
    } finally {
      host.remove();
    }
  }
  function placed(scaled, blocks, paged, el) {
    if (!scaled.length) return [];
    const cut = /* @__PURE__ */ new Map();
    const tops = paged.pages.map((p) => {
      const b = blocks[p.item];
      if (!p.line) return b.opens[0].getBoundingClientRect().top - (b.item.sink ? b.margin + (p.give.find((x) => x.item === p.item)?.by ?? 0) : 0) - b.again;
      const n = (cut.get(p.item) ?? 0) + 1;
      cut.set(p.item, n);
      return b.el.children[b.kind === "para" ? p.line : n].getBoundingClientRect().top - b.item.splitHead;
    });
    const left = el.getBoundingClientRect().left;
    const cent = (v) => Math.round(v * 100) / 100;
    let k = 0;
    return scaled.map((s) => {
      const r = s.span.getBoundingClientRect();
      while (k && r.top < tops[k] - 1) k -= 1;
      while (k + 1 < tops.length && r.top >= tops[k + 1] - 1) k += 1;
      return [k, cent(r.left - left + s.x), cent(r.top - tops[k]), cent(r.bottom - tops[k]), cent(s.room), Math.round(s.by * 1e5) / 1e5];
    });
  }
  var NativeHyphens = class {
    host = document.createElement("div");
    made = /* @__PURE__ */ new Map();
    known = /* @__PURE__ */ new Map();
    range = document.createRange();
    /** The languages a word was divided in. */
    divided = /* @__PURE__ */ new Set();
    constructor(root) {
      this.host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden";
      root.append(this.host);
    }
    done() {
      this.host.remove();
    }
    for(tag) {
      let h = this.made.get(tag);
      if (h) return h;
      const known = this.of(tag);
      h = (word) => {
        if (!known.has(word)) this.learn(tag, [word]);
        return known.get(word);
      };
      this.made.set(tag, h);
      return h;
    }
    of(tag) {
      let k = this.known.get(tag);
      if (!k) this.known.set(tag, k = /* @__PURE__ */ new Map());
      return k;
    }
    /** Where these words divide, many at once: a layout for each word took longer than all the rest of the setting. */
    learn(tag, words) {
      const known = this.of(tag), todo = Array.from(new Set(words)).filter((w) => !known.has(w));
      for (let i = 0; i < todo.length; i += 500) this.lay(tag, todo.slice(i, i + 500), known);
    }
    lay(tag, words, known) {
      const set = (word, width) => {
        const box = document.createElement("div"), text = document.createTextNode(word);
        box.style.width = width;
        box.append(text);
        sheet.append(box);
        return text;
      };
      let sheet = document.createElement("div");
      const fresh = () => {
        sheet.remove();
        sheet = document.createElement("div");
        sheet.lang = tag;
        sheet.style.cssText = "position:absolute;width:0;margin:0;padding:0;text-indent:0;white-space:normal;hyphens:auto;font:16px/32px serif;letter-spacing:0;text-align:start";
      };
      const rect = (t, i) => {
        this.range.setStart(t, i);
        this.range.setEnd(t, i + 1);
        return Array.from(this.range.getClientRects()).filter((x) => x.width > 0).pop();
      };
      fresh();
      const narrow = words.map((w) => set(w, "0"));
      this.host.append(sheet);
      const split = [];
      words.forEach((word, n) => {
        const at = [], t = narrow[n];
        known.set(word, at);
        if (t.parentElement.getBoundingClientRect().height < 48) return;
        let top = NaN;
        for (let i = 0; i < word.length; i++) {
          const q = rect(t, i);
          if (!q) continue;
          if (q.top > top + 16) at.push(i);
          top = q.top;
        }
        if (at.length) split.push({ word, at });
      });
      if (split.length) this.divided.add(tag);
      const hidden = (word, at, i) => i < word.length - 1 && !at.includes(i) && !/[\p{M}\u200c\u200d]/u.test(word[i]);
      let ask = split.flatMap(({ word, at }) => at.filter((p) => hidden(word, at, p + 1)).map((p) => ({ word, at, i: p + 1 })));
      while (ask.length) {
        fresh();
        const whole = /* @__PURE__ */ new Map();
        for (const { word } of ask) if (!whole.has(word)) whole.set(word, set(word, "max-content"));
        this.host.append(sheet);
        const room = ask.map(({ word, i }) => {
          const t = whole.get(word), q = rect(t, i);
          return q ? q.left - t.parentElement.getBoundingClientRect().left : 0;
        });
        fresh();
        const tried = ask.map(({ word }, n) => set(word, room[n] + 8 + "px"));
        this.host.append(sheet);
        ask = ask.filter(({ at, i }, n) => {
          const q = rect(tried[n], i), before = rect(tried[n], i - 1);
          if (!(room[n] > 0 && q && before && q.top > before.top + 16)) return false;
          at.push(i);
          return true;
        }).map(({ word, at, i }) => ({ word, at, i: i + 1 })).filter(({ word, at, i }) => hidden(word, at, i));
      }
      sheet.remove();
      for (const { at } of split) at.sort((x, y) => x - y);
    }
  };
  function learnWords(body, ids, wanted, lang, native, least) {
    const lists = /* @__PURE__ */ new Map();
    for (const sec of Array.from(body.children)) {
      if (!ids.has(sec.id)) continue;
      const w = document.createTreeWalker(sec, NodeFilter.SHOW_TEXT);
      let from = null, list = null;
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        const el = n.parentElement;
        if (el !== from) {
          from = el;
          const tag = el.closest("[lang]")?.lang || lang;
          list = null;
          if (tag && wanted(tag) && getComputedStyle(el).getPropertyValue("hyphens") === "auto") {
            list = lists.get(tag) ?? /* @__PURE__ */ new Set();
            lists.set(tag, list);
          }
        }
        if (list) {
          for (const m of n.data.matchAll(/\p{L}[\p{L}\p{M}\u200c\u200d]*/gu)) if (m[0].length >= least) list.add(m[0]);
        }
      }
    }
    for (const [tag, list] of lists) native.learn(tag, list);
  }
  function bookScript(body) {
    const w = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let latin = 0;
    const other = /* @__PURE__ */ new Map();
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const len = n.data.trim().length;
      if (!len) continue;
      const s = foreignScript(n.data);
      if (s) other.set(s, (other.get(s) ?? 0) + len);
      else latin += len;
    }
    let top = "", most = 0;
    for (const [k, v] of other) if (v > most) {
      most = v;
      top = k;
    }
    return most > 0.2 * (latin + most) ? top : null;
  }
  return __toCommonJS(adapter_exports);
})();
