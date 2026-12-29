import './aris.css';
import { apiFetch } from './net';
import { askOnce, forgetArisAsk, setArisStatus, arisStatus, type ArisStatus, type KeyInUse } from './state';
import { registerEditorExtras } from '../editor/extras';
import { editorExtra } from './flow';
import { openEditorial } from './editorial';

const SVG = 'http://www.w3.org/2000/svg';

/** The BYOK switch: a key and the word, bright while the key-based tools are on, dim while they are off. It is the same
 *  account-wide opt-in the account page flips, so the two always agree. (Aris, Beuk's own editor, uses no key: the name
 *  in this folder, and in the data-aris attributes, is the code's, never the writer's.) */
function glyph(): HTMLElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.setAttribute('data-aris', 'glyph');
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ['M13 15.5a5.5 5.5 0 1 1-11 0a5.5 5.5 0 1 1 11 0', 'M21 2l-9.6 9.6', 'M15.5 7.5l3 3L22 7l-3-3']) {
    const p = document.createElementNS(SVG, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  }
  el.append(svg, 'BYOK');
  el.addEventListener('click', () => void toggleAris(el));
  return el;
}

function parseStatus(r: Record<string, unknown> | null): ArisStatus | null {
  if (!r || '__error' in r || r.enabled !== true) return null;
  return { enabled: true, optedIn: r.optedIn === true, known: r.known === true, voice: String(r.voice ?? ''), keys: Array.isArray(r.keys) ? r.keys : [], ...(r.inUse ? { inUse: r.inUse as KeyInUse } : {}) };
}

const fetchStatus = (): Promise<ArisStatus | null> => apiFetch('/api/aris/status').then(parseStatus);

function paint(el: HTMLElement, on: boolean): void {
  el.setAttribute('data-aris-state', on ? 'on' : 'off');
  el.setAttribute('aria-pressed', String(on));
  el.setAttribute('aria-label', on ? 'BYOK is on: your AI key can be used. Turn it off' : 'BYOK is off. Turn it on');
  el.title = el.getAttribute('aria-label')!;
  syncEditorialControl(el, on);
}

/** The editorial read rides beside the switch, and only while BYOK is
 *  on: turned off, the control goes with the menu and toolbar. */
function syncEditorialControl(glyphEl: HTMLElement, on: boolean): void {
  let btn = document.querySelector<HTMLButtonElement>('[data-aris="editorial-open"]');
  if (!on) {
    btn?.remove();
    return;
  }
  if (btn) return;
  btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('data-aris', 'editorial-open');
  btn.textContent = 'Read with my AI key';
  btn.title = 'Reads the whole book with your AI key and reports only what it can quote';
  btn.addEventListener('click', () => openEditorial());
  glyphEl.insertAdjacentElement('afterend', btn);
}

/** The switch's press: flip the account's opt-in (the very one /account#ai-key flips; keys stay put). A refusal or an
 *  unreachable server changes nothing — the mark keeps its state. */
async function toggleAris(el: HTMLElement): Promise<void> {
  const s = arisStatus();
  if (!s) return;
  const ns = parseStatus(await apiFetch('/api/aris/settings', { method: 'PUT', body: JSON.stringify({ optedIn: !s.optedIn }) }));
  if (!ns) return;
  setArisStatus(ns);
  if (ns.optedIn) registerEditorExtras([editorExtra]);
  paint(el, ns.optedIn);
}

/** The module's one entry. Asks the server once per session. A known account (it has a key, or has turned BYOK on before)
 *  gets the switch — bright or dim — and every chapter editor (open now or later) the summon, toolbar and ghost
 *  behaviour, which checks the live opt-in per gesture. An account that never turned it on gets nothing at all. */
export async function mountAris(host: Element | null = document.body): Promise<void> {
  const s = await askOnce(fetchStatus);
  setArisStatus(s);
  const live = document.querySelector<HTMLElement>('[data-aris="glyph"]');
  if (!s || (!s.optedIn && !s.known)) {
    live?.remove();
    document.querySelector('[data-aris="editorial-open"]')?.remove();
    return;
  }
  registerEditorExtras([editorExtra]); // once: the registry keeps a factory a single time
  const el = live ?? glyph();
  if (!live && host) host.appendChild(el);
  paint(el, s.optedIn); // after insertion: paint also seats the editorial control beside the mark
}

/** What Shell's mount effect runs once a book is open: mount into the topbar (the element holding #btnHomeport). */
export function mountArisInTopbar(): Promise<void> {
  return mountAris(document.getElementById('btnHomeport')?.parentElement ?? null);
}

/** The account changed (sign-in or sign-out, this tab or another): the session's one ask is stale. Forget it and
 *  mount again — the switch arrives, changes state, or goes, to match the account that now holds the session.
 *  Shell subscribes this to cloud's onAuthChange. */
export async function arisAuthChanged(): Promise<void> {
  forgetArisAsk();
  await mountArisInTopbar();
}

export { arisStatus };
