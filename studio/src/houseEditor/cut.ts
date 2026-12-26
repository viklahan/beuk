import type { Paragraph, Sentence } from './text';

/* 1.5 Offer the cut (pure matcher): for a filter flag of exact shape "Name/pronoun + saw/noticed/realised + that + full clause",
   compute the tighter sentence. Inverted safety rule: after the first verb of the that-clause, ANY joining word or
   punctuation ("and", "but", "or", "nor", "yet", "so", "then", ",", ";", "—", ":") disqualifies the cut unless what
   follows is plainly NOT a verb (a second predicate adjective, a second noun with its article, or a closed ", which/who ...,"
   relative clause). Also disqualifies "-ing" phrases after ",", "before", "after", "while", and pronominal/demonstrative "that". */

export type Cut = { from: number; to: number; original: string; replacement: string };

const NOT_WHO = new Set([
  'What', 'Who', 'Which', 'That', 'Nobody', 'Nothing', 'It', 'This', 'There', 'And', 'But', 'Then', 'Never', 'If', 'When', 'As', 'The', 'A', 'An',
]);

const TITLE_OPT = "(?:(?:Mr|Mrs|Ms|Miss|Dr|Sir|Lady|Lord|Captain|Father|Sister|Brother|Aunt|Uncle|St|M|Mme|Mlle)\\.? )?";
const SHAPE_RE = new RegExp(`^(I|He|She|They|We|${TITLE_OPT}\\p{Lu}[\\p{L}'’-]*(?: \\p{Lu}[\\p{L}'’-]*){0,2}) (?:saw|noticed|reali[sz]ed) that (.+)$`, 'u');
const TITLED = new RegExp(`^${TITLE_OPT.replace(/\?$/, '')}`, 'u');
const PREV_TITLE_RE = /\b(?:Mr|Mrs|Ms|Dr|St|M|Mme|Mlle)\.\s*$/;
const MARKUP_RE = /[#>*_[\]^~`\\<>]|!\[|\[\^|\]\(/;

/** Words immediately after "that" which show "that" stands alone as a pronoun ("that thing"), not a clause introducer. */
const AFTER_PRONOUN_THAT_RE =
  /^(?:in|on|at|to|for|from|with|by|of|about|into|onto|over|under|through|across|between|among|behind|beside|near|against|toward|towards|without|within|upon|above|below|beneath|beyond|around|along|off|out|up|down|during|since|until|till|before|after|past|despite|except|like|unlike|via|as|when|while|and|but|or|nor|yet|so|then|because|although|though|unless|if|whether|than|too|also|already|again|once|twice|never|always|still)\b|^(?:(?:right|just|even|only|long|shortly|soon|immediately|straight)\s+(?:before|after|when|as|while|then|now|away|there|here|in|on|at|by|from|with|for|if|because)\b)|^the\s+(?:(?:very|first|last|next)\s+)?(?:moment|instant|second|minute|day|night|hour|time)\s+(?:he|she|they|I|we|\p{Lu})/iu;

/** 7. A declarative that-clause must start with a proper name (capitalized), a pronoun, a determiner/possessive,
 *  or a quantifier/number — NOT a bare common noun or adjective ("that coat he had lost", "that man who...",
 *  "that door was shut"), where "that" may be pointing at a thing. */
const CLAUSE_START_OK_RE =
  /^(?:\p{Lu}|\d+|(?:the|a|an|this|these|those|my|your|his|her|its|our|their|he|she|it|they|we|you|there|here|someone|somebody|something|everyone|everybody|everything|anyone|anybody|anything|nobody|nothing|none|neither|either|some|any|no|every|each|all|both|many|much|few|several|most|more|enough|half|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|even|only|nearly|almost|not|never)\b|one\s+of\b)/u;

/** A declarative that-clause does not start with a bare past participle ("that burned smell", "that broken glass"). */
const BARE_PARTICIPLE_START_RE =
  /^(?:\p{Ll}{3,}ed|broken|torn|worn|frozen|stolen|hidden|written|spoken|fallen|sunken|swollen|beaten|bitten|driven|shaken|shrunken|sunk|burnt|bent|built|lit|split|cut|shut|lost|left|kept|held|made|paid|sold|sent|spent|drawn|thrown|blown|grown|known|shown)\b/u;

/** An "-ing" phrase after a comma or after before/after/while may belong to the person who was cut. */
const DANGLING_ING_RE =
  /(?:,\s*(?:(?:slowly|quickly|quietly|softly|still|again|just|then|carefully|finally|barely|almost)\s+)?|\b(?:before|after|while)\s+(?:(?:slowly|quickly|quietly|softly|still|again|just|then|carefully|finally)\s+)?)\p{Ll}{2,}ing\b/iu;

/** Closed non-restrictive relative clause (", which leaked," / ", who stood nearby,") that ends with a comma. */
const CLOSED_REL_RE = /,\s*(?:which|who|whose)\s+[^,;:.!?\u2014]+,\s*/gi;

const FINITE_AUX_RE =
  /\b(?:was|were|is|are|am|had|have|has|did|do|does|would|could|should|might|must|will|can|may|shan['’]t|won['’]t|can['’]t|couldn['’]t|wouldn['’]t|shouldn['’]t|didn['’]t|doesn['’]t|don['’]t|wasn['’]t|weren['’]t|isn['’]t|aren['’]t|hadn['’]t|hasn['’]t|haven['’]t)\b|['’](?:d|ll|ve|re|m|s)\b/i;

const IRREG_VERB_RE =
  /\b(?:came|went|ran|stood|sat|lay|laid|fell|rose|grew|knew|kept|held|left|lost|made|took|gave|got|forgot|saw|heard|felt|found|brought|bought|caught|taught|thought|fought|sought|told|sold|paid|said|led|fed|met|set|put|cut|shut|hit|hurt|let|bent|lent|sent|spent|built|burnt|slept|wept|crept|swept|knelt|dealt|meant|dreamt|leant|leapt|shone|spoke|broke|woke|chose|froze|stole|wore|tore|swore|bore|drew|blew|flew|threw|sank|drank|shrank|swam|began|rang|sang|sprang|stank|hung|clung|flung|slung|stung|strung|swung|wrung|dug|spun|stuck|struck|won|rode|wrote|drove|strode|bit|hid|slid|lit|split|quit|spread|shed|fled|bled|bred|shook|became|overcame|forgave|forbade|bade|ate|beat|spat|sped|shot|bound|wound|ground|seemed|looked|remained|stayed|turned|moved|opened|closed|stopped|started|ended|waited|needed|wanted|liked|loved|hated|feared|hoped|wished|tried|worked|lived|died|passed|reached|crossed|dropped|lifted|pulled|pushed|carried|followed|watched|stared|glanced|smiled|frowned|nodded|shrugged|sighed|laughed|cried|whispered|shouted|called|asked|answered|replied|belonged|mattered|happened|occurred|appeared|vanished|glowed|gleamed|burned|flickered|trembled|shivered|ached|leaned|rested|filled|covered|blocked|locked)\b/i;

/** Plain predicate adjectives (allowlist + safe adjective suffixes) so an unknown verb can never pass as a second adjective. */
const SAFE_ADJ_WORDS = new Set(
  'cold dark warm dry wet empty full quiet loud bright dim pale deep wide narrow long short tall small large big heavy light sharp dull rough smooth soft hard clean dirty old new young fresh stale sweet bitter sour hot cool damp clear grey gray black white red blue green brown yellow silver gold golden weak strong steady unsteady calm still safe plain bare open thin thick flat steep high low near far close loose tight stiff sore raw dead alive sick ill well fine fair poor rich cheap dear strange odd wrong right true false real fake good bad late early fast slow quick brief rare common simple free busy ready sure certain lone alone silent gentle fierce wild tame harsh mild faint stern grave grim bleak stark crisp brisk dense sparse neat tidy chill vast huge tiny hollow solid brittle fragile'.split(' '),
);
const SAFE_ADJ_SUFFIX_RE = /^(?:[a-z]{3,}(?:y|ful|less|ous|ive|able|ible|al|ic|ish|ary|ory|ant|ent))$/;

/** Plain second noun with its article/determiner (2 or 3 words: "a map", "the old key", "his coat"). */
const ARTICLE_NOUN_RE = /^(?:a|an|the|his|her|their|my|our|your|its|this|that|these|those|some|no)\s+(?:[a-z'-]+\s+)?[a-z'-]+$/i;

/** Linking verbs that take predicate adjectives ("was cold and dark", "seemed calm and steady"). */
const LINKING_VERB_RE = /\b(?:was|were|is|are|am|been|be|seemed|looked|felt|grew|turned|became|remained|stayed)\b/i;

const FIRST_VERB_END_RE = new RegExp(
  `${FINITE_AUX_RE.source}|${IRREG_VERB_RE.source}|\\b\\p{Ll}{3,}ed\\b`,
  'iu',
);

const JOIN_OR_PUNCT_RE = /[,;:\u2014&]|\b(?:and|but|or|nor|yet|so|then)\b/i;

/** Joining word or clause break before which the first finite verb of the that-clause MUST appear.
 *  Prevents demonstrative/pronominal "that" ("She saw that man and smiled", "She noticed that box when he entered",
 *  "She saw that coat & walked away") from borrowing a verb after a joiner. */
const BEFORE_VERB_JOIN_RE =
  /[,;:\u2014&]|\b(?:and|but|or|nor|yet|so|then|when|while|whenever|where|as|because|since|until|till|before|after|if|unless|though|although|whether)\b/i;

/** Find the end index of the first finite verb strictly after word 0 (the subject) AND strictly before any joining
 *  word or clause punctuation in `clause`, or -1. */
function firstVerbEnd(clause: string): number {
  const words = clause.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [];
  if (words.length < 2) return -1;
  const startAfterFirst = clause.indexOf(words[0]!) + words[0]!.length;
  const rest = clause.slice(startAfterFirst);
  const joinM = BEFORE_VERB_JOIN_RE.exec(rest);
  const searchArea = joinM ? rest.slice(0, joinM.index) : rest;
  const m = FIRST_VERB_END_RE.exec(searchArea);
  if (!m) return -1;
  // Reject a regular -ed word directly preceded by a determiner ("that red painted door")
  if (!FINITE_AUX_RE.test(m[0]) && !IRREG_VERB_RE.test(m[0])) {
    const before = clause.slice(0, startAfterFirst + m.index);
    if (/\b(?:a|an|the|this|that|these|those|my|your|his|her|its|our|their)\s+(?:\p{Ll}+\s+)?$/iu.test(before)) return -1;
  }
  return startAfterFirst + m.index + m[0].length;
}

function isPlainAdjective(word: string): boolean {
  const w = word.toLowerCase();
  if (w.endsWith('ed') || IRREG_VERB_RE.test(w) || FINITE_AUX_RE.test(w)) return false;
  return SAFE_ADJ_WORDS.has(w) || SAFE_ADJ_SUFFIX_RE.test(w);
}

/** Inverted safety check: after the first verb of the that-clause, refuse ANY joining word or punctuation
 *  unless what follows is plainly a second adjective, a second noun with its article, or a closed ", which/who ...," clause. */
function isSafeAfterFirstVerb(maskedClause: string, verbEnd: number): boolean {
  const beforeVerbEnd = maskedClause.slice(0, verbEnd);
  const tail = maskedClause.slice(verbEnd).replace(/[.!?\u2026]+$/, '').trim();
  if (!tail) return true;
  if (!JOIN_OR_PUNCT_RE.test(tail)) return true;

  // Reject any comma, semicolon, colon, dash, or non-(and/or) joiner ("but", "nor", "yet", "so", "then")
  if (/[,;:\u2014]|\b(?:but|nor|yet|so|then)\b/i.test(tail)) return false;

  // Only bare "and" / "or" / "&" remain: require at most one joiner, something before it, and verify what follows is plainly NOT a verb
  const parts = tail.split(/\s*(?:\b(?:and|or)\b|&)\s*/i);
  if (parts.length !== 2) return false;
  const beforeJoin = parts[0]!.trim();
  const after = parts[1]!.trim();
  if (!beforeJoin || !after) return false;

  // Safe case 1: a second noun with its article/determiner (2 or 3 words, containing no finite verb)
  if (ARTICLE_NOUN_RE.test(after) && !FINITE_AUX_RE.test(after) && !IRREG_VERB_RE.test(after)) {
    const ws = after.split(/\s+/);
    const lastW = ws[ws.length - 1]!.toLowerCase();
    if (lastW.endsWith('ed') || lastW.endsWith('ing')) return false;
    if (ws.length === 3 && (ws[1]!.toLowerCase().endsWith('ed') || ws[1]!.toLowerCase().endsWith('ing'))) return false;
    return true;
  }

  // Safe case 2: a second plain predicate adjective after a linking verb ("was cold and dark", "seemed calm and steady")
  if (LINKING_VERB_RE.test(beforeVerbEnd)) {
    const adjM = /^(?:(?:very|quite|too|so|fairly|rather)\s+)?([a-z]+)$/i.exec(after);
    if (adjM && isPlainAdjective(adjM[1]!)) return true;
  }

  return false;
}

/** Return the exact cut for a filter sentence, or null when shape, speech, markup, pronominal/demonstrative "that",
 *  a dangling "-ing" phrase, or an unsafe trailing clause disqualifies it. `isName`: the book's Covenant has this name. */
export function filterCut(raw: string, masked: string, p: Paragraph, sen: Sentence, isName: (s: string) => boolean = () => false): Cut | null {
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
  // "Perhaps Nora", "Only Nora": a capital opens every sentence, so two words are a name only when the book says so
  if (subj.includes(' ') && !TITLED.test(subj) && !isName(subj)) return null;
  const rem = m[2]!.trimStart();
  if (!rem || /^["\u201c\u2018']/.test(rem)) return null;

  // Standalone "that" followed by a preposition/joiner, bare participle, OR bare common noun ("that coat he had lost", "that door was shut")
  if (AFTER_PRONOUN_THAT_RE.test(rem) || BARE_PARTICIPLE_START_RE.test(rem) || !CLAUSE_START_OK_RE.test(rem)) return null;

  // "-ing" phrase after a comma, or after "before", "after", "while", may belong to the cut subject
  if (DANGLING_ING_RE.test(rem)) return null;

  // Allow closed ", which/who ...," relative clauses (remove them before checking the main clause's joiners)
  const simplified = rem.replace(CLOSED_REL_RE, ' ');
  // Still refuse any remaining ", which/who" that did not close with a comma
  if (/,\s*(?:which|who|whose)\b/i.test(simplified)) return null;

  const vEnd = firstVerbEnd(simplified);
  if (vEnd < 0) return null;
  if (!isSafeAfterFirstVerb(simplified, vEnd)) return null;

  const replacement = rem[0]!.toLocaleUpperCase('en') + rem.slice(1);
  if (replacement === rawSen) return null;
  return { from: sen.s, to: sen.e, original: rawSen, replacement };
}
