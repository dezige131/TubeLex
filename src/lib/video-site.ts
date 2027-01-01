import { fetchBilibiliSubtitles } from './bilibili-extractor';
import type { SubtitleFetchOutcome } from './types';
import { extractBilibiliVideoId } from './video-url';
import { isYouTubeAdPlaying } from './youtube-ad';
import {
  ensureMainBridgeInjected,
  extractVideoIdFromUrl,
  fetchYouTubeSubtitles,
  onYouTubeSubtitlesCaptured,
} from './youtube-extractor';

export interface VideoSite {
  init?: () => Promise<void>;
  videoId: (url: string) => string | null;
  subtitles: (videoId: string) => Promise<SubtitleFetchOutcome>;
  video: () => HTMLVideoElement | null;
  player: () => Element | null;
  sidebar: () => Element | null;
  insertSidebar: (parent: Element, host: HTMLElement) => void;
  nativeCaptionSelector: string;
  isControlsVisible: (player: Element) => boolean;
  isAdPlaying?: (player: Element) => boolean;
  onPassiveSubtitlesCaptured?: (cb: (videoId: string) => void) => () => void;
}

export const youtube: VideoSite = {
  init: ensureMainBridgeInjected,
  videoId: extractVideoIdFromUrl,
  subtitles: fetchYouTubeSubtitles,
  video: () => document.querySelector('video.html5-main-video'),
  player: () => document.getElementById('movie_player'),
  sidebar: () =>
    document.querySelector('ytd-watch-flexy #secondary-inner') ||
    document.querySelector('#secondary-inner') ||
    document.querySelector('#secondary'),
  insertSidebar(parent, host) {
    const related = parent.querySelector(':scope > #related');
    if (related) related.before(host);
    else parent.prepend(host);
  },
  nativeCaptionSelector: '.ytp-caption-window-container',
  isControlsVisible(player) {
    return !player.classList.contains('ytp-autohide');
  },
  isAdPlaying(player) {
    return isYouTubeAdPlaying(player);
  },
  onPassiveSubtitlesCaptured: onYouTubeSubtitlesCaptured,
};

export const bilibili: VideoSite = {
  videoId: extractBilibiliVideoId,
  subtitles: fetchBilibiliSubtitles,
  video: () =>
    document.querySelector<HTMLVideoElement>('.bpx-player-video-wrap video, .bpx-player-video-wrap bwp-video') ||
    document.querySelector<HTMLVideoElement>(
      '#bilibili-player video, #bilibili-player bwp-video, .bpx-player-video-area video, .bpx-player-video-area bwp-video',
    ),
  player: () =>
    document.querySelector('.bpx-player-video-area') ||
    document.querySelector('.bpx-player-container') ||
    document.getElementById('bilibili-player'),
  sidebar() {
    // Inserting a sibling into the server-rendered tree breaks Bilibili's Vue hydration.
    if (document.querySelector('#app[data-server-rendered="true"]')) return null;
    return document.querySelector('.right-container-inner') || document.querySelector('.right-container');
  },
  insertSidebar(parent, host) {
    const uploader = parent.querySelector(':scope > .up-panel-container');
    if (uploader) uploader.after(host);
    else parent.prepend(host);
  },
  nativeCaptionSelector: '.bpx-player-subtitle-wrap',
  isControlsVisible(player) {
    const container = player.closest('.bpx-player-container') || player;
    if (container.classList.contains('bpx-state-paused')) return true;
    return !container.classList.contains('bpx-state-no-cursor');
  },
};
