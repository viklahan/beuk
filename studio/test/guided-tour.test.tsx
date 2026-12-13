// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { TourOverlay } from '../src/tour/TourOverlay';
import {
  effectiveTourStatus,
  isVerifiedForLoginTour,
  readLocalTourState,
  resetTourUi,
  shouldOfferImportTour,
  shouldOfferLoginTour,
  writeLocalTourStatus,
} from '../src/tour/state';
import { IMPORT_TRACK_STOPS, LOGIN_TRACK_STOPS, stopsForTrack } from '../src/tour/tracks';
import type { AccountTourInfo } from '../src/cloud/cloud';
import en from '../src/generated/packs/en.json';
import fr from '../src/generated/packs/fr.json';
import ar from '../src/generated/packs/ar.json';

function makeAccount(over: Partial<AccountTourInfo> = {}): AccountTourInfo {
  return {
    userId: 'user-1',
    emailConfirmed: true,
    emailVerificationRequired: true,
    tour: { login: 'pending', import: 'pending' },
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  resetTourUi();
});

afterEach(() => {
  cleanup();
});

describe('Beuk Studio Optional Guided Tour — state & gating', () => {
  it('gates first-login tour strictly on verified users when email verification is enabled', () => {
    expect(isVerifiedForLoginTour(null)).toBe(false);
    expect(isVerifiedForLoginTour(makeAccount({ emailConfirmed: false, emailVerificationRequired: true }))).toBe(false);
    expect(isVerifiedForLoginTour(makeAccount({ emailConfirmed: true, emailVerificationRequired: true }))).toBe(true);
    // In local/dev mode where outbound email verification is disabled, authenticated users are eligible
    expect(isVerifiedForLoginTour(makeAccount({ emailConfirmed: false, emailVerificationRequired: false }))).toBe(true);
  });

  it('merges local browser fallback and account profile using most-progressed wins', () => {
    expect(effectiveTourStatus('pending', 'pending')).toBe('pending');
    expect(effectiveTourStatus('skipped', 'pending')).toBe('skipped');
    expect(effectiveTourStatus('pending', 'done')).toBe('done');
    expect(effectiveTourStatus('skipped', 'done')).toBe('done');
    expect(effectiveTourStatus('done', 'skipped')).toBe('done');

    const acc = makeAccount();
    expect(shouldOfferLoginTour(acc)).toBe(true);
    expect(shouldOfferImportTour(acc)).toBe(true);

    // Account profile already completed login tour on another device -> suppressed locally
    expect(shouldOfferLoginTour(makeAccount({ tour: { login: 'done', import: 'pending' } }))).toBe(false);

    // Local browser dismissal suppresses both tracks even offline
    writeLocalTourStatus('login', 'skipped');
    writeLocalTourStatus('import', 'done');
    expect(readLocalTourState()).toEqual({ login: 'skipped', import: 'done' });
    expect(localStorage.getItem('beuk.tour.v1')).toBe('skipped');
    expect(shouldOfferLoginTour(acc)).toBe(false);
    expect(shouldOfferImportTour(acc)).toBe(false);
  });

  it('ships complete 15-language tour copy (verified across en, fr, ar)', () => {
    const keys = [
      'next.tour.inv.loginTitle',
      'next.tour.inv.importTitle',
      'next.tour.inv.startLogin',
      'next.tour.inv.startImport',
      ...LOGIN_TRACK_STOPS.flatMap((s) => [s.titleKey, s.bodyKey, s.tipKey]),
      ...IMPORT_TRACK_STOPS.flatMap((s) => [s.titleKey, s.bodyKey, s.tipKey]),
    ];
    for (const k of keys) {
      expect((en as Record<string, string>)[k], `en missing ${k}`).toBeTruthy();
      expect((fr as Record<string, string>)[k], `fr missing ${k}`).toBeTruthy();
      expect((ar as Record<string, string>)[k], `ar missing ${k}`).toBeTruthy();
    }
  });
});

describe('Beuk Studio Optional Guided Tour — Hybrid Invite & Live Spotlight UI', () => {
  it('renders Login Welcome Invite with sample-book option and starts spotlight on click', () => {
    const onStartSpotlight = vi.fn();
    const onLoadSampleAndTour = vi.fn();
    const onSkip = vi.fn();

    render(
      <LocaleProvider initial="en">
        <TourOverlay
          phase="invite"
          track="login"
          step={0}
          replay={false}
          imported={null}
          blocked={false}
          emptyDesk={true}
          sampleLoaded={false}
          importReady={true}
          canWrite={true}
          onStartSpotlight={onStartSpotlight}
          onLoadSampleAndTour={onLoadSampleAndTour}
          onStep={vi.fn()}
          onSkip={onSkip}
          onFinish={vi.fn()}
          onClosePicker={vi.fn()}
          onEnsureTab={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByText('Welcome to your writing desk.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Start the guided tour/i }));
    expect(onStartSpotlight).toHaveBeenCalledWith('login', false);

    fireEvent.click(screen.getByRole('button', { name: /Load sample book/i }));
    expect(onLoadSampleAndTour).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Not now/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('renders Post-Import Welcome Invite with imported manuscript title and chapter count', () => {
    const onStartSpotlight = vi.fn();
    render(
      <LocaleProvider initial="en">
        <TourOverlay
          phase="invite"
          track="import"
          step={0}
          replay={false}
          imported={{ title: 'The Glass Harbour', chapters: 14 }}
          blocked={false}
          emptyDesk={false}
          sampleLoaded={false}
          importReady={true}
          canWrite={true}
          onStartSpotlight={onStartSpotlight}
          onLoadSampleAndTour={vi.fn()}
          onStep={vi.fn()}
          onSkip={vi.fn()}
          onFinish={vi.fn()}
          onClosePicker={vi.fn()}
          onEnsureTab={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByText('Your manuscript is on the desk.')).toBeTruthy();
    expect(screen.getByText(/The Glass Harbour · sections: 14 · 5-stop guide/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Start post-import tour/i }));
    expect(onStartSpotlight).toHaveBeenCalledWith('import', false);
  });

  it('switches studio tabs live during Spotlight stops and supports keyboard navigation', () => {
    const onEnsureTab = vi.fn();
    const onStep = vi.fn();
    const onSkip = vi.fn();

    // Stop index 2 on login track is Style ('type' tab)
    render(
      <LocaleProvider initial="en">
        <TourOverlay
          phase="spotlight"
          track="login"
          step={2}
          replay={false}
          imported={null}
          blocked={false}
          emptyDesk={false}
          sampleLoaded={false}
          importReady={true}
          canWrite={true}
          onStartSpotlight={vi.fn()}
          onLoadSampleAndTour={vi.fn()}
          onStep={onStep}
          onSkip={onSkip}
          onFinish={vi.fn()}
          onClosePicker={vi.fn()}
          onEnsureTab={onEnsureTab}
        />
      </LocaleProvider>,
    );

    expect(onEnsureTab).toHaveBeenCalledWith('type');
    expect(screen.getByText('03 / 07')).toBeTruthy();
    expect(screen.getByText('Typography & kerning')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'ArrowRight' });
    expect(onStep).toHaveBeenCalledWith(3);

    fireEvent.keyDown(document, { key: 'ArrowLeft' });
    expect(onStep).toHaveBeenCalledWith(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('renders Replay Track Picker offering both Login and Import tracks', () => {
    const onStartSpotlight = vi.fn();
    render(
      <LocaleProvider initial="en">
        <TourOverlay
          phase="picker"
          track="login"
          step={0}
          replay={true}
          imported={null}
          blocked={false}
          emptyDesk={false}
          sampleLoaded={false}
          importReady={true}
          canWrite={true}
          onStartSpotlight={onStartSpotlight}
          onLoadSampleAndTour={vi.fn()}
          onStep={vi.fn()}
          onSkip={vi.fn()}
          onFinish={vi.fn()}
          onClosePicker={vi.fn()}
          onEnsureTab={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByText('Choose a walkthrough')).toBeTruthy();
    // the counts come from the tracks themselves, so the picker can't drift from the stops
    expect(screen.getByText(`${stopsForTrack('login').length} stops`)).toBeTruthy();
    expect(screen.getByText(`${stopsForTrack('import').length} stops`)).toBeTruthy();
    expect(stopsForTrack('login').length).toBe(7);
    expect(stopsForTrack('import').length).toBe(5);
    fireEvent.click(screen.getByRole('button', { name: /Post-Import Polish/i }));
    expect(onStartSpotlight).toHaveBeenCalledWith('import', true);
  });
});
