import type { Paragraph, Sentence } from './text';

/* 1.5 Offer the cut (pure matcher): for a filter flag of exact shape "Name/pronoun + saw/noticed/realised + that + full clause",
   compute the tighter sentence. Returns null for any other shape, inside speech, or where the sentence holds markup. */

export type Cut = { from: number; to: number; original: string; replacement: string };

const NOT_WHO = new Set([
  'What', 'Who', 'Which', 'That', 'Nobody', 'Nothing', 'It', 'This', 'There', 'And', 'But', 'Then', 'Never', 'If', 'When', 'As', 'The', 'A', 'An',
]);

const SHAPE_RE = /^(I|He|She|They|We|\p{Lu}[\p{L}'’-]*(?: \p{Lu}[\p{L}'’-]*){0,2}) (?:saw|noticed|reali[sz]ed) that (.+)$/u;

const MARKUP_RE = /[#>*_[\]^~`\\<>]|!\[|\[\^|\]\(/;

const FINITE_AUX_RE =
  /\b(?:was|were|is|are|am|had|have|has|did|do|does|would|could|should|might|must|will|can|may|shan['’]t|won['’]t|can['’]t|couldn['’]t|wouldn['’]t|shouldn['’]t|didn['’]t|doesn['’]t|don['’]t|wasn['’]t|weren['’]t|isn['’]t|aren['’]t|hadn['’]t|hasn['’]t|haven['’]t)\b|['’](?:d|ll|ve|re|m|s)\b/i;

const IRREG_VERB_RE =
  /\b(?:came|went|ran|stood|sat|lay|laid|fell|rose|grew|knew|kept|held|left|lost|made|took|gave|got|saw|heard|felt|found|brought|bought|caught|taught|thought|fought|sought|told|sold|paid|said|led|fed|met|set|put|cut|shut|hit|hurt|let|bent|lent|sent|spent|built|burnt|slept|wept|crept|swept|knelt|dealt|meant|dreamt|leant|leapt|shone|spoke|broke|woke|chose|froze|stole|wore|tore|swore|bore|drew|blew|flew|threw|sank|drank|shrank|swam|began|rang|sang|sprang|hung|clung|flung|slung|stung|strung|swung|wrung|dug|spun|stuck|struck|won|rode|wrote|drove|strode|bit|hid|slid|lit|split|quit|spread|shed|fled|bled|bred|shook|became|overcame|forgave|ate|beat|seemed|looked|remained|stayed|turned|moved|opened|closed|stopped|started|ended|waited|needed|wanted|liked|loved|hated|feared|hoped|wished|tried|worked|lived|died|passed|reached|crossed|dropped|lifted|pulled|pushed|carried|followed|watched|stared|glanced|smiled|frowned|nodded|shrugged|sighed|laughed|cried|whispered|shouted|called|asked|answered|replied|belonged|mattered|happened|occurred|appeared|vanished|glowed|gleamed|burned|flickered|trembled|shivered|ached|leaned|rested|filled|covered|blocked|locked)\b/i;

/** True when `clause` looks like a full finite clause rather than a demonstrative noun phrase ("that door"). */
function isFullClause(clause: string): boolean {
  const words = clause.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [];
  if (words.length < 2) return false;
  if (FINITE_AUX_RE.test(clause) || IRREG_VERB_RE.test(clause)) return true;
  // A regular -ed verb not directly preceded by a determiner (avoids "that painted door")
  const ed = /\b(?:(a|an|the|this|that|these|those|my|your|his|her|its|our|their)\s+)?(\p{Ll}{3,}ed)\b/giu;
  for (const m of clause.matchAll(ed)) {
    if (!m[1]) return true;
  }
  return false;
}

/** Return the exact cut for a filter sentence, or null when the shape, speech or markup disqualifies it. */
export function filterCut(raw: string, masked: string, p: Paragraph, sen: Sentence): Cut | null {
  if (sen.spoken) return null;
  if (p.quotes.some((q) => q.s < sen.e && q.e > sen.s)) return null;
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
  const replacement = rem[0]!.toLocaleUpperCase('en') + rem.slice(1);
  if (replacement === rawSen) return null;
  return { from: sen.s, to: sen.e, original: rawSen, replacement };
}
