import type { FrameItem } from '../../../src/generators/types.js';

/**
 * An accepted document frame as one of Beuk's own `::: insert` containers (1.0's CONTAINER_KINDS.insert in
 * client/index.html), so the preview and every export render it with the code they already have. `title` is the
 * container's heading line, chosen by the caller (the Workshop passes the frame kind's name in the interface language).
 * The field labels and values are the generator's, in the book's language. No yjs here: the root suite imports it.
 */
export function formatFrameAsContainer(frame: FrameItem, title: string): string {
  const lines = frame.fields.map((f) => `${f.label}: ${f.value}`);
  return `::: insert ${title}\n${lines.join('\n')}\n:::`;
}
