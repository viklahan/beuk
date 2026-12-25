import type { Graded, GradePart, Measured } from './types.js';

/**
 * Turns the measures into one grade. The scale was set from what real books score (docs/typeset-grader.md has the table
 * and the reasoning): the most careful open books we could find come out at A, sound books with ordinary flaws at B and C,
 * and what a word processor or a browser makes of a justified page, left alone, at D and F.
 *
 * Every part is a curve from a share to 0..100, written as points and read straight between them. A part that cannot be
 * judged fairly in a book (word spacing in ragged text, facing pages in a file with hardly any) is left out and the
 * others carry its weight; the page says which were left out.
 */
type Curve = readonly (readonly [number, number])[];

/** Of the justified lines, the percentage with word spaces over 1.5 times the natural one. */
const LOOSE: Curve = [[0, 100], [1, 97], [3, 91], [5, 86], [10, 74], [20, 56], [30, 42], [45, 24], [70, 0]];
/** Lines over twice the natural space are the ones a reader sees from arm's length: each percent takes these points more. */
const GAPING = 4, GAPING_MOST = 24;
/* Letters opened, squeezed or stretched to fill a line count in the same coin (measure.ts, letter fit): a setter cannot buy
 * even word spaces with them. Only what nobody sees is free. */
/** Of the page turns inside a paragraph, the percentage that strand a line. A last line alone at the top of a page counts
 *  in full, a first line alone at the foot half: style books forgive the second more easily. Two lines are never counted. */
const STRANDED: Curve = [[0, 100], [2, 94], [5, 85], [10, 73], [20, 55], [35, 35], [60, 10], [100, 0]];
/** Of the facing pages that both run full, the percentage that end at different depths. */
const UNEVEN: Curve = [[0, 100], [3, 93], [10, 80], [25, 60], [50, 38], [100, 10]];

const LEAST_TURNS = 8, LEAST_PAIRS = 6;
/** Hyphens and short last lines alone do not make a grade. */
const LEAST_WEIGHT = 35;

export function onCurve(c: Curve, x: number): number {
  for (let i = 1; i < c.length; i++) {
    const [x0, y0] = c[i - 1]!, [x1, y1] = c[i]!;
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return c[c.length - 1]![1];
}

const LETTERS: readonly (readonly [number, string])[] = [[97, 'A+'], [93, 'A'], [90, 'A-'], [87, 'B+'], [83, 'B'], [80, 'B-'], [77, 'C+'], [73, 'C'], [70, 'C-'], [67, 'D+'], [63, 'D'], [60, 'D-']];
export const letterFor = (score: number): string => LETTERS.find(([least]) => score >= least)?.[1] ?? 'F';

export function gradeBook(r: Measured & { ok: true }): Graded {
  const m = r.measures, parts: GradePart[] = [];
  const add = (key: GradePart['key'], weight: number, score: number | null, why = '') => parts.push({ key, weight, score: score === null ? null : Math.round(Math.max(0, Math.min(100, score))), why });

  const w = m.words, per = (n: number) => (w.lines ? (100 * n) / w.lines : 0);
  add('spacing', 45, m.setting === 'justified' ? onCurve(LOOSE, per(w.over150.count + m.letters.asLoose)) - Math.min(GAPING_MOST, GAPING * per(w.over200.count + m.letters.asGaping)) : null,
    'The text is ragged right, so its word spaces do not stretch.');

  const stranded = m.widows.one + m.orphans.one / 2;
  add('stranded', 20, !m.columns && m.turns >= LEAST_TURNS ? onCurve(STRANDED, (100 * stranded) / m.turns) : null,
    m.columns ? 'The pages are set in columns.' : `Only ${m.turns} paragraphs run over a page turn; ${LEAST_TURNS} are needed.`);
  add('depth', 20, !m.columns && m.uneven.of >= LEAST_PAIRS ? onCurve(UNEVEN, 100 * m.uneven.share) : null,
    m.columns ? 'The pages are set in columns.' : `Only ${m.uneven.of} pairs of facing pages hold nothing but running text; ${LEAST_PAIRS} are needed.`);

  // Hyphens are no fault until there are many; three in a row are. Every book has a few short last lines.
  const hyphens = Math.max(0, 100 * m.hyphens.ends.share - 12) * 1.5;
  const ladders = m.hyphens.ends.of ? (1000 * m.hyphens.ladders) / m.hyphens.ends.of : 0;
  const runts = Math.max(0, 100 * m.runts.share - 2) * 4;
  add('details', 15, 100 - Math.min(30, hyphens) - Math.min(35, 6 * ladders) - Math.min(25, runts));

  const judged = parts.filter((p) => p.score !== null);
  const weight = judged.reduce((a, p) => a + p.weight, 0);
  if (weight < LEAST_WEIGHT) return { ok: false, reason: 'little-to-judge', detail: parts.filter((p) => p.score === null).map((p) => p.why).join(' '), pages: m.pages };
  const score = Math.round(judged.reduce((a, p) => a + p.score! * p.weight, 0) / weight);
  return { ...r, grade: { letter: letterFor(score), score, parts } };
}
