import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import type * as Y from 'yjs';
import { BODY_PARTS, type BodyPart, type Person, type Place, type Report, type VoiceNote } from './rules';
import {
  newId,
  removeGone,
  removeInjury,
  removeObject,
  removeSecret,
  removeVoiceNote,
  saveGone,
  saveInjury,
  saveObject,
  saveSecret,
  saveVoiceNote,
  type selectedPlace,
  type Told,
} from './store';

/* What only the writer knows, told to Beuk's own editor as a sentence with blanks: someone gets hurt, someone leaves, a
   thing is lost, a secret is kept, a way of talking, a thing's one right name. The same sentence, filled in, is how it is
   listed afterwards. What is kept in the book (store.ts) is as it always was. */

export type T = (key: string, params?: Record<string, unknown>) => string;
export type TellCtx = {
  people: Person[];
  chapters: { id: string; label: string }[];
  /** The words selected in the page, when there are some. */
  place: ReturnType<typeof selectedPlace>;
  /** The chapter open now. */
  current: string;
  lang: string;
};

export const PART_KEY: Record<BodyPart, string> = {
  hand: 'ared.partHand',
  wrist: 'ared.partWrist',
  arm: 'ared.partArm',
  shoulder: 'ared.partShoulder',
  foot: 'ared.partFoot',
  ankle: 'ared.partAnkle',
  leg: 'ared.partLeg',
  knee: 'ared.partKnee',
};
/** A part of the body inside a sentence: German nouns keep their capital. */
export const partIn = (t: T, part: string, lang: string): string => {
  const w = t(PART_KEY[part as BodyPart] ?? 'ared.partHand');
  return lang === 'de' ? w : w.toLocaleLowerCase(lang);
};

export type TellKind = 'hurt' | 'gone' | 'lost' | 'secret' | 'voice' | 'call';
export const TELL: { kind: TellKind; title: string; line: string }[] = [
  { kind: 'hurt', title: 'ared.tHurt', line: 'ared.sHurt' },
  { kind: 'gone', title: 'ared.tGone', line: 'ared.sGone' },
  { kind: 'lost', title: 'ared.tLost', line: 'ared.sLostThing' },
  { kind: 'secret', title: 'ared.tSecret', line: 'ared.sSecret' },
  { kind: 'voice', title: 'ared.tVoice', line: 'ared.sVoice' },
  { kind: 'call', title: 'ared.tCall', line: 'ared.sCall' },
];

/** A sentence with something standing in each of its blanks. */
function Filled({ line, blanks }: { line: string; blanks: Record<string, ReactNode> }) {
  return <>{line.split(/(\{\w+\})/).map((x, i) => <Fragment key={i}>{/^\{\w+\}$/.test(x) ? blanks[x.slice(1, -1)] : x}</Fragment>)}</>;
}

const listed = (s: string): string[] => s.split(',').map((w) => w.trim()).filter(Boolean);
const personOf = (people: Person[], name: string): Person | undefined => people.find((p) => p.names.some((x) => x.toLowerCase() === name.toLowerCase()));
const placeOf = (v: string, ctx: TellCtx): Place => (v === 'place' ? ctx.place : v ? { sec: v } : null);
const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s);

const SHORT_KEY: Record<VoiceNote['shorten'], string> = { none: 'ared.vnNeither', always: 'ared.vnAlways', never: 'ared.vnNever' };

export function TellForm({ t, kind, ctx, ydoc, kept, onDone, onBack }: { t: T; kind: TellKind; ctx: TellCtx; ydoc: Y.Doc; kept: Told; onDone: () => void; onBack: () => void }) {
  const home = ctx.place ? 'place' : ctx.chapters.some((x) => x.id === ctx.current) ? ctx.current : (ctx.chapters[0]?.id ?? '');
  const [who, setWho] = useState('');
  const [thing, setThing] = useState('');
  const [words, setWords] = useState('');
  const [part, setPart] = useState<BodyPart>('hand');
  const [from, setFrom] = useState(home);
  const [until, setUntil] = useState('');
  const [shorten, setShorten] = useState<VoiceNote['shorten']>('none');
  const name = who.trim(), things = listed(thing), avoid = listed(words);
  const ready =
    kind === 'call' ? things.length > 0 && avoid.length > 0
    : !name ? false
    : kind === 'voice' ? avoid.length > 0 || shorten !== 'none'
    : kind === 'lost' ? things.length > 0 && !!from
    : kind === 'secret' ? things.length > 0
    : !!from;

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    const person = personOf(ctx.people, name), id = newId();
    const p = { who: person?.id ?? '', name: person?.name ?? name };
    const start = placeOf(from, ctx), end = placeOf(until, ctx);
    if (kind === 'hurt' && start) saveInjury(ydoc, { id, ...p, part, from: start, until: end });
    else if (kind === 'gone' && start) saveGone(ydoc, { id, ...p, from: start, until: end });
    else if (kind === 'lost' && start) saveObject(ydoc, { id, name: things[0]!, words: things, who: p.who, whoName: p.name, from: start, until: end });
    else if (kind === 'call') saveObject(ydoc, { id, name: things[0]!, words: [], neverCall: avoid, who: '', whoName: '', from: { sec: '' }, until: null });
    else if (kind === 'voice') saveVoiceNote(ydoc, { id, ...p, shorten, avoid });
    else if (kind === 'secret') {
      // the same secret kept from someone else as well: one secret, told of twice
      const same = kept.secrets.find((s) => s.words.join('\n').toLowerCase() === things.join('\n').toLowerCase());
      const knower = { id, ...p, learns: end };
      saveSecret(ydoc, same ? { ...same, knowers: [...same.knowers, knower] } : { id: newId(), name: things[0]!, words: things, knowers: [knower] });
    }
    onDone();
  };

  const row = TELL.find((x) => x.kind === kind)!;
  const places = (
    <>
      {ctx.place && <option value="place">“{cut(ctx.place.quote, 40)}”</option>}
      {ctx.chapters.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
    </>
  );
  const blanks: Record<string, ReactNode> = {
    who: <input className="txt-input" id="houseWho" list="housePeople" autoComplete="off" value={who} maxLength={120} placeholder={t('ared.whoHint')} aria-label={t('ared.whoHint')} onChange={(e) => setWho(e.target.value)} />,
    thing: <input className="txt-input ared-wide" id="houseThing" autoComplete="off" value={thing} maxLength={400} placeholder={t('ared.thingHint')} aria-label={t('ared.thingHint')} onChange={(e) => setThing(e.target.value)} />,
    words: <input className="txt-input ared-wide" id="houseWords" autoComplete="off" value={words} maxLength={400} placeholder={t('ared.wordsHint')} aria-label={t('ared.wordsHint')} onChange={(e) => setWords(e.target.value)} />,
    part: (
      <select className="txt-input" id="housePart" value={part} aria-label={t('ared.injPart')} onChange={(e) => setPart(e.target.value as BodyPart)}>
        {BODY_PARTS.map((p) => <option key={p} value={p}>{partIn(t, p, ctx.lang)}</option>)}
      </select>
    ),
    from: <select className="txt-input" id="houseFrom" value={from} aria-label={t('ared.whereAria')} onChange={(e) => setFrom(e.target.value)}>{places}</select>,
    until: (
      <select className="txt-input" id="houseUntil" value={until} aria-label={t('ared.untilAria')} onChange={(e) => setUntil(e.target.value)}>
        <option value="">{t('ared.notHere')}</option>
        {places}
      </select>
    ),
  };
  return (
    <form className="ared-tell" onSubmit={save}>
      <h3 className="ared-say">{t(row.title)}</h3>
      <p className="ared-line"><Filled line={t(row.line)} blanks={blanks} /></p>
      {kind === 'voice' && (
        <p className="ared-line">
          {t('ared.sShort')}{' '}
          <select className="txt-input" id="houseShorten" value={shorten} aria-label={t('ared.sShort')} onChange={(e) => setShorten(e.target.value as VoiceNote['shorten'])}>
            {(['none', 'always', 'never'] as const).map((x) => <option key={x} value={x}>{t(SHORT_KEY[x])}</option>)}
          </select>
        </p>
      )}
      {(kind === 'lost' || kind === 'secret' || kind === 'voice' || kind === 'call') && <p className="ared-small">{t('ared.commas')}</p>}
      <datalist id="housePeople">{ctx.people.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <div className="ared-acts">
        <button type="submit" className="tb-btn primary" disabled={!ready}>{t('ared.remember')}</button>
        <button type="button" className="linkish" onClick={onBack}>{t('next.tour.back')}</button>
      </div>
    </form>
  );
}

type Row = { id: string; line: ReactNode; text: string; lost: boolean; drop: () => void };

/** Everything the writer has told her in this book, each as its sentence, with Forget. */
export function ToldList({ t, ctx, ydoc, kept, report, readOnly }: { t: T; ctx: TellCtx; ydoc: Y.Doc; kept: Told; report: Pick<Report, 'lost' | 'lostMarks'>; readOnly: boolean }) {
  const who = (id: string, name: string): string => ctx.people.find((p) => p.id === id)?.name ?? name;
  const at = (p: Place): string => (p === null ? t('ared.notHere') : p.quote ? '“' + cut(p.quote, 60) + '”' : (ctx.chapters.find((x) => x.id === p.sec)?.label ?? '…'));
  const quoted = (w: string[]): string => w.map((x) => '“' + x + '”').join(', ');
  const gone = (kind: string, id: string): boolean => report.lostMarks.some((m) => m.kind === kind && m.id === id);
  const rows: Row[] = [];
  const add = (id: string, key: string, vals: Record<string, string>, lost: boolean, drop: () => void, more = '') =>
    rows.push({ id, line: <><Filled line={t(key)} blanks={vals} />{more}</>, text: t(key).replace(/\{(\w+)\}/g, (_, k: string) => vals[k] ?? '') + more, lost, drop });
  for (const x of kept.injuries ?? []) add(x.id, 'ared.sHurt', { who: who(x.who, x.name), part: partIn(t, x.part, ctx.lang), from: at(x.from), until: at(x.until) }, gone('injury', x.id), () => removeInjury(ydoc, x.id));
  for (const x of kept.gone ?? []) add(x.id, 'ared.sGone', { who: who(x.who, x.name), from: at(x.from), until: at(x.until) }, gone('gone', x.id), () => removeGone(ydoc, x.id));
  for (const x of kept.objects ?? []) {
    // one object may carry both sentences (books marked before this panel): forgetting one keeps the other
    const both = !!x.from.sec && !!x.neverCall?.length;
    const all = () => removeObject(ydoc, x.id);
    const drop = both ? () => saveObject(ydoc, { ...x, neverCall: [] }) : all;
    const dropLost = both ? () => saveObject(ydoc, { ...x, words: [], who: '', whoName: '', from: { sec: '' }, until: null }) : all;
    if (x.from.sec) add(x.id, 'ared.sLostThing', { who: who(x.who, x.whoName), thing: quoted(x.words.length ? x.words : [x.name]), from: at(x.from), until: at(x.until) }, gone('object', x.id), dropLost);
    if (x.neverCall?.length) add(x.id + ':call', 'ared.sCall', { thing: quoted([x.name]), words: quoted(x.neverCall) }, false, drop);
  }
  for (const s of kept.secrets) {
    const thing = quoted(s.words);
    if (!s.knowers.length) rows.push({ id: s.id, line: thing, text: thing, lost: false, drop: () => removeSecret(ydoc, s.id) });
    for (const k of s.knowers)
      add(k.id, 'ared.sSecret', { who: who(k.who, k.name), thing, until: at(k.learns) }, report.lost.some((x) => x.secret === s.id && x.knower === k.id), () => {
        const left = s.knowers.filter((x) => x.id !== k.id);
        if (left.length) saveSecret(ydoc, { ...s, knowers: left });
        else removeSecret(ydoc, s.id);
      });
  }
  for (const v of kept.voiceNotes ?? []) {
    const name = who(v.who, v.name), rule = v.shorten === 'none' ? '' : t(SHORT_KEY[v.shorten]), drop = () => removeVoiceNote(ydoc, v.id);
    if (v.avoid.length) add(v.id, 'ared.sVoice', { who: name, words: quoted(v.avoid) }, false, drop, rule ? ' ' + rule + '.' : '');
    else rows.push({ id: v.id, line: name + ': ' + rule, text: name + ': ' + rule, lost: false, drop });
  }
  if (!rows.length) return <p>{t('ared.toldNone')}</p>;
  return (
    <ul className="ared-list" id="houseTold">
      {rows.map((r) => (
        <li key={r.id}>
          <span dir="auto">
            {r.line}
            {r.lost && <em className="ared-lost" role="status"> {t('ared.sLost')}</em>}
          </span>
          {!readOnly && <button type="button" className="linkish" aria-label={t('ared.forget') + ': ' + r.text} onClick={r.drop}>{t('ared.forget')}</button>}
        </li>
      ))}
    </ul>
  );
}
