/* The script as the maker works it: each line cut into pieces one voice can say in one breath of work, each piece under
   a key made from all that decides its sound (engine, words, voice, seed). The key is why a changed line, or a changed
   voice, records again only what it must. */
import { hash } from './hash';
import { letters, type BookPlan } from './plan';
import type { Piece } from './master';
import type { Given } from './casting';
import type { Line, Script } from './types';
import { voiceEngine } from './voice/engine';

export type Ask = { key: string; /** what the writer's "again" is counted under */ same: string; text: string; voice: string; seed: number; fine: boolean };
export type FileWork = { id: string; pieces: Piece[]; asks: Ask[]; /** the first piece of each line, by line id */ lineAt: Map<string, number>; /** letters to speak, for the clock */ letters: number };

const CUTS = [/(?<=[,;:\u2014]["'\u201d\u2019]?)\s+/u, /\s+/u];
/** Cut at commas, then between words, so that no piece is longer than `max`. */
function cutLong(s: string, max: number, level = 0): string[] {
  if (s.length <= max) return s ? [s] : [];
  if (level === CUTS.length) return s.match(new RegExp(`.{1,${max}}`, 'gsu'))!;
  const out: string[] = [];
  for (const p of s.split(CUTS[level]!).flatMap((x) => cutLong(x, max, level + 1))) {
    const last = out[out.length - 1];
    if (last !== undefined && last.length + 1 + p.length <= max) out[out.length - 1] = last + ' ' + p;
    else out.push(p);
  }
  return out;
}
/** Its sentences. An initial (J. Pike) or a title (Mrs. Lowe) ends none, nor a stop with a small letter after it (“Stop!” he said). */
function sentencesOf(s: string): string[] {
  const out: string[] = [];
  for (const p of s.split(/(?<=[.!?\u2026]["'\u201d\u2019)]*)\s+/u)) {
    const last = out[out.length - 1];
    if (last !== undefined && (/(?:^|[\s."'\u201c\u2018(])(?!I\.)(?:\p{Lu}|Mrs?|Ms|Dr|St|Prof|Capt|Sgt|Lt|Col|Gen|Rev)\.$/u.test(last) || /^["'\u201c\u2018(]*\p{Ll}/u.test(p))) out[out.length - 1] = last + ' ' + p;
    else out.push(p);
  }
  return out;
}
/** A sentence this short is said on its own: run together (“Seven. Eight. Nine.”), a voice swallows some of them. */
const SHORT = 3;
const isShort = (s: string): boolean => (s.match(/[\p{L}\p{N}'\u2019-]+/gu)?.length ?? 0) <= SHORT;
/** What one voice says in one breath of work: whole sentences together as far as `max` goes, a very short one alone. */
export function cutSpoken(text: string, max: number): string[] {
  const out: string[] = [];
  let open = false;
  for (const s of sentencesOf(text.replace(/\s+/g, ' ').trim())) {
    const alone = isShort(s);
    cutLong(s, max).forEach((p, i) => {
      const last = out[out.length - 1];
      if (last !== undefined && (i || (open && !alone)) && last.length + 1 + p.length <= max) out[out.length - 1] = last + ' ' + p;
      else out.push(p);
    });
    open = !alone;
  }
  return out;
}

/** The writer's pronunciation guide laid over what is said. */
export function sayAs(text: string, says: BookPlan['says']): string {
  for (const s of says) {
    const re = new RegExp('(?<![\\p{L}\\p{M}])' + s.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{M}])', 'giu');
    text = text.replace(re, () => s.as);
  }
  return text;
}

/** A line's own name, which holds while the rest of the chapter is edited: its words, and which one of the same it is. */
export function lineNames(section: string, lines: readonly Line[]): string[] {
  const n = new Map<string, number>();
  return lines.map((l) => {
    const k = `${section}:${hash(l.text.trim())}`, i = n.get(k) ?? 0;
    n.set(k, i + 1);
    return i ? `${k}:${i}` : k;
  });
}

/** Between two pieces of one line: a sentence's rest, or a comma's. */
const within = (text: string): number => (/[.!?\u2026]["'\u201d\u2019)]*$/.test(text) ? 320 : 120);

export function workOf(script: Script, plan: BookPlan, voices: Given, again: Record<string, number>, fine = false): FileWork[] {
  return script.sections.map((sec) => {
    const w: FileWork = { id: sec.id, pieces: [], asks: [], lineAt: new Map(), letters: 0 };
    for (const l of sec.lines) {
      const cuts = letters(l.spoken) ? cutSpoken(sayAs(l.spoken, plan.says), voiceEngine.maxChars).filter((x) => letters(x)) : [];
      w.lineAt.set(l.id, w.pieces.length);
      cuts.forEach((text, i) => {
        const voice = voices[l.who] ?? voices.narrator!;
        const same = hash(`${text}\n${voice}`), seed = (parseInt(same.slice(0, 7), 16) + (again[same] ?? 0) * 7919) >>> 0;
        const key = `${plan.book}:${hash(`${voiceEngine.version(fine)}\n${same}\n${seed}`)}`;
        w.asks.push({ key, same, text, voice, seed, fine });
        w.letters += letters(text);
        w.pieces.push({ key, as: l.as, pauseMs: i === cuts.length - 1 ? l.pauseAfterMs : within(text) });
      });
      // nothing to say (a break in the scene): its pause is added to the one before it
      if (!cuts.length && w.pieces.length) w.pieces[w.pieces.length - 1]!.pauseMs = Math.max(w.pieces[w.pieces.length - 1]!.pauseMs, l.pauseAfterMs);
    }
    return w;
  });
}
