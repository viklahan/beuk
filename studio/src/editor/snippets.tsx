import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { getMetaValue, observeMetaKeys } from '@book/editor/index.js';
import { closureIfLoaded, type Note } from '../closure/index';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { activeEditor } from './active';
import { applyTextEdit, editorText } from './insert';

/* BEUK:snippets — reusable Notebook notes marked `snippet: true` inserted verbatim
   at the editor caret as a single undo step via insert.ts helpers. */

const DEFAULT_AUTO_TYPES = ['cover', 'halftitle', 'titlepage', 'copyright', 'toc', 'firstlines', 'endnotes'];

export type SnippetInsertResult =
  | { ok: true }
  | { ok: false; reason: 'empty' | 'no-chapter' | 'auto' };

export function snippetAutoTypes(): readonly string[] {
  return closureIfLoaded()?.api.AUTO_TYPES ?? DEFAULT_AUTO_TYPES;
}

/** Insert `body` verbatim at the current caret of `editor` (or the active chapter editor) as one undo step. */
export function insertSnippetAtCursor(
  body: string,
  opts: { editor?: Editor | null; sectionType?: () => unknown; autoTypes?: readonly string[] } = {},
): SnippetInsertResult {
  const normalized = typeof body === 'string' ? body.replace(/\r\n?/g, '\n') : '';
  if (!normalized) return { ok: false, reason: 'empty' };

  const active = activeEditor();
  const ed = opts.editor !== undefined ? opts.editor : active?.editor ?? null;
  if (!ed || ed.isDestroyed) return { ok: false, reason: 'no-chapter' };

  const secType = opts.sectionType ? opts.sectionType() : active?.sectionMap?.get('type');
  const autos = opts.autoTypes ?? snippetAutoTypes();
  if (typeof secType === 'string' && autos.includes(secType)) return { ok: false, reason: 'auto' };

  const cur = editorText(ed);
  const text = cur.text.slice(0, cur.start) + normalized + cur.text.slice(cur.end);
  const caret = cur.start + normalized.length;
  const ok = applyTextEdit(ed, { text, start: caret, end: caret });
  if (!ok) return { ok: false, reason: 'no-chapter' };
  try {
    ed.view.focus();
  } catch {
    /* headless / detached */
  }
  return { ok: true };
}

export function snippetRefusalKey(reason: 'empty' | 'no-chapter' | 'auto'): string {
  if (reason === 'empty') return 'sn.emptyBody';
  if (reason === 'auto') return 'sn.refusedAuto';
  return 'sn.refusedNoChapter';
}

/** First non-empty line of a snippet body for preview in the toolbar list. */
export function snippetFirstLine(body: string): string {
  for (const line of String(body || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

/** Read all notes marked `snippet: true` from `ydoc`'s stored notebook. */
export function readSnippets(ydoc: Y.Doc | null): Note[] {
  if (!ydoc) return [];
  const raw = getMetaValue(ydoc, 'notebook') as { notes?: unknown } | undefined;
  if (!raw || !Array.isArray(raw.notes)) return [];
  const out: Note[] = [];
  for (const n of raw.notes) {
    if (!n || typeof n !== 'object') continue;
    const rec = n as Record<string, unknown>;
    if (rec.snippet !== true) continue;
    if (typeof rec.id !== 'string' || !rec.id) continue;
    out.push({
      id: rec.id,
      title: typeof rec.title === 'string' ? rec.title : '',
      body: typeof rec.body === 'string' ? rec.body : '',
      folder: typeof rec.folder === 'string' ? rec.folder : undefined,
      snippet: true,
    });
  }
  return out;
}

export function useSnippets(ydoc: Y.Doc | null): Note[] {
  const [list, setList] = useState<Note[]>(() => readSnippets(ydoc));
  useEffect(() => {
    setList(readSnippets(ydoc));
    if (!ydoc) return;
    return observeMetaKeys(ydoc, (keys) => {
      if (keys.has('notebook')) setList(readSnippets(ydoc));
    });
  }, [ydoc]);
  return list;
}

export function SnippetButton({
  ydoc,
  editor,
  sectionType,
}: {
  ydoc: Y.Doc | null;
  editor: () => Editor | null;
  sectionType: () => unknown;
}) {
  const { t } = useLocale();
  const tt = t as (k: string, p?: Record<string, unknown>) => string;
  const toast = useToast();
  const snippets = useSnippets(ydoc);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return snippets;
    return snippets.filter((s) => `${s.title}\n${s.body}\n${s.folder ?? ''}`.toLowerCase().includes(q));
  }, [snippets, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (wrapRef.current && target && !wrapRef.current.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !popRef.current) return;
    const br = btnRef.current.getBoundingClientRect();
    const pop = popRef.current;
    const pw = pop.offsetWidth || 300;
    const vw = window.innerWidth;
    const left = Math.max(8, Math.min(br.left, vw - pw - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${br.bottom + 6}px`;
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  const doInsert = (n: Note) => {
    const res = insertSnippetAtCursor(n.body, { editor: editor(), sectionType });
    if (res.ok) {
      setOpen(false);
      setQuery('');
      toast(tt('sn.inserted'), 'Check');
    } else {
      toast(tt(snippetRefusalKey(res.reason)), 'Info');
    }
  };

  if (!ydoc) return null;

  return (
    <div className="kn-wrap sn-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="tool-btn"
        id="btnSnippets"
        data-collapse={3}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={tt('sn.toolbarLabel')}
        title={tt('sn.toolbarTitle')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setQuery('');
          setOpen((o) => !o);
        }}
      >
        <Icon name="FileText" />
        <span className="tl">{tt('sn.toolbarLabel')}</span>
      </button>
      {open && (
        <div className="cp-pop sn-pop" id="snPop" role="dialog" aria-label={tt('sn.toolbarLabel')} ref={popRef}>
          <input
            ref={inputRef}
            id="snSearch"
            type="search"
            className="txt-input sn-search"
            placeholder={tt('sn.searchPh')}
            aria-label={tt('sn.searchPh')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && filtered.length) {
                e.preventDefault();
                setActiveIdx((i) => (i + 1) % filtered.length);
              } else if (e.key === 'ArrowUp' && filtered.length) {
                e.preventDefault();
                setActiveIdx((i) => (i - 1 + filtered.length) % filtered.length);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const pick = filtered[activeIdx] ?? filtered[0];
                if (pick) doInsert(pick);
              }
            }}
          />
          {!snippets.length ? (
            <p className="sn-empty">{tt('sn.none')}</p>
          ) : !filtered.length ? (
            <p className="sn-empty">{tt('sn.noMatch', { q: query.trim() })}</p>
          ) : (
            <div className="sn-list" role="listbox" aria-label={tt('sn.toolbarLabel')}>
              {filtered.map((n, idx) => {
                const line = snippetFirstLine(n.body);
                const selected = idx === activeIdx;
                return (
                  <button
                    key={n.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    className={'sn-item' + (selected ? ' is-active' : '')}
                    data-sn={n.id}
                    onMouseEnter={() => setActiveIdx(idx)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => doInsert(n)}
                  >
                    <span className="sn-item-title" dir="auto">
                      {n.title || tt('sn.untitled')}
                    </span>
                    {line && (
                      <span className="sn-item-line" dir="auto">
                        {line}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
