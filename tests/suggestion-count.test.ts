import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Db } from '../src/db.js';
import { createTestDb } from './helpers.js';

/* tools/ops/suggestion-count.sql: the count V takes on production before Suggest mode is switched on. Run here on the
   same Postgres and the same tables, over every form a stored suggestion can have (docs/book-format.md). */

const SQL = readFileSync(path.resolve(import.meta.dirname, '..', 'tools', 'ops', 'suggestion-count.sql'), 'utf8');
type Row = Record<string, unknown>;
const count = async (db: Db): Promise<Row[]> => (await db.query<Row>(SQL)).rows;
const none = { holding: 0, suggestions: 0, old_offset: 0, old_no_place: 0, not_sealed: 0, stray: 0 };

const offset = (id: string) => ({ id, kind: 'replace', anchor: { start: 0, end: 5, quote: 'Hello', prefix: '', suffix: '' }, original: 'Hello', proposed: 'Hullo', createdAt: '2026-12-10T00:00:00.000Z' });
const now = (id: string, more: Row = {}) => ({ id, author: 'd1', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z', rev: 1, place: 'search', slice: null, deleted: 'word', context: { before: 'a ', after: ' b' }, occ: { n: 1 }, ...more });
const noPlace = (id: string) => {
  const { place: _place, ...rest } = now(id) as Row;
  return rest;
};

test('the suggestion count: none, then each form in a book and in History', async () => {
  const db = await createTestDb();
  const u = (await db.query<{ id: string }>("insert into users (email, password_hash) values ('count@example.com', 'x') returning id")).rows[0]!.id;
  const book = (doc: unknown) => db.query('insert into manuscripts (user_id, title, doc) values ($1, $2, $3::jsonb)', [u, 'T', JSON.stringify(doc)]);

  assert.deepEqual(await count(db), [{ where: 'in the books', books: 0, ...none }, { where: 'in History', books: 0, ...none }]);

  // books with nothing to count: plain, an empty list, comments alone, and shapes that are not lists
  await book({ sections: [{ id: 's1', content: 'Hello' }, { id: 's2', revisions: [], comments: [{ id: 'c1', anchor: {}, body: 'x' }] }] });
  await book({ title: 'no sections' });
  await book({ sections: { body: [] }, history: 'odd' });
  await book({ sections: [null, 'text', { id: 's1', revisions: 'odd', 'r:': {}, 'r:x': 'text' }], history: [null, { id: 'h1' }] });
  assert.deepEqual(await count(db), [{ where: 'in the books', books: 4, ...none }, { where: 'in History', books: 4, ...none }]);

  await book({ sections: [{ id: 's1', revisions: [offset('a'), noPlace('b'), now('c')] }, { id: 's2', revisions: [now('d', { place: 'anchors' })] }] });
  await book({
    sections: [{ id: 's1', 'r:e': now('e') }],
    history: [{ id: 'h1', doc: { sections: [{ id: 's1', revisions: [offset('f')] }] } }, { id: 'h2', chopDoc: { sections: [{ id: 's1', revisions: [now('g')] }] } }],
  });
  assert.deepEqual(await count(db), [
    { where: 'in the books', books: 6, holding: 2, suggestions: 5, old_offset: 1, old_no_place: 1, not_sealed: 1, stray: 1 },
    { where: 'in History', books: 6, holding: 1, suggestions: 2, old_offset: 1, old_no_place: 0, not_sealed: 0, stray: 0 },
  ]);
});

test('the suggestion count only reads: one statement, a select', () => {
  const code = SQL.replace(/--.*$/gm, '');
  assert.equal((code.match(/;/g) ?? []).length, 1);
  assert.match(code.trim(), /^with src as \(/);
  assert.doesNotMatch(code, /\b(insert|update|delete|drop|alter|truncate|create)\b/i);
});
