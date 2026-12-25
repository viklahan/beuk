import {
  resolveChecks,
  type Change,
  type CheckSwitches,
  type FilterVerdict,
  type Mention,
  type Passage,
  type PassageKind,
  type SceneEvent,
  type SceneReadInput,
  type SceneReader,
  type SceneReading,
} from '../events';
import { matchPersonName } from '../ledger';
import { whoIs } from '../rules';
import { readSections } from '../text';
import type { ModelCard, VerdictLabel, WeatherLabel, WhenLabel } from './card';
import { padToMultipleOf8, reconstructFocusOffsets, tokenRangeToCharSpan } from './offsets';

/* Part 3.1 & 3.2 — Pure inference runner for the multi-head ONNX model.
   Runs identically in the browser Web Worker (worker.ts) and in unit tests with a hand-written fake session.
   - Inputs (all int64, shape [1, length], <= 512, padded to a multiple of 8): input_ids, attention_mask, focus.
   - Outputs (raw scores): change (12), kind (7), weather (2), verdict (3), when (3), spans (tokens x 6).
   - Label order is read strictly from the validated ModelCard, never hardcoded.
   - Runs details (when, spans) ONLY where a change >= threshold was found, and filter ONLY on Part 1 filter targets. */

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

/** Encode a single text or a `(firstText, judgedText)` pair and construct the exact `focus` mask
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
} {
  const enc = firstText
    ? tokenizer.encode(firstText, { text_pair: judgedText, add_special_tokens: true })
    : tokenizer.encode(judgedText, { add_special_tokens: true });

  const ids = enc.ids.slice(0, maxTokens);
  const tokens = enc.tokens.slice(0, maxTokens);
  const mask = enc.attention_mask.slice(0, maxTokens);
  const focus = new Array<number>(ids.length).fill(0);

  if (!firstText) {
    for (let i = 0; i < tokens.length; i++) {
      if (!SPECIAL_TOKEN_RE.test(tokens[i]!)) focus[i] = 1;
    }
  } else {
    // Pair encoding: skip initial special token(s), segment 1 tokens, and the middle separator(s),
    // then mark non-special tokens of segment 2 until the trailing special token.
    let stage: 'lead' | 'first' | 'mid' | 'second' | 'end' = 'lead';
    for (let i = 0; i < tokens.length; i++) {
      const special = SPECIAL_TOKEN_RE.test(tokens[i]!);
      if (stage === 'lead') {
        if (!special) stage = 'first';
      } else if (stage === 'first') {
        if (special) stage = 'mid';
      } else if (stage === 'mid') {
        if (!special) {
          stage = 'second';
          focus[i] = 1;
        }
      } else if (stage === 'second') {
        if (special) stage = 'end';
        else focus[i] = 1;
      }
    }
  }

  const padded = padToMultipleOf8(ids, mask, focus, padIdOf(tokenizer), maxTokens);
  return { padded, tokens, focus };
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

/** Mark the target filter verb inside a sentence with `<<...>>` (3.1: `Mara <<saw>> that …`). */
export function markFilterVerb(sentence: string, verb: string): string {
  const esc = verb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const variants = verb === 'realised' ? 'reali[sz]ed' : esc;
  const re = new RegExp(`\\b(${variants})\\b`, 'i');
  return re.test(sentence) ? sentence.replace(re, '<<$1>>') : sentence;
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
  const checks = resolveChecks(opts.checks);

  async function runTask(judgedText: string, firstText: string | null, signal?: AbortSignal) {
    checkAborted(signal);
    const { padded, tokens, focus } = encodeWithFocus(tokenizer, judgedText, firstText, card.maxTokens);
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
    checks,
    async readScene(input: SceneReadInput, signal?: AbortSignal): Promise<SceneReading> {
      checkAborted(signal);
      const [secRead] = readSections([{ id: input.secId, label: '', content: input.text }]);
      const paragraphs = secRead?.paragraphs ?? [];
      const who = whoIs(input.people);

      const passages: Passage[] = [];
      const events: SceneEvent[] = [];
      const filters: FilterVerdict[] = [];

      // 1. Passage task: single text per paragraph -> kind + weather
      for (const p of paragraphs) {
        checkAborted(signal);
        const pText = input.text.slice(p.s, p.e);
        if (!pText.trim()) continue;
        const { out } = await runTask(pText, null, signal);
        const kindProbs = softmax(out.kind.data);
        const bestKind = argmax(kindProbs);
        const kind: PassageKind = card.labels.kind[bestKind.idx] ?? 'other';

        const weatherProbs = softmax(out.weather.data);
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

      // 2. What changed + Details (when, spans) per sentence in scene order
      const allSentences: { s: number; e: number; text: string }[] = [];
      for (const p of paragraphs) {
        for (const sen of p.sentences) {
          const text = input.text.slice(sen.s, sen.e);
          if (text.trim()) allSentences.push({ s: sen.s, e: sen.e, text });
        }
      }

      for (let i = 0; i < allSentences.length; i++) {
        checkAborted(signal);
        const sen = allSentences[i]!;
        const prevText = i > 0 ? allSentences[i - 1]!.text : null;

        const { out: changeOut } = await runTask(sen.text, prevText, signal);
        const triggered: { change: Change; p: number }[] = [];
        for (let c = 0; c < card.labels.change.length; c++) {
          const score = changeOut.change.data[c];
          if (score === undefined) continue;
          const prob = sigmoid(score);
          if (prob >= card.changeThreshold) {
            triggered.push({ change: card.labels.change[c]!, p: prob });
          }
        }

        // Details run ONLY where a change was found (3.2)
        for (const hit of triggered) {
          checkAborted(signal);
          const { out: detOut, tokens, focus, length } = await runTask(sen.text, hit.change, signal);
          const whenProbs = softmax(detOut.when.data);
          const bestWhen = argmax(whenProbs);
          const when: WhenLabel = card.labels.when[bestWhen.idx] ?? 'now';

          const offsets = reconstructFocusOffsets(sen.text, tokens, focus);
          const whoSpan = extractRoleSpan(detOut.spans, length, focus, sen.text, offsets, 0, 1);
          const whatSpan = extractRoleSpan(detOut.spans, length, focus, sen.text, offsets, 2, 3);
          const toSpan = extractRoleSpan(detOut.spans, length, focus, sen.text, offsets, 4, 5);

          const toMention = (sp: { s: number; e: number; text: string } | null, resolvePerson: boolean): Mention | null => {
            if (!sp) return null;
            const person = resolvePerson ? matchPersonName(sp.text, input.people, who)?.id ?? null : null;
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

      // 3. Filter skill: ONLY runs on filter sentences Part 1 rules already found (3.2)
      for (const target of input.filterTargets) {
        checkAborted(signal);
        const rawSen = input.text.slice(target.s, target.e);
        if (!rawSen.trim()) continue;
        const idx = allSentences.findIndex((x) => x.s <= target.s && x.e >= target.e);
        const prevText = idx > 0 ? allSentences[idx - 1]!.text : null;
        const marked = markFilterVerb(rawSen, target.verb);
        const { out: fOut } = await runTask(marked, prevText, signal);
        const vProbs = softmax(fOut.verdict.data);
        const bestV = argmax(vProbs);
        const verdict: VerdictLabel = card.labels.verdict[bestV.idx] ?? 'keep';
        filters.push({
          s: target.s,
          e: target.e,
          verb: target.verb,
          verdict,
          p: bestV.p,
          cutLine: card.filterCutLine,
        });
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
