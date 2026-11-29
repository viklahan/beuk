import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadPlace, PLACE_BOOKS_MAX, PLACE_KEY, savePlace } from '../src/viewer/place';

/* The remembered place (src/viewer/place.ts): per book and per mode, in this device's storage, never in the book. */
beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('the remembered place', () => {
  it('the first time there is none; after a save, the same place comes back, per book and per mode', () => {
    expect(loadPlace('b1', 'print')).toBeNull();
    expect(loadPlace('b1', 'ebook')).toBeNull();
    expect(savePlace('b1', 'print', { spread: 7, open: true })).toBe(true);
    expect(savePlace('b1', 'ebook', { section: 'ch3', frac: 0.4 })).toBe(true);
    expect(savePlace('b2', 'print', { spread: 2, open: false })).toBe(true);
    expect(loadPlace('b1', 'print')).toEqual({ spread: 7, open: true });
    expect(loadPlace('b1', 'ebook')).toEqual({ section: 'ch3', frac: 0.4 });
    expect(loadPlace('b2', 'print')).toEqual({ spread: 2, open: false });
    expect(loadPlace('b2', 'ebook')).toBeNull();
    expect(Object.keys(JSON.parse(localStorage.getItem(PLACE_KEY)!).books).sort()).toEqual(['b1', 'b2']);
  });

  it('at most 50 books: the one read longest ago goes first', () => {
    let t = 1000;
    vi.spyOn(Date, 'now').mockImplementation(() => t++);
    for (let i = 0; i < PLACE_BOOKS_MAX + 3; i++) savePlace('book' + i, 'print', { spread: i, open: true });
    const books = Object.keys(JSON.parse(localStorage.getItem(PLACE_KEY)!).books);
    expect(books.length).toBe(PLACE_BOOKS_MAX);
    for (const gone of ['book0', 'book1', 'book2']) expect(loadPlace(gone, 'print')).toBeNull();
    expect(loadPlace('book52', 'print')).toEqual({ spread: 52, open: true });
  });

  it('storage that throws, or holds something else, opens as the first time and never throws', () => {
    localStorage.setItem(PLACE_KEY, '{not json');
    expect(loadPlace('b1', 'print')).toBeNull();
    localStorage.setItem(PLACE_KEY, JSON.stringify({ v: 1, books: { b1: { t: 1, print: { spread: 'x' }, ebook: { section: 3 } } } }));
    expect(loadPlace('b1', 'print')).toBeNull();
    expect(loadPlace('b1', 'ebook')).toBeNull();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(loadPlace('b1', 'print')).toBeNull();
    expect(savePlace('b1', 'print', { spread: 1, open: true })).toBe(false);
  });

  it('an entry left broken in storage (null, a string) never stops later saves, even past 50 books', () => {
    const books: Record<string, unknown> = { broken: null, alsoBroken: 'x' };
    for (let i = 0; i < PLACE_BOOKS_MAX; i++) books['b' + i] = { t: 100 + i, print: { spread: i, open: true } };
    localStorage.setItem(PLACE_KEY, JSON.stringify({ v: 1, books }));
    expect(savePlace('new', 'print', { spread: 9, open: true })).toBe(true);
    expect(loadPlace('new', 'print')).toEqual({ spread: 9, open: true });
    const kept = JSON.parse(localStorage.getItem(PLACE_KEY)!).books as Record<string, unknown>;
    expect(Object.keys(kept).length).toBe(PLACE_BOOKS_MAX);
    expect(kept.broken).toBeUndefined();
    expect(kept.b0).toBeUndefined(); // the oldest real one gives way
    expect(savePlace('another', 'ebook', { section: 's', frac: 0.5 })).toBe(true);
  });

  it('no book id: nothing read, nothing written', () => {
    expect(savePlace('', 'print', { spread: 1, open: true })).toBe(false);
    expect(localStorage.getItem(PLACE_KEY)).toBeNull();
    expect(loadPlace('', 'print')).toBeNull();
  });
});
