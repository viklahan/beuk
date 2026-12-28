import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { slug } from '../book/backup';
import { useBook } from '../book/BookProvider';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { Icon } from '../shell/Icon';
import { useConfirm } from '../shell/Dialog';
import { useToast } from '../shell/Toasts';
import { bundle, db } from './bundle';
import { NARRATOR } from './casting';
import { makerOf, type Look, type Maker, type Name, type Person, type Row } from './maker';
import { ASK, type Fault } from './sound';
import type { Kind } from './store';
import type { Cast } from './types';
import { voiceEngine, type Voice } from './voice/engine';

type T = (k: UiKey, p?: Record<string, string | number>) => string;
type Sounds = { pcm: Float32Array; rate: number }[];

const mb = (n: number): number => Math.round(n / 1e6);
function clock(t: T, minutes: number): string {
  const m = Math.max(1, Math.round(minutes));
  return m < 60 ? t('ab.m', { m }) : t('ab.hm', { h: Math.floor(m / 60), m: m % 60 });
}
function whyOf(t: T, error: string): string {
  if (/quota|storage|room/i.test(error)) return t('ab.eRoom');
  if (/HTTP|fetch|network|wrong (size|bytes)|load failed/i.test(error)) return t('ab.eFetch');
  if (/memory|alloc|RangeError|out of bounds/i.test(error)) return t('ab.eMemory');
  return t('ab.eOther', { why: error });
}
const FAULT: Record<Fault, UiKey> = { quiet: 'ab.fQuiet', loud: 'ab.fLoud', peak: 'ab.fPeak', floor: 'ab.fFloor', long: 'ab.fLong' };

/** One sound at a time in the whole section: starting one stops the other. */
function usePlayer(): { now: string; play: (id: string, get: () => Promise<Sounds>) => void; stop: () => void; failed: string } {
  const [now, setNow] = useState(''), [failed, setFailed] = useState('');
  const ctx = useRef<AudioContext | null>(null), src = useRef<AudioBufferSourceNode[]>([]), turn = useRef(0);
  const stop = (): void => {
    turn.current++;
    src.current.forEach((s) => s.stop());
    src.current = [];
    setNow('');
  };
  useEffect(() => () => {
    src.current.forEach((s) => s.stop());
    void ctx.current?.close();
    ctx.current = null;
  }, []);
  const play = (id: string, get: () => Promise<Sounds>): void => {
    if (now === id) return stop();
    stop();
    const mine = ++turn.current;
    setNow(id);
    setFailed('');
    const c = (ctx.current ??= new AudioContext());
    void c.resume();
    get().then((all) => {
      if (mine !== turn.current) return;
      if (!all.length) return setNow('');
      let at = c.currentTime + 0.05;
      src.current = all.map(({ pcm, rate }) => {
        const b = c.createBuffer(1, pcm.length, rate), s = c.createBufferSource();
        b.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
        s.buffer = b;
        s.connect(c.destination);
        s.start(at);
        at += b.duration;
        return s;
      });
      src.current[src.current.length - 1]!.onended = () => mine === turn.current && setNow('');
    }, (e: unknown) => {
      if (mine !== turn.current) return;
      setNow('');
      setFailed(e instanceof Error ? e.message : String(e));
    });
  };
  return { now, play, stop, failed };
}

export function AudiobookSection() {
  const { t: t0 } = useLocale();
  const t = t0 as unknown as T;
  const { book } = useBook();
  if (!book) return null;
  return <Section key={book.id} maker={makerOf(book.id)} t={t} />;
}

function Section({ maker, t }: { maker: Maker; t: T }) {
  const look = useSyncExternalStore(maker.subscribe, () => maker.look);
  const player = usePlayer();
  const confirm = useConfirm();
  const [zipping, setZipping] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // the book is read when the section comes into view (its group is opened), each time: it may have changed meanwhile
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return void maker.open();
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && void maker.open());
    io.observe(root.current!);
    return () => io.disconnect();
  }, [maker]);
  const busy = look.phase === 'download' || look.phase === 'waking' || look.phase === 'recording';
  // before the button while there is something to press it for; under the files once they are made
  const making = busy || look.phase === 'done';
  const toast = useToast();
  const was = useRef(look.phase);
  useEffect(() => {
    // the writer may be back at the page by now: said there too
    if (was.current === 'recording' && look.phase === 'done') toast(t('ab.toast'), 'Check');
    was.current = look.phase;
  }, [look.phase, t, toast]);

  const save = async (): Promise<void> => {
    setZipping(true);
    try {
      const url = URL.createObjectURL(await bundle(look.rows, readme(t, look)));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${slug(look.title || 'book')}-audiobook.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } finally {
      setZipping(false);
    }
  };
  const forget = async (): Promise<void> => {
    if ((await confirm({ title: t('ab.forgetT'), body: t('ab.forgetB'), yes: t('ab.forgetYes'), no: t('ab.keep') })) === true) await maker.forget();
  };

  return (
    <div className="ab" ref={root}>
      <h3><Icon name="Headphones" />{t('ab.h')}</h3>
      <p className="fmt-desc">{t('ab.desc')}</p>
      {look.bar ? <p className="ab-bar" id="abBar">{t(('ab.bar.' + look.bar) as UiKey)}</p> : null}
      {look.bar === 'reader' ? <p className="ab-note" lang="en" dir="ltr">{look.error}</p> : null}
      {/* (always in the page, so that a screen reader hears it come and go) */}
      <p className="ab-note" id="abReading" role="status">{look.phase === 'opening' && !look.bar ? t('ab.reading') : ''}</p>
      {look.phase !== 'opening' && !look.bar ? (
        <>
          {!busy && look.phase !== 'done' ? <Facts t={t} look={look} maker={maker} /> : null}
          {!making ? <Untold t={t} look={look} maker={maker} player={player} /> : null}
          <div className="fmt-actions">
            {busy ? (
              <button className="tb-btn" id="abStop" type="button" onClick={() => maker.stop()}><Icon name="Square" />{t('ab.stop')}</button>
            ) : look.phase === 'done' ? (
              <button className="tb-btn primary" id="abSave" type="button" disabled={zipping} onClick={() => void save()}><Icon name="Download" />{t('ab.save')}</button>
            ) : (
              <button className="tb-btn primary" id="abMake" type="button" onClick={() => { player.stop(); void maker.make(); }}>
                <Icon name="Headphones" />{t(look.changed ? 'ab.changes' : look.phase === 'stopped' || look.phase === 'failed' ? 'ab.carryOn' : 'ab.make')}
              </button>
            )}
          </div>
          <Progress t={t} look={look} busy={busy} />
          {look.listen.length ? <ToHear t={t} look={look} maker={maker} player={player} /> : null}
          {look.rows.some((r) => r.done) || busy ? <Files t={t} rows={look.rows} maker={maker} player={player} /> : null}
          {making ? <Untold t={t} look={look} maker={maker} player={player} /> : null}
          <People t={t} look={look} maker={maker} player={player} />
          <Names t={t} look={look} maker={maker} player={player} />
          <Doubts t={t} look={look} maker={maker} faint />
          <Doubts t={t} look={look} maker={maker} faint={false} />
          {player.failed ? <p className="ab-error" role="alert">{whyOf(t, player.failed)}</p> : null}
          <p className="ab-note">{t('ab.shops')}</p>
          <p className="ab-note">{t('ab.told')}</p>
          <details className="ab-more">
            <summary>{t('ab.rules')}</summary>
            <p>{t('ab.rulesSub')} <a href={voiceEngine.notice.licenceUrl} target="_blank" rel="noopener">{t('ab.licence')}</a> · <a href={voiceEngine.notice.noticeUrl} target="_blank" rel="noopener">{t('ab.notice')}</a></p>
            <ul lang="en" dir="ltr">{voiceEngine.notice.rules.map((r) => <li key={r}>{r}</li>)}</ul>
            <p dir="ltr">{voiceEngine.notice.credit}</p>
          </details>
          {!busy && look.rows.some((r) => r.done) ? <button className="ab-link" type="button" id="abForget" onClick={() => void forget()}>{t('ab.forget')}</button> : null}
          {!busy && !look.toFetch ? <button className="ab-link" type="button" id="abDrop" onClick={() => { player.stop(); void maker.dropVoices(); }}>{t('ab.drop')}</button> : null}
        </>
      ) : null}
    </div>
  );
}

function Facts({ t, look, maker }: { t: T; look: Look; maker: Maker }) {
  const room = maker.roomNeeded() / 1e9;
  const rest = look.speed && look.secondsLeft !== null ? t(look.done ? 'ab.left' : 'ab.making', { t: clock(t, look.secondsLeft / 60) }) : t('ab.untimed');
  return (
    <ul className="ab-facts" id="abFacts">
      <li><Icon name="Clock" />{t('ab.runs', { t: clock(t, look.minutes) })}</li>
      <li><Icon name="Timer" />{rest}</li>
      {room >= 0.1 ? <li><Icon name="HardDrive" />{t('ab.room', { gb: room.toFixed(1) })}</li> : null}
      {look.toFetch ? <li><Icon name="Download" />{t('ab.first', { mb: mb(look.toFetch) })}</li> : null}
    </ul>
  );
}

function Progress({ t, look, busy }: { t: T; look: Look; busy: boolean }) {
  let words = '', part: number | null = null;
  if (look.phase === 'download') (words = t('ab.fetching', { a: mb(look.fetched), b: mb(look.toFetch) })), (part = look.fetched / Math.max(1, look.toFetch));
  else if (look.phase === 'waking') words = t('ab.waking');
  else if (look.phase === 'recording') {
    part = look.done / Math.max(1, look.pieces);
    words = t('ab.recording', { done: look.done, all: look.pieces }) + (look.secondsLeft ? ' ' + t('ab.left', { t: clock(t, look.secondsLeft / 60) }) : ' ' + t('ab.timing'));
  } else if (look.phase === 'stopped') words = look.changed ? t('ab.changed', { n: look.pieces - look.done }) : t('ab.stopped', { done: look.done, all: look.pieces });
  else if (look.phase === 'done') words = t('ab.done', { t: clock(t, look.rows.reduce((n, r) => n + (r.kind === 'sample' ? 0 : r.checked?.seconds ?? 0), 0) / 60) });
  return (
    <div className="ab-progress">
      {part !== null ? <div className="ab-track" role="progressbar" aria-label={t('ab.h')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}><div style={{ inlineSize: `${part * 100}%` }} /></div> : null}
      {/* said aloud when the stage changes, not at every line */}
      <p id="abSay">{words}</p>
      <p className="sr-only" role="status">{busy ? '' : words}</p>
      {busy ? <p className="ab-note">{t('ab.keepOpen')}</p> : null}
      {look.error && !busy ? <p className="ab-error" role="alert" id="abError">{whyOf(t, look.error)}</p> : null}
    </div>
  );
}

const numbers = (t: T, r: Row): string => t(Number.isFinite(r.checked!.floor) && r.checked!.floor > -96 ? 'ab.numbers' : 'ab.silent', { t: `${Math.floor(r.checked!.seconds / 60)}:${String(Math.round(r.checked!.seconds % 60)).padStart(2, '0')}`, rms: db(r.checked!.rms), peak: db(r.checked!.peak), floor: db(r.checked!.floor) });
const verdict = (t: T, r: Row): string => (r.faults.length || !r.checked!.ok ? r.faults.map((f) => t(FAULT[f])).join(' ') || t('ab.fForm') : t('ab.within'));

function Files({ t, rows, maker, player }: { t: T; rows: Row[]; maker: Maker; player: ReturnType<typeof usePlayer> }) {
  const [open, setOpen] = useState('');
  return (
    <>
      <h4>{t('ab.files')}</h4>
      <ul className="ab-files" id="abFiles">
        {rows.map((r) => (
          <li key={r.id} data-file={r.id} data-state={r.state}>
            <div className="ab-file">
              <span className="ab-name">{r.name}</span>
              <span className="ab-state">{r.state === 'ready' ? <Icon name="Check" /> : null}{t(r.state === 'ready' ? 'ab.sReady' : r.state === 'master' ? 'ab.sMaster' : r.state === 'failed' ? 'ab.sFailed' : r.state === 'record' ? 'ab.sRecord' : 'ab.sWait', { n: Math.floor((100 * r.done) / Math.max(1, r.pieces)) })}</span>
            </div>
            {r.mp3 && r.checked ? (
              <>
                <Track blob={r.mp3} label={r.name} onPlay={player.stop} />
                <p className={'ab-numbers' + (r.faults.length ? ' off' : '')}>{numbers(t, r)} · {verdict(t, r)}</p>
              </>
            ) : null}
            {r.kind === 'section' && r.state === 'ready' ? (
              <details className="ab-more" onToggle={(e) => e.currentTarget.open ? setOpen(r.id) : open === r.id && setOpen('')} open={open === r.id}>
                <summary>{t('ab.lines')}</summary>
                {open === r.id ? <Lines t={t} maker={maker} section={r.id} player={player} /> : null}
              </details>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function Track({ blob, label, onPlay }: { blob: Blob; label: string; onPlay: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url ? <audio controls preload="none" src={url} aria-label={label} onPlay={(e) => { onPlay(); document.querySelectorAll<HTMLAudioElement>('.ab audio').forEach((a) => a !== e.currentTarget && a.pause()); }} /> : null;
}

function Lines({ t, maker, section, player }: { t: T; maker: Maker; section: string; player: ReturnType<typeof usePlayer> }) {
  const [shown, setShown] = useState(40);
  const all = maker.linesOf(section);
  return (
    <>
      <ul className="ab-lines">
        {all.slice(0, shown).map((l) => (
          <li key={l.id}>
            <p lang="en" dir="ltr">{l.spoken}</p>
            <div className="ab-tools">
              <Others t={t} cast={maker.look.people} not={[]} value={l.who} label={t('ab.who')} lines={[l.name]} maker={maker} />
              <Hear t={t} id={section + l.id} label={t('ab.hearLine')} player={player} get={() => maker.hearLine(section, l.id)} />
              <button className="tb-btn" type="button" onClick={() => void maker.again(section, l.id)}><Icon name="RefreshCw" />{t('ab.again')}</button>
            </div>
          </li>
        ))}
      </ul>
      {all.length > shown ? <button className="ab-link" type="button" onClick={() => setShown(shown + 100)}>{t('ab.more', { n: all.length - shown })}</button> : null}
    </>
  );
}

function Hear({ t, id, label, player, get, disabled }: { t: T; id: string; label: string; player: ReturnType<typeof usePlayer>; get: () => Promise<Sounds>; disabled?: boolean }) {
  const on = player.now === id;
  return (
    <button className="tb-btn ab-hear" type="button" aria-label={on ? t('ab.hush') : label} title={on ? t('ab.hush') : label} disabled={disabled} onClick={() => player.play(id, get)}>
      <Icon name={on ? 'Square' : 'Play'} />
    </button>
  );
}

const GROUPS: { k: UiKey; is: (v: Voice) => boolean }[] = [
  { k: 'ab.gWomen', is: (v) => v.sex === 'woman' && v.age !== 'old' },
  { k: 'ab.gMen', is: (v) => v.sex === 'man' && v.age !== 'old' },
  { k: 'ab.gOld', is: (v) => v.age === 'old' },
  { k: 'ab.gKids', is: (v) => v.age === 'child' },
];
const nameOf = (t: T, c: Pick<Cast, 'id' | 'name'>): string => (c.id === NARRATOR ? t('ab.narrator') : c.name);

function People({ t, look, maker, player }: { t: T; look: Look; maker: Maker; player: ReturnType<typeof usePlayer> }) {
  const can = maker.canHear();
  // (a book of a minute or two takes the same number of minutes in both: then no numbers)
  const fine = look.takes && [look.takes.fine, look.takes.plain].map((s) => clock(t, s / 60));
  const rows = look.cast.slice().sort((a, b) => Number(b.id === NARRATOR) - Number(a.id === NARRATOR) || b.lines - a.lines).map((c) => (
    <li key={c.id} data-who={c.id}>
      <div className="ab-who">
        <b>{nameOf(t, c)}</b>
        <span>{t('ab.nLines', { n: c.lines })}{c.evidence ? <> · <span lang="en" dir="ltr">{c.evidence}</span></> : null}</span>
      </div>
      <div className="ab-tools">
        <Hear t={t} id={'who' + c.id + c.voice} label={t('ab.hear', { name: nameOf(t, c) })} player={player} get={() => maker.hearPerson(c.id)} disabled={!can} />
        <select aria-label={t('ab.voiceOf', { name: nameOf(t, c) })} value={c.voice} onChange={(e) => { player.stop(); void maker.setVoice(c.id, e.target.value); }}>
          {GROUPS.map((g) => <optgroup key={g.k} label={t(g.k)}>{voiceEngine.voices.filter(g.is).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</optgroup>)}
        </select>
      </div>
    </li>
  ));
  return (
    <details className="ab-more" id="abCast">
      <summary>{t('ab.cast', { n: look.cast.length })}</summary>
      <p>{t(can ? 'ab.castSub' : 'ab.castWait')}</p>
      <ul className="ab-cast">{rows}</ul>
      <label className="ab-fine">
        <input type="checkbox" id="abFine" checked={look.fine} disabled={look.phase === 'download' || look.phase === 'waking' || look.phase === 'recording'} onChange={(e) => { player.stop(); void maker.setFine(e.target.checked); }} />
        <span><b>{t('ab.fine')}</b> {fine && fine[0] !== fine[1] ? t('ab.fineTakes', { a: fine[0]!, b: fine[1]! }) : t('ab.fineSub')}</span>
      </label>
    </details>
  );
}

/** Recordings the voices could not vouch for: never passed over in silence, the writer is asked to listen. */
function ToHear({ t, look, maker, player }: { t: T; look: Look; maker: Maker; player: ReturnType<typeof usePlayer> }) {
  const [shown, setShown] = useState(10);
  return (
    <details className="ab-more" id="abListen" open>
      <summary>{t('ab.listen', { n: look.listen.length })}</summary>
      <p>{t('ab.listenSub')}</p>
      <ul className="ab-lines">
        {look.listen.slice(0, shown).map((l) => (
          <li key={l.section + l.line}>
            <p lang="en" dir="ltr">{l.text}</p>
            <div className="ab-tools">
              <Hear t={t} id={'listen' + l.section + l.line} label={t('ab.hearLine')} player={player} get={() => maker.hearLine(l.section, l.line)} />
              <button className="tb-btn" type="button" onClick={() => { player.stop(); void maker.soundsRight(l.keys); }}><Icon name="Check" />{t('ab.sounds')}</button>
              <button className="tb-btn" type="button" onClick={() => { player.stop(); void maker.again(l.section, l.line); }}><Icon name="RefreshCw" />{t('ab.again')}</button>
            </div>
          </li>
        ))}
      </ul>
      {look.listen.length > shown ? <button className="ab-link" type="button" onClick={() => setShown(shown + 50)}>{t('ab.more', { n: look.listen.length - shown })}</button> : null}
    </details>
  );
}

const KINDS: { kind: Kind; k: UiKey }[] = [{ kind: 'woman', k: 'ab.kWoman' }, { kind: 'man', k: 'ab.kMan' }, { kind: 'girl', k: 'ab.kGirl' }, { kind: 'boy', k: 'ab.kBoy' }];
/** The people the text does not tell of: their voice was picked blind, so the writer is asked before the button. */
function Untold({ t, look, maker, player }: { t: T; look: Look; maker: Maker; player: ReturnType<typeof usePlayer> }) {
  const [shown, setShown] = useState(5);
  const people = look.cast.filter((c) => c.untold && c.lines).sort((a, b) => b.lines - a.lines), left = people.filter((c) => !c.settled).length;
  const [open] = useState(left > 0); // as it was found: it does not close under the writer's finger at the last one
  if (!people.length) return null;
  return (
    <details className="ab-more" id="abUntold" open={open}>
      <summary>{t('ab.untold', { n: left })}</summary>
      <p>{t('ab.untoldSub')}</p>
      <ul className="ab-doubts">
        {people.slice(0, shown).map((c) => (
          <li key={c.id} data-who={c.id}>
            <div className="ab-who"><b>{c.name}</b><span>{t('ab.nLines', { n: c.lines })} · {voiceEngine.voices.find((v) => v.id === c.voice)?.name}</span></div>
            <div className="ab-tools" role="group" aria-label={t('ab.untoldWho', { name: c.name })}>
              {KINDS.map((x) => <button key={x.kind} className="tb-btn" type="button" aria-pressed={c.kind === x.kind} onClick={() => { player.stop(); void maker.setKind(c.id, x.kind); }}>{t(x.k)}</button>)}
              {maker.canHear() ? <Hear t={t} id={'untold' + c.id + c.voice} label={t('ab.hear', { name: c.name })} player={player} get={() => maker.hearPerson(c.id)} /> : null}
            </div>
          </li>
        ))}
      </ul>
      {people.length > shown ? <button className="ab-link" type="button" onClick={() => setShown(shown + 50)}>{t('ab.more', { n: people.length - shown })}</button> : null}
    </details>
  );
}

/** How the book's names are said: Beuk's own spelling for those the voices would stumble on, and the writer's over it. */
function Names({ t, look, maker, player }: { t: T; look: Look; maker: Maker; player: ReturnType<typeof usePlayer> }) {
  const [names, setNames] = useState<Name[] | null>(null), [shown, setShown] = useState(8);
  // read once the writer opens the list, and kept in its order while it is open: no name moves under the finger
  const change = (word: string, as: string): void => {
    player.stop();
    setNames((all) => all!.map((n) => (n.word === word ? { ...n, own: as } : n)));
    void maker.setSay(word, as);
  };
  return (
    <details className="ab-more" id="abNames" onToggle={(e) => { if (e.target === e.currentTarget) setNames(e.currentTarget.open ? maker.names() : null); }}>
      <summary>{t('ab.names')}</summary>
      <p>{t('ab.namesSub')}</p>
      {names && !names.length ? <p>{t('ab.namesNone')}</p> : null}
      <ul className="ab-cast">
        {names?.slice(0, shown).map((n) => (
          <li key={n.word}>
            <div className="ab-who">
              <b lang="en" dir="ltr">{n.word}</b>
              <span>{t('ab.nTimes', { n: n.count })}{n.known && !n.own ? <> · {t('ab.nameKnown', { as: n.known })}</> : null}</span>
            </div>
            <div className="ab-tools">
              <input type="text" lang="en" dir="ltr" maxLength={160} spellCheck={false} aria-label={t('ab.nameAs', { name: n.word })} placeholder={n.known || n.word} defaultValue={n.own}
                onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                onBlur={(e) => { const as = e.target.value.trim(); if (as !== n.own) change(n.word, as); }} />
              <Hear t={t} id={'name' + n.word + n.own} label={t('ab.hear', { name: n.word })} player={player} get={() => maker.hearName(n.word)} disabled={!maker.canHear() || !look.cast.length} />
            </div>
          </li>
        ))}
      </ul>
      {names && names.length > shown ? <button className="ab-link" type="button" onClick={() => setShown(shown + 50)}>{t('ab.more', { n: names.length - shown })}</button> : null}
    </details>
  );
}

const ADD = '+';
/** Everyone else in one menu, and at its end a person the reader did not find. */
function Others({ t, cast, not, value, label, lines, maker }: { t: T; cast: Look['people']; not: readonly string[]; value: string; label: string; lines: readonly string[]; maker: Maker }) {
  const [adding, setAdding] = useState(false), [name, setName] = useState(''), [kind, setKind] = useState<Kind | ''>('');
  const group = useId(), menu = useRef<HTMLSelectElement>(null), back = useRef(false);
  useEffect(() => {
    if (!adding && back.current) menu.current?.focus();
    back.current = adding;
  }, [adding]);
  if (!adding)
    return (
      <select ref={menu} aria-label={label} value={value} onChange={(e) => (e.target.value === ADD ? setAdding(true) : e.target.value && void maker.setWho(lines, e.target.value))}>
        {value ? null : <option value="">{t('ab.whoElse')}</option>}
        {cast.filter((c) => !not.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{nameOf(t, c)}</option>)}
        <option value={ADD}>{t('ab.addNew')}</option>
      </select>
    );
  const close = (): void => {
    setAdding(false);
    setName('');
    setKind('');
  };
  return (
    <form
      className="ab-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        void maker.addPerson(name, kind || null, lines);
        close();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault(); // this form alone: the dialog under it stays (shell/Dialog.tsx)
        e.stopPropagation();
        close();
      }}
    >
      <label>{t('ab.addName')}<input type="text" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} /></label>
      <fieldset>
        <legend className="sr-only">{t('ab.addKind')}</legend>
        {[...KINDS, { kind: '' as const, k: 'ab.kNone' as UiKey }].map((x) => <label key={x.kind}><input type="radio" name={group} checked={kind === x.kind} onChange={() => setKind(x.kind)} />{t(x.k)}</label>)}
      </fieldset>
      <div className="ab-tools">
        <button className="tb-btn" type="submit" disabled={!name.trim()}>{t('ab.add')}</button>
        <button className="tb-btn" type="button" onClick={close}>{t('set.cancel')}</button>
      </div>
    </form>
  );
}

/** The lines the narrator reads until the writer picks; and, apart and quieter, those that have a voice already. */
function Doubts({ t, look, maker, faint }: { t: T; look: Look; maker: Maker; faint: boolean }) {
  const [shown, setShown] = useState(20);
  const doubts = look.doubts.filter((d) => d.faint === faint), open = doubts.filter((d) => !d.sure).length, by = new Map(look.people.map((c) => [c.id, c]));
  if (!doubts.length) return null;
  return (
    <details className="ab-more" id={faint ? 'abDoubts' : 'abChecks'}>
      <summary>{t(faint ? 'ab.doubts' : 'ab.checks', { n: open })}</summary>
      <p>{t(faint ? 'ab.doubtSub' : 'ab.checkSub')}</p>
      <ul className="ab-doubts">
        {doubts.slice(0, shown).map((d) => (
          <li key={d.names[0]}>
            <p lang="en" dir="ltr"><span>{tail(d.before)}</span> {d.parts.map((p, i) => (p.asked ? <b key={i}>{bare(p.text)} </b> : <span key={i}>{bare(p.text)} </span>))}<span>{head(d.after)}</span></p>
            <p className="ab-note">{d.section}{d.why ? <> · <span lang="en" dir="ltr">{d.why}</span></> : null}</p>
            <div className="ab-tools" role="group" aria-label={t('ab.who')}>
              {d.near.map((id) => by.get(id)).filter((c) => !!c).map((c) => <button key={c.id} className="tb-btn" type="button" aria-pressed={d.sure && d.who === c.id} data-guess={!d.sure && d.who === c.id ? '' : undefined} onClick={() => void maker.setWho(d.names, c.id)}>{nameOf(t, c)}</button>)}
              <Others t={t} cast={look.people} not={d.near} value="" label={t('ab.whoElse')} lines={d.names} maker={maker} />
            </div>
          </li>
        ))}
      </ul>
      {doubts.length > shown ? <button className="ab-link" type="button" onClick={() => setShown(shown + 50)}>{t('ab.more', { n: doubts.length - shown })}</button> : null}
    </details>
  );
}
/* (the marks for italics are the manuscript's, not the reader's) */
const bare = (s: string): string => s.replace(/\*+/g, '').replace(/\s+/g, ' ').trim();
const tail = (s: string): string => { const x = bare(s); return x.length > 90 ? '\u2026' + x.slice(-90) : x; };
const head = (s: string): string => { const x = bare(s); return x.length > 90 ? x.slice(0, 90) + '\u2026' : x; };

function readme(t: T, look: Look): string {
  const rows = look.rows.filter((r) => r.checked);
  return [look.title, '', t('ab.told'), t('ab.shops'), '', t('ab.rmMeasured'), t('ab.rmAsk', { lo: db(ASK.rmsMin), hi: db(ASK.rmsMax), peak: db(ASK.peakMax), floor: db(ASK.floorMax), min: ASK.maxMinutes }), '',
    ...rows.flatMap((r) => [`${r.name}.mp3`, `  ${numbers(t, r)} · ${verdict(t, r)}`]), '', voiceEngine.notice.credit, new URL(voiceEngine.notice.licenceUrl, location.origin).href].join('\n');
}
