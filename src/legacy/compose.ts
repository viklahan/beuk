/**
 * From what is drawn to what is written.
 *
 * A legacy font stores pieces of letters in the order they are drawn. Each piece has a visual label: an ordinary
 * Unicode string, plus two private characters for pieces Unicode has no character for.
 */
export const REPH = "\ue000"; // the hook of a leading ra, drawn after (over) the letter it is spoken before
export const HOOK = "\ue001"; // the curl that turns va into ka and pa into pha
export const DOT = "\ue002"; // a nukta drawn before the letter it belongs to
export const VIRAMA = "\u094d";
export const NUKTA = "\u093c";
export const RAKAR = VIRAMA + "र";
/** Stands in the output where a piece could not be placed; the language model gives it no chance. */
export const STRAY = "\ufffd";

/** Letters that take the dot. Under any other it was meant for a neighbour. */
const DOTTED = "कखगजडढफर";

const isCons = (c: string) => (c >= "\u0915" && c <= "\u0939") || (c >= "\u0958" && c <= "\u095f");
const VOWEL_SIGNS = "ािीुूृॄॅेैॉोौॢॣ";
const VOWELS = "अआइईउऊऋॠऌऍएऐऑओऔॲ";
const MARKS = "ंँः";

/** Label → the atoms the rules below work on. Cached: labels repeat endlessly. */
const atomCache = new Map<string, string[]>();
export function atoms(label: string): string[] {
  let out = atomCache.get(label);
  if (out) return out;
  out = [];
  const chars = Array.from(label);
  for (let i = 0; i < chars.length; ) {
    const c = chars[i];
    if (isCons(c)) {
      // a whole cluster, half (ending in a virama) or full
      let s = c;
      i++;
      for (;;) {
        if (chars[i] === NUKTA) { s += NUKTA; i++; continue; }
        if (chars[i] === VIRAMA && i + 1 < chars.length && isCons(chars[i + 1])) { s += VIRAMA + chars[i + 1]; i += 2; continue; }
        if (chars[i] === VIRAMA) { s += VIRAMA; i++; }
        break;
      }
      out.push(s);
    } else if (c === VIRAMA && chars[i + 1] === "र") { out.push(RAKAR); i += 2; }
    else if (c === "ो") { out.push("ा", "े"); i++; }
    else if (c === "ौ") { out.push("ा", "ै"); i++; }
    else if (c === "ॉ") { out.push("ा", "ॅ"); i++; }
    else { out.push(c); i++; }
  }
  atomCache.set(label, out);
  return out;
}

const HOOKED: Record<string, string> = { "प": "फ", "व": "क", "त": "क", "भ": "झ" };
const VOWEL_JOIN: Record<string, string> = {
  "अा": "आ", "अॅ": "ॲ", "आे": "ओ", "आै": "औ", "आॅ": "ऑ", "एे": "ऐ", "एॅ": "ऍ", "ओे": "औ",
};

/** Joins visual labels, in drawn order, into Unicode in spoken order. `bad` counts pieces that fit nowhere. */
export function compose(labels: string[]): { text: string; bad: number } {
  let out = "";
  let bad = 0;
  // the syllable being built
  let base = "", open = false, vowel = false, reph = false, iSign = false, signs = "", marks = "";
  // a short i (and what is drawn on it) waits for the letter it is spoken after
  let pre = false, preReph = false, preMarks = "";
  let dot = false; // a dot waits for the letter drawn after it

  const flush = () => {
    if (!base) {
      if (signs || marks || reph) { out += STRAY; bad++; }
      signs = ""; marks = ""; reph = false; iSign = false;
      return;
    }
    let s = signs;
    if (iSign) { if (s) bad++; s = "ि" + s; }
    if (!vowel && s.length > 1) {
      const has = (c: string) => s.includes(c);
      if (s.length === 2 && has("ा") && has("े")) s = "ो";
      else if (s.length === 2 && has("ा") && has("ै")) s = "ौ";
      else if (s.length === 2 && has("ा") && has("ॅ")) s = "ॉ";
      else if (s === "ेे") s = "ै";
      // no vowel is spoken with a u and an open e: the bow under a dot is a chandrabindu
      else if (/^[ुूृ]ॅ$/.test(s) && marks === "ं") { s = s[0]; marks = "ँ"; }
      else if (s.length === 3 && has("ा") && s.replace("ा", "") === "ेे") s = "ौ";
      else bad++;
    } else if (vowel && s) bad++;
    if (open && s) bad++;
    let m = "";
    if (marks.includes("ँ")) m += "ँ";
    if (marks.includes("ं")) m += "ं";
    if (marks.includes("ः")) m += "ः";
    if (m.length !== marks.length || (m.includes("ँ") && m.includes("ं"))) bad++;
    if (open && (m || reph)) bad++;
    out += (reph ? "र" + VIRAMA : "") + base + s + m;
    base = ""; open = false; vowel = false; reph = false; iSign = false; signs = ""; marks = "";
  };
  const takePre = () => {
    if (!pre) return;
    if (iSign) bad++;
    iSign = true;
    if (preReph) reph = true;
    marks += preMarks;
    pre = false; preReph = false; preMarks = "";
  };
  const dropPre = () => { if (pre) { out += STRAY + "ि"; bad++; pre = false; preReph = false; preMarks = ""; } };

  for (const label of labels) {
    for (let a of atoms(label)) {
      const c = a[0];
      if (a === DOT) { if (dot) bad++; dot = true; continue; }
      // a sign comes before any letter: the dot was drawn late, for the letter before
      if (dot && a !== "ि" && !isCons(c) && base && !vowel && !base.includes(NUKTA) && DOTTED.includes(base.replace(VIRAMA, "").slice(-1))) {
        dot = false; base = open ? base.slice(0, -1) + NUKTA + VIRAMA : base + NUKTA;
      }
      if (isCons(c)) {
        if (dot) { dot = false; if (a[1] === NUKTA || !DOTTED.includes(c)) bad++; else a = c + NUKTA + a.slice(1); }
        const half = a.endsWith(VIRAMA);
        if (base && open) base += a;
        else { flush(); base = a; }
        open = half;
        if (!half) takePre();
        continue;
      }
      if (a === "ि") {
        if (pre) { bad++; continue; } // typed twice
        if (!open) flush();
        pre = true;
        continue;
      }
      // reph or a nasal drawn on a waiting short i belongs to the coming syllable
      if (pre && !(base && open) && (a === REPH || MARKS.includes(c))) {
        if (a === REPH) preReph = true; else preMarks += a;
        continue;
      }
      if (a === "ा") {
        if (base && open && !vowel) { base = base.slice(0, -1); open = false; takePre(); continue; }
        if (vowel && !signs && VOWEL_JOIN[base + "ा"]) { base = VOWEL_JOIN[base + "ा"]; continue; }
        if (!base) { flush(); out += STRAY; bad++; continue; }
        if (signs === a) { bad++; continue; } // typed twice
        signs += a;
        continue;
      }
      if (VOWEL_SIGNS.includes(c)) {
        if (vowel && !signs && VOWEL_JOIN[base + c]) { base = VOWEL_JOIN[base + c]; continue; }
        if (!base) { flush(); out += STRAY + a; bad++; continue; }
        signs += a;
        continue;
      }
      if (MARKS.includes(c)) {
        if (!base) {
          if (c === "ः") { flush(); dropPre(); out += "ः"; continue; }
          out += STRAY; bad++; continue;
        }
        marks += a;
        continue;
      }
      if (a === REPH) {
        if (vowel && base === "इ") { base = "ई"; continue; }
        if (!base || reph || vowel) { bad++; if (!base) out += STRAY; continue; }
        reph = true;
        continue;
      }
      if (a === RAKAR) {
        if (!base || vowel) { bad++; out += base ? "" : STRAY; continue; }
        if (open) base = base.slice(0, -1) + RAKAR + VIRAMA; else base += RAKAR;
        continue;
      }
      if (a === NUKTA) {
        if (!base || vowel) { bad++; continue; }
        const cut = open ? base.slice(0, -1) : base;
        if (cut.endsWith(NUKTA)) bad++; else if (!DOTTED.includes(cut.slice(-1))) { if (dot) bad++; dot = true; } else base = cut + NUKTA + (open ? VIRAMA : "");
        continue;
      }
      if (a === HOOK) {
        if (vowel && base === "उ") { base = "ऊ"; continue; }
        // over a rakar the hook still belongs to the letter: va, rakar, hook is kra
        const low = !open && base.endsWith(RAKAR) ? RAKAR : "";
        const cut = open ? base.slice(0, -1) : base.slice(0, base.length - low.length);
        const last = cut.slice(-1);
        if (!base || vowel || !HOOKED[last]) { bad++; if (!base) out += STRAY; continue; }
        base = cut.slice(0, -1) + HOOKED[last] + (open ? VIRAMA : low);
        // the hooked double ta is kta, the hooked tra is kra
        if (last === "त") base = base.replace(/त्क(?=्?$)/, "क्त");
        continue;
      }
      if (a === VIRAMA) {
        if (!base || vowel || open) { bad++; if (!base) out += STRAY; continue; }
        // a short i drawn before the first letter of the cluster stays with the cluster
        if (signs || marks) { bad++; continue; }
        base += VIRAMA; open = true;
        continue;
      }
      if (VOWELS.includes(c)) {
        flush(); dropPre();
        base = a; vowel = true; open = false;
        continue;
      }
      flush(); dropPre();
      out += a;
    }
  }
  flush(); dropPre();
  if (dot) bad++;
  return { text: out.normalize("NFC"), bad };
}
