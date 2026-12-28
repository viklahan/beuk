/* The one download: every file in the book's order, the retail sample, and a page that says what is in it, what was
   measured, and what the shops need to be told. */
import type { Row } from './maker';
import { storeZip } from './zip';

export async function bundle(rows: readonly Row[], readme: string): Promise<Blob> {
  const files = rows.filter((r) => r.mp3).map((r) => ({ name: `${r.name}.mp3`, data: r.mp3! }));
  return storeZip([...files, { name: 'Read me.txt', data: new Blob(['\ufeff' + readme.replace(/\n/g, '\r\n')], { type: 'text/plain' }) }]);
}
/** "-20.1", or the minus sign's infinity where a file holds a stretch of full silence. */
export const db = (x: number): string => (Number.isFinite(x) ? x.toFixed(1).replace('-', '\u2212') : '\u2212\u221e');
