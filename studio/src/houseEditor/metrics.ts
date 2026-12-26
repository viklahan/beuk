/**
 * Phase 5 — Experimental metrics (strictly OFF by default, counts & shares only).
 *
 * Conditions enforced in code:
 *  - Never enabled unless BookEditorSettings.experimentalMetrics === true.
 *  - Clearly labelled experimental, and NEVER called "depth".
 *  - NEVER emits a 1–10 score or character verdict.
 *  - Every single item states its plain definition, exact formula, sample size, value,
 *    and the exact passages counted.
 *  - Unmeasurable proxies ("subtext", "friction") are deliberately omitted.
 */

import {
  type CovenantMatchEntry,
  countWords,
  findCharacterMentions,
} from './text.ts';
import {
  type CovenantCharacter,
  type ExperimentalMetricItem,
  type ExperimentalMetricsReport,
  type FlagPassageRef,
  type VoiceProfileRow,
} from './store.ts';
import {
  type ParsedSection,
  findNamedSpeakerNearSpeech,
} from './continuity.ts';

const ACTIVE_ACTION_RE = /^\s*(?:,[^,]{1,30},\s*)?(?:slowly\s+|quickly\s+|quietly\s+|suddenly\s+|gently\s+)?(?:walked|ran|stepped|turned|opened|closed|shut|lifted|carried|grabbed|held|pulled|pushed|drew|struck|climbed|crossed|entered|left|spoke|asked|replied|answered|shouted|whispered|wrote|signed|locked|unlocked|handed|took|gave|cut|lit|threw|caught|dropped|nodded|shook)\b/i;

const INTERIORITY_VERB_RE = /^\s*(?:,[^,]{1,30},\s*)?(?:quietly\s+|suddenly\s+|still\s+|briefly\s+)?(?:thought|wondered|remembered|recalled|realised|realized|knew|felt|hoped|feared|wished|doubted|suspected|decided|noticed)\b/i;

export function computeExperimentalMetrics(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  voices: VoiceProfileRow[],
): ExperimentalMetricsReport {
  const items: ExperimentalMetricItem[] = [];
  if (characters.length === 0) {
    return {
      experimental: true,
      label: 'Experimental character counts (not a score)',
      note: 'Shown strictly as plain counts and shares with their formulas and passages. No 1–10 score is computed.',
      items,
    };
  }

  const matchEntries: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));

  const stats = new Map<
    string,
    {
      char: CovenantCharacter;
      narrationMentions: number;
      activeVerbHits: number;
      activePassages: FlagPassageRef[];
      interiorityHits: number;
      interiorityPassages: FlagPassageRef[];
      speechWords: number;
      speechPassages: FlagPassageRef[];
    }
  >();

  for (const c of characters) {
    stats.set(c.id, {
      char: c,
      narrationMentions: 0,
      activeVerbHits: 0,
      activePassages: [],
      interiorityHits: 0,
      interiorityPassages: [],
      speechWords: 0,
      speechPassages: [],
    });
  }

  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      if (sent.containerKind === 'verse') continue;
      const narr = sec.narration.slice(sent.s, sent.e);
      if (!narr.trim()) continue;
      const mentions = findCharacterMentions(narr, matchEntries);
      for (const m of mentions) {
        const rec = stats.get(m.entry.id);
        if (!rec) continue;
        rec.narrationMentions += 1;
        const after = narr.slice(m.e);
        if (/^['’]s\b/.test(after)) continue;

        const ref: FlagPassageRef = {
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
        };

        if (ACTIVE_ACTION_RE.test(after)) {
          rec.activeVerbHits += 1;
          if (rec.activePassages.length < 12) rec.activePassages.push(ref);
        }
        if (INTERIORITY_VERB_RE.test(after)) {
          rec.interiorityHits += 1;
          if (rec.interiorityPassages.length < 12) rec.interiorityPassages.push(ref);
        }
      }
    }

    for (const sp of sec.speech) {
      const block = sec.blocks[sp.blockIndex];
      if (!block) continue;
      const speaker = findNamedSpeakerNearSpeech(sp, block, characters);
      if (!speaker || !speaker.who) continue;
      const rec = stats.get(speaker.who);
      if (!rec) continue;
      rec.speechWords += countWords(sp.inner);
      if (rec.speechPassages.length < 12) {
        const sent = sec.sentences.find((st) => sp.s >= st.s && sp.s < st.e);
        rec.speechPassages.push({
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent ? sent.s : sp.s,
          e: sent ? sent.e : sp.e,
          quote: sent ? sent.raw : sp.text,
        });
      }
    }
  }

  // Book median speaker sentence length for transparent cadence spread
  const speakerAvgLens = voices
    .map((v) => v.avgSentenceWords ?? 0)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);
  const medianSpeakerLen =
    speakerAvgLens.length > 0
      ? speakerAvgLens[Math.floor(speakerAvgLens.length / 2)]
      : 0;

  for (const rec of stats.values()) {
    if (rec.narrationMentions > 0) {
      items.push({
        id: `exp_active_${rec.char.id}`,
        name: 'Active-verb share in narration',
        characterId: rec.char.id,
        characterName: rec.char.name,
        plainDefinition: `Share of ${rec.char.name}'s narration mentions immediately followed by a physical or speech action verb.`,
        formula: 'active_verb_mentions / total_narration_mentions',
        sampleSize: rec.narrationMentions,
        value: Math.round((rec.activeVerbHits / rec.narrationMentions) * 1000) / 1000,
        unit: 'share',
        passages: rec.activePassages,
      });

      items.push({
        id: `exp_interior_${rec.char.id}`,
        name: 'Interiority-verb share in narration',
        characterId: rec.char.id,
        characterName: rec.char.name,
        plainDefinition: `Share of ${rec.char.name}'s narration mentions immediately followed by an explicit thought or perception verb (thought, wondered, remembered, felt, knew, etc.).`,
        formula: 'interiority_verb_mentions / total_narration_mentions',
        sampleSize: rec.narrationMentions,
        value: Math.round((rec.interiorityHits / rec.narrationMentions) * 1000) / 1000,
        unit: 'share',
        passages: rec.interiorityPassages,
      });
    }

    const v = voices.find((row) => row.who === rec.char.id);
    if (v && (v.passages ?? 0) > 0) {
      items.push({
        id: `exp_speech_words_${rec.char.id}`,
        name: 'Attributed speech words',
        characterId: rec.char.id,
        characterName: rec.char.name,
        plainDefinition: `Total words spoken by ${rec.char.name} in passages where the text names the speaker beside the quote (median speaker sentence length across book: ${medianSpeakerLen} words).`,
        formula: 'sum(words_in_attributed_quotes)',
        sampleSize: v.passages ?? 0,
        value: rec.speechWords,
        unit: 'count',
        passages: rec.speechPassages,
      });
    }
  }

  return {
    experimental: true,
    label: 'Experimental character counts (not a score)',
    note: 'Shown strictly as plain counts and shares with their formulas, sample sizes, and counted passages. No 1–10 score is computed; unmeasurable proxies such as subtext or friction are omitted.',
    items,
  };
}
