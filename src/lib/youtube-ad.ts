export const YT_REQUEST_SUBTITLES_EVENT = 'TUBELEX_REQUEST_SUBTITLES';
export const YT_SUBTITLES_RESPONSE_EVENT = 'TUBELEX_SUBTITLES_RESPONSE';
export const YT_SUBTITLES_CAPTURED_EVENT = 'TUBELEX_SUBTITLES_CAPTURED';

export type RecoverablePanelStatus = 'loading' | 'ad_waiting' | 'ready' | 'no_english' | 'error';

export interface ClassListLike {
  contains(token: string): boolean;
}

export interface AdDetectablePlayer {
  classList?: ClassListLike | null;
}

/**
 * YouTube sets `ad-showing` / `ad-interrupting` on `#movie_player` whenever a
 * video ad (pre-roll, mid-roll, post-roll, or ad pod) is actively using the
 * shared `<video>` element. Avoid `ad-created`, which can remain set outside
 * active video ad playback.
 */
export function isYouTubeAdPlaying(player: AdDetectablePlayer | null | undefined): boolean {
  const classList = player?.classList;
  if (!classList) return false;
  return classList.contains('ad-showing') || classList.contains('ad-interrupting');
}

export function shouldAutoReloadAfterAd(status: RecoverablePanelStatus): boolean {
  return status === 'ad_waiting' || status === 'error';
}

export function shouldAutoRecoverOnPassiveCapture(status: RecoverablePanelStatus): boolean {
  return status === 'ad_waiting' || status === 'error' || status === 'no_english';
}
