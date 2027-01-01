import { describe, expect, it } from 'vitest';
import {
  isYouTubeAdPlaying,
  shouldAutoRecoverOnPassiveCapture,
  shouldAutoReloadAfterAd,
  type AdDetectablePlayer,
} from '../youtube-ad';

function makePlayer(classes: string[]): AdDetectablePlayer {
  const set = new Set(classes);
  return {
    classList: {
      contains: (token: string) => set.has(token),
    },
  };
}

describe('YouTube ad-state detection', () => {
  it('detects active video ads from ad-showing and ad-interrupting classes', () => {
    expect(isYouTubeAdPlaying(makePlayer(['html5-video-player', 'ad-showing']))).toBe(true);
    expect(isYouTubeAdPlaying(makePlayer(['html5-video-player', 'ad-interrupting']))).toBe(true);
    expect(
      isYouTubeAdPlaying(makePlayer(['html5-video-player', 'ad-showing', 'ad-interrupting'])),
    ).toBe(true);
  });

  it('does not false-positive on normal playback or stale ad-created class', () => {
    expect(isYouTubeAdPlaying(makePlayer(['html5-video-player', 'playing-mode', 'ytp-autohide']))).toBe(
      false,
    );
    expect(isYouTubeAdPlaying(makePlayer(['html5-video-player', 'ad-created']))).toBe(false);
    expect(isYouTubeAdPlaying(null)).toBe(false);
    expect(isYouTubeAdPlaying(undefined)).toBe(false);
    expect(isYouTubeAdPlaying({})).toBe(false);
  });
});

describe('Ad recovery & passive capture status rules', () => {
  it('auto-reloads after an ad ends only for ad_waiting or error states', () => {
    expect(shouldAutoReloadAfterAd('ad_waiting')).toBe(true);
    expect(shouldAutoReloadAfterAd('error')).toBe(true);
    expect(shouldAutoReloadAfterAd('ready')).toBe(false);
    expect(shouldAutoReloadAfterAd('loading')).toBe(false);
    expect(shouldAutoReloadAfterAd('no_english')).toBe(false);
  });

  it('auto-recovers on passive English caption capture when not already ready or loading', () => {
    expect(shouldAutoRecoverOnPassiveCapture('ad_waiting')).toBe(true);
    expect(shouldAutoRecoverOnPassiveCapture('error')).toBe(true);
    expect(shouldAutoRecoverOnPassiveCapture('no_english')).toBe(true);
    expect(shouldAutoRecoverOnPassiveCapture('ready')).toBe(false);
    expect(shouldAutoRecoverOnPassiveCapture('loading')).toBe(false);
  });
});
