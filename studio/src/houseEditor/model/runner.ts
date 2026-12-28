import {
  effectiveChecksForSkills,
  resolveChecks,
  tasksForChecks,
  type Change,
  type CheckSwitches,
  type FilterVerdict,
  type Mention,
  type ModelSkill,
  type Passage,
  type PassageKind,
  type SceneEvent,
  type SceneReadInput,
  type SceneReader,
  type SceneReading,
} from '../events';
import { matchScenePerson } from '../ledger';
import { whoIs } from '../rules';
import { readSections } from '../text';
import type { ModelCard, VerdictLabel, WeatherLabel, WhenLabel } from './card';
import { padToMultipleOf8, reconstructFocusOffsets, tokenRangeToCharSpan } from './offsets';

/* Part 3.1 & 3.2 — Pure inference runner for the multi-head ONNX model.
   Runs identically in the browser Web Worker (worker.ts) and in unit tests with a hand-written fake session.
   - Inputs (all int64, shape [1, length], <= card.maxTokens, padded to a multiple of 8):
     input_ids, attention_mask, focus.
   - Long inputs use `longest_first` truncation while preserving all special tokens; never runs a task with empty focus.
   - Outputs (raw scores): change (12), kind (7), weather (2), verdict (3), when (3), spans (tokens x 6).
   - Label order is read strictly from the validated ModelCard, never hardcoded.
   - Runs ONLY tasks that are trained in `card.skills` AND needed by switched-on checks; runs details only where a
     change fired, and runs filter only on Part 1 filter targets (and never answers "cut" when `card.cutLine === null`). */

export type RawTensor = {
  data: Float32Array | number[];
  dims: readonly number[];
};

export type ModelRunInputs = {
  input_ids: BigInt64Array;
  attention_mask: BigInt64Array;
  focus: BigInt64Array;
  length: number;
};

export type ModelRunOutputs = {
  change: RawTensor;
  kind: RawTensor;
  weather: RawTensor;
  verdict: RawTensor;
  when: RawTensor;
  spans: RawTensor;
};

/** Minimal session contract satisfied by both onnxruntime-web InferenceSession and unit-test fakes. */
export interface OnnxSessionLike {
  run(inputs: ModelRunInputs): Promise<ModelRunOutputs>;
  dispose?: () => Promise<void> | void;
}

/** Minimal tokenizer contract satisfied by @huggingface/tokenizers Tokenizer and unit-test fakes. */
export interface TokenizerLike {
  encode(text: string, options?: { text_pair?: string | null; add_special_tokens?: boolean }): {
    ids: number[];
    tokens: string[];
    attention_mask: number[];
  };
  token_to_id?(token: string): number | undefined;
}

const SPECIAL_TOKEN_RE = /^(?:\[(?:CLS|SEP|PAD|UNK|MASK)\]|<\/?(?:s|pad|unk|mask)>)$/i;
const MAX_SPAN_TOKENS = 12;

export function sigmoid(x: number): number {
  if (x >= 0) {
    const z = Math.exp(-x);
    return 1 / (1 + z);
  }
  const z = Math.exp(x);
  return z / (1 + z);
}

export function softmax(logits: Float32Array | readonly number[]): number[] {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    const v = logits[i]!;
    if (v > max) max = v;
  }
  const exps = new Array<number>(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i]! - max);
    exps[i] = e;
    sum += e;
  }
  if (sum <= 0) return exps.map(() => 1 / Math.max(1, logits.length));
  for (let i = 0; i < exps.length; i++) exps[i] = exps[i]! / sum;
  return exps;
}

function argmax(probs: readonly number[]): { idx: number; p: number } {
  let idx = 0;
  let best = -Infinity;
  for (let i = 0; i < probs.length; i++) {
    if (probs[i]! > best) {
      best = probs[i]!;
      idx = i;
    }
  }
  return { idx, p: best };
}

function padIdOf(tokenizer: TokenizerLike): number {
  const candidates = ['[PAD]', '<pad>', '<|endoftext|>'];
  for (const tok of candidates) {
    const id = tokenizer.token_to_id?.(tok);
    if (typeof id === 'number' && Number.isInteger(id) && id >= 0) return id;
  }
  return 0;
}

type TokPair = { id: number; tok: string };

/** Encode a single text or a `(firstText, judgedText)` pair using `longest_first` truncation to `maxTokens` while
 *  preserving every special token (`[CLS]`, middle `[SEP]`, trailing `[SEP]`), and build the exact `focus` mask
 *  (1 strictly on non-special tokens of `judgedText`, 0 on firstText, special tokens, and padding). */
export function encodeWithFocus(
  tokenizer: TokenizerLike,
  judgedText: string,
  firstText: string | null,
  maxTokens: number,
): {
  padded: ReturnType<typeof padToMultipleOf8>;
  tokens: string[];
  focus: number[];
  hasFocus: boolean;
} {
  const enc = firstText
    ? tokenizer.encode(firstText, { text_pair: judgedText, add_special_tokens: true })
    : tokenizer.encode(judgedText, { add_special_tokens: true });

  const all: TokPair[] = enc.ids.map((id, i) => ({ id, tok: enc.tokens[i] ?? '' }));

  let finalPairs: TokPair[];
  let focus: number[];

  if (!firstText) {
    // Split single sequence into [lead special, content, trail special]
    let leadEnd = 0;
    while (leadEnd < all.length && SPECIAL_TOKEN_RE.test(all[leadEnd]!.tok)) leadEnd++;
    let trailStart = all.length;
    while (trailStart > leadEnd && SPECIAL_TOKEN_RE.test(all[trailStart - 1]!.tok)) trailStart--;

    const lead = all.slice(0, leadEnd);
    const trail = all.slice(trailStart);
    const budget = Math.max(0, maxTokens - lead.length - trail.length);
    const content = all.slice(leadEnd, trailStart).slice(0, budget);

    finalPairs = [...lead, ...content, ...trail];
    focus = [
      ...lead.map(() => 0),
      ...content.map(() => 1),
      ...trail.map(() => 0),
    ];
  } else {
    // Split pair sequence into [lead special, seg1, mid special, seg2, trail special]
    const lead: TokPair[] = [];
    const seg1: TokPair[] = [];
    const mid: TokPair[] = [];
    const seg2: TokPair[] = [];
    const trail: TokPair[] = [];

    let stage: 'lead' | 'first' | 'mid' | 'second' | 'end' = 'lead';
    for (const item of all) {
      const special = SPECIAL_TOKEN_RE.test(item.tok);
      if (stage === 'lead') {
        if (special) lead.push(item);
        else {
          stage = 'first';
          seg1.push(item);
        }
      } else if (stage === 'first') {
        if (special) {
          stage = 'mid';
          mid.push(item);
        } else {
          seg1.push(item);
        }
      } else if (stage === 'mid') {
        if (special) mid.push(item);
        else {
          stage = 'second';
          seg2.push(item);
        }
      } else if (stage === 'second') {
        if (special) {
          stage = 'end';
          trail.push(item);
        } else {
          seg2.push(item);
        }
      } else {
        trail.push(item);
      }
    }

    // Exact `longest_first` truncation: trim the longer segment one token at a time from its end, keeping all special tokens
    const budget = Math.max(0, maxTokens - lead.length - mid.length - trail.length);
    let len1 = seg1.length;
    let len2 = seg2.length;
    let overflow = len1 + len2 - budget;
    while (overflow > 0) {
      if (len1 >= len2 && len1 > 0) {
        len1--;
      } else if (len2 > 0) {
        len2--;
      } else {
        break;
      }
      overflow--;
    }

    const kept1 = seg1.slice(0, len1);
    const kept2 = seg2.slice(0, len2);
    finalPairs = [...lead, ...kept1, ...mid, ...kept2, ...trail];
    focus = [
      ...lead.map(() => 0),
      ...kept1.map(() => 0),
      ...mid.map(() => 0),
      ...kept2.map(() => 1),
      ...trail.map(() => 0),
    ];
  }

  const ids = finalPairs.map((x) => x.id);
  const tokens = finalPairs.map((x) => x.tok);
  const mask = finalPairs.map(() => 1);
  const padded = padToMultipleOf8(ids, mask, focus, padIdOf(tokenizer), maxTokens);
  const hasFocus = focus.some((v) => v === 1);
  return { padded, tokens, focus, hasFocus };
}

/** Extract the best span for one role (columns `startCol` and `endCol` in `spans` of shape `[tokens, 6]`),
 *  strictly inside `focus`, `end >= start`, at most 12 tokens long. Token 0 is treated as the "no span" baseline. */
function extractRoleSpan(
  spans: RawTensor,
  tokensLen: number,
  focus: readonly number[],
  judgedText: string,
  offsets: ReturnType<typeof reconstructFocusOffsets>,
  startCol: number,
  endCol: number,
): { s: number; e: number; text: string } | null {
  const data = spans.data;
  const cols = 6;
  const rows = Math.min(tokensLen, focus.length, Math.floor(data.length / cols));
  if (rows <= 0) return null;

  const noSpanScore = (data[0 * cols + startCol] ?? 0) + (data[0 * cols + endCol] ?? 0);
  let bestScore = noSpanScore;
  let bestStart = -1;
  let bestEnd = -1;

  for (let st = 0; st < rows; st++) {
    if (focus[st] !== 1) continue;
    const stScore = data[st * cols + startCol] ?? -Infinity;
    const maxEnd = Math.min(rows - 1, st + MAX_SPAN_TOKENS - 1);
    for (let en = st; en <= maxEnd; en++) {
      if (focus[en] !== 1) break;
      const score = stScore + (data[en * cols + endCol] ?? -Infinity);
      if (score > bestScore) {
        bestScore = score;
        bestStart = st;
        bestEnd = en;
      }
    }
  }

  if (bestStart < 0 || bestEnd < bestStart) return null;
  const charSpan = tokenRangeToCharSpan(judgedText, offsets, bestStart, bestEnd);
  if (!charSpan) return null;
  return { ...charSpan, text: judgedText.slice(charSpan.s, charSpan.e) };
}

/** Point at the filter verb being judged: the first whole-word match OUTSIDE double quotation marks,
 *  falling back to the first match anywhere (matching `mark_word` in training). */
export function markFilterVerb(sentence: string, verb: string): string {
  const esc = verb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const variants = verb.toLowerCase() === 'realised' || verb.toLowerCase() === 'realized' ? 'reali[sz]ed' : esc;
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${variants})(?![\\p{L}\\p{N}_])`, 'iu');
  const bare = sentence.replace(/\u201c[^\u201d]*\u201d|"[^"]*"/g, (m) => '\0'.repeat(m.length));
  const m = re.exec(bare) ?? re.exec(sentence);
  if (!m) return sentence;
  return `${sentence.slice(0, m.index)}<<${sentence.slice(m.index, m.index + m[0].length)}>>${sentence.slice(m.index + m[0].length)}`;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Reading aborted', 'AbortError');
  }
}

export function createModelSceneReader(opts: {
  revision: string;
  card: ModelCard;
  session: OnnxSessionLike;
  tokenizer: TokenizerLike;
  checks?: Partial<CheckSwitches>;
}): SceneReader {
  const { revision, card, session, tokenizer } = opts;
  const effectiveChecks = effectiveChecksForSkills(resolveChecks(opts.checks), card.skills);
  const defaultTasks = tasksForChecks(effectiveChecks, card.skills);

  async function runTask(judgedText: string, firstText: string | null, signal?: AbortSignal) {
    checkAborted(signal);
    const { padded, tokens, focus, hasFocus } = encodeWithFocus(tokenizer, judgedText, firstText, card.maxTokens);
    // Never run a task with an empty focus mask
    if (!hasFocus) return null;
    const out = await session.run({
      input_ids: padded.inputIds,
      attention_mask: padded.attentionMask,
      focus: padded.focus,
      length: padded.length,
    });
    checkAborted(signal);
    return { out, tokens, focus, length: padded.length };
  }

  return {
    revision,
    checks: effectiveChecks,
    skills: [...card.skills],
    async readScene(input: SceneReadInput, signal?: AbortSignal): Promise<SceneReading> {
      checkAborted(signal);
      const requested = new Set<ModelSkill>(input.tasks ?? defaultTasks);
      const trained = new Set<ModelSkill>(card.skills);
      const shouldRun = (skill: ModelSkill): boolean => trained.has(skill) && requested.has(skill);

      const [secRead] = readSections([{ id: input.secId, label: '', content: input.text }]);
      const paragraphs = secRead?.paragraphs ?? [];
      const who = whoIs(input.people);

      const passages: Passage[] = [];
      const events: SceneEvent[] = [];
      const filters: FilterVerdict[] = [];

      // 1. Passage task: runs ONLY if 'passage' is trained AND needed by active checks
      if (shouldRun('passage')) {
        for (const p of paragraphs) {
          checkAborted(signal);
          const pText = input.text.slice(p.s, p.e);
          if (!pText.trim()) continue;
          const res = await runTask(pText, null, signal);
          if (!res) continue;
          const kindProbs = softmax(res.out.kind.data);
          const bestKind = argmax(kindProbs);
          const kind: PassageKind = card.labels.kind[bestKind.idx] ?? 'other';

          const weatherProbs = softmax(res.out.weather.data);
          const yesIdx = card.labels.weather.indexOf('yes' as WeatherLabel);
          const yesProb = yesIdx >= 0 ? (weatherProbs[yesIdx] ?? 0) : 0;
          passages.push({
            s: p.s,
            e: p.e,
            weather: yesProb >= 0.5,
            p: bestKind.p,
            kind,
          });
        }
      }

      const allSentences: { s: number; e: number; text: string }[] = [];
      if (shouldRun('change') || shouldRun('filter')) {
        for (const p of paragraphs) {
          for (const sen of p.sentences) {
            const text = input.text.slice(sen.s, sen.e);
            if (text.trim()) allSentences.push({ s: sen.s, e: sen.e, text });
          }
        }
      }

      // 2. What changed + Details: runs ONLY if 'change' is trained AND needed by active checks
      if (shouldRun('change')) {
        for (let i = 0; i < allSentences.length; i++) {
          checkAborted(signal);
          const sen = allSentences[i]!;
          const prevText = i > 0 ? allSentences[i - 1]!.text : null;

          const changeRes = await runTask(sen.text, prevText, signal);
          if (!changeRes) continue;
          const triggered: { change: Change; p: number }[] = [];
          for (let c = 0; c < card.labels.change.length; c++) {
            const score = changeRes.out.change.data[c];
            if (score === undefined) continue;
            const prob = sigmoid(score);
            if (prob >= card.changeThreshold) {
              triggered.push({ change: card.labels.change[c]!, p: prob });
            }
          }

          // Details run ONLY where a change was found
          for (const hit of triggered) {
            checkAborted(signal);
            const detRes = await runTask(sen.text, hit.change, signal);
            if (!detRes) continue;
            const whenProbs = softmax(detRes.out.when.data);
            const bestWhen = argmax(whenProbs);
            const when: WhenLabel = card.labels.when[bestWhen.idx] ?? 'now';

            const offsets = reconstructFocusOffsets(sen.text, detRes.tokens, detRes.focus);
            const whoSpan = extractRoleSpan(detRes.out.spans, detRes.length, detRes.focus, sen.text, offsets, 0, 1);
            const whatSpan = extractRoleSpan(detRes.out.spans, detRes.length, detRes.focus, sen.text, offsets, 2, 3);
            const toSpan = extractRoleSpan(detRes.out.spans, detRes.length, detRes.focus, sen.text, offsets, 4, 5);

            const toMention = (sp: { s: number; e: number; text: string } | null, resolvePerson: boolean): Mention | null => {
              if (!sp) return null;
              const person = resolvePerson ? matchScenePerson(sp.text, input.people, who)?.id ?? null : null;
              return { text: sp.text, s: sen.s + sp.s, e: sen.s + sp.e, person };
            };

            events.push({
              s: sen.s,
              e: sen.e,
              change: hit.change,
              when,
              who: toMention(whoSpan, true),
              what: toMention(whatSpan, false),
              to: toMention(toSpan, true),
              p: hit.p,
            });
          }
        }
      }

      // 3. Filter skill: runs ONLY if 'filter' is trained AND needed AND only on Part 1 filter targets.
      // When card.cutLine === null, no confidence level met the bar -> filter skill must NEVER answer "cut".
      if (shouldRun('filter')) {
        for (const target of input.filterTargets) {
          checkAborted(signal);
          const rawSen = input.text.slice(target.s, target.e);
          if (!rawSen.trim()) continue;
          if (card.cutLine === null) {
            filters.push({
              s: target.s,
              e: target.e,
              verb: target.verb,
              verdict: 'keep',
              p: 0,
              cutLine: null,
            });
            continue;
          }
          const idx = allSentences.findIndex((x) => x.s <= target.s && x.e >= target.e);
          const prevText = idx > 0 ? allSentences[idx - 1]!.text : null;
          const marked = markFilterVerb(rawSen, target.verb);
          const fRes = await runTask(marked, prevText, signal);
          if (!fRes) continue;
          const vProbs = softmax(fRes.out.verdict.data);
          const bestV = argmax(vProbs);
          const verdict: VerdictLabel = card.labels.verdict[bestV.idx] ?? 'keep';
          filters.push({
            s: target.s,
            e: target.e,
            verb: target.verb,
            verdict,
            p: bestV.p,
            cutLine: card.cutLine,
          });
        }
      }

      return {
        events,
        passages,
        speakers: [],
        ...(filters.length ? { filters } : {}),
      };
    },
  };
}
