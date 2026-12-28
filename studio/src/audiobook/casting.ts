/* Who gets which voice. The narrator first, then the people by how much they speak: each the free voice of their sex and
   age that sounds least like the voices already given. A voice once given stays theirs when the book changes. */
import { voiceEngine, type Voice } from './voice/engine';
import type { Cast } from './types';

export const NARRATOR = 'narrator';
const apart = (a: Voice, b: Voice): number => Math.hypot(...a.place.map((x, i) => x - (b.place[i] ?? 0)));

/** How badly a voice fits a person: 0 right, more is worse. A person nothing is known of may have any grown voice. */
function misfit(c: Cast, v: Voice): number {
  const child = c.age === 'child' || c.sex === 'girl' || c.sex === 'boy';
  if (child) {
    if (v.age !== 'child') return 4;
    return (c.sex === 'girl' && v.sex === 'boy') || (c.sex === 'boy' && v.sex === 'girl') ? 2 : 0;
  }
  if (v.age === 'child') return 5;
  if (c.sex !== 'unknown' && c.sex !== v.sex) return 6;
  if (c.age === 'unknown') return v.age === 'old' ? 1 : 0;
  return c.age === v.age ? 0 : (c.age === 'old') !== (v.age === 'old') ? 2 : 1;
}

export type Given = Record<string, string>;
/** `chosen`: the writer's own picks, never changed here. `given`: what an earlier run gave. */
export function castVoices(cast: readonly Cast[], chosen: Given = {}, given: Given = {}, voices: readonly Voice[] = voiceEngine.voices): Given {
  const byId = new Map(voices.map((v) => [v.id, v]));
  const out: Given = {}, used = new Map<string, number>();
  const take = (who: string, v: Voice): void => {
    out[who] = v.id;
    used.set(v.id, (used.get(v.id) ?? 0) + 1);
  };
  const people = cast.filter((c) => c.id !== NARRATOR).sort((a, b) => b.lines - a.lines || (a.id < b.id ? -1 : 1));
  const told = byId.get(chosen[NARRATOR] ?? '') ?? byId.get(given[NARRATOR] ?? '') ?? voices.find((v) => v.narrator) ?? voices[0]!;
  take(NARRATOR, told);
  for (const c of people) if (byId.has(chosen[c.id] ?? '')) take(c.id, byId.get(chosen[c.id]!)!);
  // voices that went to someone new since: whoever had one of these before makes way
  const picked = new Set(Object.entries(out).filter(([who, v]) => given[who] !== v).map(([, v]) => v));
  const held = new Set([...Object.values(out), ...people.map((c) => given[c.id])]);
  // in a crowd someone may hold a voice that fits only so-so: it stays theirs as long as no better one is free
  const fits = (c: Cast, v: Voice): boolean => misfit(c, v) < 2 || !voices.some((x) => !held.has(x.id) && misfit(c, x) < misfit(c, v));
  for (const c of people) {
    const v = byId.get(given[c.id] ?? '');
    // kept, shared or not, unless the book now says something else of the person, or the writer has given their voice to
    // another: one new person in a big cast must not move the others
    if (!out[c.id] && v && misfit(c, v) < 4 && fits(c, v) && !picked.has(v.id)) take(c.id, v);
  }
  for (const c of people) {
    if (out[c.id]) continue;
    let best = voices[0]!, score = -Infinity;
    for (const v of voices) {
      let near = 4;
      for (const id of used.keys()) near = Math.min(near, apart(v, byId.get(id)!) * (id === told.id ? 0.8 : 1));
      const s = near - 10 * misfit(c, v) - 6 * (used.get(v.id) ?? 0) - (v.id === told.id ? 6 : 0);
      if (s > score) (score = s), (best = v);
    }
    take(c.id, best);
  }
  return out;
}
