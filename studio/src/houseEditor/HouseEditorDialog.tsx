import { useEffect, useMemo, useState } from 'react';
import { useAgoraState } from '../agora/state';
import { ArrivingNote } from '../book/ArrivingNote';
import { useBook } from '../book/BookProvider';
import { useMeta } from '../book/hooks';
import { loadClosure, type Closure, type State } from '../closure/index';
import { covJump } from '../covenant/CovenantDialog';
import { useLocale } from '../i18n/LocaleProvider';
import { insightsState } from '../insights/insights';
import { focusEditorialItem, suggestModeAvailable } from '../revision/state';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { suggestCut } from './suggestCut';
import { GonePanel, InjuriesPanel, PART_KEY, ObjectsPanel, SecretsPanel, VoiceNotesPanel, type MarksCtx, type T } from './MarksPanels';
import { ModelPanel } from './ModelPanel';
import { cacheBookIdFor } from './sceneCache';
import {
  pick,
  prefersBookDismiss,
  read,
  reads,
  type Basis,
  type Dismissal,
  type Flag,
  type Input,
  type Kind,
  type Person,
  type Reason,
  type Report,
  type Secret,
} from './rules';
import {
  ALWAYS_KINDS,
  alwaysDismissed,
  bookFor,
  bringBack,
  bringBackAlways,
  dismiss,
  dismissAlways,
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
  sceneCounts,
  selectedPlace,
  setAlwaysReason,
  setDismissReason,
  told,
  type SceneCountRow,
  type Told,
} from './store';

/* The editor's room: what she would raise with the writer, the counts behind it, the writer's marks (secrets, voice
   notes, injuries, objects, gone), and what they put away. She reads when the room is opened and never otherwise.
   Everything is worked out in this tab (rules.ts / continuity.ts). */

type Props = { open: boolean; onClose: () => void };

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

const KIND: Record<Kind, string> = {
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

const REASON_KEY: Record<Reason, string> = {
  meant: 'ared.rMeant',
  voice: 'ared.rVoice',
  fixed: 'ared.rFixed',
};

/** The book's words on a card: cut to `most`, with the apostrophes the rules made plain set as print sets them. */
const asSet = (s: string, most = Infinity): string => (s.length > most ? s.slice(0, most) + '…' : s).replace(/(\p{L})'(?=\p{L})/gu, '$1’');

const todayDate = (): string => new Date().toISOString().slice(0, 10);

function says(t: T, f: Flag, lang: string): string {
  const p = Object.fromEntries(Object.entries(f.facts).map(([k, v]) => [k, typeof v === 'string' ? asSet(v) : v]));
  if (f.kind === 'injury') {
    const part = t(PART_KEY[f.facts.part as keyof typeof PART_KEY] ?? 'ared.partHand');
    p.part = lang === 'de' ? part : part.toLocaleLowerCase(lang); // German nouns keep their capital
  }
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

/** "voice/2" in the record is her voice check, second version, on the page. */
const checked = (t: T, f: Flag, rule: string): string => t('ared.whyRule', { check: t(KIND[f.kind]).replace(/[?？؟]\s*$/, ''), version: rule.split('/')[1] ?? '1' });

function formatCutNote(t: T, basis: Basis | undefined): string {
  const rule = basis?.rule ?? 'filter/1';
  const base = t('ared.cutNote', { rule, date: todayDate() });
  if (!basis?.covenant?.length) return base;
  const cov = basis.covenant.map((e) => (e.name ? `${e.name} (${e.id} · ${e.hash})` : `${e.id} · ${e.hash}`)).join(', ');
  return `${base} · ${t('ared.whyCov', { entries: cov })}`;
}

type Reading = {
  state: State;
  input: Input;
  people: Person[];
  chapters: { id: string; label: string }[];
  lang: string;
  report: Report;
  scenes: SceneCountRow[];
};

const HAS_QUOTE = new Set<Kind>([
  'filter', 'voice', 'secret', 'injury', 'object', 'gone', 'position', 'met', 'clock', 'doubled', 'opening', 'beat', 'described', 'leftover', 'pacing',
]);

function HouseEditorRoom({ onClose }: { onClose: () => void }) {
  const { t: tr, lang } = useLocale();
  const t = tr as T;
  const bk = useBook();
  const ag = useAgoraState();
  const readOnly = !!ag.blockingRemoval || !!(ag.activeBook && (ag.activeBook.readOnly || ag.activeBook.role === 'viewer' || ag.activeBook.role === 'reviewer'));
  const ydoc = bk.book?.ydoc ?? null;
  const [c, setC] = useState<Closure | null>(null);
  const [turn, setTurn] = useState(0);
  const [here, setHere] = useState(false);
  const [always, setAlways] = useState<Dismissal[]>(() => alwaysDismissed());
  const [recent, setRecent] = useState<{ id: string; scope: 'book' | 'always' } | null>(null);
  const [suggested, setSuggested] = useState<Record<string, 'done' | 'stale'>>({});
  const [modelReport, setModelReport] = useState<Report | null>(null);
  useEffect(() => {
    let alive = true;
    void loadClosure().then((cl) => alive && setC(cl)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const mine = JSON.stringify((useMeta('meta') as { houseEditor?: unknown } | undefined)?.houseEditor ?? null);
  const kept = useMemo((): Told => (ydoc ? told(ydoc) : { dismissed: [], secrets: [] }), [ydoc, mine]);
  const marksSig = JSON.stringify({
    secrets: kept.secrets,
    voiceNotes: kept.voiceNotes ?? [],
    injuries: kept.injuries ?? [],
    objects: kept.objects ?? [],
    gone: kept.gone ?? [],
  });
  const got = useMemo((): Reading | null => {
    if (!c || !ydoc) return null;
    const state = insightsState(c, ydoc);
    const marks = JSON.parse(marksSig) as Omit<Told, 'dismissed'>;
    const input = bookFor(c, state, { dismissed: [], ...marks });
    return {
      state,
      input,
      people: input.people,
      chapters: input.sections.map(({ id, label }) => ({ id, label })),
      lang: input.lang,
      report: read(input),
      scenes: sceneCounts(c, state),
    };
  }, [c, ydoc, marksSig, turn]);
  // Reset model-augmented report whenever the writer re-reads or edits marks
  useEffect(() => {
    setModelReport(null);
  }, [marksSig, turn]);
  // the words selected in the chapter when the room was opened
  const place = useMemo(() => (got ? selectedPlace(got.state) : null), [got]);
  if (!c || !ydoc || !got) return null;

  const { chapters } = got;
  const report = modelReport ?? got.report;
  const cacheBookId = cacheBookIdFor(bk.book?.id ?? 'local', ag.activeBook?.agoraBookId ?? null);
  const can = reads(got.lang);
  if (can === 'none') return <p className="ins-none">{t('ared.noLang')}</p>;
  const label = (id: string): string => chapters.find((x) => x.id === id)?.label ?? '';
  const current = String(got.state.sections[bk.active ?? -1]?.id ?? '');
  const only = here && chapters.some((x) => x.id === current) ? current : null;
  const allDismissed = [...kept.dismissed, ...always];
  const shown = pick(report.flags, allDismissed, only);
  const jump = (sec: string, s: number, e: number) => covJump(c, sec, s, e, onClose);
  const canCut = !readOnly && suggestModeAvailable();

  const away = (f: Flag, book: boolean) => {
    const id = dismiss(ydoc, {
      kind: f.kind,
      key: f.key,
      ...(book ? {} : { sec: f.sec, quote: f.quote }),
      ...(f.basis ? { basis: f.basis } : {}),
      at: todayDate(),
    });
    setRecent({ id, scope: 'book' });
  };
  const awayAlways = (f: Flag) => {
    const id = dismissAlways({
      kind: f.kind,
      key: f.key,
      ...(f.basis ? { basis: f.basis } : {}),
      at: todayDate(),
    });
    setAlways(alwaysDismissed());
    if (id) setRecent({ id, scope: 'always' });
  };
  const pickReason = (r: Reason) => {
    if (!recent) return;
    if (recent.scope === 'book') setDismissReason(ydoc, recent.id, r);
    else {
      setAlwaysReason(recent.id, r);
      setAlways(alwaysDismissed());
    }
    setRecent(null);
  };
  const doCut = (f: Flag) => {
    if (!f.cut || readOnly) return;
    const res = suggestCut(ydoc, f.sec, f.cut, t('ared.name'), formatCutNote(t, f.basis));
    setSuggested((prev) => ({ ...prev, [f.sec + ':' + f.s]: res ? 'done' : 'stale' }));
    if (!res) return;
    focusEditorialItem(res.id);
  };

  const ctx: MarksCtx = { people: got.people, chapters, report, place, readOnly, label };
  const totalAway = kept.dismissed.length + always.length;

  return (
    <div className="ared-body">
      <div className="ared-bar">
        <div className="seg" role="group" aria-label={t('ared.scope')}>
          <button type="button" className={here ? '' : 'active'} aria-pressed={!here} onClick={() => setHere(false)}>{t('ared.whole')}</button>
          <button type="button" className={here ? 'active' : ''} aria-pressed={here} onClick={() => setHere(true)}>{t('ared.here')}</button>
        </div>
        <button type="button" className="tb-btn" onClick={() => { setSuggested({}); setTurn((n) => n + 1); }}>
          <Icon name="RefreshCcw" />
          {t('ared.again')}
        </button>
      </div>
      {can === 'repeats' && <p className="cover-note">{t('ared.onlyRepeats')}</p>}
      {!readOnly && recent && (
        <div className="ared-reason" role="region" aria-label={t('ared.reasonPrompt')}>
          <span>{t('ared.reasonPrompt')}</span>
          <button type="button" className="linkish" onClick={() => pickReason('meant')}>{t('ared.rMeant')}</button>
          <button type="button" className="linkish" onClick={() => pickReason('voice')}>{t('ared.rVoice')}</button>
          <button type="button" className="linkish" onClick={() => pickReason('fixed')}>{t('ared.rFixed')}</button>
        </div>
      )}
      {shown.length === 0 ? (
        <p className="ins-empty" role="status">{t('ared.none')}</p>
      ) : (
        <ol className="ared-flags">
          {shown.map((f) => {
            const preferBook = !readOnly && prefersBookDismiss(f, kept.dismissed);
            const cutKey = f.sec + ':' + f.s;
            const cutState = suggested[cutKey];
            return (
              <li key={f.kind + f.key + f.sec + f.s} data-kind={f.kind} data-prefer={preferBook ? 'book' : undefined}>
                <p className="ared-kind">{t(KIND[f.kind])} · {label(f.sec)}</p>
                <p className="ared-say">{says(t, f, lang)}</p>
                {HAS_QUOTE.has(f.kind) && <blockquote dir="auto">{asSet(f.quote, 240)}</blockquote>}
                {preferBook && <p className="ared-hint">{t('ared.preferBook')}</p>}
                <div className="ared-acts">
                  <button type="button" className="tb-btn" onClick={() => jump(f.sec, f.s, f.e)}>{t('ared.show')}</button>
                  {f.first && <button type="button" className="tb-btn" onClick={() => jump(f.first!.sec, f.first!.s, f.first!.e)}>{t('ared.first')}</button>}
                  {canCut && f.cut && (
                    <button type="button" className="tb-btn" disabled={!!cutState} onClick={() => doCut(f)}>
                      {cutState === 'done' ? t('ared.cutDone') : t('ared.cut')}
                    </button>
                  )}
                  {!readOnly && preferBook && (
                    <button type="button" className="tb-btn" onClick={() => away(f, true)}>{t('ared.notBook')}</button>
                  )}
                  {!readOnly && f.kind !== 'opener' && (
                    <button type="button" className="linkish" onClick={() => away(f, false)}>{t('ared.leave')}</button>
                  )}
                  {!readOnly && !preferBook && (
                    <button type="button" className="linkish" onClick={() => away(f, true)}>{t('ared.notBook')}</button>
                  )}
                  {!readOnly && ALWAYS_KINDS.includes(f.kind) && (
                    <button type="button" className="linkish" onClick={() => awayAlways(f)}>{t('ared.always')}</button>
                  )}
                </div>
                {cutState === 'stale' && <p className="ared-hint" role="status">{t('ared.cutStale')}</p>}
                {f.basis && (
                  <details className="ared-why">
                    <summary>{t('ared.why')}</summary>
                    <p>
                      {checked(t, f, f.basis.rule)}
                      {f.basis.covenant && f.basis.covenant.length > 0 && (
                        <> · {t('ared.whyCov', { entries: f.basis.covenant.map((e) => e.name ?? '').filter(Boolean).join(', ') })}</>
                      )}
                      {f.basis.model && <> · {t('ared.whyModel', { model: f.basis.model })}</>}
                    </p>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {can === 'all' && (
        <>
          <ModelPanel t={t} bookId={cacheBookId} input={got.input} readOnly={readOnly} onReport={setModelReport} />
          <datalist id="housePeople">{got.people.map((p) => <option key={p.id} value={p.name} />)}</datalist>
          <SecretsPanel t={t} kept={kept.secrets} ctx={ctx} save={(s) => saveSecret(ydoc, s)} remove={(id) => removeSecret(ydoc, id)} />
          <VoiceNotesPanel t={t} kept={kept.voiceNotes ?? []} ctx={ctx} save={(v) => saveVoiceNote(ydoc, v)} remove={(id) => removeVoiceNote(ydoc, id)} />
          <InjuriesPanel t={t} kept={kept.injuries ?? []} ctx={ctx} save={(x) => saveInjury(ydoc, x)} remove={(id) => removeInjury(ydoc, id)} />
          <ObjectsPanel t={t} kept={kept.objects ?? []} ctx={ctx} save={(x) => saveObject(ydoc, x)} remove={(id) => removeObject(ydoc, id)} />
          <GonePanel t={t} kept={kept.gone ?? []} ctx={ctx} save={(x) => saveGone(ydoc, x)} remove={(id) => removeGone(ydoc, id)} />
          <Counts t={t} report={report} scenes={got.scenes} chapters={chapters} fmt={c.api.fmtNum} />
        </>
      )}
      {totalAway > 0 && (
        <details className="ared-part" id="houseAway">
          <summary>{t('ared.away', { n: c.api.fmtNum(totalAway) })}</summary>
          <ul className="ared-list">
            {kept.dismissed.map((d) => (
              <li key={d.id}>
                <span>
                  <b>{t(KIND[d.kind])}</b> {awayName(d, kept, got.people, report)} · {d.sec === undefined ? t('ared.whole') : label(d.sec)}
                  {d.reason && <> · <i>{t(REASON_KEY[d.reason])}</i></>}
                </span>
                {!readOnly && <button type="button" className="linkish" onClick={() => bringBack(ydoc, d.id)}>{t('ared.back')}</button>}
              </li>
            ))}
            {always.map((d) => (
              <li key={'always:' + d.id}>
                <span>
                  <b>{t(KIND[d.kind])}</b> {awayName(d, kept, got.people, report)} · {t('ared.always')}
                  {d.reason && <> · <i>{t(REASON_KEY[d.reason])}</i></>}
                </span>
                {!readOnly && (
                  <button
                    type="button"
                    className="linkish"
                    onClick={() => {
                      bringBackAlways(d.id);
                      setAlways(alwaysDismissed());
                    }}
                  >
                    {t('ared.back')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** What was put away, in the book's words or the writer's: never the id a dismissal is kept under. '' when the kind says it all. */
function awayName(d: Dismissal, kept: Told, people: Person[], report: Report): string {
  if (d.quote) return '“' + asSet(d.quote, 80) + '”';
  const person = (id: string | undefined): string | undefined => people.find((p) => p.id === id)?.name;
  switch (d.kind) {
    case 'repeat': case 'opener': case 'filter': case 'beat':
      return '“' + asSet(d.key) + '”';
    case 'voice':
      return report.voices.find((v) => v.key === d.key)?.name ?? person(d.key) ?? '';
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

function Counts({
  t,
  report,
  scenes,
  chapters,
  fmt,
}: {
  t: T;
  report: Report;
  scenes: SceneCountRow[];
  chapters: { id: string; label: string }[];
  fmt: (n: number) => string;
}) {
  if (!report.filters.length && !report.voices.length && !scenes.length && !report.presence.length) return null;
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
      {scenes.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cScenes')}</h3>
          <table className="ared-table" id="houseScenesTable">
            <thead>
              <tr>
                <th scope="col">{t('ared.colScene')}</th>
                <th scope="col">{t('ared.colWords')}</th>
                <th scope="col">{t('ared.colDlg')}</th>
                <th scope="col">{t('ared.colTags')}</th>
              </tr>
            </thead>
            <tbody>
              {scenes.map((sc) => (
                <tr key={sc.secId + ':' + sc.at}>
                  <th scope="row">{sc.label}{sc.title ? ' — ' + sc.title : ''}</th>
                  <td>{fmt(sc.words)}</td>
                  <td>{sc.words ? fmt(Math.round(sc.share * 100)) + '%' : '–'}</td>
                  <td>{sc.tags.length ? sc.tags.join(', ') : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {report.presence.length > 0 && chapters.length > 0 && (
        <>
          <h3 className="ins-h">{t('ared.cWhere')}</h3>
          <p className="ins-sub">{t('ared.cWhereSub')}</p>
          <div className="ared-scroll">
            <table className="ared-table ared-where" id="houseWhereTable">
              <thead>
                <tr>
                  <th scope="col">{t('ared.colChar')}</th>
                  {chapters.map((ch, idx) => (
                    <th key={ch.id} scope="col" title={ch.label}>{fmt(idx + 1)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.presence.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.name}</th>
                    {row.counts.map((n, idx) => (
                      <td key={chapters[idx]?.id ?? idx}>{n > 0 ? fmt(n) : '–'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </details>
  );
}
