import { activeEditor, caretOffset } from '../editor/active';
import { cloudFacts } from '../closure/index';
import { apiStream } from './net';
import { shelfFirst } from './shelf';
import { usingKey, type KeyLine } from './use';

/* One proposal: POST /api/aris/draft for the section the open editor holds. The server reads the section's text
   itself (its stored copy); the studio sends which book (the shelf's manuscript id the book is linked to), which
   section (its 1.0 id) and where the caret is (a UTF-16 offset in the section's text). Which key and which model is the
   account's choice (/account, "Your AI key"), made on the server: the studio never names either. */

export type ProposeAction = 'beat' | 'continue' | 'fill' | 'summarize' | 'rewrite' | 'expand' | 'condense';
/** The book and section a proposal is for, captured once where the writer summoned it (a retry reuses it as is). */
export type ProposeTarget = { manuscriptId: string | null; sectionId: string | null };
export type ProposeArgs = { action: ProposeAction; instruction?: string; cursorOffset?: number; selectionText?: string; target?: ProposeTarget };
/** `model`: what answered. `cut`: it stopped at its length limit. `sent`: the messages exactly as they left Beuk. */
export type Proposal = { text: string; token: string; key?: KeyLine; cut?: boolean; sent?: { role: string; content: string }[] };
/** What a caller can follow while the proposal is being written, and `signal` to stop it. */
export type Follow = { onKey?: (k: KeyLine) => void; onText?: (soFar: string) => void; signal?: AbortSignal };

/** The open editor's book and section, for a caller that captured none. */
export function activeTarget(): ProposeTarget | null {
  const a = activeEditor();
  if (!a) return null;
  const id = a.sectionMap?.get('id');
  return { manuscriptId: cloudFacts.linkedId, sectionId: typeof id === 'string' && id ? id : null };
}

/** `o.target`: the section to draft for (the summon's own editor); without it, the open editor's, with `cursorOffset`
 *  defaulting to its caret. */
export async function propose(o: ProposeArgs, follow: Follow = {}): Promise<Proposal | { error: string }> {
  const t = o.target ?? activeTarget();
  if (!t) return { error: 'open a chapter first' };
  const sectionId = t.sectionId;
  if (!sectionId) return { error: 'this section has no id yet — type a word and try again' };
  const manuscriptId = t.manuscriptId;
  if (!manuscriptId) return { error: 'this book is not on your shelf yet — save it to the shelf first' };
  const a = activeEditor();
  const cursorOffset = o.cursorOffset ?? (o.target || !a ? -1 : caretOffset(a.section));
  const body: Record<string, unknown> = { manuscriptId, sectionId, action: o.action };
  if (o.instruction !== undefined) body.instruction = o.instruction;
  if (cursorOffset >= 0) body.cursorOffset = cursorOffset;
  if (o.selectionText !== undefined) body.selection = { text: o.selectionText };
  const behind = await shelfFirst(follow.signal);
  if (behind) return { error: behind };
  let key: KeyLine | undefined;
  let soFar = '';
  const using = usingKey();
  const r = await apiStream(
    '/api/aris/draft',
    body,
    (event, data) => {
      if (event === 'start') {
        key = { provider: String(data.provider), last4: String(data.last4), model: String(data.model) };
        using.named(key);
        follow.onKey?.(key);
      } else if (event === 'text') {
        soFar += String(data.piece ?? '');
        follow.onText?.(soFar);
      }
    },
    follow.signal,
  ).finally(using.done);
  if (!r) return { error: 'the server could not be reached — check your connection and retry' };
  if ('__error' in r) return { error: String(r.__error) };
  const p = r.proposal as { text?: unknown; model?: unknown; cut?: unknown } | undefined;
  if (typeof p?.text !== 'string' || typeof r.token !== 'string') return { error: 'the proposal came back malformed — retry' };
  return {
    text: p.text,
    token: r.token,
    ...(key ? { key: { ...key, model: typeof p.model === 'string' && p.model ? p.model : key.model } } : {}),
    ...(p.cut === true ? { cut: true } : {}),
    ...(Array.isArray(r.sent) ? { sent: r.sent as { role: string; content: string }[] } : {}),
  };
}
