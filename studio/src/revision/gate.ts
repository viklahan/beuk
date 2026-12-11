/* BEUK:suggest — the one guard every writer of a chapter's words outside the editor asks (review I1; design: "Every
   other writer"). In Suggest mode the words change only by Accept: each such writer refuses with its own "suggest"
   error, before it reads or writes anything, and its dialog says `next.rev.suggestKeepsWords`. What goes through the
   editor (applyTextEdit and every typed or pasted change) becomes a suggestion there instead (plugin.ts).

   No imports, so the writers that the root suite loads (generators/model.ts) can ask it without React: the desk's
   mode lives in state.ts, which tells this module how to read it when it loads. Without it (the root suite, a tool),
   no desk is in Suggest mode. */

let probe: () => boolean = () => false;

/** Whether the desk is in Suggest mode now. */
export function suggestModeActive(): boolean {
  return probe();
}

/** state.ts says how to read the desk's mode. */
export function setSuggestModeProbe(fn: () => boolean): void {
  probe = fn;
}

/** A writer refused in Suggest mode, for writers that have no error kind of their own (the picture library). */
export class SuggestModeRefusal extends Error {
  readonly code = 'suggest' as const;
  constructor() {
    super('suggest');
    this.name = 'SuggestModeRefusal';
  }
}
