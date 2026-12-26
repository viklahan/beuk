import { Buffer } from 'node:buffer';

/**
 * What the press writer's tests are built from: small PDFs in the shape
 * the renderer's are (Skia's operators and dictionaries), and a CMYK
 * press profile whose answers can be worked out by hand. No tool and no
 * file outside the test is involved.
 */

const latin = (s: string): Buffer => Buffer.from(s, 'latin1');

/** An object body: its text, or a dictionary (without << >>) and data. */
export type Body = string | { dict: string; data: Buffer | string };

/** A PDF with a classic xref. `objects` are numbered from 1; the trailer
 *  names object 1 as the catalog and `info` as the document's facts. */
export function buildPdf(objects: Body[], info?: number): Buffer {
  const parts: Buffer[] = [latin('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')];
  let at = parts[0].length;
  const offsets: number[] = [];
  const push = (b: Buffer): void => {
    parts.push(b);
    at += b.length;
  };
  objects.forEach((o, i) => {
    offsets.push(at);
    push(latin(`${i + 1} 0 obj\n`));
    if (typeof o === 'string') push(latin(o));
    else {
      const data = typeof o.data === 'string' ? latin(o.data) : o.data;
      push(latin(`<<${o.dict} /Length ${data.length}>>\nstream\n`));
      push(data);
      push(latin('\nendstream'));
    }
    push(latin('\nendobj\n'));
  });
  const xref = at;
  push(
    latin(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}` +
        `trailer\n<</Size ${objects.length + 1} /Root 1 0 R${info ? ` /Info ${info} 0 R` : ''}>>\nstartxref\n${xref}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

export interface PageSpec {
  content: string;
  /** Inside the page's /Resources << >>. */
  resources?: string;
  /** Further page keys, e.g. boxes. */
  keys?: string;
}

/** A book of these pages. `extra` objects are numbered from 10 on, so a
 *  page's resources can name them before the page count is known. */
export function book(pages: PageSpec[], extra: Body[] = []): Buffer {
  const objects: Body[] = Array.from({ length: 9 }, () => 'null');
  objects.push(...extra);
  const kids: number[] = [];
  for (const p of pages) {
    objects.push({ dict: '', data: p.content });
    const content = objects.length;
    objects.push(`<</Type /Page /Parent 2 0 R /Contents ${content} 0 R /Resources <<${p.resources ?? ''}>> ${p.keys ?? ''}>>`);
    kids.push(objects.length);
  }
  objects[0] = '<</Type /Catalog /Pages 2 0 R /StructTreeRoot 9 0 R /Lang (en)>>';
  objects[1] = `<</Type /Pages /MediaBox [0 0 432 648] /Count ${kids.length} /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}]>>`;
  objects[2] = "<</Title (The Harbour) /Author (A Writer) /Creator (Chromium) /Producer (Skia/PDF) /CreationDate (D:20260102030405+00'00')>>";
  return buildPdf(objects, 3);
}

/** An 8-bit lookup table tag (mft1) with straight curves. */
function mft1(inputs: number, outputs: number, grid: number, at: (p: number[]) => number[]): Buffer {
  const head = Buffer.alloc(48);
  head.write('mft1', 0, 'latin1');
  head.set([inputs, outputs, grid], 8);
  [1, 0, 0, 0, 1, 0, 0, 0, 1].forEach((v, i) => head.writeInt32BE(v * 65536, 12 + i * 4));
  const line = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const clut: number[] = [];
  const walk = (p: number[]): void => {
    if (p.length === inputs) clut.push(...at(p).map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)));
    else for (let i = 0; i < grid; i += 1) walk([...p, i / (grid - 1)]);
  };
  walk([]);
  return Buffer.concat([head, ...Array<Buffer>(inputs).fill(line), Buffer.from(clut), ...Array<Buffer>(outputs).fill(line)]);
}

/** A press of the plainest kind: black ink for darkness, magenta for red
 *  (a* > 0), cyan for green (a* < 0), yellow for b* > 0. */
export function plainPressProfile(): Buffer {
  const b2a = mft1(3, 4, 3, ([l, a, b]) => [1 - 2 * a, 2 * a - 1, 2 * b - 1, 1 - l]);
  const a2b = mft1(4, 3, 2, ([, , , k]) => [1 - k, 128 / 255, 128 / 255]);
  const tags: [string, Buffer][] = [['A2B0', a2b], ['A2B1', a2b], ['B2A0', b2a], ['B2A1', b2a]];
  const table = Buffer.alloc(4 + tags.length * 12);
  table.writeUInt32BE(tags.length, 0);
  let at = 128 + table.length;
  tags.forEach(([name, data], i) => {
    table.write(name, 4 + i * 12, 'latin1');
    table.writeUInt32BE(at, 8 + i * 12);
    table.writeUInt32BE(data.length, 12 + i * 12);
    at += data.length;
  });
  const head = Buffer.alloc(128);
  head.writeUInt32BE(at, 0);
  head.writeUInt32BE(0x02400000, 8);
  head.write('prtrCMYKLab ', 12, 'latin1');
  head.write('acsp', 36, 'latin1');
  return Buffer.concat([head, table, ...tags.map(([, d]) => d)]);
}

/** A 16 × 16 RGB JPEG (4:2:0), every pixel about (200, 30, 30). */
export const RED_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFB' +
    'QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUF' +
    'BAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmq' +
    'KjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAEC' +
    'AxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqK' +
    'mqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDwKiiivzI/uM//2Q==',
  'base64',
);
