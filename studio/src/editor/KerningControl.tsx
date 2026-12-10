import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { getMetaValue, observeMetaKeys } from '@book/editor/index.js';
import { setMeta } from '../book/hooks';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';

/* Writer's toolbar Kerning control: shown when Project Settings enables
   meta.kerningToolbar. Reads and writes the book's theme.kerning ("on" | "off",
   matching BEUK:finetune in the Style tab, EPUB, print and preview) so the
   writer can toggle optical kerning directly from the writing toolbar and see
   the pair-spacing change live on the page. */

export type BookKerning = 'on' | 'off';

export type KerningState = {
  /** Project Settings toggle: whether the Kerning button is shown on the writer's toolbar. */
  toolbarOn: boolean;
  /** Book-wide optical kerning (theme.kerning === 'off' ? 'off' : 'on'). */
  kerning: BookKerning;
};

function readKerningState(ydoc: Y.Doc | null): KerningState {
  if (!ydoc) return { toolbarOn: false, kerning: 'on' };
  const meta = getMetaValue(ydoc, 'meta') as { kerningToolbar?: unknown } | undefined;
  const theme = getMetaValue(ydoc, 'theme') as { kerning?: unknown } | undefined;
  return {
    toolbarOn: meta?.kerningToolbar === true,
    kerning: theme?.kerning === 'off' ? 'off' : 'on',
  };
}

export function useKerningState(ydoc: Y.Doc | null): KerningState {
  const [state, setState] = useState<KerningState>(() => readKerningState(ydoc));
  useEffect(() => {
    setState(readKerningState(ydoc));
    if (!ydoc) return;
    return observeMetaKeys(ydoc, (keys) => {
      if (keys.has('meta') || keys.has('theme')) {
        const next = readKerningState(ydoc);
        setState((cur) => (cur.toolbarOn === next.toolbarOn && cur.kerning === next.kerning ? cur : next));
      }
    });
  }, [ydoc]);
  return state;
}

/** Update theme.kerning in Yjs (matching BEUK:finetune: "on" removes the key so untouched defaults stay clean). */
export function setBookKerning(ydoc: Y.Doc, value: BookKerning): void {
  const cur = (getMetaValue(ydoc, 'theme') as Record<string, unknown> | undefined) ?? {};
  const currentVal: BookKerning = cur.kerning === 'off' ? 'off' : 'on';
  if (currentVal === value) return;
  const next: Record<string, unknown> = { ...cur };
  if (value === 'off') next.kerning = 'off';
  else delete next.kerning;
  ydoc.transact(() => {
    setMeta(ydoc, 'theme', next as never);
    setMeta(ydoc, 'activePreset', null as never);
  }, 'kerning-toolbar');
}

export function KerningButton({ ydoc }: { ydoc: Y.Doc | null }) {
  const { t } = useLocale();
  const { toolbarOn, kerning } = useKerningState(ydoc);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toolbarOn) setOpen(false);
  }, [toolbarOn]);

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
    const pw = pop.offsetWidth || 260;
    const vw = window.innerWidth;
    const left = Math.max(8, Math.min(br.left, vw - pw - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${br.bottom + 6}px`;
  }, [open]);

  if (!toolbarOn || !ydoc) return null;

  const stateLabel = t(kerning === 'off' ? 'type.kerningOff' : 'type.kerningOn');

  return (
    <div className="kn-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="tool-btn"
        id="btnKerning"
        data-collapse={3}
        data-kerning={kerning}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={kerning === 'off'}
        title={t('next.kerning.title', { state: stateLabel })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="Type" />
        <span className="tl">{t('type.kerning')}</span>
      </button>
      {open && (
        <div className="cp-pop kn-pop" id="knPop" role="dialog" aria-label={t('type.kerning')} ref={popRef}>
          <div className="kn-head">
            <span className="cp-gname">{t('type.kerning')}</span>
            <span className="kn-state">{stateLabel}</span>
          </div>
          <div className="seg kn-seg" role="group" aria-label={t('type.kerning')}>
            <button
              type="button"
              className={kerning === 'on' ? 'active' : ''}
              aria-pressed={kerning === 'on'}
              data-kn-opt="on"
              onClick={() => setBookKerning(ydoc, 'on')}
            >
              {t('type.kerningOn')}
            </button>
            <button
              type="button"
              className={kerning === 'off' ? 'active' : ''}
              aria-pressed={kerning === 'off'}
              data-kn-opt="off"
              onClick={() => setBookKerning(ydoc, 'off')}
            >
              {t('type.kerningOff')}
            </button>
          </div>
          <div className="kn-sample-box">
            <span className="kn-sample-lab">{t('next.kerning.sampleLabel')}</span>
            <div className="kn-specimen" data-kerning={kerning} aria-hidden="true">
              AV · To · We · Ty · Va
            </div>
          </div>
          <p className="kn-hint">{t('type.kerningHint')}</p>
        </div>
      )}
    </div>
  );
}
