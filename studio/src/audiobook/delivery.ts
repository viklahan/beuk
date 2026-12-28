import type { LineAs } from './types';
import { letterCloses, letterOpens } from './page';
import { MIMIC, SHOUT, THINK, WHISPER } from './words';

/* How a speech is said, from the words round it. Every cue is read in the words of the telling, never guessed from the mood. */

const NOT = /\b(?:not|never|without|nor|neither|no longer|didn't|did not|wasn't|don't|doesn't|couldn't|wouldn't|instead of|rather than|stopped|no need to)\s+(?:\w+\s+){0,2}$/i;
/** Does `re` match, and not behind a "not"? */
function has(t: string, re: RegExp): boolean {
  for (const m of t.matchAll(new RegExp(re.source, 'giu'))) if (!NOT.test(t.slice(Math.max(0, m.index - 40), m.index))) return true;
  return false;
}
const words = (s: Set<string>): string => [...s].join('|');

const WHISPERED = new RegExp(`\\b(?:${words(WHISPER)})\\b(?!\\s+(?:campaign|gallery))`);
const LOW = /\b(?:in|to|into) (?:a|an|his|her|my|their|the) (?:[\p{L}-]+,? ){0,3}(?:whispers?|undertone)\b|\bunder (?:his|her|my|their|your) breath\b|\bin whispers\b|\b(?:above|more than|beyond|but) a whisper\b|\b(?:barely|scarcely|hardly) audibl[ey]\b|\bsotto voce\b/u;
/** "It was barely a whisper." after the speech. */
const WHISPER_LATER = /^(?:it|this|that|the words?|his words?|her words?|his voice|her voice|my voice|the voice|the sound)\b[^.!?]{0,40}\bwhisper(?:ed)?\b/i;
const SHOUTED = new RegExp(`\\b(?:${words(SHOUT)})\\b`);
const LOUD = /\bat the top of (?:his|her|my|their|its) (?:voice|lungs?|voices)\b|\bin a (?:\p{L}+ )?(?:shout|roar|yell|bellow|scream)\b|\b(?:raised|raising|lifted) (?:his|her|my|their) voice\b|\bcupp(?:ed|ing) (?:his|her|my|their) hands\b[^.]{0,30}\bmouth\b|\b(?:called|yelled|cried) (?:out )?(?:over|above) the (?:noise|din|wind|roar|music|engine|crowd|storm|waves|traffic)\b/u;
const SHOUT_LATER = /^(?:it|this|that|the words?|his words?|her words?|his voice|her voice|my voice)\b[^.!?]{0,40}\b(?:shout(?:ed)?|scream|roar|yell|bellow)\b/i;
const THOUGHT = /\b(?:said|told|says|tells|telling|saying) (?:to )?(?:himself|herself|myself|themselves|yourself)\b|\b(?:mused|reflected|repeated|asked|added) (?:to )?(?:himself|herself|myself)\b|\bin (?:his|her|my) (?:own )?(?:head|mind)\b(?! (?:was|were|had))/;
const ALOUD = /\b(?:aloud|out loud|under (?:his|her|my) breath)\b/;
const THING = '(?:letters?|notes?|messages?|telegrams?|cables?|signs?|plaque|card|postcard|e-?mail|text(?: message)?|headlines?|inscription|label|notice|poster|page|envelope|diary|entry|caption|screen|banner|memo|invitation|tombstone|headstone|gravestone)';
const WRITTEN = new RegExp(`\\b(?:the|a|an|his|her|my|their|its|this|that|one|\\p{L}+'s) (?:\\p{L}+ ){0,2}${THING} (?:(?!and|he|she|i|who|then|they)\\p{L}+ ){0,4}(?:said|read|ran|reads|says|went|began|announced|declared|stated)\\b|\\b(?:it|which) (?:read|ran)\\s*[:,]?\\s*$|\\b(?:had|has) (?:written|scrawled|scribbled|typed)\\b|\\b(?:written|printed|scrawled|scribbled|typed|painted|engraved|carved|lettered) (?:on|in|across|under|over|below|above|by)\\b`, 'iu');
const READ_OUT = /\bread(?:ing)? (?:(?:it|this|the \p{L}+|a \p{L}+|his \p{L}+|her \p{L}+) )?(?:aloud|out(?: loud)?|from the)\b|\bread(?:ing)?\s*[:,]\s*$/iu;
const WIRE = '(?:radio|phone|telephone|telephone line|phone line|intercom|entryphone|speakerphone|loudspeaker|receiver|handset|walkie-talkie|tannoy|earpiece|headset|headphones|comms|mobile phone|cell ?phone|baby monitor|answering machine|voicemail|answerphone)';
/** The voice comes out of the machine. */
const FAR = new RegExp(`\\b(?:at|on|from) the other end(?: of the (?:line|phone|wire|telephone))?\\b(?! of)|\\b(?:down|over|on) the line\\b|\\bover the speakers?\\b|\\b(?:voices?|words?|reply|answer|said|came|come|crackled|says|asked|replied|answered|spoke|speaking|whispered|shouted)\\b[^.!?;]{0,45}\\b(?:over|on|from|through|down|out of|via|across)\\s+(?:the|his|her|my|a|an|its)\\s+(?:\\w+\\s+)?${WIRE}\\b|\\b(?:the|his|her|my|a)\\s+(?:\\w+\\s+)?${WIRE}\\s+(?:crackled|squawked|said|hissed|barked)\\b|\\bvoice\\b[^.!?;]{0,30}\\bcrackled\\b|\\bcrackled (?:the|a) voice\\b`, 'iu');
/** The speaker talks into it: here, in the room. */
const NEAR = new RegExp(`\\binto\\s+(?:the|his|her|my|a|its)\\s+(?:\\w+\\s+)?(?:${WIRE}|mouthpiece|microphone)\\b`, 'iu');
export const RINGS = new RegExp(`\\b(?:phone|telephone|mobile|cell)\\b[^.!?]{0,40}\\b(?:rang|ringing|buzzed|buzzing|vibrated|trilled|shrilled)\\b`, 'iu');
export const PICKS_UP = new RegExp(`\\b(?:picked up|answered|snatched up|grabbed|lifted|seized|reached for|took up|put)\\b[^.!?]{0,30}\\b${WIRE}\\b|\\bpicked (?:it|the (?:phone|receiver)) up\\b|\\b(?:picked up|answered)(?: it)?(?: \\p{L}+ly)?(?: on the \\p{L}+ (?:ring|try))?\\s*(?:[.,:]|$)|\\b(?:dialled|dialed|telephoned|phoned|rang|called) (?:the|his|her|my|\\p{Lu}\\p{L}+)\\b|\\bput (?:him|her|them|it) on speaker\\b`, 'iu');
export const HANGS_UP = new RegExp(`\\b(?:hung up|rang off|hangs up|hanging up|putting down the (?:phone|receiver|telephone)|put (?:down )?the (?:phone|receiver)(?: down)?|put down the (?:phone|receiver|telephone)|set down the (?:phone|receiver)|replaced the receiver|line (?:went|was) dead|(?:ended|cut|disconnected) the call|clicked off|call (?:ended|was over)|pocketed (?:the|his|her|my) (?:phone|mobile))\\b`, 'iu');
export const farVoice = (t: string): boolean => FAR.test(t) && !NEAR.test(t);
export const nearVoice = (t: string): boolean => NEAR.test(t);

/** "Tom's voice", "the judge's voice" */
const ANOTHERS = "(?:\\p{Lu}[\\p{L}.]*(?: \\p{Lu}\\p{L}+)?'s?|(?:his|her|my|their|the) \\p{L}+'s) (?:\\p{L}+ )?(?:voice|accent|tones?)\\b";
const MIMICS = new RegExp(`\\b(?:${words(MIMIC)})\\b(?!\\s+(?:with|by))|\\b(?:in|with|putting on|put on|adopting|doing|did|assuming) (?:a|an|his|her|my|their|the) (?:\\p{L}+[ -]){0,3}(?:imitation|impression|impersonation|parody) of\\b|\\b(?:imitation|impression|impersonation) of \\p{Lu}|\\bin (?:his|her|my) best \\p{L}+(?:'s|')? (?:\\p{L}+ )?(?:voice|accent|tones?)\\b|\\b(?:doing|did|using|putting on|put on) ${ANOTHERS}|\\b(?:putting on|put on|in|with|adopting|affecting) (?:a|an) (?:mock|fake|false|pretend|phony|phoney|comic|exaggerated|put-on)[ -](?:\\p{L}+ )?(?:voice|accent|drawl|tone)\\b|\\b(?:mimicry|mockery) of \\p{Lu}`, 'u');

const PEN = /^(?:wrote|writes|scribbled|scrawled|typed|texted)$/;
/** The cue in the words that lead into a speech or follow it; null when they give none. `verb`: the verb of the tag, '' for a beat beside the speech. */
export function cueOf(tag: string, verb: string): LineAs | null {
  const t = tag.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (MIMICS.test(t) && !NOT.test(t.slice(0, Math.max(0, t.search(MIMICS))))) return 'impression';
  // "said Tom in the judge's voice", but not "something in Tom's voice".
  if (verb && new RegExp(`\\b${verb}\\b(?: (?!something|anything|nothing|that|as|and|when|which|heard)[\\p{L}.']+,?){0,4}? in ${ANOTHERS}`, 'u').test(t)) return 'impression';
  if (writtenBy(tag)) return 'letter';
  if (farVoice(t)) return 'phone';
  if (WRITTEN.test(t) || (READ_OUT.test(t) && /^(?:|read|reads|began|started)$/.test(verb)) || /\breading (?:it |this |the \p{L}+ )?(?:aloud|out)\b/iu.test(t) || PEN.test(verb) || /^(?:read|reads)$/.test(verb)) return 'letter';
  const said = verb ? new RegExp(`\\b${verb}\\b`, 'i') : null, is = (s: Set<string>): boolean => !!said && s.has(verb) && has(t, said);
  if (is(WHISPER) || has(t, LOW) || has(t, /\bwhispering\b/)) return 'whisper';
  if ((is(THINK) && !/^(?:mused|pondered)$/.test(verb) && !/\b(?:wondered|thought|reflected) (?:if|whether|why|how|what|at|of|about|that)\b/.test(t)) || (has(t, THOUGHT) && !/^(?:muttered|murmured|mumbled)$/.test(verb))) return ALOUD.test(t) ? null : 'thought';
  if (is(SHOUT) || has(t, LOUD) || has(t, /\b(?:shouting|yelling|screaming|bellowing)\b/)) return 'shout';
  if (!verb && has(t, WHISPERED)) return 'whisper';
  if (!verb && has(t, SHOUTED)) return 'shout';
  return null;
}
/** A sentence of its own after the speech: "It was barely a whisper." */
export function lateCue(sentence: string): LineAs | null {
  const t = sentence.replace(/\s+/g, ' ').trim();
  if (WHISPER_LATER.test(t) && !/\b(?:not|never|no) (?:a |even )?whisper/.test(t)) return 'whisper';
  if (SHOUT_LATER.test(t) && !/\b(?:not|never|no) (?:a )?(?:shout|scream|yell)/.test(t)) return 'shout';
  return null;
}
/** What the speech itself shows: a letter's greeting, words all in capitals. */
export function ownCue(inner: string): LineAs | null {
  if (/^\s*(?:MY )?DEAR(?:EST)?\b/.test(inner)) return 'letter';
  if (letterOpens(inner) && letterCloses(inner.trim().slice(-80) + '\n')) return 'letter';
  const caps = inner.match(/(?<![\p{L}])\p{Lu}[\p{Lu}'\u2019]+(?![\p{L}])/gu) ?? [], all = inner.match(/\p{L}+/gu) ?? [];
  const loud = caps.filter((w) => /[AEIOUY]/.test(w) && !/^(?:OK|TV|FBI|CIA|USA|UK|BBC|NASA|DNA)$/.test(w));
  if (loud.length && (loud.length * 2 > all.length) && (loud.length > 1 || (/!/.test(inner) && loud[0]!.length > 1))) return 'shout';
  return null;
}
/** "The note said:": what is written speaks, and no person. */
export const shownWriting = (t: string): boolean => WRITTEN.test(t.replace(/\s+/g, ' ')) && !READ_OUT.test(t) && !/\b(?:had|has) (?:written|scrawled|scribbled|typed)\b/i.test(t);
/** "A text from Sam: ...": where the name of the writer stands, counted from the end. */
export const writtenBy = (t: string): string => new RegExp(`\\b${THING} from ([^:.,;!?]{1,40}?)\\s*:\\s*$`, 'iu').exec(t)?.[1] ?? '';
export const isWritten = (noun: string): boolean => new RegExp(`^${THING}$`, 'i').test(noun);
