import type { MasterJob } from './master';
import type { FromDesk, ToDesk } from './sounddesk';

type Bare<T> = T extends unknown ? Omit<T, 'id'> : never;
/** The page's side of the sound desk (sounddesk.ts). */
export class Desk {
  private readonly w = new Worker(new URL('./sounddesk.ts', import.meta.url), { type: 'module' });
  private readonly waiting = new Map<number, { ok: (m: FromDesk) => void; no: (e: Error) => void }>();
  private n = 0;
  constructor() {
    this.w.onmessage = (e: MessageEvent<FromDesk>) => {
      const p = this.waiting.get(e.data.id);
      this.waiting.delete(e.data.id);
      if (e.data.error) p?.no(new Error(e.data.error));
      else p?.ok(e.data);
    };
    this.w.onerror = (e) => this.fail(new Error(e.message || 'the sound worker stopped'));
  }
  private fail(e: Error): void {
    for (const p of this.waiting.values()) p.no(e);
    this.waiting.clear();
  }
  private ask(m: Bare<ToDesk>, move: Transferable[] = []): Promise<FromDesk> {
    return new Promise((ok, no) => {
      this.waiting.set(++this.n, { ok, no });
      this.w.postMessage({ ...m, id: this.n }, move);
    });
  }
  keep(key: string, book: string, pcm: Float32Array, rate: number): Promise<unknown> {
    return this.ask({ type: 'keep', key, book, pcm, rate }, [pcm.buffer]);
  }
  async hear(key: string): Promise<{ pcm: Float32Array; rate: number }> {
    const r = await this.ask({ type: 'hear', key });
    return { pcm: r.pcm!, rate: r.rate! };
  }
  async master(job: MasterJob, encoder: ArrayBuffer): Promise<{ mp3: Blob; starts: number[] }> {
    const r = await this.ask({ type: 'master', job, encoder });
    return { mp3: r.mp3!, starts: r.starts! };
  }
  close(): void {
    this.w.terminate();
    this.fail(new Error('closed'));
  }
}
