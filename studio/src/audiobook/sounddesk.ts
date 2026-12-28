/* The maker's sound desk, off the page's own thread: it puts recorded pieces on the shelf and masters a file from them. */
import { master, type MasterJob } from './master';
import { packSound, unpackSound } from './lossless';
import { getTake, putTake } from './store';

export type ToDesk =
  | { id: number; type: 'keep'; key: string; book: string; pcm: Float32Array; rate: number }
  | { id: number; type: 'hear'; key: string }
  | { id: number; type: 'master'; job: MasterJob; encoder: ArrayBuffer };
export type FromDesk = { id: number; error?: string; mp3?: Blob; starts?: number[]; pcm?: Float32Array; rate?: number };

const ctx = self as unknown as { onmessage: ((e: MessageEvent<ToDesk>) => void) | null; postMessage: (m: FromDesk, t?: Transferable[]) => void };
const take = async (key: string): Promise<{ pcm: Float32Array; rate: number }> => {
  const t = await getTake(key);
  if (!t) throw new Error('missing-take ' + key);
  return { pcm: unpackSound(t.sound), rate: t.rate };
};
ctx.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'keep') {
      await putTake({ key: m.key, book: m.book, sound: packSound(m.pcm), rate: m.rate });
      ctx.postMessage({ id: m.id });
    } else if (m.type === 'hear') {
      const t = await take(m.key);
      ctx.postMessage({ id: m.id, pcm: t.pcm, rate: t.rate }, [t.pcm.buffer]);
    } else {
      const r = await master(m.job, take, m.encoder);
      ctx.postMessage({ id: m.id, mp3: new Blob(r.mp3, { type: 'audio/mpeg' }), starts: r.starts });
    }
  } catch (e) {
    ctx.postMessage({ id: m.id, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
  }
};
