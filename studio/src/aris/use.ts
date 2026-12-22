import { arisStatus, type ArisJob } from './state';

/* Whose key is at work. The writer is told before a call (the note wherever one can be started), during it (the mark
   beside the BYOK switch, and the pending note in the page) and after it (the line under the proposal). The full record is
   on the account page. */

export type KeyLine = { provider: string; last4: string; model: string };

const NAMES: Record<string, string> = { openrouter: 'OpenRouter', anthropic: 'Anthropic', 'openai-compat': 'OpenAI-compatible' };
const keyName = (k: { provider: string; last4: string }): string => `your ${NAMES[k.provider] ?? k.provider} key …${k.last4}`;
/** "your OpenRouter key …1234 (model)" */
export const keyWords = (k: KeyLine): string => `${keyName(k)} (${k.model})`;

const ACCOUNT = '/account#ai-key';

/** The line where a call can be started: which key it will use, or where to add one. */
export function keyNote(job: ArisJob): HTMLElement {
  const el = document.createElement('span');
  el.setAttribute('data-aris', 'key-note');
  const k = arisStatus()?.inUse;
  if (k) {
    const model = k.models?.[job];
    el.textContent = `Uses ${model ? keyWords({ ...k, model }) : keyName(k)}.`;
    return el;
  }
  const a = document.createElement('a');
  a.href = ACCOUNT;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'your own AI key';
  el.append('Uses ', a, '.');
  return el;
}

let out = 0;
let shown: KeyLine | null = null;

function paint(): void {
  const live = document.querySelector<HTMLElement>('[data-aris="using"]');
  if (!out) {
    live?.remove();
    return;
  }
  const words = shown ? keyWords(shown) : 'your AI key';
  let el = live;
  if (!el) {
    const mark = document.querySelector('[data-aris="glyph"]');
    if (!mark) return;
    el = document.createElement('span');
    el.setAttribute('data-aris', 'using');
    el.setAttribute('role', 'status');
    mark.insertAdjacentElement('afterend', el);
  }
  const text = document.createElement('span');
  text.textContent = 'Using your key';
  el.replaceChildren(text);
  el.title = `BYOK is using ${words}`;
  el.setAttribute('aria-label', el.title);
}

/** Raise the mark for one call. `named`: the server said which key and model. `done`: the call is over, however it
 *  ended; the mark goes with the last one. */
export function usingKey(): { named: (k: KeyLine) => void; done: () => void } {
  let over = false;
  out++;
  if (out === 1) shown = null;
  paint();
  return {
    named(k) {
      shown = k;
      paint();
    },
    done() {
      if (over) return;
      over = true;
      out--;
      paint();
    },
  };
}
