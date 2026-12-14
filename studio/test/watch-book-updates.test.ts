import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  attachBody,
  bodyDoc,
  bodyFragment,
  importBook,
  sectionKeys,
  setMetaValue,
} from '@book/editor/index.js';
import { watchBookUpdates } from '../src/book/store';

function minimalBook() {
  return {
    meta: { bookId: 'urn:uuid:watch-book-updates-test', title: 'Test Book', author: 'A', language: 'en' },
    sections: [
      {
        id: 'sec-1',
        kind: 'body',
        type: 'chapter',
        title: 'One',
        subtitle: '',
        number: '1',
        content: 'Initial paragraph.',
        dropCap: false,
        smallCaps: false,
        included: true,
        plateId: null,
        plateAlt: '',
        backdropId: null,
        backdropStrength: 'whisper',
        htLine1: null,
        htLine2: '',
        tocHeading: null,
        scenes: [],
      },
    ],
    images: [],
    fonts: [],
    activeId: 'sec-1',
  };
}

describe('watchBookUpdates (model door)', () => {
  it('delivers binary updates from the spine, already-attached bodies, and bodies attached later, then unsubscribes cleanly', () => {
    const { ydoc: spine } = importBook(minimalBook());
    const key1 = sectionKeys(spine)[0]!;
    const body1 = bodyDoc(spine, key1)!;

    const events: Array<{ docKey: string; origin: unknown; bytes: number; doc: Y.Doc }> = [];
    const off = watchBookUpdates(spine, (docKey, update, origin, doc) => {
      events.push({ docKey, origin, bytes: update.byteLength, doc });
    });

    // 1. Spine change reports docKey === '' with origin and non-empty bytes.
    spine.transact(() => {
      setMetaValue(spine, 'activeId', 'sec-2');
    }, 'spine-origin');
    expect(events).toHaveLength(1);
    expect(events[0]!.docKey).toBe('');
    expect(events[0]!.origin).toBe('spine-origin');
    expect(events[0]!.bytes).toBeGreaterThan(0);
    expect(events[0]!.doc).toBe(spine);

    // 2. Existing chapter body change reports its section key.
    body1.transact(() => {
      const p = bodyFragment(spine, key1)!.get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'Hello ');
    }, 'body1-origin');
    expect(events).toHaveLength(2);
    expect(events[1]!.docKey).toBe(key1);
    expect(events[1]!.origin).toBe('body1-origin');
    expect(events[1]!.bytes).toBeGreaterThan(0);
    expect(events[1]!.doc).toBe(body1);

    // 3. Body attached later is automatically observed too.
    const lateBody = new Y.Doc();
    attachBody(spine, 'lateKey12345', lateBody);
    lateBody.transact(() => {
      const p = new Y.XmlElement('paragraph');
      p.insert(0, [new Y.XmlText('Late chapter text')]);
      lateBody.getXmlFragment('body').insert(0, [p]);
    }, 'late-origin');
    expect(events).toHaveLength(3);
    expect(events[2]!.docKey).toBe('lateKey12345');
    expect(events[2]!.origin).toBe('late-origin');
    expect(events[2]!.doc).toBe(lateBody);

    // 4. Unsubscribe stops all listeners on spine and every body.
    off();
    spine.transact(() => setMetaValue(spine, 'activeId', 'sec-3'), 'after-off');
    body1.transact(() => {
      const p = bodyFragment(spine, key1)!.get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'Ignored ');
    }, 'after-off');
    lateBody.transact(() => {
      lateBody.getXmlFragment('body').insert(0, [new Y.XmlElement('paragraph')]);
    }, 'after-off');
    expect(events).toHaveLength(3);

    lateBody.destroy();
    body1.destroy();
    spine.destroy();
  });
});
