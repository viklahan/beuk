import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import * as Y from 'yjs';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { DialogStackProvider } from '../src/shell/Dialog';
import { ToastProvider } from '../src/shell/Toasts';
import { RevisionBar } from '../src/revision/RevisionBar';
import { placedSuggestions } from '../src/revision/plugin';
import { focusEditorialItem, resetEditorialUi } from '../src/revision/state';
import { cleanupChapters, mountChapter, posOf, tick, type } from './suggest-harness';

/* Task 4 fix round 2: the bar's card reads where the page draws a suggestion (placedSuggestions) to show it as
   detached (RevisionBar listedDetached). Drawing it ('place', 'anchors') changes no doc and no React state, so the bar
   subscribes to it. Arrival as two messages (design, "When the first-placing search runs": a record with
   place 'anchors' and no anchor entry is "not arrived", listed): the spine first, the card shows it detached with
   Accept off; then the body with its anchors alone: the page draws it, and the card shows it placed with Accept on,
   without the bar being drawn again from outside. */

afterEach(() => {
  cleanup();
  cleanupChapters();
  resetEditorialUi();
});

const settle = () => act(async () => {
  await tick();
  await tick();
});

describe('the bar follows where the page draws a suggestion', () => {
  it('the spine first: shown detached, Accept off; then the anchors alone: placed, Accept on', async () => {
    const t1 = mountChapter('The old man smiled at the dog.');
    const spine2 = new Y.Doc();
    Y.applyUpdate(spine2, Y.encodeStateAsUpdate(t1.spine));
    const body2 = new Y.Doc();
    Y.applyUpdate(body2, Y.encodeStateAsUpdate(t1.body));
    const sec2 = [...spine2.getMap('sections').values()][0] as Y.Map<unknown>;
    const t2 = mountChapter('', { body: body2, spine: spine2, sec: sec2, author: 'dev_b' });
    await tick();
    const spineMsgs: Uint8Array[] = [];
    const bodyMsgs: Uint8Array[] = [];
    t1.spine.on('update', (u: Uint8Array) => spineMsgs.push(u));
    t1.body.on('update', (u: Uint8Array) => bodyMsgs.push(u));

    t1.setMode('suggest');
    const at = posOf(t1.ed, 'smiled');
    t1.ed.commands.setTextSelection({ from: at, to: at + 6 });
    await type(t1.ed, 'XX');
    await tick();
    const id = t1.revisions()[0]!.id;
    expect(bodyMsgs.length, 'the anchors were written').toBeGreaterThan(0);

    // the spine alone
    for (const u of spineMsgs.splice(0)) Y.applyUpdate(spine2, u, 'remote');
    await tick();
    expect(t2.revisions().map((r) => r.id)).toEqual([id]);
    expect(placedSuggestions(t2.ed.state).has(id), 'not drawn: its anchors have not arrived').toBe(false);
    focusEditorialItem(id);
    render(
      <LocaleProvider initial="en">
        <ToastProvider>
          <DialogStackProvider>
            <RevisionBar ydoc={spine2} sectionMap={sec2} editor={t2.ed} comments={[]} revisions={t2.revisions()} />
          </DialogStackProvider>
        </ToastProvider>
      </LocaleProvider>,
    );
    await settle();
    const card = () => document.getElementById('revQuickCard')!;
    const accept = () => card().querySelector<HTMLButtonElement>('[data-tip="next.rev.acceptTip"]')!;
    expect(card(), 'the card').not.toBeNull();
    expect(card().querySelector('.rev-detached'), 'shown detached').not.toBeNull();
    expect(accept().disabled, 'Accept off').toBe(true);

    // the body with its anchors alone: the page draws it; the bar follows on its own
    for (const u of bodyMsgs.splice(0)) Y.applyUpdate(body2, u, 'remote');
    await settle();
    expect(placedSuggestions(t2.ed.state).has(id), 'drawn').toBe(true);
    expect(card().querySelector('.rev-detached'), 'no longer shown detached').toBeNull();
    expect(accept().disabled, 'Accept on').toBe(false);
  });
});
