import type { BookLanguage, FrameKind } from '../../../../src/generators/types.js';

export interface PoolNameEntry {
  display: string;
  transliteration: string | null;
  meaning: string;
}

export interface PoolEpigraphEntry {
  text: string;
  attributedTo: string;
}

export interface PoolFrameTemplate {
  fields: Array<{ label: string; value: string }>;
}

export interface LanguagePool {
  language: BookLanguage;
  script: 'latin' | 'non-latin';
  given: {
    f: PoolNameEntry[];
    m: PoolNameEntry[];
    n: PoolNameEntry[];
  };
  surnames: PoolNameEntry[];
  places: PoolNameEntry[];
  epigraphs: PoolEpigraphEntry[];
  frames: Record<FrameKind, PoolFrameTemplate[]>;
}

import pool_en from './en.json' with { type: 'json' };
import pool_en_GB from './en-GB.json' with { type: 'json' };
import pool_es from './es.json' with { type: 'json' };
import pool_fr from './fr.json' with { type: 'json' };
import pool_de from './de.json' with { type: 'json' };
import pool_it from './it.json' with { type: 'json' };
import pool_pt from './pt.json' with { type: 'json' };
import pool_nl from './nl.json' with { type: 'json' };
import pool_pl from './pl.json' with { type: 'json' };
import pool_sv from './sv.json' with { type: 'json' };
import pool_nb from './nb.json' with { type: 'json' };
import pool_da from './da.json' with { type: 'json' };
import pool_fi from './fi.json' with { type: 'json' };
import pool_cs from './cs.json' with { type: 'json' };
import pool_ro from './ro.json' with { type: 'json' };
import pool_hu from './hu.json' with { type: 'json' };
import pool_el from './el.json' with { type: 'json' };
import pool_ru from './ru.json' with { type: 'json' };
import pool_uk from './uk.json' with { type: 'json' };
import pool_bg from './bg.json' with { type: 'json' };
import pool_sr from './sr.json' with { type: 'json' };
import pool_tr from './tr.json' with { type: 'json' };
import pool_ar from './ar.json' with { type: 'json' };
import pool_fa from './fa.json' with { type: 'json' };
import pool_he from './he.json' with { type: 'json' };
import pool_ur from './ur.json' with { type: 'json' };
import pool_hi from './hi.json' with { type: 'json' };
import pool_mr from './mr.json' with { type: 'json' };
import pool_ne from './ne.json' with { type: 'json' };
import pool_gu from './gu.json' with { type: 'json' };
import pool_pa from './pa.json' with { type: 'json' };
import pool_bn from './bn.json' with { type: 'json' };
import pool_as from './as.json' with { type: 'json' };
import pool_or from './or.json' with { type: 'json' };
import pool_ta from './ta.json' with { type: 'json' };
import pool_te from './te.json' with { type: 'json' };
import pool_kn from './kn.json' with { type: 'json' };
import pool_ml from './ml.json' with { type: 'json' };
import pool_id from './id.json' with { type: 'json' };
import pool_vi from './vi.json' with { type: 'json' };
import pool_th from './th.json' with { type: 'json' };
import pool_ja from './ja.json' with { type: 'json' };
import pool_zh_Hans from './zh-Hans.json' with { type: 'json' };
import pool_zh_Hant from './zh-Hant.json' with { type: 'json' };
import pool_ko from './ko.json' with { type: 'json' };

/** All 45 Beuk book language pools bundled statically for offline use. */
export const LANGUAGE_POOLS: Readonly<Record<BookLanguage, LanguagePool>> = {
  'en': pool_en as unknown as LanguagePool,
  'en-GB': pool_en_GB as unknown as LanguagePool,
  'es': pool_es as unknown as LanguagePool,
  'fr': pool_fr as unknown as LanguagePool,
  'de': pool_de as unknown as LanguagePool,
  'it': pool_it as unknown as LanguagePool,
  'pt': pool_pt as unknown as LanguagePool,
  'nl': pool_nl as unknown as LanguagePool,
  'pl': pool_pl as unknown as LanguagePool,
  'sv': pool_sv as unknown as LanguagePool,
  'nb': pool_nb as unknown as LanguagePool,
  'da': pool_da as unknown as LanguagePool,
  'fi': pool_fi as unknown as LanguagePool,
  'cs': pool_cs as unknown as LanguagePool,
  'ro': pool_ro as unknown as LanguagePool,
  'hu': pool_hu as unknown as LanguagePool,
  'el': pool_el as unknown as LanguagePool,
  'ru': pool_ru as unknown as LanguagePool,
  'uk': pool_uk as unknown as LanguagePool,
  'bg': pool_bg as unknown as LanguagePool,
  'sr': pool_sr as unknown as LanguagePool,
  'tr': pool_tr as unknown as LanguagePool,
  'ar': pool_ar as unknown as LanguagePool,
  'fa': pool_fa as unknown as LanguagePool,
  'he': pool_he as unknown as LanguagePool,
  'ur': pool_ur as unknown as LanguagePool,
  'hi': pool_hi as unknown as LanguagePool,
  'mr': pool_mr as unknown as LanguagePool,
  'ne': pool_ne as unknown as LanguagePool,
  'gu': pool_gu as unknown as LanguagePool,
  'pa': pool_pa as unknown as LanguagePool,
  'bn': pool_bn as unknown as LanguagePool,
  'as': pool_as as unknown as LanguagePool,
  'or': pool_or as unknown as LanguagePool,
  'ta': pool_ta as unknown as LanguagePool,
  'te': pool_te as unknown as LanguagePool,
  'kn': pool_kn as unknown as LanguagePool,
  'ml': pool_ml as unknown as LanguagePool,
  'id': pool_id as unknown as LanguagePool,
  'vi': pool_vi as unknown as LanguagePool,
  'th': pool_th as unknown as LanguagePool,
  'ja': pool_ja as unknown as LanguagePool,
  'zh-Hans': pool_zh_Hans as unknown as LanguagePool,
  'zh-Hant': pool_zh_Hant as unknown as LanguagePool,
  'ko': pool_ko as unknown as LanguagePool,
};
