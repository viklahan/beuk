import type { Paragraph, Sentence } from './text';

/* 1.5 Offer the cut (pure matcher): for a filter flag of exact shape "Name/pronoun + saw/noticed/realised + that + full clause",
   compute the tighter sentence. Returns null for any other shape, inside speech, where the sentence holds markup,
   where "that" points at a noun ("that burned smell"), or where any later verb could belong to the cut subject. */

export type Cut = { from: number; to: number; original: string; replacement: string };

const NOT_WHO = new Set([
  'What', 'Who', 'Which', 'That', 'Nobody', 'Nothing', 'It', 'This', 'There', 'And', 'But', 'Then', 'Never', 'If', 'When', 'As', 'The', 'A', 'An',
]);

const TITLE_OPT = "(?:(?:Mr|Mrs|Ms|Miss|Dr|Sir|Lady|Lord|Captain|Father|Sister|Brother|Aunt|Uncle|St|M|Mme|Mlle)\\.? )?";
const SHAPE_RE = new RegExp(`^(I|He|She|They|We|${TITLE_OPT}\\p{Lu}[\\p{L}'’-]*(?: \\p{Lu}[\\p{L}'’-]*){0,2}) (?:saw|noticed|reali[sz]ed) that (.+)$`, 'u');
const PREV_TITLE_RE = /\b(?:Mr|Mrs|Ms|Dr|St|M|Mme|Mlle)\.\s*$/;

const MARKUP_RE = /[#>*_[\]^~`\\<>]|!\[|\[\^|\]\(/;

const FINITE_AUX_RE =
  /\b(?:was|were|is|are|am|had|have|has|did|do|does|would|could|should|might|must|will|can|may|shan['’]t|won['’]t|can['’]t|couldn['’]t|wouldn['’]t|shouldn['’]t|didn['’]t|doesn['’]t|don['’]t|wasn['’]t|weren['’]t|isn['’]t|aren['’]t|hadn['’]t|hasn['’]t|haven['’]t)\b|['’](?:d|ll|ve|re|m|s)\b/i;

const IRREG_VERB_RE =
  /\b(?:came|went|ran|stood|sat|lay|laid|fell|rose|grew|knew|kept|held|left|lost|made|took|gave|got|saw|heard|felt|found|brought|bought|caught|taught|thought|fought|sought|told|sold|paid|said|led|fed|met|set|put|cut|shut|hit|hurt|let|bent|lent|sent|spent|built|burnt|slept|wept|crept|swept|knelt|dealt|meant|dreamt|leant|leapt|shone|spoke|broke|woke|chose|froze|stole|wore|tore|swore|bore|drew|blew|flew|threw|sank|drank|shrank|swam|began|rang|sang|sprang|hung|clung|flung|slung|stung|strung|swung|wrung|dug|spun|stuck|struck|won|rode|wrote|drove|strode|bit|hid|slid|lit|split|quit|spread|shed|fled|bled|bred|shook|became|overcame|forgave|ate|beat|seemed|looked|remained|stayed|turned|moved|opened|closed|stopped|started|ended|waited|needed|wanted|liked|loved|hated|feared|hoped|wished|tried|worked|lived|died|passed|reached|crossed|dropped|lifted|pulled|pushed|carried|followed|watched|stared|glanced|smiled|frowned|nodded|shrugged|sighed|laughed|cried|whispered|shouted|called|asked|answered|replied|belonged|mattered|happened|occurred|appeared|vanished|glowed|gleamed|burned|flickered|trembled|shivered|ached|leaned|rested|filled|covered|blocked|locked)\b/i;

const BARE_PARTICIPLE_START_RE =
  /^(?:\p{Ll}{3,}ed|broken|torn|worn|frozen|stolen|hidden|written|spoken|fallen|sunken|swollen|beaten|bitten|driven|shaken|shrunken|sunk|burnt|bent|built|lit|split|cut|shut|lost|left|kept|held|made|paid|sold|sent|spent|drawn|thrown|blown|grown|known|shown)\b/u;

const COORD_RE = /(?:[,;\u2014]\s*|\s+)\b(?:and|but|or|yet|so|nor)\b|[;\u2014]/gi;

/** True when `chunk` holds a finite verb or auxiliary. */
function hasVerb(chunk: string): boolean {
  if (FINITE_AUX_RE.test(chunk) || IRREG_VERB_RE.test(chunk)) return true;
  const ed = /\b(?:(a|an|the|this|that|these|those|my|your|his|her|its|our|their)\s+)?(\p{Ll}{3,}ed)\b/giu;
  for (const m of chunk.matchAll(ed)) {
    if (!m[1]) return true;
  }
  return false;
}

/** True when `clause` is a full finite clause with its own subject before the verb, and NOT a demonstrative NP ("that burned smell"). */
function isFullClause(clause: string): boolean {
  const words = clause.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [];
  if (words.length < 2) return false;
  // A declarative that-clause does not open with a bare past participle ("that burned smell again.")
  if (BARE_PARTICIPLE_START_RE.test(clause)) return false;
  // Require a finite verb strictly after the first word (subject comes before verb)
  const afterFirst = clause.slice(clause.indexOf(words[0]!) + words[0]!.length);
  return hasVerb(afterFirst);
}

/** True when a later coordinated or trailing clause could attach its verb to the cut subject (e.g. "and sat down",
 *  "and smiled", ", and as he detested him, would willingly have embraced"). When unsure, returns true (stay silent). */
function hasAttachedLaterVerb(clause: string): boolean {
  const re = new RegExp(COORD_RE.source, 'gi');
  for (const m of clause.matchAll(re)) {
    const before = clause.slice(0, m.index!);
    const after = clause.slice(m.index! + m[0].length).trimStart();
    if (!after) continue;
    // If no verb follows the coordinator/separator at all, it is a phrase coordination (e.g. "warm and dry")
    if (!hasVerb(after)) continue;
    // If no verb came before the coordinator, it is a compound subject (e.g. "his hand and wrist were cold")
    if (!hasVerb(before)) continue;
    // Both sides have verbs: a cut can move a later predicate onto the wrong subject or break the sentence's subject link
    return true;
  }
  return false;
}

/** Return the exact cut for a filter sentence, or null when the shape, speech, markup, demonstrative "that",
 *  or a later coordinated verb disqualifies it. */
export function filterCut(raw: string, masked: string, p: Paragraph, sen: Sentence): Cut | null {
  if (sen.spoken) return null;
  if (p.quotes.some((q) => q.s < sen.e && q.e > sen.s)) return null;
  if (sen.s > p.s && PREV_TITLE_RE.test(raw.slice(p.s, sen.s))) return null;
  const rawSen = raw.slice(sen.s, sen.e);
  const maskedSen = masked.slice(sen.s, sen.e);
  if (!rawSen || MARKUP_RE.test(rawSen)) return null;
  if (rawSen.replace(/(\p{L})\u2019(?=\p{L})/gu, "$1'") !== maskedSen) return null;
  const m = SHAPE_RE.exec(rawSen);
  if (!m) return null;
  const subj = m[1]!;
  if (NOT_WHO.has(subj.split(' ')[0]!)) return null;
  const rem = m[2]!.trimStart();
  if (!rem || /^["\u201c\u2018']/.test(rem)) return null;
  if (!isFullClause(rem)) return null;
  if (hasAttachedLaterVerb(rem)) return null;
  const replacement = rem[0]!.toLocaleUpperCase('en') + rem.slice(1);
  if (replacement === rawSen) return null;
  return { from: sen.s, to: sen.e, original: rawSen, replacement };
}
