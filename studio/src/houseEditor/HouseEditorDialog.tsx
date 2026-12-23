import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useAgoraState } from '../agora/state';
import { ArrivingNote } from '../book/ArrivingNote';
import { useBook } from '../book/BookProvider';
import { useMeta } from '../book/hooks';
import { loadClosure, type Closure, type State } from '../closure/index';
import { covJump } from '../covenant/CovenantDialog';
import { useLocale } from '../i18n/LocaleProvider';
import { insightsState } from '../insights/insights';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { pick, read, reads, type Dismissal, type Flag, type Kind, type Learned, type Person, type Report, type Secret } from './rules';
import { bookFor, bringBack, dismiss, newId, removeSecret, saveSecret, selectedPlace, told } from './store';

/* The editor's room: what she would raise with the writer, the counts behind it, the secrets they marked, and what they put
   away. She reads when the room is opened and never otherwise. Everything is worked out in this tab (rules.ts). */

type Props = { open: boolean; onClose: () => void };
type T = (key: string, params?: Record<string, unknown>) => string;

export function HouseEditorDialog({ open, onClose }: Props) {
  const { t } = useLocale();
  const bk = useBook();
  return (
    <Dialog open={open} onClose={onClose} id="modalHouseEditor" z={70} labelledBy="houseEditorH" className="wide ared">
      <h2 id="houseEditorH">
        <Icon name="Feather" />
        {t('ared.name')}
      </h2>
      <p className="m-sub">{t('ared.vow')}</p>
      <ArrivingNote ydoc={open ? bk.book?.ydoc ?? null : null} kind="partial" />
      <HouseEditorRoom onClose={onClose} />
    </Dialog>
  );
}

const KIND: Record<Kind, string> = { secret: 'ared.kSecret', voice: 'ared.kVoice', opener: 'ared.kOpener', repeat: 'ared.kRepeat', filter: 'ared.kFilter' };

/** The book's words on a card: cut to `most`, with the apostrophes the rules made plain set as print sets them. */
const asSet = (s: string, most = Infinity): string => (s.length > most ? s.slice(0, most) + '…' : s).replace(/(\p{L})'(?=\p{L})/gu, '$1’');

function says(t: T, f: Flag): string {
  const p = Object.fromEntries(Object.entries(f.facts).map(([k, v]) => [k, typeof v === 'string' ? asSet(v) : v]));
  if (f.kind === 'secret') return t(p.never ? 'ared.never' : p.how === 'says' ? 'ared.says' : 'ared.thinks', p);
  if (f.kind === 'voice') return t(p.habit === 'full' ? 'ared.vFull' : 'ared.vShort', p);
  return t(f.kind === 'opener' ? 'ared.opener' : f.kind === 'repeat' ? 'ared.repeat' : 'ared.filter', p);
}

type Reading = { state: State; people: Person[]; chapters: { id: string; label: string }[]; lang: string; report: Report };

function HouseEditorRoom({ onClose }: { onClose: () => void }) {
  const { t: tr } = useLocale();
  const t = tr as T;
  const bk = useBook();
  const ag = useAgoraState();
  const readOnly = !!ag.blockingRemoval || !!(ag.activeBook && (ag.activeBook.readOnly || ag.activeBook.role === 'viewer' || ag.activeBook.role === 'reviewer'));
  const ydoc = bk.book?.ydoc ?? null;
  const [c, setC] = useState<Closure | null>(null);
  const [turn, setTurn] = useState(0);
  const [here, setHere] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadClosure().then((cl) => alive && setC(cl)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const mine = JSON.stringify((useMeta('meta') as { houseEditor?: unknown } | undefined)?.houseEditor ?? null);
  const kept = useMemo(() => (ydoc ? told(ydoc) : { dismissed: [], secrets: [] }), [ydoc, mine]);
  const marked = JSON.stringify(kept.secrets);
  const got = useMemo((): Reading | null => {
    if (!c || !ydoc) return null;
    const state = insightsState(c, ydoc);
    const input = bookFor(c, state, JSON.parse(marked) as Secret[]);
    return { state, people: input.people, chapters: input.sections.map(({ id, label }) => ({ id, label })), lang: input.lang, report: read(input) };
  }, [c, ydoc, marked, turn]);
  // the words selected in the chapter when the room was opened
  const place = useMemo(() => (got ? selectedPlace(got.state) : null), [got]);
  if (!c || !ydoc || !got) return null;

  const { report, chapters } = got;
  const can = reads(got.lang);
  if (can === 'none') return <p className="ins-none">{t('ared.noLang')}</p>;
  const label = (id: string): string => chapters.find((x) => x.id === id)?.label ?? '';
  const current = String(got.state.sections[bk.active ?? -1]?.id ?? '');
  const only = here && chapters.some((x) => x.id === current) ? current : null;
  const shown = pick(report.flags, kept.dismissed, only);
  const jump = (sec: string, s: number, e: number) => covJump(c, sec, s, e, onClose);
  const away = (f: Flag, book: boolean) => dismiss(ydoc, { kind: f.kind, key: f.key, ...(book ? {} : { sec: f.sec, quote: f.quote }) });

  return (
    <div className="ared-body">
      <div className="ared-bar">
        <div className="seg" role="group" aria-label={t('ared.scope')}>
          <button type="button" className={here ? '' : 'active'} aria-pressed={!here} onClick={() => setHere(false)}>{t('ared.whole')}</button>
          <button type="button" className={here ? 'active' : ''} aria-pressed={here} onClick={() => setHere(true)}>{t('ared.here')}</button>
        </div>
        <button type="button" className="tb-btn" onClick={() => setTurn((n) => n + 1)}>
          <Icon name="RefreshCcw" />
          {t('ared.again')}
        </button>
      </div>
      {can === 'repeats' && <p className="cover-note">{t('ared.onlyRepeats')}</p>}
      {shown.length === 0 ? (
        <p className="ins-empty" role="status">{t('ared.none')}</p>
      ) : (
        <ol className="ared-flags">
          {shown.map((f) => (
            <li key={f.kind + f.key + f.sec + f.s} data-kind={f.kind}>
              <p className="ared-kind">{t(KIND[f.kind])} · {label(f.sec)}</p>
              <p className="ared-say">{says(t, f)}</p>
              {(f.kind === 'filter' || f.kind === 'voice' || f.kind === 'secret') && <blockquote dir="auto">{asSet(f.quote, 240)}</blockquote>}
              <div className="ared-acts">
                <button type="button" className="tb-btn" onClick={() => jump(f.sec, f.s, f.e)}>{t('ared.show')}</button>
                {f.first && <button type="button" className="tb-btn" onClick={() => jump(f.first!.sec, f.first!.s, f.first!.e)}>{t('ared.first')}</button>}
                {!readOnly && f.kind !== 'opener' && <button type="button" className="linkish" onClick={() => away(f, false)}>{t('ared.leave')}</button>}
                {!readOnly && <button type="button" className="linkish" onClick={() => away(f, true)}>{t('ared.notBook')}</button>}
              </div>
            </li>
          ))}
        </ol>
      )}
      {can === 'all' && <Secrets t={t} kept={kept.secrets} got={got} place={place} readOnly={readOnly} save={(s) => saveSecret(ydoc, s)} remove={(id) => removeSecret(ydoc, id)} label={label} />}
      {can === 'all' && <Counts t={t} report={report} fmt={c.api.fmtNum} />}
      {kept.dismissed.length > 0 && (
        <details className="ared-part" id="houseAway">
          <summary>{t('ared.away', { n: c.api.fmtNum(kept.dismissed.length) })}</summary>
          <ul className="ared-list">
            {kept.dismissed.map((d) => (
              <li key={d.id}>
                <span>
                  <b>{t(KIND[d.kind])}</b> {awayName(d, kept.secrets, report)} · {d.sec === undefined ? t('ared.whole') : label(d.sec)}
                </span>
                {!readOnly && <button type="button" className="linkish" onClick={() => bringBack(ydoc, d.id)}>{t('ared.back')}</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function awayName(d: Dismissal, secrets: Secret[], report: Report): string {
  if (d.quote) return '“' + asSet(d.quote, 80) + '”';
  if (d.kind === 'voice') return report.voices.find((v) => v.key === d.key)?.name ?? '';
  if (d.kind === 'secret') {
    const s = secrets.find((x) => d.key.startsWith(x.id + ':'));
    return [s?.name, s?.knowers.find((k) => d.key === s.id + ':' + k.id)?.name].filter(Boolean).join(' · ');
  }
  return '“' + asSet(d.key) + '”';
}

function Counts({ t, report, fmt }: { t: T; report: Report; fmt: (n: number) => string }) {
  if (!report.filters.length && !report.voices.length) return null;
  return (
    <details className="ared-part" id="houseCounts">
      <summary>{t('ared.counts')}</summary>
      {report.filters.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cFilters')}</h3>
          <ul className="ared-chips">
            {report.filters.map((f) => <li key={f.verb}>{f.verb} <b>{fmt(f.count)}</b></li>)}
          </ul>
        </>
      )}
      {report.voices.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cVoices')}</h3>
          <p className="ins-sub">{t('ared.cVoicesSub')}</p>
          <table className="ared-table">
            <thead>
              <tr><th scope="col">{t('ared.colName')}</th><th scope="col">{t('ared.colLines')}</th><th scope="col">{t('ared.colSent')}</th><th scope="col">{t('ared.colShort')}</th></tr>
            </thead>
            <tbody>
              {report.voices.slice(0, 12).map((v) => (
                <tr key={v.key}><th scope="row">{v.name}</th><td>{fmt(v.lines)}</td><td>{fmt(Math.round(v.sentence))}</td><td>{v.contracted === null ? '–' : fmt(Math.round(v.contracted * 100)) + '%'}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </details>
  );
}

type SecretsProps = { t: T; kept: Secret[]; got: Reading; place: ReturnType<typeof selectedPlace>; readOnly: boolean; save: (s: Secret) => void; remove: (id: string) => void; label: (id: string) => string };

function Secrets({ t, kept, got, place, readOnly, save, remove, label }: SecretsProps) {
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
            {!readOnly && <button type="button" className="linkish" onClick={() => remove(s.id)} aria-label={t('ared.remove') + ': ' + s.name}>{t('ared.remove')}</button>}
          </div>
          <ul className="ared-list">
            {s.knowers.map((k) => {
              const who = got.people.find((p) => p.id === k.who)?.name ?? k.name;
              return (
                <li key={k.id}>
                  <span>
                    {who}: {k.learns === null ? t('ared.sNever') : k.learns.quote ? '“' + k.learns.quote.slice(0, 60) + '”' : label(k.learns.sec)}
                    {got.report.lost.some((x) => x.secret === s.id && x.knower === k.id) && <em className="ared-lost" role="status"> {t('ared.sLost')}</em>}
                  </span>
                  {!readOnly && <button type="button" className="linkish" aria-label={t('ared.remove') + ': ' + who} onClick={() => save({ ...s, knowers: s.knowers.filter((x) => x.id !== k.id) })}>{t('ared.remove')}</button>}
                </li>
              );
            })}
          </ul>
          {!readOnly && <AddKnower t={t} got={got} place={place} add={(who, person, learns) => save({ ...s, knowers: [...s.knowers, { id: newId(), who: person?.id ?? '', name: person?.name ?? who, learns }] })} />}
        </section>
      ))}
      {!readOnly && (
        <form className="ared-form" onSubmit={add}>
          <label><span className="field-lab">{t('ared.sName')}</span><input className="txt-input" id="houseSecretName" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          <label><span className="field-lab">{t('ared.sWords')}</span><input className="txt-input" id="houseSecretWords" value={words} maxLength={400} onChange={(e) => setWords(e.target.value)} /></label>
          <button type="submit" className="tb-btn" disabled={!name.trim() || !terms.length}>{t('ared.sAdd')}</button>
        </form>
      )}
    </details>
  );
}

function AddKnower({ t, got, place, add }: { t: T; got: Reading; place: SecretsProps['place']; add: (who: string, person: Person | undefined, learns: Learned) => void }) {
  const [who, setWho] = useState('');
  const [where, setWhere] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = who.trim();
    if (!n || !where) return;
    const person = got.people.find((p) => p.names.some((x) => x.toLowerCase() === n.toLowerCase()));
    add(n, person, where === 'never' ? null : where === 'place' && place ? place : { sec: where.slice(4) });
    setWho('');
    setWhere('');
  };
  return (
    <form className="ared-form" onSubmit={submit}>
      <label><span className="field-lab">{t('ared.sWho')}</span><input className="txt-input" list="housePeople" value={who} maxLength={120} onChange={(e) => setWho(e.target.value)} /></label>
      <datalist id="housePeople">{got.people.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <label>
        <span className="field-lab">{t('ared.sWhere')}</span>
        <select className="txt-input" value={where} onChange={(e) => setWhere(e.target.value)}>
          <option value="" />
          {place && <option value="place">{t('ared.sSel', { quote: place.quote.length > 40 ? place.quote.slice(0, 40) + '…' : place.quote })}</option>}
          {got.chapters.map((x) => <option key={x.id} value={'sec:' + x.id}>{x.label}</option>)}
          <option value="never">{t('ared.sNever')}</option>
        </select>
      </label>
      <button type="submit" className="tb-btn" disabled={!who.trim() || !where}>{t('ared.sAddWho')}</button>
    </form>
  );
}
