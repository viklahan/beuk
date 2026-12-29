import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useAgoraState } from '../agora/state';
import { ArrivingNote } from '../book/ArrivingNote';
import { useBook } from '../book/BookProvider';
import { useMeta } from '../book/hooks';
import { loadClosure, type Closure } from '../closure/index';
import { activeEditorSectionId, settleActiveEditor } from '../editor/active';
import { useLocale } from '../i18n/LocaleProvider';
import { insightsState } from '../insights/insights';
import { Icon } from '../shell/Icon';
import { ModelPanel } from './ModelPanel';
import { applyFix, itemOf, light, stands, unlight, writeAt, type Item } from './page';
import { onceKey, pick, read, reads, type Dismissal, type Flag, type Report } from './rules';
import { KIND, asSet, awayName, says } from './says';
import { cacheBookIdFor } from './sceneCache';
import { ALWAYS_KINDS, alwaysDismissed, bookFor, bringBack, bringBackAlways, dismiss, dismissAlways, selectedPlace, told, type Told } from './store';
import { TELL, TellForm, ToldList, type T, type TellCtx, type TellKind } from './Tell';

/* Beuk's own editor, beside the page. The writer asks her to read; she shows what she found one thing at a time, the
   words lit up on the page, with two answers: fix it, or it's fine. What only the writer knows is told to her as a
   sentence (Tell.tsx). She reads when asked and never otherwise, and everything is worked out in this tab.

   The panel is not a dialog: the page stays open to write in while it is there (Shell.tsx seats it where the reader is,
   or under the page on a phone). */

type View = 'hello' | 'reading' | 'card' | 'edit' | 'end' | 'told' | 'pick' | 'say';
type Props = { onClose: () => void; /** Bring the writing page to the front. */ toPage: () => void };
/** The line above the card: what just happened, and the way back from it. */
type Note = { text: string; undo?: () => void; more?: { label: string; act: () => void } };

/** "Never ask about “saw” again": the kinds whose key is the phrase itself. */
const PHRASE = new Set(['repeat', 'opener', 'filter', 'beat']);
const todayDate = (): string => new Date().toISOString().slice(0, 10);

export function HouseEditorPanel({ onClose, toPage }: Props) {
  const { t: tr, lang } = useLocale();
  const t = tr as T;
  const bk = useBook();
  const ag = useAgoraState();
  const readOnly = !!ag.blockingRemoval || !!(ag.activeBook && (ag.activeBook.readOnly || ag.activeBook.role === 'viewer' || ag.activeBook.role === 'reviewer'));
  const ydoc = bk.book?.ydoc ?? null;
  const box = useRef<HTMLElement>(null);
  const [c, setC] = useState<Closure | null>(null);
  const [turn, setTurn] = useState(0);
  const [view, setView] = useState<View>('hello');
  const [queue, setQueue] = useState<Item[]>([]);
  const [done, setDone] = useState(0);
  const [earlier, setEarlier] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [kind, setKind] = useState<TellKind>('hurt');
  const [always, setAlways] = useState<Dismissal[]>(() => alwaysDismissed());
  const [modelReport, setModelReport] = useState<Report | null>(null);
  const ruleReport = useRef<Report | null>(null);
  const raised = useRef(new Set<string>());
  const scope = useRef<string | null>(null);
  const tellCtx = useRef<TellCtx | null>(null);

  useEffect(() => {
    let alive = true;
    void loadClosure().then((cl) => alive && setC(cl)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  // the panel is where the writer's attention goes when she is asked for; closed, it hands the focus back
  useEffect(() => {
    const from = document.activeElement as HTMLElement | null;
    box.current?.focus();
    return () => {
      unlight();
      if (!document.activeElement || document.activeElement === document.body) (from?.isConnected ? from : document.getElementById('btnHouseEditor'))?.focus();
    };
  }, []);

  const mine = JSON.stringify((useMeta('meta') as { houseEditor?: unknown } | undefined)?.houseEditor ?? null);
  const kept = useMemo((): Told => (ydoc ? told(ydoc) : { dismissed: [], secrets: [] }), [ydoc, mine]);
  const marksSig = JSON.stringify({ ...kept, dismissed: [] });
  /** The book as she reads it: taken when the panel opens, when she is asked to read, and when what she was told changes. */
  const got = useMemo(() => {
    if (!c || !ydoc) return null;
    const state = insightsState(c, ydoc);
    return { state, input: bookFor(c, state, JSON.parse(marksSig) as Told) };
  }, [c, ydoc, marksSig, turn]);
  useEffect(() => {
    setModelReport(null);
  }, [marksSig, turn]);
  const label = (id: string): string => got?.input.sections.find((x) => x.id === id)?.label ?? '';
  const can = got ? reads(got.input.lang) : null;

  /** The findings of `report` she has not raised in this sitting, at most ten, ready for the panel. */
  const raise = (report: Report): Item[] => {
    const text = new Map((got?.state.sections ?? []).map((s) => [String(s.id), String(s.content ?? '')]));
    const fresh = report.flags.filter((f) => !raised.current.has(onceKey(f)));
    return pick(fresh, [...told(ydoc!).dismissed, ...alwaysDismissed()], scope.current).map((f) => itemOf(f, (id) => text.get(id) ?? ''));
  };
  const begin = (items: Item[]) => {
    for (const x of items) raised.current.add(onceKey(x.flag));
    setDone(0);
    setNote(null);
    go(items);
  };
  /** Show the first of `items` whose words are still in the book; one the writer has already changed is not asked about. */
  const go = (items: Item[]) => {
    let rest = items;
    while (rest.length && ydoc && !stands(ydoc, rest[0]!.at)) rest = rest.slice(1);
    setQueue(rest);
    setEarlier(false);
    setView(rest.length ? 'card' : 'end');
  };
  const ask = (only: boolean) => {
    settleActiveEditor();
    const current = String(got?.state.sections[bk.active ?? -1]?.id ?? '');
    scope.current = only && label(current) ? current : null;
    raised.current = new Set();
    ruleReport.current = null;
    setNote(null);
    setTurn((n) => n + 1);
    setView('reading');
  };
  // "Reading…" is on the screen before the reading starts: a long book holds the tab for a moment
  useEffect(() => {
    if (view !== 'reading' || !got) return;
    const id = setTimeout(() => {
      ruleReport.current = read(got.input);
      begin(raise(ruleReport.current));
    }, 40);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, got]);
  // the trained checks have read the book as well: what they add is shown
  const hadModel = useRef(false);
  useEffect(() => {
    const had = hadModel.current;
    hadModel.current = !!modelReport;
    if (!modelReport) {
      // taken off this device, or its reading is out of date: what only it said goes with it
      if (had && (view === 'card' || view === 'edit')) go(queue.filter((x) => !x.flag.basis?.model));
      return;
    }
    raised.current = new Set();
    begin(raise(modelReport));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelReport]);

  const item = queue[0] ?? null;
  const shown = view === 'card' || view === 'edit' ? item : null;
  // the words she means, lit up on the page
  useEffect(() => {
    if (!shown) {
      unlight();
      return;
    }
    const at = earlier && shown.first ? shown.first : shown.at;
    const row = bk.rows.find((r) => r.id === at.sec);
    if (!row) return;
    toPage();
    if (bk.active !== row.index) bk.select(row.index);
    return light(at, at === shown.at ? shown.lit : [0, at.raw.length]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, earlier]);
  // the page's own sentence is read out, and the keyboard is on the card, each time the panel changes
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (view === 'edit' || view === 'reading') return;
    box.current?.querySelector<HTMLElement>('.ared-main')?.focus({ preventScroll: true });
    box.current?.scrollTo?.(0, 0);
  }, [view, item]);

  const step = () => {
    setDone((n) => n + 1);
    go(queue.slice(1));
  };
  /** The card just answered, in front again. */
  const again = (x: Item, rest: Item[]) => {
    setDone((n) => Math.max(0, n - 1));
    setNote(null);
    setQueue([x, ...rest]);
    setEarlier(false);
    setView('card');
  };
  /** The card's chapter, open: false when the writer has another one open, and then it is on its way back. */
  const onPage = (x: Item): boolean => {
    toPage();
    if (activeEditorSectionId() === x.at.sec) return true;
    setEarlier(false);
    const row = bk.rows.find((r) => r.id === x.at.sec);
    if (row) bk.select(row.index);
    light(x.at, x.lit);
    return false;
  };
  const toEdit = () => {
    if (!item) return;
    setNote(null);
    setEarlier(false);
    setView('edit');
    requestAnimationFrame(() => writeAt(item.at));
  };
  const fix = () => {
    if (!item || !onPage(item)) return;
    const res = item.fix ? applyFix(item.at, item.fix) : null;
    if (!res) return toEdit();
    const x = item, rest = queue.slice(1);
    step();
    setNote(
      res.changed
        ? { text: t('ared.changed'), undo: () => (res.undo() ? again(x, rest) : setNote({ text: t('fr.undoChanged') })) }
        : { text: t('ared.suggested') },
    );
  };
  const fine = () => {
    if (!item || !ydoc) return;
    const x = item, f = x.flag, rest = queue.slice(1);
    // a way of beginning sentences is one thing across the book: there is no "this one" to leave
    const whole = f.kind === 'opener';
    const put = (book: boolean) => dismiss(ydoc, { kind: f.kind, key: f.key, ...(book ? {} : { sec: f.sec, quote: f.quote }), ...(f.basis ? { basis: f.basis } : {}), at: todayDate() });
    const id = put(whole);
    step();
    const undo = () => {
      bringBack(ydoc, id);
      again(x, rest);
    };
    const everywhere = ALWAYS_KINDS.includes(f.kind)
      ? {
          label: t('ared.always'),
          act: () => {
            dismissAlways({ kind: f.kind, key: f.key, ...(f.basis ? { basis: f.basis } : {}), at: todayDate() });
            setAlways(alwaysDismissed());
            setNote({ text: t('ared.neverDone') });
          },
        }
      : undefined;
    const never = {
      label: PHRASE.has(f.kind) ? t('ared.neverAsk', { phrase: asSet(f.key, 40) }) : t('ared.neverAskThis'),
      act: () => {
        bringBack(ydoc, id);
        put(true);
        // the same thing, waiting further down, goes with it
        setQueue((q) => q.filter((y) => y.flag.kind !== f.kind || y.flag.key !== f.key));
        setNote({ text: t('ared.neverDone'), ...(everywhere ? { more: everywhere } : {}) });
      },
    };
    setNote({ text: t('ared.leftIt'), undo, more: whole ? everywhere : never });
  };
  // "never again" may have taken the card in front with it
  useEffect(() => {
    if ((view === 'card' || view === 'edit') && !queue.length) setView('end');
  }, [view, queue]);

  const tellFrom = () => {
    if (!got) return;
    const current = String(got.state.sections[bk.active ?? -1]?.id ?? '');
    tellCtx.current = { people: got.input.people, chapters: got.input.sections.map(({ id, label: l }) => ({ id, label: l })), place: selectedPlace(got.state), current, lang };
    setNote(null);
    setView('pick');
  };
  const lost = useMemo(() => (view === 'told' && got && marksSig.includes('"quote"') ? read(got.input) : null), [view, got, marksSig]);

  const btn = (key: string, act: () => void, cls = 'tb-btn', id?: string) => (
    <button type="button" className={cls} id={id} onClick={act}>{t(key)}</button>
  );
  const awayAll = kept.dismissed.length + always.length;
  const total = done + queue.length;

  let main = null;
  if (!c || !ydoc || !got) main = null;
  else if (can === 'none') main = <p>{t('ared.noLang')}</p>;
  else if (view === 'hello')
    main = (
      <>
        <h3 className="ared-say">{t('ared.hello')}</h3>
        <p>{t('ared.helloWhat')}</p>
        <p>{t('ared.helloHow')}</p>
        {can === 'repeats' && <p className="cover-note">{t('ared.onlyRepeats')}</p>}
        <div className="ared-acts">
          {btn('ared.readBook', () => ask(false), 'tb-btn primary', 'houseRead')}
          {btn('ared.readHere', () => ask(true), 'linkish', 'houseReadHere')}
        </div>
        <p className="ared-small">{t('ared.private')}</p>
      </>
    );
  else if (view === 'reading') main = <p role="status">{t('ared.reading')}</p>;
  else if ((view === 'card' || view === 'edit') && item) {
    const f: Flag = item.flag;
    main = (
      <div data-kind={f.kind} className="ared-card">
        <div className="ared-dots" role="img" aria-label={t('ared.progress', { n: done, all: total })}>
          {Array.from({ length: total }, (_, i) => <i key={i} className={i < done ? 'is-done' : undefined} />)}
        </div>
        <p className="ared-small">{label(earlier && item.first ? item.first.sec : f.sec)}</p>
        <h3 className="ared-say">{says(t, f, lang)}</h3>
        {view === 'edit' ? (
          <>
            <p>{t('ared.editHint')}</p>
            <div className="ared-acts">{btn('ared.doneNext', () => { setNote(null); step(); }, 'tb-btn primary')}</div>
          </>
        ) : (
          <>
            {item.fix?.how === 'cut' && !readOnly && (
              <div className="ared-swap" dir="auto">
                <del>{item.at.raw}</del>
                <ins>{item.fix.text}</ins>
              </div>
            )}
            {item.first && (
              <p>
                <button type="button" className="linkish" aria-pressed={earlier} onClick={() => setEarlier(!earlier)}>{t(earlier ? 'ared.backHere' : 'ared.earlier')}</button>
              </p>
            )}
            <div className="ared-acts">
              {readOnly ? (
                btn('next.tour.next', () => { setNote(null); step(); }, 'tb-btn primary')
              ) : (
                <>
                  <button type="button" className="tb-btn primary" onClick={fix}>
                    {item.fix?.how === 'out' ? t('ared.takeOut') : item.fix?.how === 'word' ? t('ared.useWord', { word: item.fix.text }) : item.fix ? t('ared.useThis') : t('ared.letMe')}
                  </button>
                  {btn('ared.fine', fine)}
                </>
              )}
              {queue.length > 1 && btn('pwa.later', () => { setNote(null); go([...queue.slice(1), item]); }, 'linkish')}
            </div>
          </>
        )}
      </div>
    );
  } else if (view === 'end') {
    const report = modelReport ?? ruleReport.current;
    const more = report ? raise(report) : [];
    main = (
      <>
        <h3 className="ared-say">{t(more.length ? 'ared.endMore' : total || done ? 'ared.endAll' : 'ared.none')}</h3>
        <p>{t('ared.endNote')}</p>
        <div className="ared-acts">
          {more.length > 0 && btn('ared.showMore', () => begin(more), 'tb-btn primary')}
          {btn('ared.again', () => ask(scope.current !== null), more.length ? 'tb-btn' : 'tb-btn primary')}
          {can === 'all' && !readOnly && btn('ared.tell', tellFrom)}
        </div>
        {can === 'all' && !readOnly && <p className="ared-small">{t('ared.tellHint')}</p>}
      </>
    );
  } else if (view === 'told')
    main = (
      <>
        <h3 className="ared-say">{t('ared.told')}</h3>
        {can === 'all' && (
          <ToldList
            t={t}
            ctx={{ people: got.input.people, chapters: got.input.sections.map(({ id, label: l }) => ({ id, label: l })), place: null, current: '', lang }}
            ydoc={ydoc}
            kept={kept}
            report={lost ?? { lost: [], lostMarks: [] }}
            readOnly={readOnly}
          />
        )}
        <div className="ared-acts">
          {can === 'all' && !readOnly && btn('ared.tell', tellFrom)}
          {btn('ared.readBook', () => ask(false), 'tb-btn primary')}
          {btn('next.tour.back', () => { setNote(null); setView(queue.length ? 'card' : 'hello'); }, 'linkish')}
        </div>
        {awayAll > 0 && (
          <details className="ared-part" id="houseAway">
            <summary>{t('ared.away', { n: c.api.fmtNum(awayAll) })}</summary>
            <ul className="ared-list">
              {[...kept.dismissed.map((d) => ({ d, all: false })), ...always.map((d) => ({ d, all: true }))].map(({ d, all }) => (
                <li key={(all ? 'always:' : '') + d.id}>
                  <span dir="auto">
                    <b>{t(KIND[d.kind])}</b> {awayName(d, kept, got.input.people, ruleReport.current?.voices ?? [])} · {all ? t('ared.always') : d.sec === undefined ? t('ared.whole') : label(d.sec)}
                  </span>
                  {!readOnly && (
                    <button
                      type="button"
                      className="linkish"
                      onClick={() => {
                        if (!all) return bringBack(ydoc, d.id);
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
      </>
    );
  else if (view === 'pick')
    main = (
      <>
        <h3 className="ared-say">{t('ared.tellWhat')}</h3>
        <div className="ared-pick">
          {TELL.map((x) => <button key={x.kind} type="button" className="tb-btn" data-tell={x.kind} onClick={() => { setKind(x.kind); setView('say'); }}>{t(x.title)}</button>)}
        </div>
        <div className="ared-acts">{btn('next.tour.back', () => setView('told'), 'linkish')}</div>
      </>
    );
  else if (view === 'say' && tellCtx.current)
    main = (
      <TellForm
        key={kind}
        t={t}
        kind={kind}
        ctx={tellCtx.current}
        ydoc={ydoc}
        kept={kept}
        onBack={() => setView('pick')}
        onDone={() => {
          setNote({ text: t('ared.remembered') });
          setView('told');
        }}
      />
    );

  return (
    <aside
      id="houseEditorPanel"
      className="pane ared"
      data-view={view}
      ref={box}
      tabIndex={-1}
      aria-labelledby="houseEditorH"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }}
    >
      <header className="ared-top">
        <h2 id="houseEditorH">
          <Icon name="Feather" />
          {t('ared.name')}
        </h2>
        {can !== null && can !== 'none' && view !== 'told' && view !== 'reading' && btn('ared.told', () => { setNote(null); setView('told'); }, 'linkish', 'houseToldOpen')}
        <button type="button" className="ared-x" aria-label={t('insights.close')} onClick={onClose}><Icon name="X" /></button>
      </header>
      <ArrivingNote ydoc={ydoc} kind="partial" />
      {note && (
        <div className="ared-note" role="status">
          <span>{note.text}</span>
          {note.undo && <button type="button" className="linkish" onClick={note.undo}>{t('chop.undo')}</button>}
          {note.more && <button type="button" className="linkish" onClick={note.more.act}>{note.more.label}</button>}
        </div>
      )}
      <div className="ared-main" tabIndex={-1} role="group" aria-labelledby="houseEditorH">{main}</div>
      {got && can === 'all' && view !== 'edit' && (
        <ModelPanel t={t} bookId={cacheBookIdFor(bk.book?.id ?? 'local', ag.activeBook?.agoraBookId ?? null)} input={got.input} readOnly={readOnly} onReport={setModelReport} />
      )}
    </aside>
  );
}
