import { GESTURE, KIN, PERSON_NOUN, PREP, SAY, SAYING, THINK, TO_SAY, VOICE_NOUN } from './words';
import { isCall, newPerson, type Book, type G, type Mention, type Read } from './people';
import type { Tok } from './tokens';
import { calledByNoun, nounSex, voicesFound } from './nouns';
import { sameTitle, set } from './words';

/* The speeches of a book in order, each with everything the text says of who speaks it. Nothing is decided here. */

/** Who a stretch of telling points at: a person, a pronoun, or a noun ("the porter"). */
export type Ref = {
  kind: 'who' | 'he' | 'I' | 'noun' | 'they';
  who: number;
  g: G;
  /** Token span. */
  a: number;
  b: number;
  noun?: string;
  /** "Anna's voice" */
  voice?: boolean;
};
export type Tag = { ref: Ref; how: 'say' | 'gesture' | 'lead' | 'voice'; verb: string; /** Token of the verb. */ at: number; to: Ref | null; after: boolean };
export type Turn = {
  sec: number;
  para: number;
  /** Speeches of the paragraph that belong to this turn. */
  sp: number[];
  tag: Tag | null;
  /** Subjects of the telling in the same paragraph, in order. */
  before: Ref[];
  after: Ref[];
  /** Everyone else named in the paragraph's telling. */
  others: number[];
  calls: number[];
  named: number[];
  /** "sir", "madam": whom the speech is said to. */
  callSex: G;
  /** "I am Anna." */
  self: number;
  /** Paragraphs of telling since the last turn; 9 across a break. */
  gap: number;
  carried: boolean;
  first: boolean;
  /** Its last words are a question. */
  asks: boolean;
};

const PHRASE_VERB = /^(?:up|out|in|on|back|off|forth|over|aloud|again|quietly|softly|quickly|slowly|gently|gravely|suddenly|at|last|down|then|here|now)$/;
const DET = /^(?:the|a|an|this|that|his|her|their|my|our|your|its|another|one|some|each)$/;
const AUX = /^(?:had|was|has|is|did|could|would|might|must|should|will|were|began|started|seemed|wanted|tried|to|be|been|have|went|kept|managed|continued|used|ventured|hastened|came|made|chose|paused|heard|only|not)$/;

/** What people are called to their faces. */
const CALL_M = set('sir mister father papa dad daddy pa uncle grandfather grandpa granddad brother son boy lad man chap fellow gentleman lord milord lads boys gentlemen monsieur');
const CALL_F = set("madam ma'am madame miss mother mamma mama mum mummy mom mommy ma aunt auntie aunty grandmother grandma granny gran sister daughter girl lass lady milady ladies girls mademoiselle");

export class Reader {
  readonly at: Map<number, Mention>[];
  constructor(readonly book: Book, readonly teller: number[]) {
    this.at = book.mentions.map((l) => new Map(l.map((m) => [m.a, m])));
    this.seen = book.mentions.map(() => new Map());
  }

  /** Whoever says "I" in the telling of this section. */
  private me(r: Read): number { return Math.max(0, this.teller[r.sec]!); }

  /** Where the telling points at people by a noun, for each section, by token. */
  readonly seen: Map<number, { who: number; sec: number; a: number; b: number }>[];
  private nouns = new Map<string, { at: number; words: string }>();
  private secs = new Map<number, Set<number>>();
  private inSec(sec: number): Set<number> {
    let s = this.secs.get(sec);
    if (!s) this.secs.set(sec, (s = new Set(this.book.mentions[sec]!.map((m) => m.who))));
    return s;
  }

  /** A person known only by a noun. The same words are the same person all through; "a doctor" is Dr. Quill when the book has one doctor. */
  noun(head: string, words: string, sec: number): number {
    const { people, byForm } = this.book;
    const titled = sameTitle(head);
    let own = people.filter((p) => p.at && p.forms.some((f) => f.title === titled || (f.words.length === 1 && f.words[0] === titled && !f.title)));
    if (own.length > 1) { const here = this.inSec(sec); own = own.filter((p) => here.has(p.at)); }
    if (own.length === 1 && !/^(?:miss|lady|lord|sir|father|mother|brother|sister|uncle|aunt|cousin|mister|mistress|master)$/.test(titled)) { own[0]!.called.add('the ' + words); return own[0]!.at; }
    const loose = /^(?:man|woman|boy|girl|lady|gentleman|voice|fellow|stranger|child|lad|friend|person|someone|other|guy|chap)$/.test(head);
    const key = 'the ' + words + (loose ? '#' + sec : '');
    const had = byForm.get(key);
    if (had !== undefined) return had;
    // "the old man" is the man of this chapter.
    const near = this.nouns.get(sec + ':' + head);
    const voiceOf = (x: string): string => PERSON_NOUN.get(/(\S+)'s voice$/.exec(x)?.[1] ?? '')?.[0] ?? '-';
    if (near && (words === head || near.words === head) && (head !== 'voice' || voiceOf(words) === voiceOf(near.words))) { byForm.set(key, near.at); return near.at; }
    const p = newPerson(people.length, 'the ' + words);
    // "a woman's voice"
    const code = PERSON_NOUN.get(head === 'voice' ? /(\S+)'s voice$/.exec(words)?.[1] ?? head : head) ?? '--';
    p.noun = head;
    p.sex = code[0] === 'm' ? 'm' : code[0] === 'f' ? 'f' : '';
    p.sexFrom = p.sex ? 'noun' : '';
    p.lean = p.sex;
    people.push(p);
    byForm.set(key, p.at);
    if (loose) this.nouns.set(sec + ':' + head, { at: p.at, words });
    return p.at;
  }

  /** The person words starting at token i point at, or null. `tag`: a verb of speech stands next to it, so any noun will do. */
  ref(r: Read, i: number, tag: boolean): Ref | null {
    const { toks } = r;
    let t = toks[i];
    if (!t || !t.word || t.sp >= 0) return null;
    const para = t.para, sp = t.sp;
    const ok = (x: Tok | undefined): boolean => !!x && x.para === para && x.sp === sp && x.word;
    if (t.low === 'he') return { kind: 'he', who: -1, g: 'm', a: i, b: i + 1 };
    if (t.low === 'she') return { kind: 'he', who: -1, g: 'f', a: i, b: i + 1 };
    if (t.w === 'I' || /^I'/.test(t.w)) return { kind: 'I', who: this.me(r), g: '', a: i, b: i + 1 };
    if (t.low === 'they' || t.low === 'we' || t.low === 'both') return { kind: 'they', who: -1, g: '', a: i, b: i + 1 };
    if (/^(?:someone|somebody|everyone|everybody|nobody|no-one)$/.test(t.low)) return tag ? { kind: 'noun', who: this.noun('someone', t.low, r.sec), g: '', a: i, b: i + 1, noun: t.low } : null;
    const at = this.at[r.sec]!;
    let j = i, det = '';
    // "At that the shopkeeper looked up"
    if (DET.test(t.low) && /^(?:the|a|an|his|her|their|my|our|your)$/.test(toks[i + 1]?.low ?? '')) return null;
    if (DET.test(t.low)) { det = t.low; j++; }
    // "his" and "her" with a voice: "her voice said"
    const mods: string[] = [];
    for (let n = 0; n < 5; n++, j++) {
      t = toks[j];
      if (!ok(t)) {
        // "a tall, thin man"
        if (t && t.w === ',' && t.para === para && t.sp === sp && mods.length && det && ok(toks[j + 1]) && this.nounSoon(r, j + 1)) continue;
        break;
      }
      const m = at.get(j);
      if (m) {
        if (toks[m.b - 1]!.poss) return this.owned(r, m, tag);
        const p = this.book.people[m.who]!;
        return { kind: 'who', who: m.who, g: p.lean, a: i, b: m.b };
      }
      if (PERSON_NOUN.has(t.low) && (det || tag)) {
        let h = j;
        while (ok(toks[h + 1]) && PERSON_NOUN.has(toks[h + 1]!.low) && !at.has(h + 1)) h++;
        const n2 = toks[h]!;
        if (n2.poss) { const v = toks[h + 1]; if (!(ok(v) && VOICE_NOUN.has(v.low))) return null; }
        // "his wife Oona", "the driver, Tom,"
        const ap = at.get(h + 1) ?? (toks[h + 1]?.w === ',' ? at.get(h + 2) : undefined);
        if (ap && !toks[ap.b - 1]!.poss && (toks[h + 1]!.w !== ',' || !toks[ap.b]?.word) && KIN.has(n2.low)) return { kind: 'who', who: ap.who, g: this.book.people[ap.who]!.lean, a: i, b: ap.b };
        const code = PERSON_NOUN.get(n2.low)!;
        const words = [...mods.filter((x) => !/^(?:very|same|own|other)$/.test(x)), ...toks.slice(j, h + 1).map((x) => x.low + (x.poss ? "'s" : ''))].join(' ');
        const own = /^(?:his|her|my|their|our)$/.test(det) ? det + ' ' : '';
        const who = tag ? this.noun(n2.low, own && KIN.has(n2.low) ? words : words, r.sec) : -1;
        const known = who >= 0 && !this.book.people[who]!.noun;
        if (who >= 0) this.seen[r.sec]!.set(j, { who, sec: r.sec, a: i, b: h + 1 });
        return { kind: known ? 'who' : 'noun', who, g: code[0] === 'm' ? 'm' : code[0] === 'f' ? 'f' : who >= 0 ? this.book.people[who]!.lean : '', a: i, b: h + 1, noun: n2.low, voice: n2.low === 'voice' || undefined };
      }
      if (PREP.has(t.low) || SAY.has(t.low) || GESTURE.has(t.low) || AUX.test(t.low) || /^(?:and|or|but|who|it|he|she|that|which|when|if|as|so)$/.test(t.low)) break;
      mods.push(t.low);
      if (tag && det && t.poss) { mods.pop(); break; }
    }
    // "said the caterpillar": any noun, when it is the one who speaks
    if (tag && det && !/^(?:it|its)$/.test(det) && mods.length && mods.length <= 3) {
      const head = mods[mods.length - 1]!;
      if (/^(?:same|words?|thing|things|way|moment|time|next|last|first|name|truth|day|matter|word|sentence|door|room|hand|head|eyes|face)$/.test(head) || /(?:ly|ing|ed)$/.test(head)) return null;
      const who = this.noun(head, mods.join(' '), r.sec);
      this.seen[r.sec]!.set(i + 1, { who, sec: r.sec, a: i, b: i + 1 + mods.length });
      return { kind: 'noun', who, g: this.book.people[who]!.lean, a: i, b: i + 1 + mods.length, noun: head };
    }
    return null;
  }

  private nounSoon(r: Read, i: number): boolean {
    for (let k = i; k < i + 3; k++) { const t = r.toks[k]; if (!t?.word) return false; if (PERSON_NOUN.has(t.low)) return true; }
    return false;
  }

  /** "Anna's voice", "Anna's mother": the first is Anna, the second is not. */
  private owned(r: Read, m: Mention, tag: boolean): Ref | null {
    for (let k = m.b; k < m.b + 4; k++) {
      const t = r.toks[k];
      if (!t?.word || t.para !== r.toks[m.a]!.para) return null;
      if (VOICE_NOUN.has(t.low)) return { kind: 'who', who: m.who, g: this.book.people[m.who]!.lean, a: m.a, b: k + 1, voice: true };
      if (KIN.has(t.low) || PERSON_NOUN.has(t.low)) {
        const code = PERSON_NOUN.get(t.low) ?? '--';
        const ap = this.at[r.sec]!.get(k + 1);
        if (ap) return { kind: 'who', who: ap.who, g: this.book.people[ap.who]!.lean, a: m.a, b: ap.b };
        const words = this.book.people[m.who]!.name + "'s " + t.low;
        return { kind: 'noun', who: tag ? this.noun(t.low, words, r.sec) : -1, g: code[0] === 'm' ? 'm' : code[0] === 'f' ? 'f' : '', a: m.a, b: k + 1, noun: t.low };
      }
      if (PREP.has(t.low) || SAY.has(t.low)) return null;
    }
    return null;
  }

  /** The person spoken to: "said Anna to Tom", "she told him". */
  private to(r: Read, from: number, para: number): Ref | null {
    for (let k = from; k < from + 6; k++) {
      const t = r.toks[k];
      if (!t || t.para !== para || t.sp >= 0 || (!t.word && t.w !== ',')) return null;
      if (t.low === 'to' || t.low === 'of') return this.ref(r, k + 1, false);
    }
    return null;
  }

  /** Does the word at token i say that someone speaks? */
  private speaks(r: Read, i: number): boolean {
    const x = r.toks[i];
    if (!x) return false;
    if (SAY.has(x.low)) return true;
    if (TO_SAY.has(x.low)) return r.toks[i - 1]?.low === 'to' && !/^(?:nothing|the|a)$/.test(r.toks[i + 1]?.low ?? '');
    return /^(?:joined|struck|chimed|butted)$/.test(x.low) && r.toks[i + 1]?.low === 'in';
  }

  /** The tag that follows a speech, from its first token. */
  tagAfter(r: Read, i: number, comma: boolean): Tag | null {
    const { toks } = r;
    let k = i, t = toks[k];
    if (!t) return null;
    const para = t.para;
    const live = (x: Tok | undefined): boolean => !!x && x.para === para && x.sp < 0;
    if (live(t) && /^(?:,|-{2,}|\u2014|\u2013)$/.test(t.w)) t = toks[++k];
    if (!live(t) || !t.word) return null;
    const verbAt = (x: Tok): 'say' | 'gesture' | null => (this.speaks(r, toks.indexOf(x, k)) ? 'say' : GESTURE.has(x.low) && comma ? 'gesture' : null);
    // said Anna / came Anna's voice / was the porter's answer
    let v = verbAt(t);
    const come = /^(?:came|was|is|comes|rang)$/.test(t.low);
    if (v || come) {
      let j = k + 1;
      while (live(toks[j]) && toks[j]!.word && (PHRASE_VERB.test(toks[j]!.low) || /ly$/.test(toks[j]!.low)) && !this.at[r.sec]!.has(j)) j++;
      const ref = this.ref(r, j, true);
      if (ref && (v || ref.voice) && ref.kind !== 'they') return { ref, how: come ? 'voice' : v!, verb: t.low, at: k, to: this.to(r, ref.b, para), after: true };
      if (come) v = null;
    }
    // Anna said / she said / the porter, smiling, said
    let j = k;
    while (live(toks[j]) && toks[j]!.word && !this.at[r.sec]!.has(j) && (/^(?:and|but|then|so|here|at|this|last|now|thus|as|for|a|the|moment|once|again|finally|suddenly)$/.test(toks[j]!.low) || /ly$/.test(toks[j]!.low)) && !this.ref(r, j, false) && j < k + 4) j++;
    let ref = this.ref(r, j, false);
    let loose = false;
    if (!ref) { ref = this.verbSoon(r, j, para) ? this.ref(r, j, true) : null; loose = true; }
    if (!ref || ref.kind === 'they') return null;
    let gestureAt = -1;
    let commas = 0;
    for (let n = ref.b; n < ref.b + 14; n++) {
      const x = toks[n];
      if (!live(x)) break;
      if (!x.word) { if (x.w === ',' && commas < 2) { commas++; continue; } break; }
      // "at the thought of it", "her answer": a noun here, no verb.
      if (/^(?:thought|answer|reply|whisper|shout|cry|scream|murmur|answers|replies|cries|murmurs|whispers|shouts|call|calls|remark|remarks)$/.test(x.low) && /^(?:the|a|an|his|her|my|their|its|this|that|no|any)$/.test(toks[n - 1]!.low)) continue;
      const how = verbAt(x);
      if (how === 'say' && n < ref.b + (commas ? 14 : 7)) {
        if (commas === 1 && !this.backAfterComma(toks, n)) break;
        if (ref.kind === 'noun' && ref.who < 0) { const again = this.ref(r, j, true); if (again) ref = again; }
        return { ref, how, verb: x.low, at: n, to: this.to(r, n + 1, para) ?? this.told(r, n), after: true };
      }
      if (how === 'gesture' && gestureAt < 0 && n < ref.b + 3) gestureAt = n;
      if (/^(?:and|but|who|which|that|when|while|as|because|if)$/.test(x.low) && !commas) break;
    }
    if (loose && gestureAt < 0) return null;
    if (gestureAt >= 0) return { ref: ref.kind === 'noun' && ref.who < 0 ? this.ref(r, j, true) ?? ref : ref, how: 'gesture', verb: toks[gestureAt]!.low, at: gestureAt, to: null, after: true };
    return null;
  }
  /** "Anna, turning round, said": the verb stands right after the second comma. "Anna rose, said": after the first. */
  private backAfterComma(toks: Tok[], n: number): boolean { return toks[n - 1]!.w === ',' || AUX.test(toks[n - 1]!.low) || /ly$/.test(toks[n - 1]!.low); }
  private told(r: Read, n: number): Ref | null { return /^(?:told|asked|informed|assured|reminded|warned|advised|answered)$/.test(r.toks[n]!.low) ? this.ref(r, n + 1, false) : null; }
  private verbSoon(r: Read, i: number, para: number): boolean {
    for (let k = i; k < i + 6; k++) { const t = r.toks[k]; if (!t || t.para !== para || t.sp >= 0 || !t.word) return false; if (SAY.has(t.low)) return true; if (PREP.has(t.low) && k > i + 3) return false; }
    return false;
  }

  /** The tag that leads into a speech: the words from the last stop up to token `end`. */
  tagBefore(r: Read, from: number, end: number): Tag | null {
    const { toks } = r;
    let last = end - 1;
    if (last < from) return null;
    const mark = toks[last]!.w;
    const leads = /^(?:,|:|-{2,}|\u2014|\u2013)$/.test(mark);
    let s = last;
    if (/^[.!?\u2026]$/.test(mark)) s--;
    while (s >= from && !/^(?:[.!?;\u2026]|\.{2,})$/.test(toks[s]!.w) && toks[s]!.sp < 0) s--;
    s++;
    while (last >= s && !toks[last]!.word) last--;
    if (last < s) return null;
    const dist0 = (v: number): number => last - v;
    // The last verb of speech near the end of the clause.
    for (let v = last; v >= s; v--) {
      const x = toks[v]!;
      const voiced = VOICE_NOUN.has(x.low) && dist0(v) <= 2;
      if (!(this.speaks(r, v) || (SAYING.has(x.low) && v > s) || voiced) || this.at[r.sec]!.has(v)) continue;
      const dist = last - v;
      if (!leads && dist > 3) break;
      if (dist > 14) break;
      if (x.low === 'thought' && toks[v - 1] && /^(?:the|a|his|her|my|that|this)$/.test(toks[v - 1]!.low)) continue;
      if (voiced) {
        // "Anna's only answer was": whose answer?
        for (let k = v - 1; k >= Math.max(s, v - 5); k--) {
          const m = this.at[r.sec]!.get(k);
          if (m && toks[m.b - 1]!.poss) return { ref: { kind: 'who', who: m.who, g: this.book.people[m.who]!.lean, a: m.a, b: v + 1, voice: true }, how: 'voice', verb: x.low, at: v, to: null, after: false };
          if (/^(?:his|her|my)$/.test(toks[k]!.low)) return { ref: toks[k]!.low === 'my' ? { kind: 'I', who: this.me(r), g: '', a: k, b: v + 1 } : { kind: 'he', who: -1, g: toks[k]!.low === 'his' ? 'm' : 'f', a: k, b: v + 1 }, how: 'voice', verb: x.low, at: v, to: null, after: false };
        }
        if (!SAY.has(x.low)) continue;
      }
      const subj = this.subjectOf(r, s, v);
      if (subj) return { ref: subj, how: 'say', verb: x.low, at: v, to: this.to(r, v + 1, x.para) ?? this.told(r, v), after: false };
      // Then said Anna:
      const post = this.ref(r, v + 1, true);
      if (post && post.kind !== 'they') return { ref: post, how: 'say', verb: x.low, at: v, to: null, after: false };
      break;
    }
    if (!leads) return null;
    const subj = this.subjectOf(r, s, last + 1);
    return subj ? { ref: subj, how: 'lead', verb: '', at: last, to: null, after: false } : null;
  }

  /** The subject nearest before token v, inside its sentence. */
  private subjectOf(r: Read, s: number, v: number): Ref | null {
    let best: Ref | null = null, main: Ref | null = null;
    for (let k = s; k < v; k++) {
      const ref = this.subject(r, k, s, v);
      if (!ref) continue;
      best = ref;
      // "Anna saw what he was doing, turned, and said": he only stands in a clause inside hers.
      const p = k > s ? r.toks[k - 1]! : undefined;
      if (!main || !(p?.word && /^(?:what|that|which|who|when|as|while|if|because|how|where|though|before|after|until|till|since|than|whom|why)$/.test(p.low))) main = ref;
      k = ref.b - 1;
    }
    const p = r.toks[v - 1];
    return p && (/^(?:and|then|but|by)$/.test(p.low) || !p.word) && best && best.b < v - 1 ? main : best;
  }

  /** A person who does something at token k (not one something is done to). */
  private subject(r: Read, k: number, s: number, v: number): Ref | null {
    const { toks } = r, t = toks[k]!;
    if (!t.word || t.sp >= 0) return null;
    const p = k > s ? toks[k - 1]! : undefined;
    if (p?.word && !/^(?:and|then|but|when|while|as|because|that|if|before|after|until|since|so|where|though|once|now|here|for|thus|what|how|than|at|last|again)$/.test(p.low) && !/ly$/.test(p.low) && !SAY.has(p.low)) return null;
    const said = !!p && SAY.has(p.low);
    if (said && /^(?:told|asked|called|answered|reminded|warned)$/.test(p!.low)) return null;
    let ref = this.ref(r, k, false);
    if (!ref) return null;
    if (ref.kind === 'noun' && ref.who < 0) ref = this.ref(r, k, true) ?? ref;
    const n = toks[ref.b];
    if (p && !(p.low === 'for' && n?.low === 'to') && /^(?:for|at|than|after|before|since|as)$/.test(p.low) && (!n || !n.word || PREP.has(n.low))) return null;
    if (n && n.low === "'s") return null;
    return ref.b <= v ? ref : null;
  }

  /** Every doer in a stretch of telling. */
  doers(r: Read, from: number, to: number): Ref[] {
    const out: Ref[] = [];
    const { toks } = r;
    let s = from;
    for (let k = from; k < to; k++) {
      const t = toks[k]!;
      if (t.sp >= 0) { s = k + 1; continue; }
      if (/^(?:[.!?;\u2026]|\.{2,})$/.test(t.w)) { s = k + 1; continue; }
      const ref = this.subject(r, k, s, to);
      if (ref) { out.push(ref); k = ref.b - 1; if (out.length > 7) break; continue; }
      // "Anna's eyes filled": her doing, as far as a speech goes
      const m = this.at[r.sec]!.get(k);
      if (m) {
        if (m.role === 'poss' && (k === s || !toks[k - 1]!.word)) out.push({ kind: 'who', who: m.who, g: this.book.people[m.who]!.lean, a: m.a, b: m.b });
        k = m.b - 1;
      } else if ((k === s || !toks[k - 1]!.word) && /^(?:his|her)$/.test(t.low)) out.push({ kind: 'he', who: -1, g: t.low === 'his' ? 'm' : 'f', a: k, b: k + 1 });
      else if ((k === s || !toks[k - 1]!.word) && t.low === 'my') out.push({ kind: 'I', who: this.me(r), g: '', a: k, b: k + 1 });
    }
    return out;
  }
}

/** A stretch in quotation marks that nobody says: a title, a word held up, a so-called thing. */
export function heldUp(r: Read, para: number, sp: number, lo: number, hi: number, tagged: boolean): boolean {
  const p = r.page.paras[para]!, q = p.speech[sp]!, t = r.page.plain;
  if (q.open || q.carried) return false;
  const inner = t.slice(q.a, q.b).trim();
  if (!inner) return true;
  const words = inner.split(/\s+/).length;
  let any = false;
  for (let k = lo; k < hi && !any; k++) any = r.toks[k]!.word;
  if (!any) return !/[\p{L}\d]/u.test(inner);
  const before = t.slice(p.s, q.s).trimEnd(), after = t.slice(q.e, p.e).trimStart();
  if (!before) return false;
  const stop = /[.,!?\u2014\u2026-]$/.test(inner);
  // He called it "research."
  if (words <= 6 && /\b(?:called|calls?|calling|named|titled|entitled|termed|dubbed|labell?ed|known as|the words?|the phrase|the term|the so-called)(?: (?:it|him|her|them|this|that|me|us|himself|herself))?$/i.test(before) && !/[!?]$/.test(inner)) return true;
  if (tagged && (stop || /[,:]$/.test(before))) return false;
  if (/[.!?:\u201d"]$/.test(before) && (stop || !after)) return false;
  if (/,$/.test(before) && stop) return false;
  if (/[!?]$/.test(inner)) return false;
  if (words <= 8 && /[\p{L}\d;]$/u.test(before) && !stop) return true;
  if (words <= 4 && /^[\p{Ll}]/u.test(after) && /[\p{L}\d]$/u.test(before)) return true;
  return words <= 5 && !stop && /^[\p{Ll}\p{L}]/u.test(after) && !/[,:]$/.test(before);
}

export { THINK };

/** Every turn of speech in the book, in order. */
export function turnsOf(book: Book, teller: number[]): { rd: Reader; turns: Turn[]; held: Set<string> } {
  const rd = new Reader(book, teller), turns: Turn[] = [], held = new Set<string>();
  for (const r of book.reads) {
    const { toks, start, page } = r, ments = book.mentions[r.sec]!, of = book.of[r.sec]!;
    let gap = 9, any = false;
    page.paras.forEach((p, i) => {
      if (p.kind === 'heading' || p.kind === 'break') { gap = 9; return; }
      // Everyone the telling points at by a noun is wanted before the lines are given out.
      if (!p.speech.length) { if (gap < 9) gap = Math.min(8, gap + 1); if (p.kind === 'prose') rd.doers(r, start[i]!, start[i + 1]!); return; }
      const lo = start[i]!, hi = start[i + 1]!;
      // token ranges of each speech
      const span: [number, number][] = p.speech.map(() => [hi, hi]);
      for (let k = lo; k < hi; k++) { const s = toks[k]!.sp; if (s >= 0) { const x = span[s]!; if (x[0] === hi && x[1] === hi) x[0] = k; x[1] = k + 1; } }
      const tags = p.speech.map((q, s) => {
        const [a, b] = span[s]!;
        const inner = page.plain.slice(q.a, q.b).trimEnd();
        const comma = /[,!?\u2014\u2026-]$/.test(inner);
        let tag = b < hi && toks[b]!.sp < 0 ? rd.tagAfter(r, b, comma) : null;
        const prevEnd = s ? span[s - 1]![1] : lo;
        const before = a > prevEnd ? rd.tagBefore(r, prevEnd, a) : null;
        // "She said, "Go," and Tom laughed": the words that lead in win when they end in a comma or a colon.
        if (before && (!tag || (before.how === 'say' && /[,:]/.test(toks[a - 1]!.w) && s > 0 === false))) tag = before;
        return tag;
      });
      // The paragraph before may lead in: "Then he turned and said:"
      if (!tags[0] && span[0]![0] === lo && i > 0) {
        const was = page.paras[i - 1]!;
        if (was.kind === 'prose' && /[:,]$/.test(page.plain.slice(was.s, was.e).trimEnd()) && toks[lo - 1]!.sp < 0) {
          let f = start[i - 1]!;
          for (let k = f; k < lo; k++) if (toks[k]!.sp >= 0) f = k + 1;
          tags[0] = rd.tagBefore(r, f, lo);
        }
      }
      const live: number[] = [];
      p.speech.forEach((_, s) => {
        if (heldUp(r, i, s, lo, hi, !!tags[s] && tags[s]!.how !== 'lead') && !(p.speech.length > 1 && span[s]![0] === lo)) held.add(r.sec + ':' + i + ':' + s);
        else live.push(s);
      });
      if (!live.length) { if (gap < 9) gap = Math.min(8, gap + 1); return; }
      // One turn, unless two tags name two people.
      const groups: { sp: number[]; tag: Tag | null }[] = [];
      for (const s of live) {
        const tag = tags[s]!, cur = groups[groups.length - 1];
        const strong = tag && (tag.how === 'say' || tag.how === 'voice');
        if (cur && !(strong && cur.tag && (cur.tag.how === 'say' || cur.tag.how === 'voice') && differ(cur.tag.ref, tag.ref))) {
          cur.sp.push(s);
          if (tag && (!cur.tag || rank(tag) > rank(cur.tag))) cur.tag = tag;
        } else groups.push({ sp: [s], tag });
      }
      groups.forEach((g, n) => {
        const a0 = n ? span[g.sp[0]!]![0] : lo, z0 = n + 1 < groups.length ? span[groups[n + 1]!.sp[0]!]![0] : hi;
        const s0 = span[g.sp[0]!]![0];
        const before = n ? [] : rd.doers(r, a0, s0), after = rd.doers(r, span[g.sp[0]!]![1], z0);
        // "A man at the bar looked up. "Congratulations," he said.": he is that man.
        const lead = before[0];
        if (lead?.kind === 'noun' && lead.who < 0 && (!g.tag || (g.tag.ref.kind === 'he' && (!lead.g || lead.g === g.tag.ref.g))) && !before.some((x) => x.kind === 'who')) { const x = rd.ref(r, lead.a, true); if (x && x.kind === lead.kind) lead.who = x.who; }
        const calls: number[] = [], named: number[] = [], others: number[] = [];
        let self = -1, callSex: G = '';
        const prior = turns[turns.length - 1], asked = !!prior && !n && gap <= 1 && prior.sec === r.sec && /\b(?:your name|who are you|who's there|who is (?:it|that|this|there))\b/i.test(page.plain.slice(page.paras[prior.para]!.s, page.paras[prior.para]!.e));
        for (let k = of[i]!; k < of[i + 1]!; k++) {
          const m = ments[k]!;
          if (m.sp < 0) { if (m.a >= a0 && m.a < z0) others.push(m.who); continue; }
          if (!g.sp.includes(m.sp)) continue;
          if (m.call) calls.push(m.who); else named.push(m.who);
          const pre = toks.slice(Math.max(lo, m.a - 3), m.a).map((x) => x.low + (x.poss && !/s$/.test(x.low) ? "'s" : '')).join(' ');
          if (/(?:\bi am|\bi'm|my name is|name's|\bi , |\bthis is)$/.test(pre) && toks[m.a - 1]!.sp === m.sp && !toks[m.b - 1]!.poss) self = m.who;
          // "What's your name?" "Kofi." / "Grandpa? It's Kofi."
          const alone = (m.a === lo || toks[m.a - 1]!.sp !== m.sp || !toks[m.a - 1]!.word) && !toks[m.b]?.word;
          if (alone && asked && m.a - span[g.sp[0]!]![0] < 3) self = m.who;
          if (/(?:^|[^a-z'] )it's(?: only| me ,)?$/.test(pre) && !toks[m.b]?.word && (calls.length || callSex || /\b(?:hello|hi|hey)\b/i.test(page.plain.slice(p.s, toks[m.a]!.s)))) self = m.who;
        }
        for (const s of g.sp) for (let k = span[s]![0]; k < span[s]![1]; k++) {
          const w = toks[k]!.low, sex = CALL_M.has(w) ? 'm' : CALL_F.has(w) ? 'f' : '';
          if (sex && !toks[k]!.poss && isCall(r, k, k + 1)) { callSex = sex; const own = book.byForm.get(sameTitle(w)); if (own && own > 0 && !calls.includes(own)) calls.push(own); }
          if ((sex || PERSON_NOUN.has(w)) && !toks[k]!.poss && !/^(?:sir|miss|madam)$/.test(w) && isCall(r, k, k + 1)) { const own = calledByNoun(book, w); if (own > 0 && !calls.includes(own)) calls.push(own); }
        }
        turns.push({ sec: r.sec, para: i, sp: g.sp, tag: g.tag, before, after, others, calls, named, callSex, self, gap: n ? 0 : any ? gap : 9, carried: !n && !!p.speech[g.sp[0]!]!.carried, first: n === 0, asks: /\?["\u201d\u2019'\u00bb]*$/.test(page.plain.slice(p.s, p.speech[g.sp[g.sp.length - 1]!]!.e)) });
        any = true;
        gap = 0;
      });
    });
  }
  nounSex(book, rd);
  voicesFound(book, rd, turns);
  return { rd, turns, held };
}

/** People the book calls by two names: whoever answers when "Toby" is called is Toby, though the telling says "Lord Marsh". */
export function sameByCalls(book: Book, turns: Turn[]): [number, number][] {
  const { people } = book;
  const near = new Map<number, Map<number, number>>(), all = new Map<number, number>(), says = new Map<number, number>();
  const by = (t: Turn | undefined): number => (t?.tag && t.tag.how !== 'lead' && t.tag.ref.who >= 0 && t.tag.ref.kind !== 'he' ? t.tag.ref.who : -1);
  turns.forEach((t, i) => {
    const a = by(t);
    if (a < 0) return;
    says.set(a, (says.get(a) ?? 0) + 1);
    const x = new Set<number>();
    if (i && turns[i - 1]!.sec === t.sec && t.gap <= 1 && by(turns[i - 1]) !== a) for (const c of turns[i - 1]!.calls) x.add(c);
    const n = turns[i + 1];
    if (n && n.sec === t.sec && n.gap <= 1 && by(n) !== a) for (const c of n.calls) x.add(c);
    for (const c of x) {
      if (c === a) { all.set(c, (all.get(c) ?? 0) + 1); continue; }
      all.set(c, (all.get(c) ?? 0) + 1);
      if (!near.has(c)) near.set(c, new Map());
      near.get(c)!.set(a, (near.get(c)!.get(a) ?? 0) + 1);
    }
  });
  const out: [number, number][] = [], used = new Set<number>();
  for (const [c, m] of near) {
    const [a, n] = [...m].sort((x, y) => y[1] - x[1])[0]!;
    const p = people[c]!, q = people[a]!;
    if (used.has(a) || used.has(c) || n < 3 || n < 0.6 * all.get(c)! || (p.lean && q.lean && p.lean !== q.lean) || (p.known && q.known)) continue;
    // A name with speeches of its own is someone else.
    if ((says.get(c) ?? 0) > 0.1 * n || KIN.has(p.forms[0]?.words[0] ?? '')) continue;
    if ([...p.last].some((l) => q.last.size && !q.last.has(l))) continue;
    out.push([a, c]);
    used.add(a); used.add(c);
  }
  return out;
}

/** Is the tag as plain as tags come: name and verb side by side, and right beside the speech? */
export function isPlain(r: Read, t: Turn): boolean {
  const { tag } = t;
  if (!tag || tag.how !== 'say' || (tag.ref.b !== tag.at && tag.at + 1 !== tag.ref.a)) return false;
  const a = Math.min(tag.ref.a, tag.at), b = Math.max(tag.ref.b, tag.at + 1), { toks } = r;
  const side = (k: number, step: number): boolean => { const x = toks[k]; return !!x && (x.sp >= 0 || (x.w === ',' && (toks[k + step]?.sp ?? -1) >= 0)); };
  if (tag.after) return side(a - 1, -1);
  const was = toks[a - 1];
  return side(b, 1) && (!was || was.para !== toks[a]!.para || was.sp >= 0 || /^[.!?\u2026]$/.test(was.w));
}

const rank = (t: Tag): number => ({ say: 3, voice: 3, gesture: 2, lead: 1 })[t.how] + (t.ref.kind === 'who' ? 0.5 : 0);
function differ(a: Ref, b: Ref): boolean {
  if (a.kind === 'I' || b.kind === 'I') return a.kind !== b.kind;
  if (a.who >= 0 && b.who >= 0) return a.who !== b.who;
  return !!a.g && !!b.g && a.g !== b.g;
}
