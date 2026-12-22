import type { IconName } from '../shell/Icon';
import type { UiKey } from '../i18n/strings';

export type TourTrackId = 'login' | 'import';
export type TourCenterTab = 'content' | 'type' | 'outline' | 'workshop';
export type TourStringKey = UiKey;

export type TourStop = {
  id: string;
  icon: IconName;
  titleKey: TourStringKey;
  bodyKey: TourStringKey;
  tipKey: TourStringKey;
  tab: TourCenterTab;
  selectors: readonly string[];
  isFinal?: boolean;
};

/** Track A — First Verified Login: writing, comments and Split, typography, outline, Covenant and Workshop, Zen, and export. */
export const LOGIN_TRACK_STOPS: readonly TourStop[] = [
  {
    id: 'desk',
    icon: 'PenLine',
    titleKey: 'next.tour.login.desk.title',
    bodyKey: 'next.tour.login.desk.body',
    tipKey: 'next.tour.login.desk.tip',
    tab: 'content',
    selectors: ['#manuscript', '#panelContent', '#structureList'],
  },
  {
    id: 'revision',
    icon: 'MessageSquareQuote',
    titleKey: 'next.tour.login.revision.title',
    bodyKey: 'next.tour.login.revision.body',
    tipKey: 'next.tour.login.revision.tip',
    tab: 'content',
    selectors: ['#btnAddComment', '#btnSplitView', '#insertToolbar'],
  },
  {
    id: 'style',
    icon: 'Type',
    titleKey: 'next.tour.login.style.title',
    bodyKey: 'next.tour.login.style.body',
    tipKey: 'next.tour.login.style.tip',
    tab: 'type',
    selectors: ['#tabBtnType', '#panelType'],
  },
  {
    id: 'outline',
    icon: 'LayoutGrid',
    titleKey: 'next.tour.login.outline.title',
    bodyKey: 'next.tour.login.outline.body',
    tipKey: 'next.tour.login.outline.tip',
    tab: 'outline',
    selectors: ['#tabBtnOutline', '#panelOutline'],
  },
  {
    id: 'world',
    icon: 'BookMarked',
    titleKey: 'next.tour.login.world.title',
    bodyKey: 'next.tour.login.world.body',
    tipKey: 'next.tour.login.world.tip',
    tab: 'workshop',
    selectors: ['#btnBible', '#tabBtnWorkshop', '#panelWorkshop'],
  },
  {
    id: 'zen',
    icon: 'Sun',
    titleKey: 'next.tour.login.zen.title',
    bodyKey: 'next.tour.login.zen.body',
    tipKey: 'next.tour.login.zen.tip',
    tab: 'content',
    selectors: ['#btnZen', '#insertToolbar'],
  },
  {
    id: 'export',
    icon: 'Download',
    titleKey: 'next.tour.login.export.title',
    bodyKey: 'next.tour.login.export.body',
    tipKey: 'next.tour.login.export.tip',
    tab: 'content',
    selectors: ['#btnExport', '#pane-preview'],
    isFinal: true,
  },
] as const;

/** Track B — First Manuscript Import: 5 focused stops tailored to refining an imported draft. */
export const IMPORT_TRACK_STOPS: readonly TourStop[] = [
  {
    id: 'chapters',
    icon: 'BookOpen',
    titleKey: 'next.tour.import.chapters.title',
    bodyKey: 'next.tour.import.chapters.body',
    tipKey: 'next.tour.import.chapters.tip',
    tab: 'content',
    selectors: ['#structureList', '#pane-structure', '#manuscript'],
  },
  {
    id: 'polish',
    icon: 'MessageSquareQuote',
    titleKey: 'next.tour.import.polish.title',
    bodyKey: 'next.tour.import.polish.body',
    tipKey: 'next.tour.import.polish.tip',
    tab: 'content',
    selectors: ['#btnAddComment', '#btnSplitView', '#manuscript'],
  },
  {
    id: 'typeset',
    icon: 'SlidersHorizontal',
    titleKey: 'next.tour.import.typeset.title',
    bodyKey: 'next.tour.import.typeset.body',
    tipKey: 'next.tour.import.typeset.tip',
    tab: 'type',
    selectors: ['#tabBtnType', '#panelType'],
  },
  {
    id: 'preview',
    icon: 'Eye',
    titleKey: 'next.tour.import.preview.title',
    bodyKey: 'next.tour.import.preview.body',
    tipKey: 'next.tour.import.preview.tip',
    tab: 'content',
    selectors: ['#pane-preview', '#btnExport'],
  },
  {
    id: 'publish',
    icon: 'PackageCheck',
    titleKey: 'next.tour.import.publish.title',
    bodyKey: 'next.tour.import.publish.body',
    tipKey: 'next.tour.import.publish.tip',
    tab: 'content',
    selectors: ['#btnExport'],
    isFinal: true,
  },
] as const;

export function stopsForTrack(track: TourTrackId): readonly TourStop[] {
  return track === 'import' ? IMPORT_TRACK_STOPS : LOGIN_TRACK_STOPS;
}
