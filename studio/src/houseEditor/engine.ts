/**
 * Part 2: The reading engine — scenes, events, deterministic book-order ledger replay,
 * per-check manifest switches, and second-opinion merging.
 *
 * A trained model produces events; pure code here checks the events.
 * No model decides that something is a plot hole.
 */

import {
  type CovenantMatchEntry,
  type SceneSlice,
  countWords,
  parseBlocksAndScenes,
  whoIs,
} from './text.ts';
import {
  type CovenantCharacter,
  type Flag,
  type MetaHouseEditor,
  type SectionInput,
  makeCovenantRef,
} from './store.ts';
import {
  type SceneCache,
  EVENT_FORMAT_VERSION,
  fingerprintScene,
} from './cache.ts';

// ------------------------------------------------------------------ Part 2.2 Types

export type Change =
  | 'has'
  | 'puts down'
  | 'gives'
  | 'hurt'
  | 'healed'
  | 'sits'
  | 'stands'
  | 'lies down'
  | 'arrives'
  | 'leaves'
  | 'learns'
  | 'tells';

export interface Mention {
  text: string;
  s: number;
  e: number;
  person: string | null; // Covenant id, or null: unclear
}

export interface SceneEvent {
  s: number; // sentence start within the scene
  e: number; // sentence end within the scene
  change: Change;
  when: 'now' | 'earlier' | 'only said';
  who: Mention | null;
  what: Mention | null;
  to: Mention | null;
  p: number; // confidence 0..1
}

export type PassageKind =
  | 'dialogue'
  | 'action'
  | 'thought'
  | 'backstory'
  | 'summary'
  | 'description'
  | 'other';

export interface Passage {
  s: number;
  e: number;
  weather: boolean;
  p: number;
  kind: PassageKind;
}

export interface SpeakerTag {
  s: number;
  e: number;
  person: string | null;
  p: number;
}

export interface SceneReading {
  events: SceneEvent[];
  passages: Passage[];
  speakers: SpeakerTag[];
}

export interface FilterJudgement {
  verdict: 'cut' | 'keep' | 'not one';
  cutProb: number;
}

/**
 * The single interface behind which a trained local model (or a hand-written test fake) sits.
 */
export interface SceneReader {
  revision: string;
  readScene(sceneText: string, characters: CovenantCharacter[]): Promise<SceneReading>;
  judgeFilter?(
    beforeSentence: string | null,
    sentence: string,
    word: string,
  ): Promise<FilterJudgement>;
}

/** Per-check switches read from the model's manifest. All default to false. */
export interface CheckSwitches {
  object: boolean;
  injury: boolean;
  position: boolean;
  secret: boolean;
  voice: boolean;
  pacing: boolean;
  opening: boolean;
  filter: boolean;
}

export const ALL_CHECKS_OFF: CheckSwitches = {
  object: false,
  injury: false,
  position: false,
  secret: false,
  voice: false,
  pacing: false,
  opening: false,
  filter: false,
};

export interface BookSceneRef {
  sec: SectionInput;
  secIndex: number;
  scene: SceneSlice;
  fingerprint: string;
  tags: string[];
  reading: SceneReading;
}

export interface ReplayOptions {
  bookId?: string;
  sections: SectionInput[];
  characters: CovenantCharacter[];
  meta?: MetaHouseEditor;
  modelRevision: string;
  checks: Partial<CheckSwitches>;
  cutLine?: number | null;
}

const ARM_PART_WORDS = /\b(arm|arms|hand|hands|wrist|wrists|shoulder|shoulders)\b/i;
const LEG_PART_WORDS = /\b(leg|legs|foot|feet|ankle|ankles|knee|knees)\b/i;
const ARM_USE_RE = /\b(both hands|two-handed|two handed|both arms)\b/i;
const LEG_USE_RE = /\b(ran|sprinted|jumped|leapt|leaped|climbed|kicked)\b/i;
const NEGATION_BEFORE_RE = /\b(?:not|never|could\s+not|couldn['’]t|cannot|can['’]t|if|would|had|without|unable\s+to)\b[^.!?;,:]*$/i;

const LONG_TIME_SKIP_RE = /\b(?:weeks?\s+later|months?\s+later|years?\s+later|seasons?\s+later|the\s+following\s+(?:month|spring|summer|autumn|winter|year)|after\s+(?:three|four|five|six|seven|eight|several|many)\s+weeks|after\s+(?:a|two|three|several)\s+months|two\s+months\s+passed|weeks\s+passed|months\s+passed|a\s+year\s+passed)\b/i;

const LOST_OBJECT_VERBS_RE = /\b(lost|burned|burnt|broke|broken|smashed|shattered|threw\s+away|tossed\s+away|discarded|destroyed|sank|dropped\s+into\s+the\s+(?:sea|river|fire|well))\b/i;
const RETURN_OBJECT_VERBS_RE = /\b(found|recovered|retrieved|returned|handed\s+back|gave\s+back|bought\s+another|replaced|fetched|picked\s+up\s+a\s+new)\b/i;

const CONTRACTED_RE = /\b(?:i['’]m|i['’]ve|i['’]ll|i['’]d|you['’]re|you['’]ve|he['’]s|she['’]s|it['’]s|we['’]re|they['’]re|don['’]t|doesn['’]t|didn['’]t|can['’]t|couldn['’]t|won['’]t|wouldn['’]t|shouldn['’]t|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|haven['’]t|hasn['’]t|hadn['’]t)\b/gi;
const EXPANDED_RE = /\b(?:i\s+am|i\s+have|i\s+will|you\s+are|he\s+is|she\s+is|it\s+is|we\s+are|they\s+are|do\s+not|does\s+not|did\s+not|cannot|can\s+not|could\s+not|will\s+not|would\s+not|should\s+not|is\s+not|are\s+not|was\s+not|were\s+not|have\s+not|has\s+not|had\s+not)\b/gi;

function normalizeObjectName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^(?:the|a|an|his|her|their|my|your|our)\s+/, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function resolvePersonId(
  mention: Mention | null,
  characters: CovenantCharacter[],
): CovenantCharacter | null {
  if (!mention) return null;
  if (mention.person) {
    const byId = characters.find((c) => c.id === mention.person);
    if (byId) return byId;
  }
  // Never resolve unclear pronouns ("she", "he", "they") if person is null
  const matchEntries: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));
  const matched = whoIs(mention.text, matchEntries);
  if (!matched) return null;
  return characters.find((c) => c.id === matched.id) ?? null;
}

/**
 * Determines if a scene is mostly backstory (by word count or passage share).
 * Such scenes are skipped by the ledger (Part 2.3).
 */
export function isMostlyBackstory(reading: SceneReading): boolean {
  if (!reading.passages || reading.passages.length === 0) return false;
  let totalSpan = 0;
  let backstorySpan = 0;
  for (const p of reading.passages) {
    const len = Math.max(1, p.e - p.s);
    totalSpan += len;
    if (p.kind === 'backstory') backstorySpan += len;
  }
  return totalSpan > 0 && backstorySpan / totalSpan > 0.5;
}

function sceneTagsFor(sec: SectionInput, scene: SceneSlice): string[] {
  const cards = sec.sceneCards ?? [];
  const tags: string[] = [];
  for (const card of cards) {
    if (!Array.isArray(card.tags)) continue;
    const at = typeof card.at === 'number' ? card.at : 0;
    if ((at >= scene.s && at <= scene.e) || (scene.index === 0 && at < scene.s)) {
      for (const t of card.tags) {
        if (t && !tags.includes(t)) tags.push(t);
      }
    }
  }
  return tags;
}

/**
 * Splits a book into scenes, computes fingerprints, loads cached readings or runs `reader`,
 * saves each finished scene immediately, and prunes stale fingerprints.
 */
export async function readBookScenes(params: {
  bookId: string;
  sections: SectionInput[];
  characters: CovenantCharacter[];
  reader: SceneReader;
  cache: SceneCache<SceneReading>;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ scenes: BookSceneRef[]; completed: boolean }> {
  const matchEntries: CovenantMatchEntry[] = params.characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));

  const planned: Array<{
    sec: SectionInput;
    secIndex: number;
    scene: SceneSlice;
    fingerprint: string;
    tags: string[];
  }> = [];

  for (let si = 0; si < params.sections.length; si++) {
    const sec = params.sections[si];
    const { scenes } = parseBlocksAndScenes(sec.content ?? '');
    for (const sc of scenes) {
      const fp = await fingerprintScene(
        sc.raw,
        matchEntries,
        params.reader.revision,
        EVENT_FORMAT_VERSION,
      );
      planned.push({
        sec,
        secIndex: si,
        scene: sc,
        fingerprint: fp,
        tags: sceneTagsFor(sec, sc),
      });
    }
  }

  const results: BookSceneRef[] = [];
  const activeFingerprints = new Set<string>(planned.map((p) => p.fingerprint));
  let done = 0;

  for (const item of planned) {
    if (params.signal?.aborted) {
      return { scenes: results, completed: false };
    }
    let reading = await params.cache.get(params.bookId, item.fingerprint);
    if (!reading) {
      reading = await params.reader.readScene(item.scene.raw, params.characters);
      if (params.signal?.aborted) {
        // Save finished scene before exiting so resume loses zero work
        await params.cache.set(params.bookId, item.fingerprint, reading);
        return { scenes: results, completed: false };
      }
      await params.cache.set(params.bookId, item.fingerprint, reading);
    }
    results.push({ ...item, reading });
    done += 1;
    params.onProgress?.(done, planned.length);
  }

  await params.cache.pruneBook(params.bookId, activeFingerprints);
  return { scenes: results, completed: true };
}

/**
 * Part 2.3 & 2.4: Full deterministic replay from Chapter 1 Scene 1 across all scenes' events.
 * Every check is gated by its own switch in `options.checks`.
 */
export function replayLedger(
  bookScenes: BookSceneRef[],
  options: ReplayOptions,
): Flag[] {
  const switches: CheckSwitches = { ...ALL_CHECKS_OFF, ...options.checks };
  const flags: Flag[] = [];
  const rev = options.modelRevision;

  // Ledger state across the whole book
  interface ObjectLostState {
    ownerId: string;
    ownerName: string;
    objName: string;
    rawName: string;
    secTitle: string;
    reason: 'gave' | 'lost';
    toName?: string;
    possiblyReturned: boolean;
  }

  interface InjuryState {
    personId: string;
    personName: string;
    partGroup: 'arm' | 'leg';
    partText: string;
    secTitle: string;
  }

  // Track whether multiple distinct objects share the same base noun (e.g., "a knife" and "another knife")
  const objectOwnersCount = new Map<string, Set<string>>();
  const lostObjects = new Map<string, ObjectLostState>(); // `${ownerId}::${objName}`
  const activeInjuries = new Map<string, InjuryState>(); // `${personId}::${partGroup}`

  // Opening weather streak (Part 2.4)
  let weatherStreak = 0;

  // Secrets & voice notes from book meta for model-attributed speakers
  const secrets = options.meta?.secrets ?? [];
  const voiceNotes = options.meta?.voiceNotes ?? [];

  for (let idx = 0; idx < bookScenes.length; idx++) {
    const item = bookScenes[idx];
    const { sec, scene, reading, tags } = item;

    // --- 2.4 Opening check (weather streak) ---
    if (switches.opening && reading.passages.length > 0) {
      const firstPassage = reading.passages[0];
      if (firstPassage.weather) {
        weatherStreak += 1;
        if (weatherStreak === 3) {
          const absS = scene.s + firstPassage.s;
          const absE = scene.s + firstPassage.e;
          flags.push({
            id: `eng_opening_${sec.id}_${absS}`,
            kind: 'opening',
            key: `weather:${sec.id}:${absS}`,
            sec: sec.id,
            secTitle: sec.title,
            s: absS,
            e: absE,
            quote: scene.raw.slice(firstPassage.s, firstPassage.e).trim(),
            title: 'Three scenes in a row open on weather',
            detail: 'This is the third consecutive scene opening on weather. Is that meant?',
            basis: { rule: 'opening/2', modelRevision: rev },
          });
        }
      } else {
        weatherStreak = 0;
      }
    }

    // --- 2.4 Pacing check: scene tagged "chase" with >= 400 consecutive words of backstory/thought/description ---
    if (switches.pacing && tags.some((t) => t.trim().toLowerCase() === 'chase')) {
      let runWords = 0;
      let runStart = -1;
      let runEnd = -1;
      const slowKinds = new Set<PassageKind>(['backstory', 'thought', 'description']);
      let flaggedThisScene = false;

      for (const p of reading.passages) {
        if (slowKinds.has(p.kind)) {
          const pText = scene.raw.slice(p.s, p.e);
          if (runStart < 0) runStart = p.s;
          runEnd = p.e;
          runWords += countWords(pText);
          if (!flaggedThisScene && runWords >= 400) {
            flaggedThisScene = true;
            flags.push({
              id: `eng_pacing_${sec.id}_${scene.s + runStart}`,
              kind: 'pacing',
              key: `chase-slow:${sec.id}:${scene.index}`,
              sec: sec.id,
              secTitle: sec.title,
              s: scene.s + runStart,
              e: scene.s + runEnd,
              quote: scene.raw.slice(runStart, Math.min(runEnd, runStart + 220)).trim(),
              title: `${runWords} words of reflection inside a chase scene`,
              detail: 'This scene is tagged "chase", yet 400+ consecutive words are backstory, thought, or description. Intentional pause?',
              basis: { rule: 'pacing/2', modelRevision: rev },
            });
          }
        } else {
          runWords = 0;
          runStart = -1;
          runEnd = -1;
        }
      }
    }

    // --- Skip mostly-backstory scenes from ledger state changes (Part 2.3) ---
    if (isMostlyBackstory(reading)) {
      continue;
    }

    // Check if scene text indicates a long time skip (weeks/months/years), which clears injury warnings
    if (LONG_TIME_SKIP_RE.test(scene.clean)) {
      activeInjuries.clear();
    }

    // Per-scene position tracking (reset every scene!)
    const posture = new Map<string, 'sits' | 'stands' | 'lies down'>();
    const hasLeftScene = new Set<string>();

    // Track object return clues inside scene text
    for (const st of lostObjects.values()) {
      if (
        RETURN_OBJECT_VERBS_RE.test(scene.clean) &&
        new RegExp(`\\b${escapeRegExp(st.objName)}\\b`, 'i').test(scene.clean)
      ) {
        st.possiblyReturned = true;
      }
    }

    // --- Replay scene events in order ---
    const sortedEvents = [...reading.events].sort((a, b) => a.s - b.s);

    for (const ev of sortedEvents) {
      // Part 2.3: `only said` NEVER mutates state or triggers factual continuity errors
      if (ev.when === 'only said') continue;

      const whoChar = resolvePersonId(ev.who, options.characters);
      // Part 2.3: An event whose person is null (unclear) is skipped
      if (!whoChar) continue;

      const sentText = scene.raw.slice(ev.s, ev.e);
      const absS = scene.s + ev.s;
      const absE = scene.s + ev.e;

      // Part 2.3: `earlier` mutates ONLY `hurt` and `has`
      if (ev.when === 'earlier') {
        if (ev.change === 'hurt' && ev.what?.text) {
          const group = ARM_PART_WORDS.test(ev.what.text)
            ? 'arm'
            : LEG_PART_WORDS.test(ev.what.text)
              ? 'leg'
              : null;
          if (group) {
            activeInjuries.set(`${whoChar.id}::${group}`, {
              personId: whoChar.id,
              personName: whoChar.name,
              partGroup: group,
              partText: ev.what.text,
              secTitle: sec.title,
            });
          }
        } else if (ev.change === 'has' && ev.what?.text) {
          const norm = normalizeObjectName(ev.what.text);
          if (norm) {
            const owners = objectOwnersCount.get(norm) ?? new Set<string>();
            owners.add(whoChar.id);
            objectOwnersCount.set(norm, owners);
          }
        }
        continue;
      }

      // From here on, ev.when === 'now'
      if (ev.change === 'arrives') {
        hasLeftScene.delete(whoChar.id);
      } else if (ev.change === 'leaves') {
        hasLeftScene.add(whoChar.id);
        posture.delete(whoChar.id);
      }

      // --- 2.4 Position checks ---
      if (switches.position) {
        if (ev.change === 'sits' || ev.change === 'stands') {
          const prev = posture.get(whoChar.id);
          if (prev === ev.change) {
            flags.push({
              id: `eng_pos_${ev.change}_${whoChar.id}_${sec.id}_${absS}`,
              kind: 'position',
              key: `${whoChar.id}:${ev.change}:${sec.id}:${scene.index}`,
              sec: sec.id,
              secTitle: sec.title,
              s: absS,
              e: absE,
              quote: sentText.trim(),
              title:
                ev.change === 'sits'
                  ? `${whoChar.name} sits down twice in one scene`
                  : `${whoChar.name} stands up twice in one scene`,
              detail: `${whoChar.name} already ${ev.change === 'sits' ? 'sat down' : 'stood up'} earlier in this scene without changing position in between. Is that meant?`,
              basis: {
                rule: 'position/2',
                covenant: [makeCovenantRef(whoChar)],
                modelRevision: rev,
              },
            });
          }
          posture.set(whoChar.id, ev.change);
        } else if (ev.change === 'lies down') {
          posture.set(whoChar.id, 'lies down');
        }

        // Hands something over after leaving the scene
        if (ev.change === 'gives' && hasLeftScene.has(whoChar.id)) {
          flags.push({
            id: `eng_pos_left_${whoChar.id}_${sec.id}_${absS}`,
            kind: 'position',
            key: `${whoChar.id}:gave-after-leaving:${sec.id}:${scene.index}`,
            sec: sec.id,
            secTitle: sec.title,
            s: absS,
            e: absE,
            quote: sentText.trim(),
            title: `${whoChar.name} hands something over after leaving`,
            detail: `${whoChar.name} left this scene earlier and has not returned. Is that meant?`,
            basis: {
              rule: 'position/2',
              covenant: [makeCovenantRef(whoChar)],
              modelRevision: rev,
            },
          });
        }
      } else {
        if (ev.change === 'sits' || ev.change === 'stands' || ev.change === 'lies down') {
          posture.set(whoChar.id, ev.change);
        }
      }

      // --- 2.4 Object tracking & checks ---
      if (ev.what?.text) {
        const norm = normalizeObjectName(ev.what.text);
        if (norm) {
          if (ev.change === 'gives') {
            const toChar = resolvePersonId(ev.to, options.characters);
            lostObjects.set(`${whoChar.id}::${norm}`, {
              ownerId: whoChar.id,
              ownerName: whoChar.name,
              objName: norm,
              rawName: ev.what.text,
              secTitle: sec.title,
              reason: 'gave',
              toName: toChar?.name ?? ev.to?.text,
              possiblyReturned: false,
            });
            // If someone received it back, clear their lost record
            if (toChar) {
              lostObjects.delete(`${toChar.id}::${norm}`);
            }
          } else if (ev.change === 'puts down') {
            // Only mark lost if explicitly burned/lost/broken/thrown away; setting down is silent!
            if (LOST_OBJECT_VERBS_RE.test(sentText)) {
              lostObjects.set(`${whoChar.id}::${norm}`, {
                ownerId: whoChar.id,
                ownerName: whoChar.name,
                objName: norm,
                rawName: ev.what.text,
                secTitle: sec.title,
                reason: 'lost',
                possiblyReturned: false,
              });
            }
          } else if (ev.change === 'has') {
            const lostRec = lostObjects.get(`${whoChar.id}::${norm}`);
            const distinctOwners = objectOwnersCount.get(norm);
            const sharedNameAmbiguity = Boolean(distinctOwners && distinctOwners.size > 1);

            if (
              switches.object &&
              lostRec &&
              !lostRec.possiblyReturned &&
              !sharedNameAmbiguity
            ) {
              flags.push({
                id: `eng_obj_${whoChar.id}_${norm}_${sec.id}_${absS}`,
                kind: 'object',
                key: `${whoChar.id}:${norm}`,
                sec: sec.id,
                secTitle: sec.title,
                s: absS,
                e: absE,
                quote: sentText.trim(),
                title: `${whoChar.name} has the ${lostRec.rawName} again`,
                detail:
                  lostRec.reason === 'gave' && lostRec.toName
                    ? `${whoChar.name} gave the ${lostRec.rawName} to ${lostRec.toName} in ${lostRec.secTitle}. Is that meant?`
                    : `${whoChar.name} lost the ${lostRec.rawName} in ${lostRec.secTitle}. Is that meant?`,
                basis: {
                  rule: 'object/2',
                  covenant: [makeCovenantRef(whoChar)],
                  modelRevision: rev,
                },
              });
            }
            const owners = objectOwnersCount.get(norm) ?? new Set<string>();
            owners.add(whoChar.id);
            objectOwnersCount.set(norm, owners);
          }
        }
      }

      // --- 2.4 Injury tracking & checks ---
      if (ev.change === 'hurt' && ev.what?.text) {
        const group = ARM_PART_WORDS.test(ev.what.text)
          ? 'arm'
          : LEG_PART_WORDS.test(ev.what.text)
            ? 'leg'
            : null;
        if (group) {
          activeInjuries.set(`${whoChar.id}::${group}`, {
            personId: whoChar.id,
            personName: whoChar.name,
            partGroup: group,
            partText: ev.what.text,
            secTitle: sec.title,
          });
        }
      } else if (ev.change === 'healed') {
        if (ev.what?.text) {
          if (ARM_PART_WORDS.test(ev.what.text)) {
            activeInjuries.delete(`${whoChar.id}::arm`);
          } else if (LEG_PART_WORDS.test(ev.what.text)) {
            activeInjuries.delete(`${whoChar.id}::leg`);
          } else {
            activeInjuries.delete(`${whoChar.id}::arm`);
            activeInjuries.delete(`${whoChar.id}::leg`);
          }
        } else {
          activeInjuries.delete(`${whoChar.id}::arm`);
          activeInjuries.delete(`${whoChar.id}::leg`);
        }
      }

      // Check if an event uses an actively injured arm/leg
      if (switches.injury && ev.change !== 'hurt' && ev.change !== 'healed') {
        const armInj = activeInjuries.get(`${whoChar.id}::arm`);
        if (armInj) {
          const m = ARM_USE_RE.exec(sentText);
          if (m && !NEGATION_BEFORE_RE.test(sentText.slice(0, m.index))) {
            flags.push({
              id: `eng_inj_arm_${whoChar.id}_${sec.id}_${absS}`,
              kind: 'injury',
              key: `${whoChar.id}:arm`,
              sec: sec.id,
              secTitle: sec.title,
              s: absS,
              e: absE,
              quote: sentText.trim(),
              title: `${whoChar.name}'s ${armInj.partText} was hurt`,
              detail: `${whoChar.name} hurt their ${armInj.partText} in ${armInj.secTitle}. Is "${m[0]}" meant here?`,
              basis: {
                rule: 'injury/2',
                covenant: [makeCovenantRef(whoChar)],
                modelRevision: rev,
              },
            });
          }
        }
        const legInj = activeInjuries.get(`${whoChar.id}::leg`);
        if (legInj) {
          const m = LEG_USE_RE.exec(sentText);
          if (m && !NEGATION_BEFORE_RE.test(sentText.slice(0, m.index))) {
            flags.push({
              id: `eng_inj_leg_${whoChar.id}_${sec.id}_${absS}`,
              kind: 'injury',
              key: `${whoChar.id}:leg`,
              sec: sec.id,
              secTitle: sec.title,
              s: absS,
              e: absE,
              quote: sentText.trim(),
              title: `${whoChar.name}'s ${legInj.partText} was hurt`,
              detail: `${whoChar.name} hurt their ${legInj.partText} in ${legInj.secTitle}. Is "${m[0]}" meant here?`,
              basis: {
                rule: 'injury/2',
                covenant: [makeCovenantRef(whoChar)],
                modelRevision: rev,
              },
            });
          }
        }
      }
    }

    // Also scan scene sentences directly for injured character using injured limb even without an action event
    if (switches.injury && activeInjuries.size > 0) {
      for (const inj of activeInjuries.values()) {
        const ch = options.characters.find((c) => c.id === inj.personId);
        if (!ch) continue;
        const names = [ch.name, ...(ch.aliases ?? [])].filter(Boolean);
        const useRe = inj.partGroup === 'arm' ? ARM_USE_RE : LEG_USE_RE;
        const sentenceRe = /[^.!?\n]+[.!?]?/g;
        let sm: RegExpExecArray | null;
        while ((sm = sentenceRe.exec(scene.clean)) !== null) {
          const stText = sm[0];
          const hasName = names.some((n) =>
            new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(n)}(?![\\p{L}\\p{N}_])`, 'u').test(stText),
          );
          if (!hasName) continue;
          const m = useRe.exec(stText);
          if (!m) continue;
          if (NEGATION_BEFORE_RE.test(stText.slice(0, m.index))) continue;
          const absS = scene.s + sm.index;
          const absE = absS + stText.length;
          const dup = flags.some(
            (f) => f.kind === 'injury' && f.sec === sec.id && Math.abs(f.s - absS) < 4,
          );
          if (dup) continue;
          flags.push({
            id: `eng_inj_scan_${ch.id}_${sec.id}_${absS}`,
            kind: 'injury',
            key: `${ch.id}:${inj.partGroup}`,
            sec: sec.id,
            secTitle: sec.title,
            s: absS,
            e: absE,
            quote: scene.raw.slice(sm.index, sm.index + stText.length).trim(),
            title: `${ch.name}'s ${inj.partText} was hurt`,
            detail: `${ch.name} hurt their ${inj.partText} in ${inj.secTitle}. Is "${m[0]}" meant here?`,
            basis: {
              rule: 'injury/2',
              covenant: [makeCovenantRef(ch)],
              modelRevision: rev,
            },
          });
        }
      }
    }

    // --- 2.4 Model-attributed speakers for secret & voice checks ---
    if ((switches.secret || switches.voice) && reading.speakers.length > 0) {
      for (const sp of reading.speakers) {
        if (!sp.person) continue; // unclear speaker -> silent
        const ch = options.characters.find((c) => c.id === sp.person);
        if (!ch) continue;
        const lineText = scene.raw.slice(sp.s, sp.e);
        const absS = scene.s + sp.s;
        const absE = scene.s + sp.e;

        if (switches.secret) {
          for (const secret of secrets) {
            const knower = secret.knowers.find((k) => k.who === ch.id || k.name === ch.name);
            if (!knower) continue;
            // Check whether current position is before knower.learns
            let beforeLearns = true;
            if (knower.learns) {
              const learnSecIdx = options.sections.findIndex((s) => s.id === knower.learns!.sec);
              if (learnSecIdx >= 0) {
                if (item.secIndex > learnSecIdx) beforeLearns = false;
                else if (item.secIndex === learnSecIdx) {
                  const qAt = knower.learns.quote
                    ? options.sections[learnSecIdx].content.indexOf(knower.learns.quote)
                    : (knower.learns.at ?? 0);
                  if (qAt >= 0 && absS >= qAt) beforeLearns = false;
                }
              }
            }
            if (!beforeLearns) continue;
            const hitWord = secret.words.find((w) =>
              new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w)}(?![\\p{L}\\p{N}_])`, 'iu').test(lineText),
            );
            if (!hitWord) continue;
            flags.push({
              id: `eng_secret_${secret.id}_${ch.id}_${sec.id}_${absS}`,
              kind: 'secret',
              key: `${secret.id}:${ch.id}`,
              sec: sec.id,
              secTitle: sec.title,
              s: absS,
              e: absE,
              quote: lineText.trim(),
              title: `${ch.name} mentions "${secret.name}" early`,
              detail: `${ch.name} speaks of "${hitWord}" before learning about ${secret.name}. Should they know this here?`,
              basis: {
                rule: 'secret/2',
                covenant: [makeCovenantRef(ch)],
                modelRevision: rev,
              },
            });
          }
        }

        if (switches.voice) {
          const note = voiceNotes.find((n) => n.who === ch.id || n.name === ch.name);
          if (note) {
            if (note.contractions === 'always') {
              const exp = lineText.match(EXPANDED_RE);
              if (exp && exp.length > 0) {
                flags.push({
                  id: `eng_voice_exp_${ch.id}_${sec.id}_${absS}`,
                  kind: 'voice',
                  key: `${ch.id}:uncontracted:${exp[0].toLowerCase()}`,
                  sec: sec.id,
                  secTitle: sec.title,
                  s: absS,
                  e: absE,
                  quote: lineText.trim(),
                  title: `${ch.name} says "${exp[0]}" in full`,
                  detail: `Your voice note says ${ch.name} always shortens words. Is this full form meant?`,
                  basis: {
                    rule: 'voice/2',
                    covenant: [makeCovenantRef(ch)],
                    modelRevision: rev,
                  },
                });
              }
            } else if (note.contractions === 'never') {
              const con = lineText.match(CONTRACTED_RE);
              if (con && con.length > 0) {
                flags.push({
                  id: `eng_voice_con_${ch.id}_${sec.id}_${absS}`,
                  kind: 'voice',
                  key: `${ch.id}:contracted:${con[0].toLowerCase()}`,
                  sec: sec.id,
                  secTitle: sec.title,
                  s: absS,
                  e: absE,
                  quote: lineText.trim(),
                  title: `${ch.name} uses "${con[0]}"`,
                  detail: `Your voice note says ${ch.name} never shortens words. Is this contraction meant?`,
                  basis: {
                    rule: 'voice/2',
                    covenant: [makeCovenantRef(ch)],
                    modelRevision: rev,
                  },
                });
              }
            }
            for (const w of note.neverSays) {
              if (!w.trim()) continue;
              const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w.trim())}(?![\\p{L}\\p{N}_])`, 'iu');
              if (re.test(lineText)) {
                flags.push({
                  id: `eng_voice_w_${ch.id}_${sec.id}_${absS}_${w.toLowerCase()}`,
                  kind: 'voice',
                  key: `${ch.id}:never-says:${w.toLowerCase()}`,
                  sec: sec.id,
                  secTitle: sec.title,
                  s: absS,
                  e: absE,
                  quote: lineText.trim(),
                  title: `${ch.name} says "${w}"`,
                  detail: `Your voice note lists "${w}" as a word ${ch.name} never says. Is that meant here?`,
                  basis: {
                    rule: 'voice/2',
                    covenant: [makeCovenantRef(ch)],
                    modelRevision: rev,
                  },
                });
              }
            }
          }
        }
      }
    }
  }

  return flags;
}

/**
 * Part 2.4 Filter check: runs only on filter flags already raised by Part 1 rules,
 * keeping those where the model says "cut" at or above `cutLine` and marking secondOpinion.
 * When `switches.filter` is false, returns the Part 1 filter flags untouched.
 */
export async function refineFilterFlags(params: {
  ruleFlags: Flag[];
  sections: SectionInput[];
  reader: SceneReader;
  enabled: boolean;
  cutLine: number | null;
}): Promise<Flag[]> {
  if (!params.enabled || !params.reader.judgeFilter || params.cutLine == null) {
    return params.ruleFlags;
  }

  const out: Flag[] = [];
  for (const f of params.ruleFlags) {
    if (f.kind !== 'filter') {
      out.push(f);
      continue;
    }
    const word = typeof f.meta?.word === 'string' ? f.meta.word : f.key;
    const judge = await params.reader.judgeFilter(null, f.quote, word);
    if (judge.verdict === 'cut' && judge.cutProb >= params.cutLine) {
      out.push({
        ...f,
        secondOpinion: true,
        basis: {
          ...f.basis,
          modelRevision: params.reader.revision,
        },
      });
    }
  }
  return out;
}

/**
 * Part 2.4 Second opinion: merges rule flags and engine flags.
 * When both a rule and a trained skill flag the same passage & kind, marks `secondOpinion = true`
 * so `pick()` ranks it first within its kind without duplicating the card.
 */
export function mergeRuleAndEngineFlags(ruleFlags: Flag[], engineFlags: Flag[]): Flag[] {
  const merged = ruleFlags.map((f) => ({ ...f }));

  for (const ef of engineFlags) {
    const matchIdx = merged.findIndex(
      (rf) =>
        rf.kind === ef.kind &&
        rf.sec === ef.sec &&
        Math.abs(rf.s - ef.s) <= 20,
    );
    if (matchIdx >= 0) {
      merged[matchIdx] = {
        ...merged[matchIdx],
        secondOpinion: true,
        basis: {
          ...merged[matchIdx].basis,
          modelRevision: ef.basis.modelRevision ?? merged[matchIdx].basis.modelRevision,
        },
      };
    } else {
      merged.push(ef);
    }
  }

  return merged;
}
