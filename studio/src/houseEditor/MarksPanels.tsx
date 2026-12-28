import { useState, type FormEvent } from 'react';
import {
  BODY_PARTS,
  type BodyPart,
  type Gone,
  type Injury,
  type Learned,
  type Person,
  type Place,
  type Report,
  type Secret,
  type TrackedObject,
  type VoiceNote,
} from './rules';
import { newId, type selectedPlace } from './store';

/* Writer-marked facts for Beuk's own editor: Secrets, Voice notes (1.6), Injuries & Objects (1.7), and Gone (1.13). */

export type T = (key: string, params?: Record<string, unknown>) => string;
export type MarksCtx = {
  people: Person[];
  chapters: { id: string; label: string }[];
  report: Report;
  place: ReturnType<typeof selectedPlace>;
  readOnly: boolean;
  label: (id: string) => string;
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

const placeText = (p: Place, neverLabel: string, label: (id: string) => string): string =>
  p === null ? neverLabel : p.quote ? '“' + p.quote.slice(0, 60) + '”' : label(p.sec);

const parsePlace = (val: string, place: ReturnType<typeof selectedPlace>): Place => {
  if (!val || val === 'never') return null;
  if (val === 'place' && place) return place;
  return val.startsWith('sec:') ? { sec: val.slice(4) } : null;
};

const matchPerson = (people: Person[], name: string): Person | undefined =>
  people.find((p) => p.names.some((x) => x.toLowerCase() === name.toLowerCase()));

function PlaceOptions({
  t,
  ctx,
  neverLabel,
  allowNever,
}: {
  t: T;
  ctx: MarksCtx;
  neverLabel?: string;
  allowNever?: boolean;
}) {
  return (
    <>
      <option value="" />
      {allowNever && <option value="never">{neverLabel ?? t('ared.sNever')}</option>}
      {ctx.place && (
        <option value="place">
          {t('ared.sSel', { quote: ctx.place.quote.length > 40 ? ctx.place.quote.slice(0, 40) + '…' : ctx.place.quote })}
        </option>
      )}
      {ctx.chapters.map((x) => (
        <option key={x.id} value={'sec:' + x.id}>{x.label}</option>
      ))}
    </>
  );
}

/* ---- Secrets ---- */

export function SecretsPanel({
  t,
  kept,
  ctx,
  save,
  remove,
}: {
  t: T;
  kept: Secret[];
  ctx: MarksCtx;
  save: (s: Secret) => void;
  remove: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [words, setWords] = useState('');
  const terms = words.split(',').map((w) => w.trim()).filter(Boolean);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !terms.length) return;
    save({ id: newId(), name: name.trim(), words: terms, knowers: [] });
    setName('');
    setWords('');
  };
  return (
    <details className="ared-part" id="houseSecrets">
      <summary>{t('ared.secrets')}</summary>
      <p className="ins-sub">{t('ared.sSub')}</p>
      {kept.map((s) => (
        <section key={s.id} className="ared-secret" aria-label={s.name}>
          <div className="ared-row">
            <span><b>{s.name}</b> <i>{s.words.join(', ')}</i></span>
            {!ctx.readOnly && (
              <button type="button" className="linkish" onClick={() => remove(s.id)} aria-label={t('ared.remove') + ': ' + s.name}>
                {t('ared.remove')}
              </button>
            )}
          </div>
          <ul className="ared-list">
            {s.knowers.map((k) => {
              const who = ctx.people.find((p) => p.id === k.who)?.name ?? k.name;
              return (
                <li key={k.id}>
                  <span>
                    {who}: {placeText(k.learns, t('ared.sNever'), ctx.label)}
                    {ctx.report.lost.some((x) => x.secret === s.id && x.knower === k.id) && (
                      <em className="ared-lost" role="status"> {t('ared.sLost')}</em>
                    )}
                  </span>
                  {!ctx.readOnly && (
                    <button
                      type="button"
                      className="linkish"
                      aria-label={t('ared.remove') + ': ' + who}
                      onClick={() => save({ ...s, knowers: s.knowers.filter((x) => x.id !== k.id) })}
                    >
                      {t('ared.remove')}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {!ctx.readOnly && (
            <AddKnower
              t={t}
              ctx={ctx}
              add={(who, person, learns) =>
                save({ ...s, knowers: [...s.knowers, { id: newId(), who: person?.id ?? '', name: person?.name ?? who, learns }] })
              }
            />
          )}
        </section>
      ))}
      {!ctx.readOnly && (
        <form className="ared-form" onSubmit={add}>
          <label><span className="field-lab">{t('ared.sName')}</span><input className="txt-input" id="houseSecretName" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          <label><span className="field-lab">{t('ared.sWords')}</span><input className="txt-input" id="houseSecretWords" value={words} maxLength={400} onChange={(e) => setWords(e.target.value)} /></label>
          <button type="submit" className="tb-btn" disabled={!name.trim() || !terms.length}>{t('ared.sAdd')}</button>
        </form>
      )}
    </details>
  );
}

function AddKnower({
  t,
  ctx,
  add,
}: {
  t: T;
  ctx: MarksCtx;
  add: (who: string, person: Person | undefined, learns: Learned) => void;
}) {
  const [who, setWho] = useState('');
  const [where, setWhere] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = who.trim();
    if (!n || !where) return;
    add(n, matchPerson(ctx.people, n), parsePlace(where, ctx.place));
    setWho('');
    setWhere('');
  };
  return (
    <form className="ared-form" onSubmit={submit}>
      <label><span className="field-lab">{t('ared.sWho')}</span><input className="txt-input" list="housePeople" value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></label>
      <label>
        <span className="field-lab">{t('ared.sWhere')}</span>
        <select className="txt-input" value={where} onChange={(e) => setWhere(e.target.value)}>
          <PlaceOptions t={t} ctx={ctx} allowNever />
        </select>
      </label>
      <button type="submit" className="tb-btn" disabled={!who.trim() || !where}>{t('ared.sAddWho')}</button>
    </form>
  );
}

/* ---- 1.6 Voice notes ---- */

export function VoiceNotesPanel({
  t,
  kept,
  ctx,
  save,
  remove,
}: {
  t: T;
  kept: VoiceNote[];
  ctx: MarksCtx;
  save: (v: VoiceNote) => void;
  remove: (id: string) => void;
}) {
  const [who, setWho] = useState('');
  const [shorten, setShorten] = useState<VoiceNote['shorten']>('none');
  const [avoid, setAvoid] = useState('');
  const terms = avoid.split(',').map((w) => w.trim()).filter(Boolean);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = who.trim();
    if (!n || (shorten === 'none' && !terms.length)) return;
    const person = matchPerson(ctx.people, n);
    save({ id: newId(), who: person?.id ?? '', name: person?.name ?? n, shorten, avoid: terms });
    setWho('');
    setShorten('none');
    setAvoid('');
  };
  const shortenLabel = (s: VoiceNote['shorten']) =>
    s === 'always' ? t('ared.vnAlways') : s === 'never' ? t('ared.vnNever') : t('ared.vnNeither');
  return (
    <details className="ared-part" id="houseVoices">
      <summary>{t('ared.voiceNotes')}</summary>
      <p className="ins-sub">{t('ared.vnSub')}</p>
      {kept.length > 0 && (
        <ul className="ared-list">
          {kept.map((v) => {
            const name = ctx.people.find((p) => p.id === v.who)?.name ?? v.name;
            const bits = [v.shorten !== 'none' ? shortenLabel(v.shorten) : '', v.avoid.length ? v.avoid.join(', ') : ''].filter(Boolean);
            return (
              <li key={v.id}>
                <span><b>{name}</b>{bits.length ? ' · ' + bits.join(' · ') : ''}</span>
                {!ctx.readOnly && (
                  <button type="button" className="linkish" onClick={() => remove(v.id)} aria-label={t('ared.remove') + ': ' + name}>
                    {t('ared.remove')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!ctx.readOnly && (
        <form className="ared-form ared-form-4" onSubmit={submit}>
          <label><span className="field-lab">{t('ared.vnWho')}</span><input className="txt-input" id="houseVoiceWho" list="housePeople" value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></label>
          <label>
            <span className="field-lab">{t('ared.vnShort')}</span>
            <select className="txt-input" id="houseVoiceShorten" value={shorten} onChange={(e) => setShorten(e.target.value as VoiceNote['shorten'])}>
              <option value="none">{t('ared.vnNeither')}</option>
              <option value="always">{t('ared.vnAlways')}</option>
              <option value="never">{t('ared.vnNever')}</option>
            </select>
          </label>
          <label><span className="field-lab">{t('ared.vnAvoid')}</span><input className="txt-input" id="houseVoiceAvoid" value={avoid} maxLength={400} onChange={(e) => setAvoid(e.target.value)} /></label>
          <button type="submit" className="tb-btn" disabled={!who.trim() || (shorten === 'none' && !terms.length)}>{t('ared.vnAdd')}</button>
        </form>
      )}
    </details>
  );
}

/* ---- 1.7 Injuries ---- */

export function InjuriesPanel({
  t,
  kept,
  ctx,
  save,
  remove,
}: {
  t: T;
  kept: Injury[];
  ctx: MarksCtx;
  save: (x: Injury) => void;
  remove: (id: string) => void;
}) {
  const [who, setWho] = useState('');
  const [part, setPart] = useState<BodyPart>('hand');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('never');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = who.trim();
    const f = parsePlace(from, ctx.place);
    if (!n || !f) return;
    const person = matchPerson(ctx.people, n);
    save({ id: newId(), who: person?.id ?? '', name: person?.name ?? n, part, from: f, until: parsePlace(until, ctx.place) });
    setWho('');
    setFrom('');
    setUntil('never');
  };
  return (
    <details className="ared-part" id="houseInjuries">
      <summary>{t('ared.injuries')}</summary>
      <p className="ins-sub">{t('ared.injSub')}</p>
      {kept.length > 0 && (
        <ul className="ared-list">
          {kept.map((x) => {
            const name = ctx.people.find((p) => p.id === x.who)?.name ?? x.name;
            const lost = ctx.report.lostMarks.some((m) => m.kind === 'injury' && m.id === x.id);
            return (
              <li key={x.id}>
                <span>
                  <b>{name}</b> ({t(PART_KEY[x.part])}): {placeText(x.from, '', ctx.label)} → {placeText(x.until, t('ared.injNever'), ctx.label)}
                  {lost && <em className="ared-lost" role="status"> {t('ared.sLost')}</em>}
                </span>
                {!ctx.readOnly && (
                  <button type="button" className="linkish" onClick={() => remove(x.id)} aria-label={t('ared.remove') + ': ' + name}>
                    {t('ared.remove')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!ctx.readOnly && (
        <form className="ared-form ared-form-5" onSubmit={submit}>
          <label><span className="field-lab">{t('ared.injWho')}</span><input className="txt-input" id="houseInjWho" list="housePeople" value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></label>
          <label>
            <span className="field-lab">{t('ared.injPart')}</span>
            <select className="txt-input" id="houseInjPart" value={part} onChange={(e) => setPart(e.target.value as BodyPart)}>
              {BODY_PARTS.map((p) => <option key={p} value={p}>{t(PART_KEY[p])}</option>)}
            </select>
          </label>
          <label>
            <span className="field-lab">{t('ared.injFrom')}</span>
            <select className="txt-input" id="houseInjFrom" value={from} onChange={(e) => setFrom(e.target.value)}>
              <PlaceOptions t={t} ctx={ctx} />
            </select>
          </label>
          <label>
            <span className="field-lab">{t('ared.injUntil')}</span>
            <select className="txt-input" id="houseInjUntil" value={until} onChange={(e) => setUntil(e.target.value)}>
              <PlaceOptions t={t} ctx={ctx} allowNever neverLabel={t('ared.injNever')} />
            </select>
          </label>
          <button type="submit" className="tb-btn" disabled={!who.trim() || !from}>{t('ared.injAdd')}</button>
        </form>
      )}
    </details>
  );
}

/* ---- 1.7 Objects ---- */

export function ObjectsPanel({
  t,
  kept,
  ctx,
  save,
  remove,
}: {
  t: T;
  kept: TrackedObject[];
  ctx: MarksCtx;
  save: (x: TrackedObject) => void;
  remove: (id: string) => void;
}) {
  const [name, setName] = useState('');
  const [words, setWords] = useState('');
  const [neverCall, setNeverCall] = useState('');
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('never');
  const terms = words.split(',').map((w) => w.trim()).filter(Boolean);
  const forbid = neverCall.split(',').map((w) => w.trim()).filter(Boolean);
  const canAdd = !!name.trim() && ((terms.length > 0 && !!who.trim() && !!from) || forbid.length > 0);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!canAdd) return;
    const n = who.trim();
    const person = n ? matchPerson(ctx.people, n) : undefined;
    const f = parsePlace(from, ctx.place) ?? { sec: '' };
    save({
      id: newId(),
      name: name.trim(),
      words: terms,
      ...(forbid.length ? { neverCall: forbid } : {}),
      who: person?.id ?? '',
      whoName: person?.name ?? n,
      from: f,
      until: parsePlace(until, ctx.place),
    });
    setName('');
    setWords('');
    setNeverCall('');
    setWho('');
    setFrom('');
    setUntil('never');
  };
  return (
    <details className="ared-part" id="houseObjects">
      <summary>{t('ared.objects')}</summary>
      <p className="ins-sub">{t('ared.objSub')}</p>
      {kept.length > 0 && (
        <ul className="ared-list">
          {kept.map((x) => {
            const whoName = ctx.people.find((p) => p.id === x.who)?.name ?? x.whoName;
            const lost = ctx.report.lostMarks.some((m) => m.kind === 'object' && m.id === x.id);
            return (
              <li key={x.id}>
                <span>
                  <b>{x.name}</b>
                  {x.words.length > 0 && <> <i>{x.words.join(', ')}</i></>}
                  {whoName && x.from.sec && <> · {whoName}: {placeText(x.from, '', ctx.label)} → {placeText(x.until, t('ared.objNever'), ctx.label)}</>}
                  {x.neverCall && x.neverCall.length > 0 && <> · ≠ {x.neverCall.join(', ')}</>}
                  {lost && <em className="ared-lost" role="status"> {t('ared.sLost')}</em>}
                </span>
                {!ctx.readOnly && (
                  <button type="button" className="linkish" onClick={() => remove(x.id)} aria-label={t('ared.remove') + ': ' + x.name}>
                    {t('ared.remove')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!ctx.readOnly && (
        <form className="ared-form ared-form-grid" onSubmit={submit}>
          <label><span className="field-lab">{t('ared.objName')}</span><input className="txt-input" id="houseObjName" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          <label><span className="field-lab">{t('ared.objWords')}</span><input className="txt-input" id="houseObjWords" value={words} maxLength={400} onChange={(e) => setWords(e.target.value)} /></label>
          <label><span className="field-lab">{t('ared.objNeverCall')}</span><input className="txt-input" id="houseObjNeverCall" value={neverCall} maxLength={400} onChange={(e) => setNeverCall(e.target.value)} /></label>
          <label><span className="field-lab">{t('ared.objWho')}</span><input className="txt-input" id="houseObjWho" list="housePeople" value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></label>
          <label>
            <span className="field-lab">{t('ared.objFrom')}</span>
            <select className="txt-input" id="houseObjFrom" value={from} onChange={(e) => setFrom(e.target.value)}>
              <PlaceOptions t={t} ctx={ctx} />
            </select>
          </label>
          <label>
            <span className="field-lab">{t('ared.objUntil')}</span>
            <select className="txt-input" id="houseObjUntil" value={until} onChange={(e) => setUntil(e.target.value)}>
              <PlaceOptions t={t} ctx={ctx} allowNever neverLabel={t('ared.objNever')} />
            </select>
          </label>
          <button type="submit" className="tb-btn" disabled={!canAdd}>{t('ared.objAdd')}</button>
        </form>
      )}
    </details>
  );
}

/* ---- 1.13 Gone ---- */

export function GonePanel({
  t,
  kept,
  ctx,
  save,
  remove,
}: {
  t: T;
  kept: Gone[];
  ctx: MarksCtx;
  save: (x: Gone) => void;
  remove: (id: string) => void;
}) {
  const [who, setWho] = useState('');
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('never');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = who.trim();
    const f = parsePlace(from, ctx.place);
    if (!n || !f) return;
    const person = matchPerson(ctx.people, n);
    save({ id: newId(), who: person?.id ?? '', name: person?.name ?? n, from: f, until: parsePlace(until, ctx.place) });
    setWho('');
    setFrom('');
    setUntil('never');
  };
  return (
    <details className="ared-part" id="houseGone">
      <summary>{t('ared.gone')}</summary>
      <p className="ins-sub">{t('ared.goneSub')}</p>
      {kept.length > 0 && (
        <ul className="ared-list">
          {kept.map((x) => {
            const name = ctx.people.find((p) => p.id === x.who)?.name ?? x.name;
            const lost = ctx.report.lostMarks.some((m) => m.kind === 'gone' && m.id === x.id);
            return (
              <li key={x.id}>
                <span>
                  <b>{name}</b>: {placeText(x.from, '', ctx.label)} → {placeText(x.until, t('ared.goneNever'), ctx.label)}
                  {lost && <em className="ared-lost" role="status"> {t('ared.sLost')}</em>}
                </span>
                {!ctx.readOnly && (
                  <button type="button" className="linkish" onClick={() => remove(x.id)} aria-label={t('ared.remove') + ': ' + name}>
                    {t('ared.remove')}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!ctx.readOnly && (
        <form className="ared-form ared-form-4" onSubmit={submit}>
          <label><span className="field-lab">{t('ared.goneWho')}</span><input className="txt-input" id="houseGoneWho" list="housePeople" value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></label>
          <label>
            <span className="field-lab">{t('ared.goneFrom')}</span>
            <select className="txt-input" id="houseGoneFrom" value={from} onChange={(e) => setFrom(e.target.value)}>
              <PlaceOptions t={t} ctx={ctx} />
            </select>
          </label>
          <label>
            <span className="field-lab">{t('ared.goneUntil')}</span>
            <select className="txt-input" id="houseGoneUntil" value={until} onChange={(e) => setUntil(e.target.value)}>
              <PlaceOptions t={t} ctx={ctx} allowNever neverLabel={t('ared.goneNever')} />
            </select>
          </label>
          <button type="submit" className="tb-btn" disabled={!who.trim() || !from}>{t('ared.goneAdd')}</button>
        </form>
      )}
    </details>
  );
}
