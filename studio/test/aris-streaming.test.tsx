import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { createChapterEditor } from '../src/editor/createEditor';
import { editorText } from '../src/editor/insert';
import { clearActiveEditor, setActiveEditor } from '../src/editor/active';
import { resetEditorExtras } from '../src/editor/extras';
import { cloudFacts, resetCloudFacts } from '../src/closure/index';
import { mountAris } from '../src/aris/index';
import { setArisFetch } from '../src/aris/net';
import { resetArisState } from '../src/aris/state';

/* A draft as it is written: the words appear while the call is out, the writer sees whose key is at work, Stop ends the
   call at the server, and afterwards the ghost says what wrote it and what was sent. The server's events are fed by hand. */

beforeAll(() => {
  const rect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
  Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => rect as DOMRect;
  Element.prototype.scrollIntoView = () => undefined;
  document.elementFromPoint = () => null;
});

let stream: ReadableStreamDefaultController<Uint8Array>;
let signal: AbortSignal | undefined;
let ed: Editor;
const utf8 = new TextEncoder();
const send = async (event: string, data: unknown) => {
  stream.enqueue(utf8.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  await settle();
};
const settle = () => new Promise((r) => setTimeout(r, 5));
const ghost = () => document.querySelector<HTMLElement>('[data-aris="ghost"]');
const using = () => document.querySelector<HTMLElement>('[data-aris="using"]');
const button = (root: Element | null, label: string) => [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label)!;

beforeEach(async () => {
  signal = undefined;
  resetArisState();
  resetEditorExtras();
  resetCloudFacts();
  cloudFacts.linkedId = '6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b';
  setArisFetch((async (path: string, init?: RequestInit) => {
    if (path === '/api/aris/draft') {
      signal = init?.signal ?? undefined;
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          stream = c;
          signal?.addEventListener('abort', () => c.error(new DOMException('stopped', 'AbortError')));
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return new Response(
      JSON.stringify({ enabled: true, optedIn: true, voice: 'laconic', keys: [{ provider: 'openrouter', last4: '9876' }], inUse: { provider: 'openrouter', last4: '9876', models: { write: 'house/writer', rewrite: 'house/writer' } } }),
      { status: 200 },
    );
  }) as unknown as typeof fetch);
  const laurel = document.createElement('button');
  laurel.setAttribute('data-aris', 'glyph');
  document.body.appendChild(laurel);
  await mountAris(null);
  const ydoc = new Y.Doc();
  const section = ydoc.getMap<unknown>('section');
  section.set('id', 'sec-1');
  const element = document.createElement('div');
  document.body.appendChild(element);
  ed = createChapterEditor({ element, fragment: ydoc.getXmlFragment('body'), dir: 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => undefined });
  setActiveEditor(ed, 0, section);
  const v = ed.view;
  const { from, to } = v.state.selection;
  const slash = () => v.state.tr.insertText('/', from, to);
  if (!v.someProp('handleTextInput', (f) => f(v, from, to, '/', slash))) v.dispatch(slash());
});
afterEach(() => {
  clearActiveEditor(ed);
  if (!ed.isDestroyed) ed.destroy();
  setArisFetch(null);
  document.body.innerHTML = '';
});

const START = { provider: 'openrouter', last4: '9876', model: 'house/writer' };
async function summon(): Promise<void> {
  button(document.querySelector('[data-aris="menu"]'), 'continue the story').click();
  await settle();
}

describe('a draft while it is written', () => {
  it('the menu names the key before any call is made', () => {
    expect(document.querySelector('[data-aris="menu"]')!.textContent).toContain('Uses your OpenRouter key …9876 (house/writer).');
    expect(using()).toBeNull();
  });

  it('shows the words as they come, says the key is in use, and then what wrote it and what was sent', async () => {
    await summon();
    expect(using()!.textContent).toBe('Using your key');
    await send('start', START);
    expect(using()!.title).toBe('BYOK is using your OpenRouter key …9876 (house/writer)');
    expect(ghost()!.textContent).toContain('drafting with your OpenRouter key …9876 (house/writer)');
    await send('text', { piece: 'The rain ' });
    await send('text', { piece: 'came.' });
    expect(ghost()!.querySelector('[data-aris="text"]')!.textContent).toBe('The rain came.');
    expect(button(ghost(), 'Insert')).toBeUndefined(); // not insertable before it is whole
    expect(editorText(ed).text).toBe('');
    await send('done', {
      proposal: { text: 'The rain came.', model: 'house/writer-2', provider: 'openrouter', action: 'continue', cut: true },
      token: 'tok',
      sent: [{ role: 'system', content: 'You are Aris.' }, { role: 'user', content: 'Task: <b>continue</b>' }],
    });
    expect(using()).toBeNull();
    const facts = ghost()!.querySelector('[data-aris="facts"]')!.textContent;
    expect(facts).toContain('written with your OpenRouter key …9876 (house/writer-2)');
    expect(facts).toContain('length limit');
    button(ghost(), 'what was sent').click();
    const sent = document.querySelector('[data-aris="sent"]')!;
    expect([...sent.querySelectorAll('pre')].map((p) => p.textContent)).toEqual(['You are Aris.', 'Task: <b>continue</b>']);
    expect(ghost()).not.toBeNull(); // reading what was sent decides nothing
    button(ghost(), 'Insert').click();
    expect(editorText(ed).text).toBe('The rain came.');
  });

  it('Stop ends the call, clears the page and writes nothing', async () => {
    await summon();
    await send('start', START);
    await send('text', { piece: 'The rain ' });
    button(ghost(), 'Stop').click();
    await settle();
    expect(signal!.aborted).toBe(true);
    expect(ghost()).toBeNull();
    expect(using()).toBeNull();
    expect(editorText(ed).text).toBe('');
  });

  it("the provider's own words show when it refuses mid-way", async () => {
    await summon();
    await send('start', START);
    await send('error', { error: 'openrouter refused the request', detail: 'out of credit', status: 502 });
    expect(ghost()!.textContent).toContain('openrouter refused the request: out of credit');
    expect(using()).toBeNull();
  });

  it('a connection lost half way is an error, never a finished draft', async () => {
    await summon();
    await send('text', { piece: 'Half a' });
    stream.close();
    await settle();
    expect(ghost()!.textContent).toContain('could not be reached');
    expect(button(ghost(), 'Insert')).toBeUndefined();
  });
});
