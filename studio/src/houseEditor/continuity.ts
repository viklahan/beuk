import { fencedRanges, narration, scenesOf, tokens, type Paragraph, type Read, type SceneSpan, type Span } from './text';
import type { Basis, BodyPart, CovenantRef, Flag, Gone, Injury, Person, Place, TrackedObject } from './rules';

/* Part 1 continuity & craft rules (English only):
   1.7 injuries & objects, 1.8 body beats, 1.9 scene openings, 1.11 leftovers,
   1.12 doubled passages, 1.13 gone characters, 1.14 meeting twice,
   1.15 clock checks, 1.16 repeated description, 1.17 character presence counts.

   Each rule applies ONLY the exclusions defined for it. Where a rule cannot tell, it stays silent. */

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const straight = (s: string): string => s.replace(/\u2019/g, "'");
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Deterministic short hex fingerprint for a Covenant entry when no precomputed hash was passed. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function personRef(p: Person): CovenantRef {
  return { id: p.id, name: p.name, hash: p.hash ?? shortHash(`${p.id}|${p.name}|${p.names.join(',')}`) };
}

/** Resolve a place mark (`from` or `until`) to a `[sectionIndex, charOffset]` bound, or null when lost.
 *  - `side === 'after'` (`from`): whole chapter starts after that chapter (`[home, Infinity]`); exact quote starts at `at + quote.length`.
 *  - `side === 'before'` (`until`): whole chapter ends before that chapter (`[home, 0]`); exact quote ends at `at`. */
export function placeBound(rs: Read[], p: NonNullable<Place>, side: 'after' | 'before'): [number, number] | null {
  const home = rs.findIndex((r) => r.sec.id === p.sec);
  if (!p.quote) return home < 0 ? null : [home, side === 'after' ? Infinity : 0];
  for (const i of [home, ...rs.keys()]) {
    if (i < 0) continue;
    const text = rs[i]!.sec.content;
    const near = p.at ?? 0;
    let best = -1;
    for (let at = text.indexOf(p.quote); at >= 0; at = text.indexOf(p.quote, at + 1)) {
      if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
    }
    if (best >= 0) return [i, side === 'after' ? best + p.quote.length : best];
  }
  return null;
}

const isBetween = (r: number, at: number, from: [number, number], until: [number, number]): boolean => {
  const afterFrom = r > from[0] || (r === from[0] && at >= from[1]);
  const beforeUntil = r < until[0] || (r === until[0] && at < until[1]);
  return afterFrom && beforeUntil;
};

/** Whole-word case-matching names that uniquely refer to `key`. */
export function calledNames(
  person: Person | undefined,
  fallbackName: string,
  key: string,
  who: (name: string) => { key: string; name: string },
): string[] {
  const raw = (person?.names ?? [fallbackName])
    .flatMap((n) => {
      const parts = n.split(/\s+/);
      return parts.length > 1 ? [n, ...parts.filter((w) => /^\p{Lu}/u.test(w) && w.length > 2)] : [n];
    })
    .map(straight)
    .filter((n) => n.length > 1 && who(n).key === key);
  return [...new Set(raw)].sort((a, b) => b.length - a.length);
}

/** Clause around index `at` inside sentence text `senText`, split at `;` or `—`. */
function clauseOf(senText: string, at: number): { text: string; start: number } {
  let start = 0;
  for (let i = at - 1; i >= 0; i--) {
    const ch = senText[i]!;
    if (ch === ';' || ch === '\u2014') {
      start = i + 1;
      break;
    }
  }
  let end = senText.length;
  for (let i = at; i < senText.length; i++) {
    const ch = senText[i]!;
    if (ch === ';' || ch === '\u2014') {
      end = i;
      break;
    }
  }
  return { text: senText.slice(start, end), start };
}

/* ---- 1.7 Injuries & Objects ---- */

const UPPER_PARTS = new Set<BodyPart>(['hand', 'wrist', 'arm', 'shoulder']);
const UPPER_RE = /\b(?:both hands|two-handed|both arms)\b/i;
const LOWER_RE = /\b(ran|sprinted|jumped|leapt|climbed|kicked)\b/i;
const OBJ_VERB_RE = /\b(held|carried|drew|raised|gripped|wore|pocketed)\b/i;
const NEG_OR_COND_BEFORE_RE = /\b(?:not|never|couldn't|could not|wouldn't|would|if|had|hadn't|didn't|did not|cannot|can't)\b/i;

export type LostMark = { kind: 'injury' | 'object' | 'gone'; id: string };

export function injuryChecks(
  rs: Read[],
  list: Injury[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): { flags: Flag[]; lost: LostMark[] } {
  const flags: Flag[] = [];
  const lost: LostMark[] = [];
  for (const inj of list) {
    const from = placeBound(rs, inj.from, 'after');
    const until = inj.until ? placeBound(rs, inj.until, 'before') : ([Infinity, 0] as [number, number]);
    if (!from || !until) {
      lost.push({ kind: 'injury', id: inj.id });
      continue;
    }
    const person = people.find((p) => p.id === inj.who);
    const key = person?.id ?? who(inj.name).key;
    const name = person?.name ?? inj.name;
    const names = calledNames(person, inj.name, key, who);
    if (!names.length) continue;
    const nameRe = new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'u');
    const upper = UPPER_PARTS.has(inj.part);
    const verbRe = upper ? UPPER_RE : LOWER_RE;
    const fromLabel = rs.find((r) => r.sec.id === inj.from.sec)?.sec.label ?? '';
    const basis: Basis = { rule: 'injury/1', ...(person ? { covenant: [personRef(person)] } : {}) };

    for (const read of rs) {
      for (const p of read.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken || !isBetween(read.index, sen.s, from, until)) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          const nm = nameRe.exec(t);
          if (!nm) continue;
          const vm = verbRe.exec(t);
          if (!vm) continue;
          // Exclude sentences with not, never, could not, if, would, had before the verb
          const before = t.slice(0, vm.index);
          if (NEG_OR_COND_BEFORE_RE.test(before)) continue;
          // For lower-limb action verbs, require the character to appear in the same clause before the verb
          if (!upper) {
            const cl = clauseOf(t, vm.index);
            const clBefore = cl.text.slice(0, vm.index - cl.start);
            if (!nameRe.test(clBefore)) continue;
          }
          flags.push({
            kind: 'injury',
            sec: read.sec.id,
            s: sen.s,
            e: sen.e,
            key: inj.id,
            quote: squash(read.text.slice(sen.s, sen.e)),
            facts: { name, part: inj.part, action: vm[0].toLowerCase(), chapter: fromLabel, never: inj.until ? 0 : 1 },
            weight: 1 / (1 + read.index),
            basis,
          });
        }
      }
    }
  }
  return { flags, lost };
}

export function objectChecks(
  rs: Read[],
  list: TrackedObject[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): { flags: Flag[]; lost: LostMark[] } {
  const flags: Flag[] = [];
  const lost: LostMark[] = [];
  for (const obj of list) {
    const terms = obj.words.map((w) => squash(straight(w))).filter(Boolean);
    const forbid = (obj.neverCall ?? []).map((w) => squash(straight(w))).filter(Boolean);
    const person = obj.who ? people.find((p) => p.id === obj.who) : undefined;
    const basis: Basis = { rule: 'object/1', ...(person ? { covenant: [personRef(person)] } : {}) };

    // Words this object must never be called — asked about anywhere
    if (forbid.length) {
      const forbidRe = new RegExp(`(?<![\\p{L}'])(?:${forbid.map((w) => esc(w).replace(/ /g, '\\s+')).join('|')})(?:'?s)?(?!\\p{L})`, 'iu');
      for (const read of rs) {
        for (const p of read.paragraphs) {
          for (const sen of p.sentences) {
            const t = read.text.slice(sen.s, sen.e);
            const fm = forbidRe.exec(t);
            if (!fm) continue;
            flags.push({
              kind: 'object',
              sec: read.sec.id,
              s: sen.s,
              e: sen.e,
              key: obj.id + ':never',
              quote: squash(t),
              facts: { item: obj.name, word: fm[0], how: 'forbidden' },
              weight: 1.5 / (1 + read.index),
              basis,
            });
          }
        }
      }
    }

    if (!terms.length || !obj.whoName.trim()) continue;
    const from = placeBound(rs, obj.from, 'after');
    const until = obj.until ? placeBound(rs, obj.until, 'before') : ([Infinity, 0] as [number, number]);
    if (!from || !until) {
      lost.push({ kind: 'object', id: obj.id });
      continue;
    }
    const key = person?.id ?? who(obj.whoName).key;
    const whoName = person?.name ?? obj.whoName;
    const names = calledNames(person, obj.whoName, key, who);
    if (!names.length) continue;
    const nameRe = new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'u');
    const itemRe = new RegExp(`(?<![\\p{L}'])(?:${terms.map((w) => esc(w).replace(/ /g, '\\s+')).join('|')})(?:'?s)?(?!\\p{L})`, 'iu');
    const fromLabel = rs.find((r) => r.sec.id === obj.from.sec)?.sec.label ?? '';

    for (const read of rs) {
      for (const p of read.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken || !isBetween(read.index, sen.s, from, until)) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          if (!nameRe.test(t)) continue;
          const vm = OBJ_VERB_RE.exec(t);
          if (!vm) continue;
          if (NEG_OR_COND_BEFORE_RE.test(t.slice(0, vm.index))) continue;
          const cl = clauseOf(t, vm.index);
          const clBefore = cl.text.slice(0, vm.index - cl.start);
          const clAfter = cl.text.slice(vm.index - cl.start + vm[0].length);
          if (!nameRe.test(clBefore) && !nameRe.test(t.slice(0, vm.index))) continue;
          if (!itemRe.test(clAfter) && !itemRe.test(cl.text)) continue;
          flags.push({
            kind: 'object',
            sec: read.sec.id,
            s: sen.s,
            e: sen.e,
            key: obj.id,
            quote: squash(read.text.slice(sen.s, sen.e)),
            facts: { name: whoName, item: obj.name, verb: vm[1]!.toLowerCase(), chapter: fromLabel, how: 'used', never: obj.until ? 0 : 1 },
            weight: 1 / (1 + read.index),
            basis,
          });
        }
      }
    }
  }
  return { flags, lost };
}

/* ---- 1.8 Body beats ---- */

const BEAT_WINDOW = 5000; // words
const BEAT_MIN = 6; // "more than five times"
const BEAT_NOT_WHO = new Set([
  'What', 'Who', 'Which', 'That', 'Nobody', 'Nothing', 'It', 'This', 'There', 'And', 'But', 'Then', 'Never', 'If', 'When', 'As', 'The', 'A', 'An', 'In', 'On', 'At', 'For', 'With', 'From', 'By', 'To', 'Of', 'Or', 'Nor', 'So', 'Yet', 'After', 'Before', 'While', 'Since', 'Until', 'Though', 'Although', 'Because', 'Here', 'Now', 'Still', 'Only', 'Just', 'Even', 'Already', 'Once', 'Again', 'Soon', 'Later',
]);

const BEAT_DEFS: { key: string; re: string }[] = [
  { key: 'nodded', re: '(?:nodded|gave a (?:short |slight |quick |slow |brief )?nod)' },
  { key: 'shrugged', re: '(?:shrugged|gave a (?:short |slight |quick |small )?shrug)' },
  { key: 'sighed', re: 'sighed' },
  { key: 'smiled', re: 'smiled' },
  { key: 'frowned', re: 'frowned' },
  { key: 'swallowed', re: 'swallowed(?: hard)?' },
  { key: 'blinked', re: 'blinked' },
  { key: 'let out a breath', re: '(?:let out a (?:long |slow |deep |sharp |quiet |soft )?breath|exhaled)' },
  { key: 'shook head', re: 'shook (?:his|her|their|my) head' },
  { key: 'raised eyebrows', re: '(?:raised (?:his|her|their|my|an) eyebrows?|arched an eyebrow)' },
  { key: 'bit lip', re: 'bit (?:his|her|their|my) lip' },
  { key: 'cleared throat', re: 'cleared (?:his|her|their|my) throat' },
  { key: 'clenched jaw', re: 'clenched (?:his|her|their|my) jaw' },
  { key: 'rubbed eyes', re: 'rubbed (?:his|her|their|my) eyes' },
  { key: 'crossed arms', re: 'crossed (?:his|her|their|my) arms' },
  { key: 'rolled eyes', re: 'rolled (?:his|her|their|my) eyes' },
  { key: 'winced', re: 'winced' },
  { key: 'grinned', re: 'grinned' },
  { key: 'grimaced', re: 'grimaced' },
  { key: 'chuckled', re: 'chuckled' },
];

const BEAT_RE = new RegExp(
  `(?<![\\p{L}'])(I|[Hh]e|[Ss]he|[Tt]hey|[Ww]e|\\p{Lu}[\\p{L}'-]+) (?:(?:just|only|merely|slowly|softly|quietly|faintly|briefly|simply|almost|hardly|barely|then|still|again|suddenly) )?(?:${BEAT_DEFS.map((b) => `(${b.re})`).join('|')})(?!\\p{L})`,
  'gu',
);

export function bodyBeats(rs: Read[]): Flag[] {
  type Hit = { r: number; s: number; e: number; wordPos: number; quote: string };
  const byBeat = new Map<string, Hit[]>();
  let wordCount = 0;

  for (const read of rs) {
    for (const p of read.paragraphs) {
      const pWords = tokens(read.text, p.s, p.e);
      const nar = narration(read, p);
      for (const m of nar.matchAll(BEAT_RE)) {
        if (BEAT_NOT_WHO.has(m[1]!)) continue;
        const idx = m.slice(2).findIndex((x) => x !== undefined);
        if (idx < 0) continue;
        const def = BEAT_DEFS[idx]!;
        const s = p.s + m.index;
        const e = s + m[0].length;
        // Count words up to this hit within the paragraph
        let inP = 0;
        while (inP < pWords.length && pWords[inP]!.s < s) inP++;
        const sen = p.sentences.find((x) => s >= x.s && s < x.e) ?? p;
        const list = byBeat.get(def.key) ?? [];
        list.push({ r: read.index, s, e, wordPos: wordCount + inP, quote: squash(read.text.slice(sen.s, sen.e)) });
        byBeat.set(def.key, list);
      }
      wordCount += pWords.length;
    }
  }

  const flags: Flag[] = [];
  for (const [beat, hits] of byBeat) {
    if (hits.length < BEAT_MIN) continue;
    // Track latest qualifying occurrence (and per-chapter latest for "This chapter" filter)
    let best: { hit: Hit; first: Hit; count: number } | null = null;
    for (let i = BEAT_MIN - 1; i < hits.length; i++) {
      const cur = hits[i]!;
      let j = i;
      while (j > 0 && cur.wordPos - hits[j - 1]!.wordPos <= BEAT_WINDOW) j--;
      const n = i - j + 1;
      if (n >= BEAT_MIN) {
        best = { hit: cur, first: hits[j]!, count: n };
      }
    }
    if (!best) continue;
    flags.push({
      kind: 'beat',
      sec: rs[best.hit.r]!.sec.id,
      s: best.hit.s,
      e: best.hit.e,
      key: beat,
      quote: best.hit.quote,
      facts: { beat, n: best.count },
      weight: best.count + best.hit.wordPos / 1_000_000,
      first: { sec: rs[best.first.r]!.sec.id, s: best.first.s, e: best.first.e },
      basis: { rule: 'beat/1' },
    });
  }
  return flags;
}

/* ---- 1.9 Scene openings ---- */

const WEATHER_IT_WAS_RE =
  /^it (?:was|is|had been)\b[^.!?;]{0,40}\b(?:rain(?:ing|y)?|snow(?:ing|y)?|windy|foggy|misty|frosty|stormy|cloudy|overcast|cold|chilly|hot|humid|damp|dark|bright|grey|gray|clear|sunny|dawn|dusk|twilight|morning|evening|night|noon|afternoon|rain|snow|wind|fog|mist|storm|sunlight|moonlight|darkness)\b/i;

const WEATHER_NOUN =
  '(?:rain|snow|wind|fog|mist|frost|storm|thunder|lightning|clouds?|gale|drizzle|hail|sleet|breeze|sky|heavens|dawn|dusk|twilight|sunset|sunrise|sun|sunlight|sunshine|moon|moonlight|starlight|stars|light|daylight|darkness|shadows?|gloom|morning|evening|night)';

const WEATHER_VERB =
  '(?:was|were|is|are|had|has|would|could|still|already|slowly|softly|now|then|fell|blew|hung|settled|crept|slanted|poured|drifted|rolled|lay|rose|sank|faded|broke|gathered|swept|lashed|beat|pelted|streamed|spilled|pooled|glowed|shone|gleamed|glinted|burned|burnt|dimmed|thickened|lifted|cleared|darkened|brightened|filled|covered|wrapped|blanketed|cloaked|bathed|lit|touched|struck|hit|cut|stung|bit|howled|whispered|murmured|rumbled|cracked|flashed|streaked|came|went|turned|grew|seemed|looked|remained|stayed|kept|held|made|brought|gave|took|cast|threw|sent|dropped|clung|swirled|whirled|shimmered|glittered|sparkled)';

const WEATHER_SUBJ_RE = new RegExp(
  `^(?:(?:the|a|an|that|this) )?(?:[a-z-]+ ){0,2}${WEATHER_NOUN} ${WEATHER_VERB}\\b`,
  'i',
);

function opensOnWeather(read: Read, sc: SceneSpan): Span | null {
  const firstP = sc.paragraphs[0];
  if (!firstP) return null;
  const firstSen = firstP.sentences[0];
  if (!firstSen || firstSen.spoken) return null;
  // Skip if the sentence starts with a quote mark
  const text = squash(read.text.slice(firstSen.s, firstSen.e));
  if (!text || /^["\u201c\u2018']/.test(text)) return null;
  if (WEATHER_IT_WAS_RE.test(text) || WEATHER_SUBJ_RE.test(text)) return firstSen;
  return null;
}

export function sceneOpenings(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  let run: { read: Read; sen: Span }[] = [];

  const flush = () => {
    if (run.length >= 3) {
      const third = run[2]!;
      const first = run[0]!;
      flags.push({
        kind: 'opening',
        sec: third.read.sec.id,
        s: third.sen.s,
        e: third.sen.e,
        key: `opening:${first.read.sec.id}:${first.sen.s}`,
        quote: squash(third.read.text.slice(third.sen.s, third.sen.e)),
        facts: { n: run.length },
        weight: run.length,
        first: { sec: first.read.sec.id, s: first.sen.s, e: first.sen.e },
        basis: { rule: 'opening/1' },
      });
    }
    run = [];
  };

  for (const read of rs) {
    for (const sc of scenesOf(read)) {
      if (!sc.paragraphs.length) continue;
      const hit = opensOnWeather(read, sc);
      if (hit) run.push({ read, sen: hit });
      else flush();
    }
  }
  flush();
  return flags;
}

/* ---- 1.11 Leftovers ---- */

const BRACKET_LEFTOVER_RE =
  /\[\s*(?:TK(?:\b[^\]]*)?|TODO(?:\b[^\]]*)?|TBD(?:\b[^\]]*)?|INSERT(?:\b[^\]]*)?|author\s+note\s*:[^\]]*|note\s*:[^\]]*)\]/gi;
const PLANNING_LABEL_RE = /^\s*(Timeline|Continuity|Backstory|Canon)\s*:/i;
const MONTHS = new Set([
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
  'Jan', 'Feb', 'Mar', 'Apr', 'Jun', 'Jul', 'Aug', 'Sep', 'Sept', 'Oct', 'Nov', 'Dec',
]);
const CAST_SHEET_RE = /^\s*(\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){0,2}),\s*(1[01]\d|[1-9]\d?)\s*(?:\u2014|--|\u2013)\s*\S+/u;

export function leftovers(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  for (const read of rs) {
    const raw = read.sec.content;
    // 1. Bracketed notes in raw text (not markdown links `[...](...)`)
    for (const m of raw.matchAll(BRACKET_LEFTOVER_RE)) {
      const s = m.index!;
      const e = s + m[0].length;
      if (raw[e] === '(') continue;
      flags.push({
        kind: 'leftover',
        sec: read.sec.id,
        s,
        e,
        key: 'bracket:' + squash(m[0]).toLowerCase(),
        quote: squash(m[0]),
        facts: { text: squash(m[0]), how: 'bracket' },
        weight: 2,
        basis: { rule: 'leftover/1' },
      });
    }
    // 2. Narration paragraphs opening with planning labels or cast-sheet lines
    for (const p of read.paragraphs) {
      const rawP = raw.slice(p.s, p.e);
      // Skip if the paragraph opens with speech
      if (p.quotes.some((q) => q.s <= p.s + rawP.length - rawP.trimStart().length)) continue;
      const lm = PLANNING_LABEL_RE.exec(rawP);
      if (lm) {
        flags.push({
          kind: 'leftover',
          sec: read.sec.id,
          s: p.s,
          e: p.e,
          key: 'label:' + lm[1]!.toLowerCase(),
          quote: squash(rawP),
          facts: { text: lm[1]! + ':', how: 'label' },
          weight: 1.5,
          basis: { rule: 'leftover/1' },
        });
        continue;
      }
      const cm = CAST_SHEET_RE.exec(rawP);
      if (cm && !MONTHS.has(cm[1]!.split(/\s+/)[0]!)) {
        flags.push({
          kind: 'leftover',
          sec: read.sec.id,
          s: p.s,
          e: p.e,
          key: 'cast:' + cm[1]!.toLowerCase(),
          quote: squash(rawP),
          facts: { text: squash(rawP).slice(0, 80), how: 'cast' },
          weight: 1.5,
          basis: { rule: 'leftover/1' },
        });
      }
    }
  }
  return flags;
}

/* ---- 1.12 The same passage twice ---- */

const DOUBLED_GAP = 8;
const DOUBLED_CHARS = 85;
const DOUBLED_WORDS = 12;
const DOUBLED_SHARE = 0.48;

export function doubledPassages(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  for (const read of rs) {
    const raw = read.sec.content;
    const fenced = fencedRanges(raw);
    const eligible: { idx: number; p: Paragraph; words: Set<string>; text: string }[] = [];

    read.paragraphs.forEach((p, idx) => {
      if (fenced.some((f) => p.s >= f.s && p.s < f.e)) return;
      // Also leave out markdown blockquotes (often used for letters or refrains)
      if (/^[ \t]*>/.test(raw.slice(p.s, p.e))) return;
      const clean = squash(read.text.slice(p.s, p.e));
      if (clean.length <= DOUBLED_CHARS) return;
      const set = new Set<string>();
      for (const t of tokens(read.text, p.s, p.e)) {
        if (t.low.length >= 5) set.add(t.low);
      }
      if (set.size <= DOUBLED_WORDS) return;
      eligible.push({ idx, p, words: set, text: clean });
    });

    const flagged = new Set<number>();
    for (let b = 1; b < eligible.length; b++) {
      const cur = eligible[b]!;
      for (let a = b - 1; a >= 0; a--) {
        const prev = eligible[a]!;
        if (cur.idx - prev.idx > DOUBLED_GAP) break;
        let inter = 0;
        for (const w of cur.words) if (prev.words.has(w)) inter++;
        const union = cur.words.size + prev.words.size - inter;
        const share = union > 0 ? inter / union : 0;
        if (share > DOUBLED_SHARE && !flagged.has(cur.idx)) {
          flagged.add(cur.idx);
          flags.push({
            kind: 'doubled',
            sec: read.sec.id,
            s: cur.p.s,
            e: cur.p.e,
            key: `doubled:${read.sec.id}:${cur.p.s}`,
            quote: cur.text,
            facts: { share: Math.round(share * 100) },
            weight: share,
            first: { sec: read.sec.id, s: prev.p.s, e: prev.p.e },
            basis: { rule: 'doubled/1' },
          });
          break;
        }
      }
    }
  }
  return flags;
}

/* ---- 1.13 Someone who is gone & shared action-subject check ---- */

const MEMORY_CUE_RE =
  /\b(?:remembered|remembering|memory|memories|dreamed|dreamt|dream|dreaming|nightmare|ghost|spirit|phantom|apparition|vision|years earlier|months earlier|weeks earlier|days earlier|years ago|long ago|back then|once upon|flashback|recalled|recollection|in his mind|in her mind|in their mind)\b/i;

const MENTION_PREP_RE =
  /\b(?:of|about|for|from|to|with|by|without|like|than|toward|towards|after|before|beside|near|remembered|remembering|missed|missing|mourned|mourning|buried|burying|loved|knew|mentioned|named|called|resembled|saw|heard)\s+$/i;

const ACTIVE_IRREG_RE =
  /^(?:said|asked|replied|answered|spoke|whispered|muttered|murmured|shouted|cried|called|ran|came|went|sat|stood|took|gave|held|got|made|left|kept|set|put|laid|rose|fell|ate|drank|slept|woke|read|wrote|sang|fought|drove|rode|sailed|flew|swam|drew|threw|struck|hit|cut|shut|caught|brought|bought|found|heard|saw|felt|shook|broke|wore|tore|stole|chose|began|rang|hung|clung|flung|swung|dug|spun|stuck|won|hid|slid|lit|fled|met|led|fed|paid|sold|told|sent|spent|lent|bent|built|swept|crept|knelt|leapt|let)\b/i;

const NOT_ACTIVE_AFTER = /^(?:had|hadn't|would|wouldn't|could|couldn't|might|should|shouldn't|was|were|is|are|been|be|never|not|didn't|did)\b/i;

/** True when `name` acts as the subject of a non-pluperfect, non-hypothetical active verb in narration sentence `t`. */
export function actsInSentence(t: string, names: string[]): boolean {
  if (!names.length) return false;
  const re = new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'gu');
  for (const m of t.matchAll(re)) {
    const idx = m.index!;
    const before = t.slice(0, idx);
    if (MENTION_PREP_RE.test(before)) continue;
    const after = t.slice(idx + m[0].length);
    // Must be followed by space + optional short adverb + active verb
    const am = /^\s+(?:(?:slowly|quickly|quietly|softly|suddenly|then|still|just|also|only|again|calmly|briefly|firmly|gently|carefully|sharply|abruptly|silently|barely|almost)\s+)?(\p{Ll}+)\b/u.exec(after);
    if (!am) continue;
    const verb = am[1]!;
    if (NOT_ACTIVE_AFTER.test(verb)) continue;
    if (ACTIVE_IRREG_RE.test(verb) || (verb.length >= 4 && verb.endsWith('ed'))) return true;
  }
  return false;
}

export function goneChecks(
  rs: Read[],
  list: Gone[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
  speakerOfFn: (read: Read, p: Paragraph) => string | null,
): { flags: Flag[]; lost: LostMark[] } {
  const flags: Flag[] = [];
  const lost: LostMark[] = [];

  for (const g of list) {
    const from = placeBound(rs, g.from, 'after');
    const until = g.until ? placeBound(rs, g.until, 'before') : ([Infinity, 0] as [number, number]);
    if (!from || !until) {
      lost.push({ kind: 'gone', id: g.id });
      continue;
    }
    const person = people.find((p) => p.id === g.who);
    const key = person?.id ?? who(g.name).key;
    const name = person?.name ?? g.name;
    const names = calledNames(person, g.name, key, who);
    const fromLabel = rs.find((r) => r.sec.id === g.from.sec)?.sec.label ?? '';
    const basis: Basis = { rule: 'gone/1', ...(person ? { covenant: [personRef(person)] } : {}) };

    for (const read of rs) {
      for (const sc of scenesOf(read)) {
        const firstP = sc.paragraphs[0];
        if (firstP && MEMORY_CUE_RE.test(read.text.slice(firstP.s, firstP.e))) continue;

        for (const p of sc.paragraphs) {
          if (!isBetween(read.index, p.s, from, until)) continue;
          const nar = narration(read, p);
          // 1. Speaks (named speaker beside speech)
          if (p.quotes.length) {
            const sp = speakerOfFn(read, p);
            if (sp && who(sp).key === key) {
              if (!MEMORY_CUE_RE.test(nar) && !/\bhad\s+(?:\p{Ll}+\s+)?(?:said|asked|replied|answered|whispered|told|spoken|cried|muttered|called|promised|warned)\b/iu.test(nar)) {
                flags.push({
                  kind: 'gone',
                  sec: read.sec.id,
                  s: p.s,
                  e: p.e,
                  key: g.id,
                  quote: squash(read.text.slice(p.s, p.e)),
                  facts: { name, how: 'speaks', chapter: fromLabel, never: g.until ? 0 : 1 },
                  weight: 1.2 / (1 + read.index),
                  basis,
                });
                continue;
              }
            }
          }
          // 2. Does something in narration
          for (const sen of p.sentences) {
            if (sen.spoken || !isBetween(read.index, sen.s, from, until)) continue;
            const t = nar.slice(sen.s - p.s, sen.e - p.s);
            if (MEMORY_CUE_RE.test(t)) continue;
            if (!actsInSentence(t, names)) continue;
            flags.push({
              kind: 'gone',
              sec: read.sec.id,
              s: sen.s,
              e: sen.e,
              key: g.id,
              quote: squash(read.text.slice(sen.s, sen.e)),
              facts: { name, how: 'acts', chapter: fromLabel, never: g.until ? 0 : 1 },
              weight: 1 / (1 + read.index),
              basis,
            });
          }
        }
      }
    }
  }
  return { flags, lost };
}

/* ---- 1.14 Meeting twice ---- */

const MET_PHRASE_RE = /\b(?:had never met|introduced (?:himself|herself|themselves) to|shook hands for the first time)\b/i;

export function metTwice(
  rs: Read[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
  speakerOfFn: (read: Read, p: Paragraph) => string | null,
): Flag[] {
  if (people.length < 2) return [];
  const calledByPerson = people.map((p) => {
    const names = calledNames(p, p.name, p.id, who);
    return {
      person: p,
      names,
      re: names.length ? new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!\\p{L})`, 'u') : null,
    };
  });

  // Track earliest scene where each pair of Covenant characters BOTH acted or spoke
  const pairFirst = new Map<string, { secIdx: number; sceneAt: number; span: Span }>();
  const flags: Flag[] = [];
  const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  for (const read of rs) {
    for (const sc of scenesOf(read)) {
      const presentHere = new Set<string>();
      const sceneSpan = sc.paragraphs[0] ?? { s: sc.s, e: sc.e };

      // Check meeting sentences BEFORE adding this scene's presence so we only match strictly earlier scenes
      for (const p of sc.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          if (!MET_PHRASE_RE.test(t)) continue;
          const inSen = calledByPerson.filter((c) => c.re && c.re.test(t));
          if (inSen.length < 2) continue;
          for (let i = 0; i < inSen.length; i++) {
            for (let j = i + 1; j < inSen.length; j++) {
              const a = inSen[i]!.person;
              const b = inSen[j]!.person;
              const prev = pairFirst.get(pairKey(a.id, b.id));
              if (!prev) continue;
              flags.push({
                kind: 'met',
                sec: read.sec.id,
                s: sen.s,
                e: sen.e,
                key: pairKey(a.id, b.id),
                quote: squash(read.text.slice(sen.s, sen.e)),
                facts: { a: a.name, b: b.name, chapter: rs[prev.secIdx]!.sec.label },
                weight: 1 / (1 + read.index),
                first: { sec: rs[prev.secIdx]!.sec.id, s: prev.span.s, e: prev.span.e },
                basis: { rule: 'met/1', covenant: [personRef(a), personRef(b)] },
              });
            }
          }
        }
      }

      // Now record who acted or spoke in this scene
      for (const p of sc.paragraphs) {
        if (p.quotes.length) {
          const sp = speakerOfFn(read, p);
          if (sp) {
            const resolved = who(sp).key;
            if (people.some((x) => x.id === resolved)) presentHere.add(resolved);
          }
        }
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          for (const c of calledByPerson) {
            if (!presentHere.has(c.person.id) && actsInSentence(t, c.names)) presentHere.add(c.person.id);
          }
        }
      }

      const ids = [...presentHere];
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const pk = pairKey(ids[i]!, ids[j]!);
          if (!pairFirst.has(pk)) pairFirst.set(pk, { secIdx: read.index, sceneAt: sc.at, span: sceneSpan });
        }
      }
    }
  }
  return flags;
}

/* ---- 1.15 The clock ---- */

const MONTH_MAP: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

const WEEKDAY_OPT = '(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\\s+)?';
const MONTH_PAT = '(January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sep\\.?|Sept\\.?|Oct\\.?|Nov\\.?|Dec\\.?)';
const DMY_RE = new RegExp(`^${WEEKDAY_OPT}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_PAT},?\\s+(\\d{3,4})\\.?$`, 'i');
const MDY_RE = new RegExp(`^${WEEKDAY_OPT}${MONTH_PAT}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{3,4})\\.?$`, 'i');

function parseDateBlock(raw: string): { text: string; key: number; s: number; e: number } | null {
  const lead = raw.length - raw.trimStart().length;
  if (lead >= raw.length) return null;
  const endNl = raw.indexOf('\n', lead);
  const blockEnd = endNl < 0 ? raw.length : endNl;
  const line = raw.slice(lead, blockEnd).trim();
  // Strip simple markdown italic/bold wrapper if alone in the first block
  const clean = line.replace(/^[*_]+|[*_]+$/g, '').trim();
  let day = 0, month = 0, year = 0;
  let m = DMY_RE.exec(clean);
  if (m) {
    day = Number(m[1]);
    month = MONTH_MAP[m[2]!.replace(/\.$/, '').toLowerCase()] ?? 0;
    year = Number(m[3]);
  } else {
    m = MDY_RE.exec(clean);
    if (!m) return null;
    month = MONTH_MAP[m[1]!.replace(/\.$/, '').toLowerCase()] ?? 0;
    day = Number(m[2]);
    year = Number(m[3]);
  }
  if (!month || day < 1 || day > 31) return null;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > maxDay) return null;
  return { text: clean, key: year * 10000 + month * 100 + day, s: lead, e: blockEnd };
}

const NIGHT_CUE_RE =
  /\b(?:night (?:had )?fallen|night fell|dusk (?:had )?fallen|darkness (?:had )?fallen|it was (?:past )?midnight|after midnight|dead of night|the sun had set|stars were out|the moon (?:rose|was high|hung high))\b/i;

const NOON_CUE_RE =
  /\b(?:it was (?:nearly |almost |past )?noon|at (?:high )?noon|by (?:high )?noon|midday sun|high noon|the sun (?:was|stood|hung|beat|blazed) high)\b/i;

const NEW_DAY_OR_LOOKBACK_RE =
  /\b(?:next (?:morning|day|afternoon)|following (?:morning|day)|the morning (?:came|broke|after)|at dawn|by dawn|dawn broke|daybreak|sunrise|sun rose|woke|awoke|awakened|slept|hours later|by morning|that morning|in the morning|days later|later that week|remembered|recalled|memory|earlier|yesterday|the day before|that afternoon|hours earlier|previously|back when|years ago|flashback|dreamed|dreamt)\b/i;

const CLOCK_EXCL_RE = /\b(?:not|never|until|before|if|would|hadn't|couldn't)\b/i;

export function clockChecks(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  // 1. Consecutive chapters opening on a date line going backward
  let prevDate: { read: Read; date: NonNullable<ReturnType<typeof parseDateBlock>> } | null = null;
  for (const read of rs) {
    const cur = parseDateBlock(read.sec.content);
    if (cur && prevDate && cur.key < prevDate.date.key) {
      flags.push({
        kind: 'clock',
        sec: read.sec.id,
        s: cur.s,
        e: cur.e,
        key: `date:${read.sec.id}`,
        quote: cur.text,
        facts: { how: 'date', date: cur.text, prev: prevDate.date.text, chapter: prevDate.read.sec.label },
        weight: 2,
        first: { sec: prevDate.read.sec.id, s: prevDate.date.s, e: prevDate.date.e },
        basis: { rule: 'clock/1' },
      });
    }
    prevDate = cur ? { read, date: cur } : null;
  }

  // 2. Inside one scene, night has fallen, and later it is noon or the sun is high
  for (const read of rs) {
    for (const sc of scenesOf(read)) {
      let night: Span | null = null;
      for (const p of sc.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          if (!night) {
            const nm = NIGHT_CUE_RE.exec(t);
            if (nm && !CLOCK_EXCL_RE.test(t.slice(0, nm.index))) {
              night = sen;
            }
            continue;
          }
          // Check noon cue
          const dm = NOON_CUE_RE.exec(t);
          if (dm && !CLOCK_EXCL_RE.test(t.slice(0, dm.index))) {
            const between = read.text.slice(night.e, sen.s);
            if (!NEW_DAY_OR_LOOKBACK_RE.test(between) && !NEW_DAY_OR_LOOKBACK_RE.test(t)) {
              flags.push({
                kind: 'clock',
                sec: read.sec.id,
                s: sen.s,
                e: sen.e,
                key: `day:${read.sec.id}:${sen.s}`,
                quote: squash(read.text.slice(sen.s, sen.e)),
                facts: { how: 'day' },
                weight: 1.5,
                first: { sec: read.sec.id, s: night.s, e: night.e },
                basis: { rule: 'clock/1' },
              });
              night = null;
            } else {
              night = null;
            }
          }
        }
      }
    }
  }
  return flags;
}

/* ---- 1.16 The same description again ---- */

const EYE_COLOURS = 'blue|green|brown|grey|gray|hazel|dark|black|amber|pale|violet|golden|ice-blue|steel-grey|steel-gray';
const HAIR_ADJ = 'red|blonde|blond|brown|black|dark|white|grey|gray|silver|auburn|chestnut|golden|fair|copper|ginger|raven|curly|braided|cropped|tangled|wild';
const HEIGHT_WORD = 'tall|short|petite|lanky|towering|diminutive';
const ciHead = (alts: string): string => alts.split('|').map((w) => `[${w[0]!.toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
const EYE_CI = ciHead(EYE_COLOURS);
const HAIR_CI = ciHead(HAIR_ADJ);
const HEIGHT_CI = ciHead(HEIGHT_WORD);

function normColour(c: string): string {
  const low = c.toLowerCase();
  if (low === 'gray') return 'grey';
  if (low === 'blond') return 'blonde';
  return low;
}

export function describedAgain(
  rs: Read[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): Flag[] {
  const flags: Flag[] = [];
  for (const person of people) {
    const names = calledNames(person, person.name, person.id, who);
    if (!names.length) continue;
    const N = `(?:${names.map(esc).join('|')})`;
    const patterns: { extract: (t: string) => { traitKey: string; label: string } | null }[] = [
      // Eye colour directly beside name
      {
        extract: (t) => {
          const m =
            new RegExp(`(?<![\\p{L}'])${N}(?:'s\\s+(?:\\p{Ll}+\\s+)?|,?\\s+(?:had|with)\\s+(?:\\p{Ll}+\\s+)?)(${EYE_COLOURS})\\s+eyes\\b`, 'u').exec(t) ??
            new RegExp(`\\b(${EYE_CI})-eyed\\s+${N}(?!\\p{L})`, 'u').exec(t);
          if (!m) return null;
          const c = normColour(m[1]!);
          return { traitKey: `eyes:${c}`, label: `${c} eyes` };
        },
      },
      // Hair directly beside name
      {
        extract: (t) => {
          const m =
            new RegExp(`(?<![\\p{L}'])${N}(?:'s\\s+(?:\\p{Ll}+\\s+)?|,?\\s+(?:had|with)\\s+(?:\\p{Ll}+\\s+)?)(${HAIR_ADJ})\\s+hair\\b`, 'u').exec(t) ??
            new RegExp(`\\b(${HAIR_CI})-haired\\s+${N}(?!\\p{L})`, 'u').exec(t);
          if (!m) return null;
          const c = normColour(m[1]!);
          return { traitKey: `hair:${c}`, label: `${c} hair` };
        },
      },
      // Height directly beside name
      {
        extract: (t) => {
          const m =
            new RegExp(`(?<![\\p{L}'])${N}(?:\\s+(?:was|stood)|,\\s+(?:a\\s+)?)\\s*(${HEIGHT_WORD})(?:\\s+(?:man|woman|boy|girl|figure|and|enough|for)|[.,;]|$)`, 'u').exec(t) ??
            new RegExp(`\\b(${HEIGHT_CI})\\s+${N}(?!\\p{L})`, 'u').exec(t);
          if (!m) return null;
          const h = m[1]!.toLowerCase();
          return { traitKey: `height:${h}`, label: h };
        },
      },
      // Scar directly beside name
      {
        extract: (t) => {
          const m =
            new RegExp(`(?<![\\p{L}'])${N}(?:'s\\s+(?:\\p{Ll}+\\s+)?|\\s+had\\s+a\\s+(?:\\p{Ll}+\\s+)?|,?\\s+with\\s+a\\s+(?:\\p{Ll}+\\s+)?)scar\\b`, 'u').exec(t) ??
            new RegExp(`\\b(?:[Ss]carred\\s+${N}|[Ss]car\\s+(?:on|across|over|down)\\s+${N}'s)\\b`, 'u').exec(t);
          if (!m) return null;
          return { traitKey: 'scar', label: 'a scar' };
        },
      },
      // Age in years directly beside name
      {
        extract: (t) => {
          const m =
            new RegExp(`(?<![\\p{L}'])${N}(?:\\s+was\\s+(?:only\\s+|just\\s+|nearly\\s+|almost\\s+)?(\\d{1,2})\\s+years\\s+old|,\\s*(?:aged\\s+)?(\\d{1,2}),)`, 'u').exec(t) ??
            new RegExp(`\\b(\\d{1,2})-year-old\\s+${N}(?!\\p{L})`, 'u').exec(t);
          if (!m) return null;
          const age = m[1] ?? m[2];
          if (!age) return null;
          return { traitKey: `age:${age}`, label: `age ${age}` };
        },
      },
    ];

    // Map traitKey -> chapters hit
    const seen = new Map<string, { label: string; chapters: Map<number, { sen: Span; quote: string }> }>();

    for (const read of rs) {
      for (const p of read.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          for (const pat of patterns) {
            const hit = pat.extract(t);
            if (!hit) continue;
            let entry = seen.get(hit.traitKey);
            if (!entry) {
              entry = { label: hit.label, chapters: new Map() };
              seen.set(hit.traitKey, entry);
            }
            if (!entry.chapters.has(read.index)) {
              entry.chapters.set(read.index, { sen, quote: squash(read.text.slice(sen.s, sen.e)) });
            }
          }
        }
      }
    }

    const ref = personRef(person);
    for (const [traitKey, entry] of seen) {
      if (entry.chapters.size < 3) continue;
      const ordered = [...entry.chapters.entries()].sort((a, b) => a[0] - b[0]);
      const first = ordered[0]!;
      const latest = ordered[ordered.length - 1]!;
      flags.push({
        kind: 'described',
        sec: rs[latest[0]]!.sec.id,
        s: latest[1].sen.s,
        e: latest[1].sen.e,
        key: `${person.id}:${traitKey}`,
        quote: latest[1].quote,
        facts: { name: person.name, trait: entry.label, n: ordered.length },
        weight: ordered.length,
        first: { sec: rs[first[0]]!.sec.id, s: first[1].sen.s, e: first[1].sen.e },
        basis: { rule: 'described/1', covenant: [ref] },
      });
    }
  }
  return flags;
}

/* ---- 1.17 Who is where ---- */

export type PresenceRow = { key: string; name: string; counts: number[]; total: number };

export function presenceTable(
  rs: Read[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): PresenceRow[] {
  const out: PresenceRow[] = [];
  for (const p of people) {
    const names = calledNames(p, p.name, p.id, who);
    if (!names.length) {
      out.push({ key: p.id, name: p.name, counts: rs.map(() => 0), total: 0 });
      continue;
    }
    const re = new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!\\p{L})`, 'gu');
    const counts = rs.map((read) => (read.text.match(re) ?? []).length);
    const total = counts.reduce((a, b) => a + b, 0);
    out.push({ key: p.id, name: p.name, counts, total });
  }
  return out.sort((a, b) => b.total - a.total);
}
