import { useRef, useState } from 'react';
import type * as Y from 'yjs';
import type { BookImage } from '../closure/index';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { LibraryTools, libSize, useLibrary, useLibraryActions } from './Library';
import { addOrReusePicture, PICTURE_ACCEPT, PICTURE_ADDED, PICTURE_NAME_MAX, PICTURE_TYPE_REFUSED, pictureSrc, readPictureFile, renamePicture, sameAsMap } from './pictures';

/* BEUK:pictures — the Pictures screen (V, 2026-12-13: "go with the Pictures screen, button next to Insert picture").
   Every picture of the book as a card: its thumbnail, name and size, where it is used (1.0's imglibUsageMap, worded
   by 1.0's imglibUseText), "Not used", and "Same picture as …" for a later copy of the same bytes. Rename, Remove
   (the library's own flow: the "used in" confirm, Undo), Upload (never a second copy: addOrReusePicture) and the
   cleanup row. The library's logic stays 1.0's (imagelib.ts, Library.tsx); this is its screen. */

export function PicturesDialog({ ydoc, onClose }: { ydoc: Y.Doc; onClose: () => void }) {
  const { t } = useLocale();
  const toast = useToast();
  const lib = useLibrary(ydoc, true);
  const grid = useRef<HTMLDivElement>(null);
  const upload = useRef<HTMLButtonElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const actions = useLibraryActions(ydoc, lib, () => grid.current?.querySelector<HTMLElement>('.pic-card button') ?? upload.current);
  const [renaming, setRenaming] = useState<{ id: string; value: string } | null>(null);

  const c = lib.c;
  const view = lib.view;
  const images = view?.images ?? [];
  const same = sameAsMap(images);
  const byId = (id: string) => images.find((im) => im.id === id) ?? null;

  const onFile = async (f: File | undefined) => {
    if (!f || !c) return;
    const up = await readPictureFile(f);
    if (!up.ok) {
      toast(up.why === 'type' ? PICTURE_TYPE_REFUSED : t('toast.coverReadFail'), 'TriangleAlert');
      return;
    }
    const got = addOrReusePicture(c, ydoc, { id: c.api.uid(), ...up.im } as BookImage);
    lib.refresh();
    toast(got.reused ? t('pics.already', { name: got.im.name }) : PICTURE_ADDED, 'Image');
  };

  const save = () => {
    if (!c || !renaming) return;
    const name = renaming.value.trim().slice(0, PICTURE_NAME_MAX);
    if (!renamePicture(c, ydoc, renaming.id, name)) return;
    setRenaming(null);
    lib.refresh();
    toast(t('pics.renamed', { name }), 'Image');
  };

  return (
    <>
      <Dialog open onClose={onClose} id="modalPictures" z={65} labelledBy="picsH">
        <h2 id="picsH">
          <Icon name="Images" />
          {t('pics.title')}
        </h2>
        <p className="m-sub">{t('pics.sub')}</p>
        <div className="pic-lib" id="picLib" ref={grid}>
          {view && c && !images.length && <p className="img-empty">{t('pics.empty')}</p>}
          {view &&
            c &&
            images.map((im, i) => {
              const src = pictureSrc(im);
              const uses = view.usage[im.id] ?? [];
              const firstId = same.get(im.id);
              const first = firstId ? byId(firstId) : null;
              const name = c.api.imglibName(im);
              const editing = renaming?.id === im.id ? renaming : null;
              return (
                <div className="pic-card" data-picid={im.id} key={im.id + ':' + i}>
                  <div className="pic-thumb">{src ? <img src={src} alt="" /> : null}</div>
                  <div className="pic-body">
                    {editing ? (
                      <div className="pic-rename">
                        <input
                          className="txt-input"
                          id="picRenameInput"
                          type="text"
                          maxLength={PICTURE_NAME_MAX}
                          aria-label={t('pics.renameAria', { name })}
                          value={editing.value}
                          autoFocus
                          onChange={(e) => setRenaming({ id: im.id, value: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              save();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation(); // closes the rename only, not the screen
                              setRenaming(null);
                            }
                          }}
                        />
                        <button type="button" className="tb-btn primary" id="btnPicRenameSave" disabled={!editing.value.trim()} onClick={save}>
                          {t('pics.renameSave')}
                        </button>
                        <button type="button" className="tb-btn" id="btnPicRenameCancel" onClick={() => setRenaming(null)}>
                          {t('imglib.cancel')}
                        </button>
                      </div>
                    ) : (
                      <b className="pic-name">{im.name}</b>
                    )}
                    <span className="pic-size">{libSize(c, c.api.imglibBytes(im))}</span>
                    {first ? <span className="pic-same">{t('pics.sameAs', { name: c.api.imglibName(first) })}</span> : null}
                    {uses.length ? (
                      <ul className="pic-uses">
                        {uses.map((u, k) => (
                          <li key={k}>{c.api.imglibUseText(u)}</li>
                        ))}
                      </ul>
                    ) : (
                      <span className="pic-unused">{t('pics.unused')}</span>
                    )}
                  </div>
                  <div className="pic-actions">
                    <button type="button" className="si-btn" data-picrename={im.id} aria-label={t('pics.renameAria', { name })} title={t('pics.renameAria', { name })} onClick={() => setRenaming({ id: im.id, value: String(im.name || '') })}>
                      <Icon name="PencilLine" />
                      {t('pics.rename')}
                    </button>
                    {!view.sample.has(im.id) && (
                      <button
                        type="button"
                        className="si-btn"
                        data-imgdel={im.id}
                        aria-label={t('imglib.deleteAria', { name })}
                        title={t('imglib.deleteAria', { name })}
                        onClick={(e) => actions.requestDelete(im.id, e.currentTarget)}
                      >
                        <Icon name="Trash2" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
        <div className="fmt-actions" style={{ margin: '12px 0 14px' }}>
          <button type="button" className="tb-btn" id="btnPicsUpload" ref={upload} onClick={() => file.current?.click()}>
            <Icon name="Upload" />
            {t('img.upload')}
          </button>
        </div>
        {c && view ? <LibraryTools c={c} view={view} onCleanup={() => actions.cleanup()} /> : <div className="imglib-tools" id="imgLibTools" hidden />}
        <div className="modal-actions">
          <button type="button" className="tb-btn" id="btnClosePictures" onClick={onClose}>
            {t('pics.close')}
          </button>
        </div>
        <input
          type="file"
          id="picsFileInput"
          ref={file}
          accept={PICTURE_ACCEPT}
          style={{ display: 'none' }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void onFile(f);
          }}
        />
      </Dialog>
      {actions.confirm}
    </>
  );
}
