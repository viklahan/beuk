/* The maker of one book's audiobook: reads the plan, has the script read, casts it, records what is not on the shelf yet
   with several voice workers at once, masters each file the moment its last piece is in, measures it, and tells the
   screen. It can be stopped at any time and carries on from the shelf (store.ts), also after the tab was closed. */
import { castVoices, NARRATOR, type Given } from './casting';
import { Desk } from './desk';
import { downloadBytes, downloadFiles, ENCODER_FILE, filesReady, missingBytes, readFile, removeFiles } from './voice/files';
import { hash } from './hash';
import { VOICES_NOTE, type Tags } from './id3';
import { browserDecode, check, type Checked } from './mp3';
import { lineNames, workOf, type Ask, type FileWork } from './pieces';
import { letters, NARRATED_BY, readPlan, sectionsIn, type BookPlan } from './plan';
import { readScript } from './reader';
import { AIM, ASK, faults, type Fault } from './sound';
import { dropFiles, dropTakes, emptyBook, getBook, getFile, putBook, putFile, takeKeys, type BookRow } from './store';
import type { Cast, Line, Script } from './types';
import { voiceEngine, type Speaker } from './voice/engine';

export type FileState = 'wait' | 'record' | 'master' | 'ready' | 'failed';
export type Row = { id: string; name: string; title: string; kind: 'opening' | 'section' | 'closing' | 'sample'; pieces: number; done: number; state: FileState; checked: Checked | null; faults: Fault[]; mp3: Blob | null; starts: number[] };
export type Phase = 'opening' | 'new' | 'download' | 'waking' | 'recording' | 'stopped' | 'done' | 'failed';
/** Why no audiobook can be made of this book, here, now. */
export type Bar = 'no-book' | 'language' | 'title' | 'author' | 'empty' | 'storage' | 'busy' | null;
export type Doubt = { name: string; line: Line; section: string; before: string; after: string };
export type Look = {
  phase: Phase;
  bar: Bar;
  title: string;
  /** Minutes the book will run: from its own recorded pieces once there are some, else from the voices' measured pace. */
  minutes: number;
  rows: Row[];
  cast: (Cast & { voice: string })[];
  doubts: Doubt[];
  /** Bytes still to fetch, and how far the download is. */
  toFetch: number;
  fetched: number;
  /** Pieces to record, and recorded. */
  pieces: number;
  done: number;
  /** Seconds of speech made in a second on this device, measured; null until it was. */
  speed: number | null;
  /** Seconds left, from that. */
  secondsLeft: number | null;
  /** The finer sound is chosen. */
  fine: boolean;
  /** Seconds the whole book takes to make, in each sound; null while this device was never timed. */
  takes: { plain: number; fine: number } | null;
  error: string;
  /** Something was changed after the files were made. */
  changed: boolean;
};

type Pace = { speed: number; perLetter: number; workers: number };
/** What was timed on this device, by the engine's version (so apart for the finer sound). */
const PACE = '*pace';
/** Bytes a second of finished book takes: the recorded lines (35 KB, measured), the MP3 (24 KB) and the zip (24 KB). */
const ROOM = 85_000;

/** How many voice workers this device can hold: from its cores and, where the browser says it, its memory. */
export function workersFor(cores: number, memoryGb: number | undefined, phone: boolean): number {
  if (phone) return 1;
  const byMemory = Math.floor(((memoryGb ?? 4) * 1e9 * 0.4) / voiceEngine.memoryPerSpeaker);
  return Math.max(1, Math.min(4, Math.floor(cores / 2), byMemory));
}
const here = (): number => {
  const n = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } };
  return workersFor(n.hardwareConcurrency || 2, n.deviceMemory, n.userAgentData?.mobile ?? /Mobi|Android|iPhone|iPad/i.test(n.userAgent));
};

export class Maker {
  look: Look = { phase: 'opening', bar: null, title: '', minutes: 0, rows: [], cast: [], doubts: [], toFetch: 0, fetched: 0, pieces: 0, done: 0, speed: null, secondsLeft: null, fine: false, takes: null, error: '', changed: false };
  private readonly heard = new Set<() => void>();
  private plan: BookPlan | null = null;
  private script: Script | null = null;
  /** The script as the reader gave it, and of which text: read again only when the text changed. */
  private read: { of: string; script: Script } | null = null;
  private work: FileWork[] = [];
  private row: BookRow = emptyBook('');
  private have = new Set<string>();
  private paces: Record<string, Pace> = {};
  private stopping: AbortController | null = null;
  private desk: Desk | null = null;
  private mastering: Promise<void> = Promise.resolve();
  private seconds = new Map<string, number>();

  subscribe = (f: () => void): (() => void) => {
    this.heard.add(f);
    return () => this.heard.delete(f);
  };
  private say(p: Partial<Look>): void {
    this.look = { ...this.look, ...p };
    for (const f of this.heard) f();
  }

  /** Read the book as it is now. Cheap enough to run whenever the screen opens; downloads and makes nothing. */
  async open(): Promise<void> {
    if (this.stopping) return;
    const plan = readPlan();
    if (!plan) return this.say({ phase: 'new', bar: 'no-book' });
    this.plan = plan;
    const bar: Bar = !voiceEngine.languages.includes(plan.lang.split('-')[0]!) ? 'language' : !plan.title ? 'title' : !plan.author ? 'author' : !plan.files.some((f) => f.kind === 'section') ? 'empty'
      : typeof indexedDB === 'undefined' || typeof caches === 'undefined' || typeof Worker === 'undefined' ? 'storage' : null;
    this.say({ bar, title: plan.title });
    if (bar) return this.say({ phase: 'new' });
    try {
      this.row = await getBook(plan.book);
      this.have = await takeKeys(plan.book);
      this.paces = ((await getBook(PACE)) as unknown as { paces?: Record<string, Pace> }).paces ?? {};
      await this.layout();
      const all = this.look.rows.every((r) => r.state === 'ready');
      this.say({ toFetch: await missingBytes(), phase: all ? 'done' : this.row.open || this.look.done ? 'stopped' : 'new', changed: false });
    } catch (e) {
      this.say({ phase: 'new', bar: 'storage', error: String(e) });
    }
  }

  /** Lay the writer's corrections over the script, cast it, and see what is made already. */
  private async layout(): Promise<void> {
    const plan = this.plan!;
    const of = hash(JSON.stringify([plan.files, plan.known]));
    if (this.read?.of !== of) this.read = { of, script: readScript(sectionsIn(plan), plan.known) };
    // the writer's corrections go on a copy, so that taking one back finds what the reader said
    const script: Script = (this.script = { cast: this.read.script.cast, sections: this.read.script.sections.map((s) => ({ ...s, lines: s.lines.map((l) => ({ ...l })) })) });
    const doubts: Doubt[] = [];
    for (const s of script.sections) {
      const names = lineNames(s.id, s.lines);
      s.lines.forEach((l, i) => {
        const said = this.row.who[names[i]!];
        const doubtful = !l.sure && !!l.spoken;
        if (said && script.cast.some((c) => c.id === said)) l.who = said;
        if (doubtful) doubts.push({ name: names[i]!, line: { ...l, sure: !!said }, section: s.title, before: s.lines[i - 1]?.text ?? '', after: s.lines[i + 1]?.text ?? '' });
      });
    }
    const voices = castVoices(script.cast, this.row.chosen, this.row.given);
    this.row = { ...this.row, given: { ...this.row.given, ...voices } };
    this.work = workOf(script, plan, voices, this.row.again, this.row.fine);
    this.addSample(plan);
    const rows: Row[] = [];
    for (const w of this.work) {
      const f = plan.files.find((x) => x.id === w.id);
      const old = await getFile(`${plan.book}:${w.id}`);
      const fresh = old?.from === this.fromOf(w) ? old : null;
      rows.push({
        id: w.id, name: f?.name ?? 'Retail Sample', title: f?.title ?? 'Retail Sample', kind: f?.kind ?? 'sample', pieces: w.asks.length, done: fresh ? w.asks.length : w.asks.filter((a) => this.have.has(a.key)).length,
        state: fresh ? 'ready' : 'wait', checked: fresh?.checked ?? null, faults: fresh ? faults(fresh.checked) : [], mp3: fresh?.mp3 ?? null, starts: fresh?.starts ?? [],
      });
    }
    this.say({ rows, doubts, cast: script.cast.filter((c) => c.id === NARRATOR || c.lines > 0).map((c) => ({ ...c, voice: voices[c.id]! })) });
    this.count();
  }

  /** The retail sample: the plan's own (the story's opening, five minutes or less), cut from the same recordings. */
  private addSample(plan: BookPlan): void {
    const w = plan.sample && this.work.find((x) => x.id === plan.sample!.id);
    if (!w) return;
    const per = this.perLetter();
    let n = 0, secs = (ASK.headMs + ASK.tailMs) / 1000, l = 0;
    while (n < w.asks.length) {
      const k = letters(w.asks[n]!.text);
      secs += k * per + w.pieces[n]!.pauseMs / 1000;
      if (secs > 285 || (n && l + k > plan.sample!.letters * 1.02)) break;
      l += k;
      n++;
    }
    if (n) this.work.push({ id: 'sample', pieces: w.pieces.slice(0, n).map((p) => ({ ...p })), asks: w.asks.slice(0, n), lineAt: new Map(), letters: 0 });
  }

  /** What a finished file was made from: when any of it changes, the file is made again. */
  private fromOf(w: FileWork): string {
    return hash(JSON.stringify([w.pieces, this.tags(w.id), AIM, ASK]));
  }
  private tags(id: string): Tags {
    const p = this.plan!, i = p.files.findIndex((f) => f.id === id);
    return { title: i < 0 ? 'Retail Sample' : p.files[i]!.title, book: p.title, author: p.author, narrator: NARRATED_BY, track: i < 0 ? 0 : i + 1, of: p.files.length, note: VOICES_NOTE };
  }

  /** Seconds of speech made in a second: timed here for this sound, or for the other one and carried over by what the
   *  finer sound costs; null while this device was never timed. */
  private speedOf(fine: boolean): number | null {
    const own = this.paces[voiceEngine.version(fine)], other = this.paces[voiceEngine.version(!fine)];
    return own?.speed ?? (other ? (fine ? other.speed / voiceEngine.fineCost : other.speed * voiceEngine.fineCost) : null);
  }
  private perLetter(): number {
    return (this.paces[voiceEngine.version(this.row.fine)] ?? this.paces[voiceEngine.version(!this.row.fine)])?.perLetter ?? voiceEngine.secondsPerLetter;
  }
  private count(): void {
    let pieces = 0, done = 0, l = 0, todo = 0, pauses = 0;
    for (const w of this.work) {
      if (w.id === 'sample') continue;
      l += w.letters;
      const ready = this.look.rows.find((r) => r.id === w.id)?.state === 'ready';
      w.asks.forEach((a, i) => {
        pieces++;
        pauses += w.pieces[i]!.pauseMs / 1000;
        if (ready || this.have.has(a.key)) done++;
        else todo += letters(a.text);
      });
    }
    const speed = this.speedOf(this.row.fine), other = this.speedOf(!this.row.fine), whole = l * this.perLetter();
    this.say({ pieces, done, minutes: (l * this.perLetter() + pauses) / 60, speed, secondsLeft: speed ? (todo * this.perLetter()) / speed : null,
      fine: this.row.fine, takes: speed && other ? { plain: whole / (this.row.fine ? other : speed), fine: whole / (this.row.fine ? speed : other) } : null });
  }
  private set(id: string, p: Partial<Row>): void {
    this.say({ rows: this.look.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) });
  }

  /** The one button: also Carry on, and Make the changes. */
  async make(): Promise<void> {
    if (this.stopping || this.look.bar) return;
    const stop = (this.stopping = new AbortController());
    const held = navigator.locks
      ? await new Promise<(() => void) | null>((ok) => void navigator.locks.request('beuk-audiobook', { ifAvailable: true }, (l) => (l ? new Promise<void>((free) => ok(free)) : void ok(null))))
      : () => {};
    const speakers: Speaker[] = [];
    let wake: { release(): Promise<void> } | null = null;
    try {
      if (!held) return this.say({ bar: 'busy' });
      this.say({ error: '', phase: 'waking', changed: false });
      this.row.open = true;
      await putBook(this.row);
      void navigator.storage?.persist?.().catch(() => false);
      const room = await navigator.storage?.estimate?.().catch(() => null);
      if (room?.quota && room.quota - (room.usage ?? 0) < this.look.toFetch + (this.roomNeeded() * (this.look.pieces - this.look.done)) / Math.max(1, this.look.pieces)) throw new Error('no room');
      if (!(await filesReady())) {
        this.say({ phase: 'download', fetched: 0 });
        await downloadFiles((fetched) => this.say({ fetched }), stop.signal);
        this.say({ toFetch: 0, phase: 'waking' });
      }
      wake = await (navigator as Navigator & { wakeLock?: { request(k: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen').catch(() => null) ?? null;
      this.desk = new Desk();
      const encoder = await readFile(ENCODER_FILE);
      if (this.next(new Set())) {
        const n = here();
        for (let i = 0; i < n; i++) {
          try {
            speakers.push(await voiceEngine.start());
          } catch (e) {
            if (!speakers.length) throw e; // one more than the device could hold: carry on with those that woke
            break;
          }
          stop.signal.throwIfAborted();
        }
      }
      this.say({ phase: 'recording' });
      do {
        await this.record(speakers, encoder, stop.signal);
        await this.mastering;
        stop.signal.throwIfAborted();
        this.finish(encoder, stop.signal);
        await this.mastering;
      } while (speakers.length && this.next(new Set())); // the writer may have changed something meanwhile
      stop.signal.throwIfAborted();
      const bad = this.look.rows.some((r) => r.state !== 'ready');
      this.row.open = bad;
      await putBook(this.row);
      if (!bad) {
        await dropTakes(this.row.book, new Set(this.work.flatMap((w) => w.asks.map((a) => a.key)))); // lines no longer in the book
        this.have = await takeKeys(this.row.book);
      }
      this.say({ phase: bad ? 'stopped' : 'done', secondsLeft: 0, changed: bad && this.look.changed });
    } catch (e) {
      const stopped = stop.signal.aborted;
      this.say({ phase: stopped ? 'stopped' : 'failed', error: stopped ? '' : e instanceof Error ? e.message || e.name : String(e) });
    } finally {
      for (const s of speakers) s.close();
      this.desk?.close();
      this.desk = null;
      void wake?.release().catch(() => {});
      held?.();
      this.stopping = null;
      if (this.look.phase === 'stopped' || this.look.phase === 'failed') this.say({ rows: this.look.rows.map((r) => (r.state === 'ready' || r.state === 'failed' ? r : { ...r, state: 'wait' })) });
    }
  }
  stop(): void {
    this.stopping?.abort();
    // the voices stop at once: what a worker was in the middle of is said again when the writer carries on
  }

  /* ---- What the writer changes: kept apart from the script and laid over it, so a changed chapter keeps it. ---- */
  private async change(p: Partial<BookRow>): Promise<void> {
    this.row = { ...this.row, ...p };
    await this.layout();
    await putBook(this.row);
    const left = this.look.rows.some((r) => r.state !== 'ready');
    if (!this.stopping) this.say(this.look.done || left ? { phase: left ? (this.look.done ? 'stopped' : 'new') : 'done', changed: left && this.look.done > 0 } : {});
  }
  setVoice(who: string, voice: string): Promise<void> {
    return this.change({ chosen: { ...this.row.chosen, [who]: voice } });
  }
  /** The finer sound for the whole book, or the plain one: every line is recorded again in it. */
  setFine(fine: boolean): Promise<void> {
    return this.change({ fine });
  }
  setWho(line: string, who: string): Promise<void> {
    return this.change({ who: { ...this.row.who, [line]: who } });
  }
  /** Say a line again another way: another seed for each of its pieces. */
  again(section: string, line: string): Promise<void> {
    const again = { ...this.row.again };
    for (const same of new Set(this.asksOf(section, line).map((a) => a.same))) again[same] = (again[same] ?? 0) + 1;
    return this.change({ again });
  }
  private asksOf(section: string, line: string): Ask[] {
    const w = this.work.find((x) => x.id === section), from = w?.lineAt.get(line);
    if (!w || from === undefined) return [];
    let to = w.asks.length;
    for (const at of w.lineAt.values()) if (at > from && at < to) to = at;
    return w.asks.slice(from, to);
  }
  /** The lines of a file with words in them, for the screen. */
  linesOf(section: string): (Line & { made: boolean })[] {
    const s = this.script?.sections.find((x) => x.id === section);
    return (s?.lines ?? []).filter((l) => letters(l.spoken)).map((l) => ({ ...l, made: this.asksOf(section, l.id).every((a) => this.have.has(a.key)) }));
  }

  /* ---- Hearing a voice or a line before, during or after the making. ---- */
  private solo: Promise<Speaker> | null = null;
  private soloEnd = 0;
  private quiet: Desk | null = null;
  canHear(): boolean {
    return this.look.toFetch === 0 && !this.look.bar;
  }
  private async sound(a: Ask): Promise<{ pcm: Float32Array; rate: number }> {
    clearTimeout(this.soloEnd);
    try {
      if (this.have.has(a.key)) return await (this.quiet ??= new Desk()).hear(a.key);
      const r = await (await (this.solo ??= voiceEngine.start())).speak({ text: a.text, voice: a.voice, seed: a.seed, fine: a.fine });
      await (this.quiet ??= new Desk()).keep(a.key, this.row.book, r.pcm.slice(), r.rate);
      this.have.add(a.key);
      return r;
    } catch (e) {
      this.solo = null;
      throw e;
    } finally {
      // the voice worker holds much memory: let go a little after the last question
      this.soloEnd = window.setTimeout(() => {
        void this.solo?.then((x) => x.close()).catch(() => {});
        this.quiet?.close();
        this.solo = this.quiet = null;
      }, 30_000);
    }
  }
  hearLine(section: string, line: string): Promise<{ pcm: Float32Array; rate: number }[]> {
    return this.asksOf(section, line).reduce(async (all, a) => [...(await all), await this.sound(a)], Promise.resolve([] as { pcm: Float32Array; rate: number }[]));
  }
  /** One of the person's own lines, in the voice they have now. */
  async hearPerson(who: string): Promise<{ pcm: Float32Array; rate: number }[]> {
    let best: { s: string; l: Line } | null = null;
    const good = (l: Line): number => -Math.abs(letters(l.spoken) - 60);
    for (const s of this.script?.sections ?? []) for (const l of s.lines) if (l.who === who && letters(l.spoken) && (!best || good(l) > good(best.l))) best = { s: s.id, l };
    const a = best && this.asksOf(best.s, best.l.id)[0];
    return a ? [await this.sound(a)] : [];
  }

  /** Bytes the whole book takes on this device while it is made. */
  roomNeeded(): number {
    return this.look.minutes * 60 * ROOM;
  }
  /** Take the voices off the device; the recordings stay, and the next making downloads them again. */
  async dropVoices(): Promise<void> {
    if (this.stopping) return;
    void this.solo?.then((x) => x.close()).catch(() => {});
    this.solo = null;
    await removeFiles();
    this.say({ toFetch: downloadBytes(), fetched: 0 });
  }

  /** Take this book's recordings and files off the device. What the writer chose stays. */
  async forget(): Promise<void> {
    if (this.stopping) return;
    await dropTakes(this.row.book);
    await dropFiles(this.row.book);
    this.row.open = false;
    await putBook(this.row);
    await this.open();
  }

  /** The next piece not recorded yet, in the book's order. */
  private next(doing: ReadonlySet<string>): Ask | null {
    for (const w of this.work) {
      if (this.look.rows.find((r) => r.id === w.id)?.state === 'ready') continue;
      for (const a of w.asks) if (!this.have.has(a.key) && !doing.has(a.key)) return a;
    }
    return null;
  }

  private async record(speakers: Speaker[], encoder: ArrayBuffer, signal: AbortSignal): Promise<void> {
    const doing = new Set<string>();
    const gone = new Promise<never>((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true }));
    gone.catch(() => {});
    let from = 0, made = 0, said = 0;
    this.finish(encoder, signal);
    const one = async (sp: Speaker): Promise<void> => {
      for (let a = this.next(doing); a; a = this.next(doing)) {
        doing.add(a.key);
        from ||= performance.now();
        const r = await Promise.race([sp.speak({ text: a.text, voice: a.voice, seed: a.seed, fine: a.fine }), gone]);
        const secs = r.pcm.length / r.rate;
        made += secs;
        said += letters(a.text);
        this.seconds.set(a.key, secs);
        await Promise.race([this.desk!.keep(a.key, this.plan!.book, r.pcm, r.rate), gone]);
        doing.delete(a.key);
        this.have.add(a.key);
        // measured on the writer's own book, on this device, all workers together
        if (made > 20) this.paces[voiceEngine.version(a.fine)] = { speed: made / ((performance.now() - from) / 1000), perLetter: made / said, workers: speakers.length };
        this.say({ rows: this.look.rows.map((row) => {
          const w = this.work.find((x) => x.id === row.id)!;
          return row.state === 'ready' || !w.asks.some((x) => x.key === a!.key) ? row : { ...row, state: row.state === 'wait' ? 'record' : row.state, done: w.asks.filter((x) => this.have.has(x.key)).length };
        }) });
        this.count();
        this.finish(encoder, signal);
      }
    };
    try {
      await Promise.all(speakers.map(one));
    } finally {
      // stopped or finished, what was timed is kept: the next screen can say how long the rest will take
      await putBook({ ...emptyBook(PACE), paces: this.paces } as BookRow);
    }
  }

  /** Master every file whose pieces are all in, one after the other. */
  private finish(encoder: ArrayBuffer, signal: AbortSignal): void {
    for (const w of this.work) {
      const r = this.look.rows.find((x) => x.id === w.id)!;
      if (r.state === 'ready' || r.state === 'master' || r.state === 'failed' || !w.asks.every((a) => this.have.has(a.key))) continue;
      this.set(w.id, { state: 'master' });
      this.mastering = this.mastering.then(() => (signal.aborted ? undefined : this.masterOne(w, encoder)));
    }
  }
  private async masterOne(w: FileWork, encoder: ArrayBuffer): Promise<void> {
    const plan = this.plan!, from = this.fromOf(w);
    try {
      let best: { mp3: Blob; starts: number[] } | null = null, checked: Checked | null = null;
      // the encoder may lift a peak a little: measured on the finished file, and made again lower if it did
      for (const ceiling of [AIM.ceiling, AIM.ceiling - 0.8, AIM.ceiling - 1.6]) {
        best = await this.desk!.master({ pieces: w.pieces, tags: this.tags(w.id), ceiling }, encoder);
        checked = await check(new Uint8Array(await best.mp3.arrayBuffer()), browserDecode);
        if (checked.peak <= ASK.peakMax) break;
      }
      await putFile({ key: `${plan.book}:${w.id}`, book: plan.book, from, mp3: best!.mp3, checked: checked!, starts: best!.starts });
      // changed while it was being mastered? then this file is the shelf's, not the screen's: it is made again
      const now = this.work.find((x) => x.id === w.id);
      if (now && this.fromOf(now) === from) this.set(w.id, { state: 'ready', checked, faults: faults(checked!), mp3: best!.mp3, starts: best!.starts, done: w.asks.length });
      this.count();
    } catch (e) {
      if (!this.stopping?.signal.aborted) this.set(w.id, { state: 'failed' }), this.say({ error: e instanceof Error ? e.message : String(e) });
    }
  }
}

const makers = new Map<string, Maker>();
/** One maker per book for as long as the page lives: closing the screen does not stop it. */
export function makerOf(book: string): Maker {
  let m = makers.get(book);
  if (!m) makers.set(book, (m = new Maker()));
  return m;
}
export type { Given };
