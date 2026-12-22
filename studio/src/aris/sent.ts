/* "What was sent": the messages of one call, exactly as the server sent them to the provider. Read-only. */

const HEADS: Record<string, string> = { system: 'The standing instructions', user: 'Your book and the task' };

export function showSent(messages: { role: string; content: string }[]): void {
  document.querySelector('[data-aris="sent"]')?.remove();
  const d = document.createElement('dialog');
  d.setAttribute('data-aris', 'sent');
  d.setAttribute('aria-label', 'What was sent');
  const h = document.createElement('h3');
  h.textContent = 'What was sent';
  const p = document.createElement('p');
  p.textContent = 'This is everything Beuk sent to your provider for this passage, apart from the model’s name, a length limit and your key.';
  d.append(h, p);
  for (const m of messages) {
    const t = document.createElement('h4');
    t.textContent = HEADS[m.role] ?? m.role;
    const pre = document.createElement('pre');
    pre.textContent = m.content;
    d.append(t, pre);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tb-btn';
  close.textContent = 'Close';
  close.addEventListener('click', () => d.remove());
  d.addEventListener('close', () => d.remove());
  d.prepend(close); // first, so the dialog opens at its top
  document.body.appendChild(d);
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
}
