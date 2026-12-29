import { partIn, type T } from './Tell';
import type { Dismissal, Flag, Kind, Person, Voice } from './rules';
import type { Told } from './store';

/* The editor's words: the one sentence on a card, and the name of a thing put away. */

export const KIND: Record<Kind, string> = {
  leftover: 'ared.kLeftover',
  secret: 'ared.kSecret',
  object: 'ared.kObject',
  injury: 'ared.kInjury',
  gone: 'ared.kGone',
  position: 'ared.kPosition',
  met: 'ared.kMet',
  clock: 'ared.kClock',
  doubled: 'ared.kDoubled',
  voice: 'ared.kVoice',
  opening: 'ared.kOpening',
  beat: 'ared.kBeat',
  described: 'ared.kDescribed',
  opener: 'ared.kOpener',
  repeat: 'ared.kRepeat',
  pacing: 'ared.kPacing',
  filter: 'ared.kFilter',
};

/** The book's words on a card: cut to `most`, with the apostrophes the rules made plain set as print sets them. */
export const asSet = (s: string, most = Infinity): string => (s.length > most ? s.slice(0, most) + '…' : s).replace(/(\p{L})'(?=\p{L})/gu, '$1’');

export function says(t: T, f: Flag, lang: string): string {
  const p = Object.fromEntries(Object.entries(f.facts).map(([k, v]) => [k, typeof v === 'string' ? asSet(v) : v]));
  if (f.kind === 'injury') p.part = partIn(t, String(f.facts.part), lang);
  if (f.kind === 'secret') return t(p.never ? 'ared.never' : p.how === 'says' ? 'ared.says' : 'ared.thinks', p);
  if (f.kind === 'voice') {
    if (p.habit === 'avoid') return t('ared.vAvoid', p);
    if (p.noted) return t(p.habit === 'full' ? 'ared.vNoteFull' : 'ared.vNoteShort', p);
    return t(p.habit === 'full' ? 'ared.vFull' : 'ared.vShort', p);
  }
  if (f.kind === 'injury') return t(p.how === 'ledger' ? 'ared.injLedger' : 'ared.injUse', p);
  if (f.kind === 'object') return t(p.how === 'forbidden' ? 'ared.objForbid' : p.how === 'ledger' ? 'ared.objLedger' : 'ared.objUse', p);
  if (f.kind === 'position') return t(p.how === 'left' ? 'ared.posLeft' : 'ared.posRepeat', p);
  if (f.kind === 'pacing') return t('ared.pacing', p);
  if (f.kind === 'beat') return t('ared.beat', p);
  if (f.kind === 'opening') return t('ared.opening', p);
  if (f.kind === 'leftover') return t(p.how === 'label' ? 'ared.leftLabel' : p.how === 'cast' ? 'ared.leftCast' : 'ared.leftBracket', p);
  if (f.kind === 'doubled') return t('ared.doubled', p);
  if (f.kind === 'gone') return t(p.how === 'speaks' ? 'ared.goneSpeaks' : 'ared.goneActs', p);
  if (f.kind === 'met') return t('ared.met', p);
  if (f.kind === 'clock') return t(p.how === 'date' ? 'ared.clockDate' : 'ared.clockDay', p);
  if (f.kind === 'described') return t('ared.described', p);
  return t(f.kind === 'opener' ? 'ared.opener' : f.kind === 'repeat' ? 'ared.repeat' : 'ared.filter', p);
}

/** What was put away, in the book's words or the writer's: never the id a dismissal is kept under. '' when the kind says it all. */
export function awayName(d: Dismissal, kept: Told, people: Person[], voices: Voice[]): string {
  if (d.quote) return '“' + asSet(d.quote, 80) + '”';
  const person = (id: string | undefined): string | undefined => people.find((p) => p.id === id)?.name;
  switch (d.kind) {
    case 'repeat': case 'opener': case 'filter': case 'beat':
      return '“' + asSet(d.key) + '”';
    case 'voice':
      return voices.find((v) => v.key === d.key)?.name ?? person(d.key) ?? '';
    case 'secret': {
      const s = kept.secrets.find((x) => d.key.startsWith(x.id + ':'));
      return [s?.name, s?.knowers.find((k) => d.key === s.id + ':' + k.id)?.name].filter(Boolean).join(' · ');
    }
    case 'injury':
      return kept.injuries?.find((x) => x.id === d.key)?.name ?? person(d.key.split(':')[1]) ?? '';
    case 'object':
      return kept.objects?.find((x) => x.id === d.key.replace(/:never$/, ''))?.name ?? person(d.key.split(':')[1]) ?? '';
    case 'gone':
      return kept.gone?.find((x) => x.id === d.key)?.name ?? '';
    case 'met':
      return d.key.split(':').map(person).filter(Boolean).join(' · ');
    case 'described':
      return person(d.key.split(':')[0]) ?? '';
    case 'position':
      return person(d.key.split(':')[1]) ?? '';
    case 'leftover':
      return d.key.startsWith('bracket:') ? d.key.slice(8) : '';
    default:
      return '';
  }
}

