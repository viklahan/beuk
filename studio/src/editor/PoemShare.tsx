import { useEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { escKey } from '@book/editor/index.js';
import { arrivingRefusal } from '../book/notArrived';
import { loadCloud, type CloudClosure } from '../cloud/cloud';
import { cloudFacts } from '../closure/index';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { makePoemCard, type CardResult } from './poemCard';

/* BEUK:poemshare — Share poem, from the poem's strip: the poem as a picture (poemCard.ts, drawn here and sent nowhere),
   and a reading link to this one page (POST /api/shares with sectionId: the server's copy holds that page alone).
   The link goes the way Export's beta links go, by 1.0's own shelf code: the book is brought to the shelf and saved
   first, so the copy is of the words on the desk, and never while a chapter's text is still on its way to this tab.
   The link is then one of the book's reading links, listed and closed in Export. */

type Rec = Record<string, unknown>;
type Gate = 'offline' | 'signedOut' | 'notOnShelf' | 'ready';
const GATE_WHY: Record<Exclude<Gate, 'ready'>, UiKey> = { offline: 'beta.offline', signedOut: 'beta.signedOut', notOnShelf: 'beta.notOnShelf' };

/** A reading link to the section `id`; the link, or the reason there is none. */
export async function makePoemLink(cm: CloudClosure, id: string, opts: { days: number; comments: boolean }): Promise<{ link: string } | { gate: Exclude<Gate, 'ready'> } | { error: string }> {
  const gate = cm.api.betaGate() as Gate;
  if (gate !== 'ready') return { gate };
  if (!(await cm.api.cloudEnsureLinked())) return { gate: 'notOnShelf' };
  if (cm.vars.cloudDirty) await cm.api.cloudSaveNow();
  const body: Rec = { manuscriptId: cloudFacts.linkedId, sectionId: id, allowComments: opts.comments, readerNameRequired: opts.comments };
  if (opts.days > 0) body.expiresInDays = opts.days;
  const r = (await cm.api.apiFetch('/api/shares', { method: 'POST', body: JSON.stringify(body) })) as (Rec & { share?: { id: string }; token?: string }) | null;
  if (!r || !r.token || !r.share) return { error: String((r && r.__error) || '') };
  cm.api.betaRememberToken(r.share.id, r.token);
  return { link: String(cm.api.betaLinkFor(r.token)) };
}

export function PoemShareDialog({ ydoc, section, onClose }: { ydoc: Y.Doc; section: Y.Map<unknown>; onClose: () => void }) {
  const { t } = useLocale();
  const id = String(section.get(escKey('id')) ?? '');
  const notInBook = section.get(escKey('included')) === false;
  const [card, setCard] = useState<CardResult | null>(null);
  const [url, setUrl] = useState('');
  const [cm, setCm] = useState<CloudClosure | null>(null);
  const [days, setDays] = useState(0);
  const [comments, setComments] = useState(true);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [say, setSay] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    let made = '';
    void makePoemCard(id)
      .catch((): CardResult => ({ why: 'failed' }))
      .then((r) => {
        if (!alive.current) return;
        if ('blob' in r) setUrl((made = URL.createObjectURL(r.blob)));
        setCard(r);
      });
    loadCloud().then(
      (c) => alive.current && setCm(c),
      () => undefined,
    );
    return () => {
      alive.current = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [id]);

  const gate = cm ? (cm.api.betaGate() as Gate) : null;
  const drawn = card && 'blob' in card ? card : null;
  const empty = !!card && 'why' in card && card.why === 'empty';
  const title = (drawn && drawn.title) || t('poem.mode');

  const create = async () => {
    if (!cm || busy) return;
    const wait = arrivingRefusal(ydoc, t as (k: string, p?: Rec) => string);
    if (wait) return setSay(wait);
    setBusy(true);
    setSay('');
    setLink('');
    const r = await makePoemLink(cm, id, { days, comments }).catch(() => ({ error: '' }));
    if (!alive.current) return;
    setBusy(false);
    if ('link' in r) setLink(r.link);
    else setSay('gate' in r ? t(GATE_WHY[r.gate]) : t('beta.failed', { error: r.error || t('poem.linkNoServer') }));
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setSay(t('beta.copied'));
    } catch {
      field.current?.focus();
      field.current?.select();
      setSay(t('beta.copyFail'));
    }
  };
  const fileName = (title.normalize('NFC').replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim().slice(0, 80) || 'poem') + '.png';

  return (
    <Dialog open onClose={onClose} id="modalPoemShare" z={66} labelledBy="poemShareH" className="poem-share-modal" modalStyle={{ maxWidth: 560 }}>
      <h2 id="poemShareH">{t('poem.shareTitle')}</h2>

      <h3>{t('poem.cardH')}</h3>
      <p className="m-sub">{t('poem.cardSub')}</p>
      <div className="poem-card-stage" id="poemCardStage" aria-busy={card ? undefined : true}>
        {drawn && url ? (
          <img src={drawn.src} width={drawn.w} height={drawn.h} alt={t('poem.cardAlt', { title })} />
        ) : (
          <p role="status">{t(!card ? 'poem.cardDrawing' : empty ? 'poem.shareEmpty' : 'why' in card && card.why === 'long' ? 'poem.cardLong' : 'poem.cardFailed')}</p>
        )}
      </div>
      {drawn?.leftOut && <p className="poem-share-note">{t('poem.cardLeft')}</p>}
      {drawn && url && (
        <div className="poem-share-row">
          <a className="tb-btn primary" id="btnPoemCard" href={url} download={fileName}>
            <Icon name="Download" />
            {t('poem.cardDownload')}
          </a>
        </div>
      )}

      <h3>{t('poem.linkH')}</h3>
      <p className="m-sub">{t('poem.linkSub')}</p>
      {notInBook ? (
        <p className="poem-share-note">{t('poem.linkLeftOut')}</p>
      ) : gate && gate !== 'ready' ? (
        <>
          <p className="poem-share-note">{t(GATE_WHY[gate])}</p>
          {gate === 'signedOut' && (
            <div className="poem-share-row">
              <button
                type="button"
                className="tb-btn"
                onClick={() => {
                  onClose();
                  cm!.api.openAuth();
                }}
              >
                {t('beta.signIn')}
              </button>
            </div>
          )}
        </>
      ) : !empty ? (
        <>
          <div className="poem-share-row">
            <label>
              {t('beta.expiry')}
              <select id="selPoemLinkDays" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={0}>{t('beta.expNever')}</option>
                <option value={7}>{t('beta.exp7')}</option>
                <option value={30}>{t('beta.exp30')}</option>
                <option value={90}>{t('beta.exp90')}</option>
              </select>
            </label>
            <label>
              <input type="checkbox" id="chkPoemLinkComments" checked={comments} onChange={(e) => setComments(e.target.checked)} />
              {t('beta.allowComments')}
            </label>
            <button type="button" className="tb-btn" id="btnPoemLink" disabled={!cm} aria-disabled={busy || undefined} onClick={() => void create()}>
              {t('beta.create')}
            </button>
          </div>
          {link && (
            <>
              <div className="poem-share-row">
                <input type="text" id="poemLinkUrl" ref={field} readOnly value={link} aria-label={t('poem.linkH')} onFocus={(e) => e.target.select()} />
                <button type="button" className="tb-btn primary" id="btnPoemLinkCopy" onClick={() => void copy()}>
                  {t('beta.copy')}
                </button>
              </div>
              <p className="poem-share-note">{t('poem.linkWhere', { where: t('beta.h') })}</p>
            </>
          )}
        </>
      ) : (
        <p className="poem-share-note">{t('poem.shareEmpty')}</p>
      )}
      <p className="poem-share-note" id="poemShareSay" role="status">
        {busy ? t('beta.creating') : say}
      </p>

      <div className="modal-actions">
        <button type="button" className="tb-btn" onClick={onClose}>
          {t('acx.close')}
        </button>
      </div>
    </Dialog>
  );
}
