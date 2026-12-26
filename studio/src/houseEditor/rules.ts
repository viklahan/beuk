/**
 * Pure house editor rules engine: Part 0 baseline rules (repeat, opener, filter, voice, secret)
 * plus Part 1 extensions (1.4 basis, 1.5 filter cut builder, 1.6-1.17), and pick().
 */

import {
  blankSpeechInPlace,
  countWords,
  hashText,
  hasInlineMarkup,
  reads,
  tokenizeWords,
} from './text.ts';
import {
  type AlwaysDismissal,
  type CovenantCharacter,
  type Dismissal,
  type FilterCountRow,
  type Flag,
  type Kind,
  type LostAnchor,
  type ReadInput,
  type ReadOutput,
  type RunProvenance,
  type SecretMark,
  type VoiceNote,
  type VoiceProfileRow,
  isDismissed,
  makeCovenantRef,
} from './store.ts';
import {
  type ParsedSection,
  buildParsedSections,
  checkBeats,
  checkClock,
  checkDoubledPassages,
  checkGone,
  checkInjuries,
  checkLeftovers,
  checkMeetingTwice,
  checkObjects,
  checkRepeatedDescriptions,
  checkWeatherOpenings,
  computePacingCounts,
  computePresenceCounts,
  findNamedSpeakerNearSpeech,
  isBefore,
  matchVoiceNote,
  resolveAnchor,
} from './continuity.ts';
import {
  checkCalendarAndElapsed,
  checkHardRules,
  checkStatedAges,
  checkTravel,
} from './continuity2.ts';
import {
  RULE_PACK_REGISTRY,
  checkAnachronisms,
  checkPovSlips,
  checkSensitivityTerms,
  checkSetups,
  computeSensesCounts,
} from './packs.ts';
import { computeExperimentalMetrics } from './metrics.ts';

export const ENGINE_VERSION = '0.2.0-offline';

export const KINDS: readonly Kind[] = [
  'leftover',
  'secret',
  'hardRule',
  'object',
  'injury',
  'gone',
  'position',
  'met',
  'clock',
  'travel',
  'age',
  'pov',
  'setup',
  'anachronism',
  'sensitivity',
  'doubled',
  'voice',
  'opening',
  'beat',
  'described',
  'opener',
  'repeat',
  'pacing',
  'filter',
] as const;

/** Exact display/priority order: secrets & hard rules first, then declared continuity & arithmetic, then opt-in packs, then style cues. */
export const ORDER: Record<Kind, number> = {
  leftover: 0,
  secret: 1,
  hardRule: 2,
  object: 3,
  injury: 4,
  gone: 5,
  position: 6,
  met: 7,
  clock: 8,
  travel: 9,
  age: 10,
  pov: 11,
  setup: 12,
  anachronism: 13,
  sensitivity: 14,
  doubled: 15,
  voice: 16,
  opening: 17,
  beat: 18,
  described: 19,
  opener: 20,
  repeat: 21,
  pacing: 22,
  filter: 23,
};

/** Max share per kind in the 10-flag budget so no single kind crowds out the rest. */
export const SHARE: Record<Kind, number> = {
  leftover: 3,
  secret: 3,
  hardRule: 3,
  object: 3,
  injury: 3,
  gone: 3,
  position: 2,
  met: 2,
  clock: 2,
  travel: 2,
  age: 2,
  pov: 2,
  setup: 2,
  anachronism: 2,
  sensitivity: 2,
  doubled: 2,
  voice: 2,
  opening: 2,
  beat: 2,
  described: 2,
  opener: 2,
  repeat: 2,
  pacing: 2,
  filter: 2,
};

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'from', 'into', 'onto', 'over', 'under',
  'this', 'these', 'those', 'they', 'them', 'their', 'there', 'here', 'where',
  'when', 'what', 'which', 'while', 'were', 'been', 'have', 'has', 'had', 'was',
  'are', 'but', 'not', 'out', 'off', 'too', 'very', 'just', 'only', 'also',
  'back', 'down', 'away', 'around', 'through', 'about', 'after', 'before',
  'then', 'than', 'some', 'such', 'each', 'more', 'most', 'much', 'many',
  'him', 'his', 'her', 'hers', 'she', 'you', 'your', 'our', 'ours', 'its',
  'who', 'whom', 'whose', 'all', 'any', 'both', 'few', 'own', 'same', 'one',
  'two', 'said', 'asked', 'replied', 'answered', 'told', 'could', 'would',
  'should', 'might', 'must', 'will', 'shall', 'did', 'does', 'doing', 'done',
]);

const SPEECH_TAG_WORDS = new Set([
  'said', 'asked', 'replied', 'answered', 'whispered', 'murmured', 'shouted',
  'muttered', 'cried', 'called', 'told', 'spoke',
]);

export const FILTER_WORDS: readonly string[] = [
  'saw',
  'heard',
  'felt',
  'noticed',
  'watched',
  'realised',
  'wondered',
  'knew that',
  'thought that',
] as const;

const FILTER_PATTERNS: Array<{ key: string; label: string; re: RegExp }> = [
  { key: 'saw', label: 'saw', re: /\bsaw\b/gi },
  { key: 'heard', label: 'heard', re: /\bheard\b/gi },
  { key: 'felt', label: 'felt', re: /\bfelt\b/gi },
  { key: 'noticed', label: 'noticed', re: /\bnoticed\b/gi },
  { key: 'watched', label: 'watched', re: /\bwatched\b/gi },
  { key: 'realised', label: 'realised', re: /\breali[sz]ed\b/gi },
  { key: 'wondered', label: 'wondered', re: /\bwondered\b/gi },
  { key: 'knew that', label: 'knew that', re: /\bknew\s+that\b/gi },
  { key: 'thought that', label: 'thought that', re: /\bthought\s+that\b/gi },
];

const CONTRACTED_RE = /\b(?:i['’]m|i['’]ve|i['’]ll|i['’]d|you['’]re|you['’]ve|you['’]ll|you['’]d|he['’]s|he['’]ll|he['’]d|she['’]s|she['’]ll|she['’]d|it['’]s|it['’]ll|we['’]re|we['’]ve|we['’]ll|we['’]d|they['’]re|they['’]ve|they['’]ll|they['’]d|don['’]t|doesn['’]t|didn['’]t|can['’]t|couldn['’]t|won['’]t|wouldn['’]t|shouldn['’]t|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|haven['’]t|hasn['’]t|hadn['’]t|that['’]s|there['’]s|what['’]s|who['’]s|let['’]s)\b/gi;

const EXPANDED_RE = /\b(?:i\s+am|i\s+have|i\s+will|i\s+would|you\s+are|you\s+have|you\s+will|you\s+would|he\s+is|he\s+will|he\s+would|she\s+is|she\s+will|she\s+would|it\s+is|it\s+will|we\s+are|we\s+have|we\s+will|we\s+would|they\s+are|they\s+have|they\s+will|they\s+would|do\s+not|does\s+not|did\s+not|cannot|can\s+not|could\s+not|will\s+not|would\s+not|should\s+not|is\s+not|are\s+not|was\s+not|were\s+not|have\s+not|has\s+not|had\s+not|that\s+is|there\s+is)\b/gi;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ARTICLES = new Set(['the', 'a', 'an']);

/**
 * Repeats: a phrase of 3 to 8 words that returns in narration within 5,000 words.
 * A 3-word phrase must appear at least 3 times within 5,000 words; 4–8 words at least twice.
 * Excludes character names, speech, speech tags, verse blocks, and 3-word thing labels ("the tide table").
 */
function checkRepeats(parsed: ParsedSection[], characters: CovenantCharacter[]): Flag[] {
  const charWords = new Set<string>();
  for (const c of characters) {
    for (const part of [c.name, ...(c.aliases ?? [])]) {
      for (const tok of tokenizeWords(part)) {
        charWords.add(tok.lower);
      }
    }
  }

  interface TokenRef {
    lower: string;
    sec: ParsedSection;
    s: number;
    e: number;
    globalIdx: number;
  }

  const stream: TokenRef[] = [];
  for (const sec of parsed) {
    // Tokenize non-verse prose blocks so poems/verse containers are skipped
    for (const block of sec.blocks) {
      if (block.isHeading || block.isSceneBreak || block.isContainerMeta) continue;
      if (block.containerKind === 'verse' || block.containerKind === 'note' || block.containerKind === 'signature') {
        continue;
      }
      const narrSlice = sec.narration.slice(block.s, block.e);
      const toks = tokenizeWords(narrSlice, block.s);
      for (const t of toks) {
        stream.push({
          lower: t.lower,
          sec,
          s: t.s,
          e: t.e,
          globalIdx: stream.length,
        });
      }
    }
  }

  const seen = new Map<string, TokenRef[]>();
  const flags: Flag[] = [];
  const emittedPhrases = new Set<string>();

  // Check phrase lengths from 8 down to 3 (prefer longer matches over sub-phrases)
  for (let n = 8; n >= 3; n--) {
    seen.clear();
    const requiredCount = n === 3 ? 3 : 2;

    for (let i = 0; i <= stream.length - n; i++) {
      const slice = stream.slice(i, i + n);
      if (slice[0].sec.index !== slice[n - 1].sec.index) continue;
      const betweenText = slice[0].sec.narration.slice(slice[0].s, slice[n - 1].e);
      if (/[.!?\n]/.test(betweenText)) continue;

      let contentCount = 0;
      let hasSpeechTag = false;
      let hasName = false;
      for (const tok of slice) {
        if (SPEECH_TAG_WORDS.has(tok.lower)) hasSpeechTag = true;
        if (charWords.has(tok.lower)) hasName = true;
        if (tok.lower.length >= 4 && !STOPWORDS.has(tok.lower)) {
          contentCount++;
        }
      }
      if (contentCount < 2 || hasSpeechTag || hasName) continue;

      // Skip 3-word plain object/thing names like "the tide table" or "a brass key"
      if (n === 3 && ARTICLES.has(slice[0].lower) && !slice[2].lower.endsWith('ed') && !slice[2].lower.endsWith('ing')) {
        continue;
      }

      const phrase = slice.map((t) => t.lower).join(' ');
      const prevList = seen.get(phrase);
      if (prevList) {
        const recent = prevList.filter((ref) => i - ref.globalIdx <= 5000);
        const last = recent[recent.length - 1];
        if (last && i - last.globalIdx >= n) {
          recent.push(slice[0]);
          seen.set(phrase, recent);

          if (recent.length >= requiredCount) {
            let covered = false;
            for (const existing of emittedPhrases) {
              if (existing.includes(phrase)) {
                covered = true;
                break;
              }
            }
            if (!covered) {
              emittedPhrases.add(phrase);
              const first = recent[0];
              const sec = slice[0].sec;
              const sent = sec.sentences.find((st) => slice[0].s >= st.s && slice[0].s < st.e);
              flags.push({
                id: `repeat_${phrase.replace(/\s+/g, '_')}_${sec.section.id}_${slice[0].s}`,
                kind: 'repeat',
                key: phrase,
                sec: sec.section.id,
                secTitle: sec.section.title,
                s: sent ? sent.s : slice[0].s,
                e: sent ? sent.e : slice[n - 1].e,
                quote: sent ? sent.raw : sec.raw.slice(slice[0].s, slice[n - 1].e),
                title: `'${phrase}' comes back within 5,000 words`,
                detail: `'${phrase}' comes back within 5,000 words, first in ${first.sec.section.title}. Times: ${recent.length}.`,
                basis: { rule: 'repeat/1' },
                confidence: 'rule-match',
                meta: { times: recent.length, firstSec: first.sec.section.id },
              });
            }
          }
        }
      } else {
        seen.set(phrase, [slice[0]]);
      }
    }
  }

  return flags;
}

/**
 * Openers: sentences that open with the same three words,
 * at least 10 times in the book and at least once for every 2,000 words.
 */
function checkOpeners(parsed: ParsedSection[]): Flag[] {
  const totalWords = parsed.reduce((acc, s) => acc + s.wordCount, 0);
  const minCount = Math.max(10, Math.ceil(totalWords / 2000));
  const counts = new Map<string, Array<{ sec: ParsedSection; s: number; e: number; raw: string }>>();

  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      if (sent.containerKind === 'verse') continue;
      const narr = sec.narration.slice(sent.s, sent.e).trim();
      if (!narr) continue;
      if (/^[“"‘']/.test(sent.clean.trim())) continue;
      const toks = tokenizeWords(narr);
      if (toks.length < 4) continue;
      const opener = `${toks[0].lower} ${toks[1].lower} ${toks[2].lower}`;
      const arr = counts.get(opener) ?? [];
      arr.push({ sec, s: sent.s, e: sent.e, raw: sent.raw });
      counts.set(opener, arr);
    }
  }

  const flags: Flag[] = [];
  for (const [opener, hits] of counts.entries()) {
    if (hits.length < minCount) continue;
    const latest = hits[hits.length - 1];
    flags.push({
      id: `opener_${opener.replace(/\s+/g, '_')}_${latest.sec.section.id}_${latest.s}`,
      kind: 'opener',
      key: opener,
      sec: latest.sec.section.id,
      secTitle: latest.sec.section.title,
      s: latest.s,
      e: latest.e,
      quote: latest.raw,
      title: `Sentences in the book that begin '${opener}': ${hits.length}`,
      detail: `Sentences in the book that begin '${opener}': ${hits.length}.`,
      basis: { rule: 'opener/1' },
      confidence: 'rule-match',
      meta: { count: hits.length },
    });
  }

  return flags;
}

/**
 * Filter words in narration + filter counts table.
 */
function checkFilters(parsed: ParsedSection[]): { flags: Flag[]; counts: FilterCountRow[] } {
  const countMap = new Map<string, number>();
  const flags: Flag[] = [];

  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      if (sent.containerKind === 'verse') continue;
      const narr = sec.narration.slice(sent.s, sent.e);
      if (!narr.trim()) continue;
      for (const fp of FILTER_PATTERNS) {
        fp.re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = fp.re.exec(narr)) !== null) {
          countMap.set(fp.key, (countMap.get(fp.key) ?? 0) + 1);
          flags.push({
            id: `filter_${fp.key.replace(/\s+/g, '_')}_${sec.section.id}_${sent.s + m.index}`,
            kind: 'filter',
            key: fp.key,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent.s,
            e: sent.e,
            quote: sent.raw,
            title: `Filter word "${m[0]}"`,
            detail: `The sentence steps through "${m[0]}" instead of showing the thing directly. Is the filter doing work here?`,
            basis: { rule: 'filter/1' },
            meta: {
              word: m[0],
              wordOffset: sent.s + m.index,
            },
          });
        }
      }
    }
  }

  const counts: FilterCountRow[] = Array.from(countMap.entries())
    .map(([word, count]) => ({ word, count }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));

  return { flags, counts };
}

/**
 * Voice rule: measured contraction habit (12+ chances, >=90% one way)
 * PLUS Part 1.6 writer voice notes (always/never shortens + neverSays words; writer note wins).
 */
function checkVoices(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  voiceNotes: VoiceNote[],
): { flags: Flag[]; voices: VoiceProfileRow[] } {
  const noteNames = voiceNotes.map((n) => n.name).filter(Boolean);

  interface SpeechSample {
    sec: ParsedSection;
    s: number;
    e: number;
    inner: string;
    rawQuote: string;
    who: string;
    name: string;
    covenant?: CovenantCharacter;
    contractedMatches: string[];
    expandedMatches: string[];
  }

  const samplesBySpeaker = new Map<string, SpeechSample[]>();

  for (const sec of parsed) {
    for (const sp of sec.speech) {
      const block = sec.blocks[sp.blockIndex];
      if (!block) continue;
      const speaker = findNamedSpeakerNearSpeech(sp, block, characters, noteNames);
      if (!speaker) continue;

      const speakerId = speaker.who || speaker.name;
      const contractedMatches = sp.inner.match(CONTRACTED_RE) ?? [];
      const expandedMatches = sp.inner.match(EXPANDED_RE) ?? [];

      const sent = sec.sentences.find((st) => sp.s >= st.s && sp.s < st.e);
      const arr = samplesBySpeaker.get(speakerId) ?? [];
      arr.push({
        sec,
        s: sent ? sent.s : sp.s,
        e: sent ? sent.e : sp.e,
        inner: sp.inner,
        rawQuote: sent ? sent.raw : sp.text,
        who: speaker.who,
        name: speaker.name,
        covenant: speaker.covenant,
        contractedMatches,
        expandedMatches,
      });
      samplesBySpeaker.set(speakerId, arr);
    }
  }

  const flags: Flag[] = [];
  const voices: VoiceProfileRow[] = [];

  for (const [speakerId, samples] of samplesBySpeaker.entries()) {
    const first = samples[0];
    const note = matchVoiceNote(first.who, first.name, voiceNotes);

    let contracted = 0;
    let expanded = 0;
    let totalSpokenWords = 0;
    let spokenSentenceCount = 0;
    for (const s of samples) {
      contracted += s.contractedMatches.length;
      expanded += s.expandedMatches.length;
      totalSpokenWords += countWords(s.inner);
      const innerSents = s.inner
        .split(/[.!?]+/)
        .map((part) => part.trim())
        .filter(Boolean);
      spokenSentenceCount += Math.max(1, innerSents.length);
    }
    const chances = contracted + expanded;

    let measuredHabit: 'always' | 'never' | 'mixed' = 'mixed';
    if (chances >= 12) {
      if (contracted / chances >= 0.9) measuredHabit = 'always';
      else if (expanded / chances >= 0.9) measuredHabit = 'never';
    }

    voices.push({
      who: first.who,
      name: first.name,
      contracted,
      expanded,
      chances,
      habit: measuredHabit,
      note: note && note.contractions !== 'either' ? note.contractions : undefined,
      passages: samples.length,
      avgSentenceWords:
        spokenSentenceCount > 0
          ? Math.round((totalSpokenWords / spokenSentenceCount) * 10) / 10
          : 0,
      shortenedShare:
        chances > 0 ? Math.round((contracted / chances) * 1000) / 1000 : 0,
    });

    // Writer's note wins over measured habit (Part 1.6)
    const effectiveHabit: 'always' | 'never' | 'mixed' =
      note && note.contractions !== 'either' ? note.contractions : measuredHabit;
    const fromNote = Boolean(note && note.contractions !== 'either');

    if (effectiveHabit === 'always') {
      for (const s of samples) {
        if (s.expandedMatches.length === 0) continue;
        flags.push({
          id: `voice_exp_${speakerId}_${s.sec.section.id}_${s.s}`,
          kind: 'voice',
          key: `${speakerId}:uncontracted:${s.expandedMatches[0].toLowerCase()}`,
          sec: s.sec.section.id,
          secTitle: s.sec.section.title,
          s: s.s,
          e: s.e,
          quote: s.rawQuote,
          title: `${s.name} says "${s.expandedMatches[0]}" in full`,
          detail: fromNote
            ? `Your voice note says ${s.name} always shortens words. Is this full form meant?`
            : `${s.name} contracts ${contracted} of ${chances} times. Is this formal phrasing meant?`,
          basis: {
            rule: fromNote ? 'voice-note/1' : 'voice/1',
            covenant: s.covenant ? [makeCovenantRef(s.covenant)] : undefined,
          },
        });
      }
    } else if (effectiveHabit === 'never') {
      for (const s of samples) {
        if (s.contractedMatches.length === 0) continue;
        flags.push({
          id: `voice_con_${speakerId}_${s.sec.section.id}_${s.s}`,
          kind: 'voice',
          key: `${speakerId}:contracted:${s.contractedMatches[0].toLowerCase()}`,
          sec: s.sec.section.id,
          secTitle: s.sec.section.title,
          s: s.s,
          e: s.e,
          quote: s.rawQuote,
          title: `${s.name} uses "${s.contractedMatches[0]}"`,
          detail: fromNote
            ? `Your voice note says ${s.name} never shortens words. Is this contraction meant?`
            : `${s.name} avoids contractions in ${expanded} of ${chances} chances. Is this slip meant?`,
          basis: {
            rule: fromNote ? 'voice-note/1' : 'voice/1',
            covenant: s.covenant ? [makeCovenantRef(s.covenant)] : undefined,
          },
        });
      }
    }

    // Check forbidden words in writer's voice note (needs no 12 chances)
    if (note && note.neverSays && note.neverSays.length > 0) {
      const forbiddenRes = note.neverSays
        .map((w) => w.trim())
        .filter(Boolean)
        .map((w) => ({
          word: w,
          re: new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w)}(?![\\p{L}\\p{N}_])`, 'iu'),
        }));

      for (const s of samples) {
        for (const f of forbiddenRes) {
          if (!f.re.test(s.inner)) continue;
          flags.push({
            id: `voice_word_${speakerId}_${s.sec.section.id}_${s.s}_${f.word.toLowerCase()}`,
            kind: 'voice',
            key: `${speakerId}:never-says:${f.word.toLowerCase()}`,
            sec: s.sec.section.id,
            secTitle: s.sec.section.title,
            s: s.s,
            e: s.e,
            quote: s.rawQuote,
            title: `${s.name} says "${f.word}"`,
            detail: `Your voice note lists "${f.word}" as a word ${s.name} would never say. Is that meant here?`,
            basis: {
              rule: 'voice-note/1',
              covenant: s.covenant ? [makeCovenantRef(s.covenant)] : undefined,
            },
          });
        }
      }
    }
  }

  voices.sort((a, b) => b.chances - a.chances || a.name.localeCompare(b.name));
  return { flags, voices };
}

/**
 * Secrets: checks writer-marked secrets where a named knower speaks or acts on the secret
 * before the anchor where they learn it (or ever, if learns === null).
 */
function checkSecrets(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  secrets: SecretMark[],
): { flags: Flag[]; lost: LostAnchor[] } {
  const flags: Flag[] = [];
  const lost: LostAnchor[] = [];

  for (const secret of secrets) {
    const words = (secret.words ?? []).map((w) => w.trim()).filter(Boolean);
    if (words.length === 0) continue;
    const wordRes = words.map(
      (w) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w)}(?![\\p{L}\\p{N}_])`, 'iu'),
    );

    for (const knower of secret.knowers ?? []) {
      let learnsPos = null;
      if (knower.learns) {
        learnsPos = resolveAnchor(knower.learns, parsed);
        if (!learnsPos) {
          lost.push({
            markKind: 'secret',
            markId: secret.id,
            label: `${secret.name} (${knower.name})`,
            sec: knower.learns.sec,
            quote: knower.learns.quote,
          });
        }
      }

      const cov = characters.find(
        (c) => (knower.who && c.id === knower.who) || c.name === knower.name,
      );
      const targetNames = Array.from(
        new Set([knower.name, ...(cov ? [cov.name, ...(cov.aliases ?? [])] : [])].map((n) => n.trim()).filter(Boolean)),
      );
      if (targetNames.length === 0) continue;

      const learnsSecTitle = learnsPos ? parsed[learnsPos.secIndex]?.section.title ?? '' : '';

      for (const sec of parsed) {
        // 1. Speech by this knower mentioning the secret words
        for (const sp of sec.speech) {
          if (learnsPos && !isBefore(sec.index, sp.s, learnsPos)) continue;
          if (!wordRes.some((r) => r.test(sp.inner))) continue;
          const block = sec.blocks[sp.blockIndex];
          if (!block) continue;
          const speaker = findNamedSpeakerNearSpeech(sp, block, characters, targetNames);
          if (!speaker) continue;
          const samePerson =
            (knower.who && speaker.who === knower.who) ||
            targetNames.includes(speaker.name);
          if (!samePerson) continue;

          const sent = sec.sentences.find((st) => sp.s >= st.s && sp.s < st.e);
          flags.push({
            id: `secret_sp_${secret.id}_${knower.id}_${sec.section.id}_${sp.s}`,
            kind: 'secret',
            key: `${secret.id}:${knower.who || knower.name}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent ? sent.s : sp.s,
            e: sent ? sent.e : sp.e,
            quote: sent ? sent.raw : sp.text,
            title: `${knower.name} mentions "${secret.name}" early`,
            detail: learnsPos
              ? `${knower.name} does not learn about ${secret.name} until ${learnsSecTitle}. Should they know this here?`
              : `${knower.name} is marked as never learning about ${secret.name}. Should they mention it here?`,
            basis: {
              rule: 'secret/1',
              covenant: cov ? [makeCovenantRef(cov)] : undefined,
            },
          });
        }

        // 2. Narration naming this knower with knowledge/thought verbs and secret words
        const knowRe = /\b(?:knew|remembered|recalled|thought|realised|realized|wondered|suspected|kept|hid|hiding|secret)\b/i;
        for (const sent of sec.sentences) {
          if (learnsPos && !isBefore(sec.index, sent.s, learnsPos)) continue;
          const narr = sec.narration.slice(sent.s, sent.e);
          if (!narr.trim()) continue;
          if (!knowRe.test(narr)) continue;
          if (!wordRes.some((r) => r.test(narr))) continue;
          const mentionsKnower = targetNames.some((n) =>
            new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(n)}(?![\\p{L}\\p{N}_])`, 'u').test(narr),
          );
          if (!mentionsKnower) continue;

          flags.push({
            id: `secret_nr_${secret.id}_${knower.id}_${sec.section.id}_${sent.s}`,
            kind: 'secret',
            key: `${secret.id}:${knower.who || knower.name}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent.s,
            e: sent.e,
            quote: sent.raw,
            title: `${knower.name} seems to know "${secret.name}" early`,
            detail: learnsPos
              ? `${knower.name} does not learn about ${secret.name} until ${learnsSecTitle}. Is this meant?`
              : `${knower.name} is marked as never learning about ${secret.name}. Is this meant?`,
            basis: {
              rule: 'secret/1',
              covenant: cov ? [makeCovenantRef(cov)] : undefined,
            },
          });
        }
      }
    }
  }

  return { flags, lost };
}

/**
 * Part 1.5: Builds a single-sentence filter-word cut suggestion ONLY for the exact shape:
 *   Name or pronoun + saw / noticed / realised (or realized) + "that" + a full clause.
 * Example: "Mara saw that her hand was not steady." -> "Her hand was not steady."
 *
 * Returns null for any other shape, inside speech, or where the sentence contains inline markup.
 */
export interface FilterCutPlan {
  s: number;
  e: number;
  before: string;
  after: string;
  note: string;
}

const CUT_SHAPE_RE = /^(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?|He|She|They|I|We|You)\s+(?:saw|noticed|reali[sz]ed)\s+that\s+([A-Za-z][^"“”]*[.!?])$/;

export function buildFilterCut(
  flag: Flag,
  sectionContent: string,
  nowDate?: string,
): FilterCutPlan | null {
  if (flag.kind !== 'filter') return null;
  if (flag.s < 0 || flag.e <= flag.s || flag.e > sectionContent.length) return null;

  const rawSentence = sectionContent.slice(flag.s, flag.e);
  // Reject if inside or containing quotation marks / speech
  if (/["“”]/.test(rawSentence)) return null;
  // Reject if sentence holds any inline markup
  if (hasInlineMarkup(rawSentence)) return null;

  const trimmed = rawSentence.trim();
  const lead = rawSentence.length - rawSentence.trimStart().length;
  const trail = rawSentence.length - rawSentence.trimEnd().length;

  const m = CUT_SHAPE_RE.exec(trimmed);
  if (!m) return null;

  const clause = m[1].trim();
  // Must be a full clause (at least 3 words with a verb-like structure)
  const clauseWords = countWords(clause);
  if (clauseWords < 3) return null;

  const capitalized = clause.charAt(0).toUpperCase() + clause.slice(1);
  const dateStamp = (nowDate ?? new Date().toISOString()).slice(0, 10);
  const covPart =
    flag.basis.covenant && flag.basis.covenant.length > 0
      ? ` · covenant ${flag.basis.covenant.map((c) => `${c.id}#${c.fingerprint}`).join(',')}`
      : '';
  const modelPart = flag.basis.modelRevision ? ` · model ${flag.basis.modelRevision}` : '';
  const note = `houseEditor ${flag.basis.rule}${covPart}${modelPart} · ${dateStamp}`;

  return {
    s: flag.s + lead,
    e: flag.e - trail,
    before: trimmed,
    after: capitalized,
    note,
  };
}

function buildProvenance(input: ReadInput, parsed: ParsedSection[]): RunProvenance {
  const settings = input.meta?.settings;
  const activePacks: string[] = ['senses'];
  if (settings?.packs?.anachronisms) activePacks.push('anachronisms');
  if (settings?.packs?.pov) activePacks.push('pov');
  if (settings?.packs?.setups) activePacks.push('setups');
  if (settings?.packs?.sensitivity) activePacks.push('sensitivity');

  const manuscriptSig = parsed
    .map((p) => `${p.section.id}:${p.raw.length}:${hashText(p.raw)}`)
    .join('|');
  const rulesetSig = JSON.stringify({
    engineVersion: ENGINE_VERSION,
    packs: RULE_PACK_REGISTRY.map((p) => `${p.id}@${p.version}`),
    activePacks,
    eraYear: settings?.eraYear ?? null,
    filterWords: FILTER_WORDS,
  });

  return {
    engineVersion: ENGINE_VERSION,
    rulesetHash: `fnv1a64:${hashText(rulesetSig)}`,
    manuscriptHash: `fnv1a64:${hashText(manuscriptSig)}`,
    timestamp: new Date().toISOString(),
    language: input.lang ?? 'en',
    activePacks,
  };
}

/**
 * Runs all applicable pure rules on a book.
 */
export function read(input: ReadInput): ReadOutput {
  const scope = reads(input.lang);
  const parsed = buildParsedSections(input.sections ?? []);
  const characters = input.characters ?? [];
  const meta = input.meta;
  const settings = meta?.settings;

  const pacing = computePacingCounts(parsed);
  const presence = computePresenceCounts(parsed, characters);
  const provenance = buildProvenance(input, parsed);

  if (scope === 'none') {
    return { flags: [], filters: [], voices: [], lost: [], pacing, presence, senses: [], provenance };
  }

  const repeatFlags = checkRepeats(parsed, characters);
  const openerFlags = checkOpeners(parsed);
  if (scope === 'repeats') {
    return {
      flags: [...openerFlags, ...repeatFlags],
      filters: [],
      voices: [],
      lost: [],
      pacing,
      presence,
      senses: [],
      provenance,
    };
  }

  // Full English rules (Part 1 + Phase 2 declared continuity + opt-in Phase 3 packs)
  const senses = computeSensesCounts(parsed);
  const { flags: filterFlags, counts: filters } = checkFilters(parsed);
  const { flags: voiceFlags, voices } = checkVoices(
    parsed,
    characters,
    meta?.voiceNotes ?? [],
  );
  const { flags: secretFlags, lost: lostSecrets } = checkSecrets(
    parsed,
    characters,
    meta?.secrets ?? [],
  );
  const hardRuleFlags = checkHardRules(parsed, meta?.hardRules ?? []);
  const { flags: injuryFlags, lost: lostInjuries } = checkInjuries(
    parsed,
    characters,
    meta?.injuries ?? [],
  );
  const { flags: objectFlags, lost: lostObjects } = checkObjects(
    parsed,
    characters,
    meta?.objects ?? [],
  );
  const { flags: goneFlags, lost: lostGone } = checkGone(
    parsed,
    characters,
    meta?.gone ?? [],
  );
  const beatFlags = checkBeats(parsed, characters);
  const openingFlags = checkWeatherOpenings(parsed);
  const leftoverFlags = checkLeftovers(parsed);
  const doubledFlags = checkDoubledPassages(parsed);
  const metFlags = checkMeetingTwice(parsed, characters);
  const clockFlags = [
    ...checkClock(parsed),
    ...checkCalendarAndElapsed(parsed),
  ];
  const travelFlags = checkTravel(parsed, settings?.eraYear);
  const ageFlags = checkStatedAges(parsed, characters);
  const describedFlags = checkRepeatedDescriptions(parsed, characters);

  // Phase 3 opt-in packs (all OFF unless opted in via meta.settings.packs)
  const anachronismFlags = checkAnachronisms(parsed, settings);
  const povFlags = checkPovSlips(parsed, characters, settings);
  const { flags: setupFlags, lost: lostSetups } = checkSetups(
    parsed,
    meta?.setups ?? [],
    settings,
  );
  const sensitivityFlags = checkSensitivityTerms(parsed, settings);

  // Phase 5 experimental metrics (strictly OFF by default; counts/shares only, no 1-10 score)
  const experimentalMetrics = settings?.experimentalMetrics
    ? computeExperimentalMetrics(parsed, characters, voices)
    : undefined;

  const flags: Flag[] = [
    ...leftoverFlags,
    ...secretFlags,
    ...hardRuleFlags,
    ...objectFlags,
    ...injuryFlags,
    ...goneFlags,
    ...metFlags,
    ...clockFlags,
    ...travelFlags,
    ...ageFlags,
    ...povFlags,
    ...setupFlags,
    ...anachronismFlags,
    ...sensitivityFlags,
    ...doubledFlags,
    ...voiceFlags,
    ...openingFlags,
    ...beatFlags,
    ...describedFlags,
    ...openerFlags,
    ...repeatFlags,
    ...filterFlags,
  ];

  const lost: LostAnchor[] = [
    ...lostSecrets,
    ...lostInjuries,
    ...lostObjects,
    ...lostGone,
    ...lostSetups,
  ];

  return {
    flags,
    filters,
    voices,
    lost,
    pacing,
    presence,
    senses,
    provenance,
    ...(experimentalMetrics ? { experimentalMetrics } : {}),
  };
}

/**
 * Chooses at most 10 flags, worst first, respecting dismissals (passage, book, and device-local),
 * passage-hash change invalidation, second-opinion ranking boost, and per-kind share caps.
 */
export function pick(
  flags: Flag[],
  dismissed: Dismissal[] = [],
  sec?: string | null,
  alwaysDismissed: AlwaysDismissal[] = [],
  limit = 10,
): Flag[] {
  const active = flags.filter((f) => {
    if (sec && f.sec !== sec) return false;
    return !isDismissed(f, dismissed, alwaysDismissed, hashText);
  });

  // Sort by kind priority, then second-opinion boost within kind, then position
  const sorted = [...active].sort((a, b) => {
    const oa = ORDER[a.kind] ?? 99;
    const ob = ORDER[b.kind] ?? 99;
    if (oa !== ob) return oa - ob;
    const sa = a.secondOpinion ? 0 : 1;
    const sb = b.secondOpinion ? 0 : 1;
    if (sa !== sb) return sa - sb;
    if (a.sec !== b.sec) return a.sec.localeCompare(b.sec);
    return a.s - b.s;
  });

  const chosen: Flag[] = [];
  const overflow: Flag[] = [];
  const usedPerKind = new Map<Kind, number>();
  const seenKeys = new Set<string>();

  for (const f of sorted) {
    const dedup = `${f.kind}::${f.sec}::${f.s}::${f.key}`;
    if (seenKeys.has(dedup)) continue;
    seenKeys.add(dedup);

    const cap = SHARE[f.kind] ?? 2;
    const count = usedPerKind.get(f.kind) ?? 0;
    if (count < cap) {
      if (chosen.length < limit) {
        chosen.push(f);
        usedPerKind.set(f.kind, count + 1);
      }
    } else {
      overflow.push(f);
    }
  }

  // If fewer than `limit` flags were chosen after respecting per-kind shares,
  // fill remaining slots from overflow in priority order (still capping at `limit`).
  for (const f of overflow) {
    if (chosen.length >= limit) break;
    chosen.push(f);
  }

  // Final display sort by exact priority order
  chosen.sort((a, b) => {
    const oa = ORDER[a.kind] ?? 99;
    const ob = ORDER[b.kind] ?? 99;
    if (oa !== ob) return oa - ob;
    const sa = a.secondOpinion ? 0 : 1;
    const sb = b.secondOpinion ? 0 : 1;
    if (sa !== sb) return sa - sb;
    return a.s - b.s;
  });

  return chosen;
}

export { blankSpeechInPlace };
