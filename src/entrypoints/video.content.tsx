import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { browser } from 'wxt/browser';
import { FloatingStrip } from '../components/FloatingStrip';
import { InlineSubtitleOverlay } from '../components/InlineSubtitleOverlay';
import { SidebarPanel, type PanelStatus } from '../components/SidebarPanel';
import { contextKey, explainWordsWithAI, lookupAIExplanation } from '../lib/ai';
import { DEFAULT_SETTINGS } from '../lib/constants';
import { DictionaryEngine, loadDictionaryEngine } from '../lib/dictionary';
import { resolvePageDarkTheme } from '../lib/format';
import { findActiveCue } from '../lib/inline-subtitle';
import { logExposure } from '../lib/learning';
import { ingestDiagnosticLogEntry, initExtensionLogging } from '../lib/log-store';
import {
  createLogger,
  LOG_BRIDGE_EVENT,
  LOG_LEVEL_DATA_ATTR,
  LOG_LEVEL_SYNC_EVENT,
} from '../lib/logger';
import { after, ClipPlayer, filterSignature, type Clip } from '../lib/playback';
import {
  addKnownWords,
  getKnownWords,
  getSavedWords,
  getSettings,
  getVideoAICache,
  onStorageChanges,
  recordSavedWordEncounters,
  toggleSavedWord,
  updateSettings,
} from '../lib/storage';
import type {
  AIWordExplanation,
  DiagnosticLogEntry,
  FloatingPosition,
  LogLevel,
  SavedWordRecord,
  SubtitleTrackResult,
  UserSettings,
  VideoVocabItem,
  WordOccurrence,
} from '../lib/types';
import { bilibili, youtube, type VideoSite } from '../lib/video-site';
import {
  shouldAutoRecoverOnPassiveCapture,
  shouldAutoReloadAfterAd,
} from '../lib/youtube-ad';
import shadowCss from '../styles/shadow.css?inline';

const logger = createLogger('store');

function syncBridgeLogLevel(level: LogLevel) {
  document.documentElement.dataset[LOG_LEVEL_DATA_ATTR] = level;
  window.dispatchEvent(new CustomEvent(LOG_LEVEL_SYNC_EVENT, { detail: { level } }));
}

interface AppState {
  videoId: string | null;
  status: PanelStatus;
  errorMessage?: string;
  track: SubtitleTrackResult | null;
  dictEngine: DictionaryEngine | null;
  items: VideoVocabItem[];
  timeline: WordOccurrence[];
  allTimeline: WordOccurrence[];
  watched: Set<string>;
  currentTimeMs: number;
  isPlaying: boolean;
  isAdPlaying: boolean;
  controlsVisible: boolean;
  seekGeneration: number;
  settings: UserSettings;
  isDark: boolean;
  knownWords: Set<string>;
  savedWords: SavedWordRecord[];
  savedLemmas: Set<string>;
  aiMap: Record<string, AIWordExplanation>;
  aiBatchLoading: boolean;
  aiSingleLoadingLemma: string | null;
  aiNotice: string | null;
  positioningMode: boolean;
}

const NATIVE_CAPTION_STYLE_ID = 'tubelex-native-caption-style';

class TubeLexStore {
  private state: AppState;
  private listeners = new Set<() => void>();
  private dictEngine: DictionaryEngine | null = null;
  private activeLoadToken = 0;
  private pausedByHover = false;
  private videoEl: HTMLVideoElement | null = null;
  private lastTimeEmit = 0;
  private lastPlayed = -1;
  private clipPlayer = new ClipPlayer();
  private clipRequest?: Clip;
  private lastInlineCueId: number | null = null;
  private inlineSyncTimer: number | null = null;
  private adResumeTimer: number | null = null;
  private adRaceRetryCount = 0;
  private controlsObserver: MutationObserver | null = null;
  private observedPlayerEl: Element | null = null;
  private themeObserver: MutationObserver | null = null;
  private unsubPassiveCapture: (() => void) | null = null;
  private clipMessageListener:
    | ((msg: unknown, sender: unknown, respond: (res?: unknown) => void) => boolean)
    | null = null;

  constructor(private readonly site: VideoSite) {
    this.state = {
      videoId: null,
      status: 'loading',
      track: null,
      dictEngine: null,
      items: [],
      timeline: [],
      allTimeline: [],
      watched: new Set(),
      currentTimeMs: 0,
      isPlaying: false,
      isAdPlaying: false,
      controlsVisible: false,
      seekGeneration: 0,
      settings: structuredClone(DEFAULT_SETTINGS),
      isDark: resolvePageDarkTheme('auto'),
      knownWords: new Set(),
      savedWords: [],
      savedLemmas: new Set(),
      aiMap: {},
      aiBatchLoading: false,
      aiSingleLoadingLemma: null,
      aiNotice: null,
      positioningMode: false,
    };
  }

  getState = () => this.state;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private setState(patch: Partial<AppState>) {
    this.state = { ...this.state, ...patch };
    this.syncNativeCaptionVisibility();
    this.syncInlineClock();
    this.listeners.forEach((fn) => fn());
  }

  private syncNativeCaptionVisibility() {
    const shouldHide =
      this.state.status === 'ready' &&
      !this.state.isAdPlaying &&
      this.state.settings.playerOverlayMode === 'inline' &&
      this.state.settings.inlineHideNativeCaptions;

    const existing = document.getElementById(NATIVE_CAPTION_STYLE_ID);
    if (shouldHide) {
      if (!existing) {
        const styleEl = document.createElement('style');
        styleEl.id = NATIVE_CAPTION_STYLE_ID;
        styleEl.textContent = `${this.site.nativeCaptionSelector} { opacity: 0 !important; pointer-events: none !important; }`;
        (document.head || document.documentElement).appendChild(styleEl);
      }
    } else if (existing) {
      existing.remove();
    }
  }

  private syncInlineClock() {
    const shouldRun =
      this.state.status === 'ready' &&
      !this.state.isAdPlaying &&
      this.state.settings.playerOverlayMode === 'inline' &&
      this.state.isPlaying &&
      Boolean(this.videoEl);

    if (shouldRun && this.inlineSyncTimer === null) {
      this.inlineSyncTimer = window.setInterval(this.tickInlineClock, 60);
    } else if (!shouldRun && this.inlineSyncTimer !== null) {
      window.clearInterval(this.inlineSyncTimer);
      this.inlineSyncTimer = null;
    }
  }

  private tickInlineClock = () => {
    const video = this.videoEl;
    const track = this.state.track;
    if (!video || !track || video.paused || video.ended || this.state.isAdPlaying) return;

    const cues = track.displayCues ?? track.cues;
    const nowMs = Math.round(video.currentTime * 1000);
    const active = findActiveCue(cues, nowMs);
    const activeId = active ? active.id : null;
    if (activeId !== this.lastInlineCueId) {
      this.lastInlineCueId = activeId;
      this.lastTimeEmit = performance.now();
      this.state = { ...this.state, currentTimeMs: nowMs };
      this.listeners.forEach((fn) => fn());
    }
  };

  private clearAdResumeTimer() {
    if (this.adResumeTimer !== null) {
      window.clearTimeout(this.adResumeTimer);
      this.adResumeTimer = null;
    }
  }

  private isAdCurrentlyPlaying(
    player: Element | null = this.observedPlayerEl || this.site.player(),
  ): boolean {
    return Boolean(player && this.site.isAdPlaying?.(player));
  }

  private scheduleAdRecoveryReload(expectedVideoId: string, delayMs = 500) {
    this.clearAdResumeTimer();
    this.adResumeTimer = window.setTimeout(() => {
      this.adResumeTimer = null;
      if (this.state.videoId !== expectedVideoId) return;
      if (this.isAdCurrentlyPlaying()) return;
      if (shouldAutoReloadAfterAd(this.state.status)) {
        void this.loadVideo(expectedVideoId, { preserveRetryCount: true });
      }
    }, delayMs);
  }

  private syncPlayerState = (player: Element | null = this.observedPlayerEl) => {
    const visible = player ? this.site.isControlsVisible(player) : false;
    const adPlaying = Boolean(player && this.site.isAdPlaying?.(player));
    const wasAdPlaying = this.state.isAdPlaying;

    if (adPlaying && !wasAdPlaying) {
      this.clearAdResumeTimer();
      this.pausedByHover = false;
      this.lastPlayed = -1;
      this.clipPlayer.stop();
    }

    if (visible !== this.state.controlsVisible || adPlaying !== wasAdPlaying) {
      const patch: Partial<AppState> = {
        controlsVisible: visible,
        isAdPlaying: adPlaying,
      };
      if (wasAdPlaying && !adPlaying && this.state.status === 'ready') {
        this.lastInlineCueId = null;
        patch.seekGeneration = this.state.seekGeneration + 1;
      }
      this.setState(patch);
    }

    if (wasAdPlaying && !adPlaying) {
      this.adRaceRetryCount = 0;
      if (this.state.videoId && shouldAutoReloadAfterAd(this.state.status)) {
        this.scheduleAdRecoveryReload(this.state.videoId, 500);
      }
    } else if (
      !adPlaying &&
      this.state.status === 'ad_waiting' &&
      this.state.videoId &&
      this.adResumeTimer === null &&
      this.adRaceRetryCount < 2
    ) {
      this.adRaceRetryCount += 1;
      this.scheduleAdRecoveryReload(this.state.videoId, 500);
    }
  };

  attachPlayerElement(player: Element | null) {
    if (this.observedPlayerEl === player) {
      if (player) this.syncPlayerState(player);
      return;
    }
    this.controlsObserver?.disconnect();
    this.controlsObserver = null;
    this.observedPlayerEl = player;

    if (!player) {
      this.clearAdResumeTimer();
      if (this.state.controlsVisible || this.state.isAdPlaying) {
        this.setState({ controlsVisible: false, isAdPlaying: false });
      }
      return;
    }

    const target = player.closest('.bpx-player-container') || player;
    const onPlayerClassChange = () => this.syncPlayerState(player);

    onPlayerClassChange();
    this.controlsObserver = new MutationObserver(onPlayerClassChange);
    this.controlsObserver.observe(target, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }

  cleanup() {
    if (this.inlineSyncTimer !== null) {
      window.clearInterval(this.inlineSyncTimer);
      this.inlineSyncTimer = null;
    }
    this.clearAdResumeTimer();
    this.clipPlayer.stop();
    this.clipRequest = undefined;
    this.lastPlayed = -1;
    this.controlsObserver?.disconnect();
    this.controlsObserver = null;
    this.observedPlayerEl = null;
    document.getElementById(NATIVE_CAPTION_STYLE_ID)?.remove();
  }

  dispose() {
    this.cleanup();
    this.themeObserver?.disconnect();
    this.themeObserver = null;
    this.unsubPassiveCapture?.();
    this.unsubPassiveCapture = null;
    if (this.clipMessageListener) {
      browser.runtime.onMessage.removeListener(this.clipMessageListener);
      this.clipMessageListener = null;
    }
  }

  private startPendingClip = () => {
    if (!this.clipRequest || !this.videoEl || !this.videoEl.readyState || this.state.isAdPlaying) {
      return;
    }
    this.clipPlayer.start(this.videoEl, this.clipRequest);
    this.clipRequest = undefined;
  };

  async init() {
    const [settings, knownWords, savedWords] = await Promise.all([
      getSettings(),
      getKnownWords(),
      getSavedWords(),
    ]);

    this.setState({
      settings,
      knownWords,
      savedWords,
      savedLemmas: new Set(savedWords.map((w) => w.lemma.toLowerCase())),
      isDark: resolvePageDarkTheme(settings.theme),
    });

    // Listen for theme attribute changes on <html>
    this.themeObserver = new MutationObserver(() => {
      const nextDark = resolvePageDarkTheme(this.state.settings.theme);
      if (nextDark !== this.state.isDark) {
        this.setState({ isDark: nextDark });
      }
    });
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['dark', 'data-theme', 'data-prefers-color-scheme'],
    });

    // Auto-recover immediately if the page bridge passively intercepts English timedtext for the active video
    this.unsubPassiveCapture =
      this.site.onPassiveSubtitlesCaptured?.((capturedVideoId) => {
        if (
          capturedVideoId &&
          capturedVideoId === this.state.videoId &&
          shouldAutoRecoverOnPassiveCapture(this.state.status)
        ) {
          this.clearAdResumeTimer();
          void this.loadVideo(capturedVideoId);
        }
      }) ?? null;

    // Allow options review page to trigger in-tab sentence clip playback
    this.clipMessageListener = (msg: unknown, _sender: unknown, respond: (res?: unknown) => void) => {
      const data = msg as ({ type?: string; videoId?: string } & Partial<Clip>) | undefined;
      if (
        data?.type !== 'TUBELEX_PLAY_CLIP' ||
        data.videoId !== this.state.videoId ||
        !this.videoEl ||
        typeof data.startMs !== 'number' ||
        typeof data.endMs !== 'number'
      ) {
        return false;
      }
      this.clipRequest = {
        startMs: data.startMs,
        endMs: data.endMs,
        rate: data.rate ?? 1,
        repeat: data.repeat ?? 1,
      };
      this.startPendingClip();
      respond({ ok: true });
      return false;
    };
    browser.runtime.onMessage.addListener(this.clipMessageListener);

    // Sync cross-tab storage updates (e.g. from Options/Popup)
    onStorageChanges({
      onSettings: (nextSettings) => {
        const prevSettings = this.state.settings;
        this.setState({
          settings: nextSettings,
          isDark: resolvePageDarkTheme(nextSettings.theme),
          positioningMode:
            nextSettings.playerOverlayMode === 'floating' ? this.state.positioningMode : false,
        });
        if (filterSignature(prevSettings) !== filterSignature(nextSettings)) {
          this.recomputeVocabulary();
        }
      },
      onKnownWords: (nextKnown) => {
        this.setState({ knownWords: nextKnown });
        this.recomputeVocabulary();
      },
      onSavedWords: (nextSaved) => {
        this.setState({
          savedWords: nextSaved,
          savedLemmas: new Set(nextSaved.map((w) => w.lemma.toLowerCase())),
        });
      },
    });
  }

  attachVideoElement(video: HTMLVideoElement | null) {
    if (this.videoEl === video) return;
    if (this.videoEl) {
      this.clipPlayer.stop();
      this.videoEl.removeEventListener('loadedmetadata', this.startPendingClip);
      this.videoEl.removeEventListener('timeupdate', this.handleTimeUpdate);
      this.videoEl.removeEventListener('seeked', this.handleSeeked);
      this.videoEl.removeEventListener('play', this.handlePlayState);
      this.videoEl.removeEventListener('pause', this.handlePlayState);
    }
    this.pausedByHover = false;
    this.videoEl = video;
    if (video) {
      video.addEventListener('loadedmetadata', this.startPendingClip);
      video.addEventListener('timeupdate', this.handleTimeUpdate);
      video.addEventListener('seeked', this.handleSeeked);
      video.addEventListener('play', this.handlePlayState);
      video.addEventListener('pause', this.handlePlayState);
      this.startPendingClip();
      this.setState({
        ...(this.state.isAdPlaying ? {} : { currentTimeMs: Math.round(video.currentTime * 1000) }),
        isPlaying: !video.paused && !video.ended,
      });
    }
  }

  private handleTimeUpdate = () => {
    const video = this.videoEl;
    if (!video || this.state.isAdPlaying) return;
    const now = performance.now();
    if (now - this.lastTimeEmit < 160) return;
    this.lastTimeEmit = now;
    this.startPendingClip();

    const t = Math.round(video.currentTime * 1000);
    const { videoId, watched, allTimeline } = this.state;
    if (!video.seeking && !video.paused && videoId && allTimeline.length > 0) {
      const previous =
        this.lastPlayed >= 0 && t >= this.lastPlayed && t - this.lastPlayed < 3000
          ? this.lastPlayed
          : Math.max(-1, t - 500);
      const batch = new Set<string>();
      for (let i = after(allTimeline, previous); i < allTimeline.length && allTimeline[i]!.startMs <= t; i++) {
        const lemma = allTimeline[i]!.lemma;
        if (!watched.has(lemma)) batch.add(lemma);
      }
      if (batch.size > 0) {
        const nextWatched = new Set([...watched, ...batch]);
        this.state = { ...this.state, watched: nextWatched };
        void logExposure(videoId, [...batch]).catch((err) => {
          logger.debug('Failed to record passive exposures', { videoId, err });
        });
      }
      this.lastPlayed = t;
    }

    this.setState({
      currentTimeMs: t,
      isPlaying: !video.paused && !video.ended,
    });
  };

  private handleSeeked = () => {
    const video = this.videoEl;
    if (!video || this.state.isAdPlaying) return;
    this.lastPlayed = -1;
    this.lastInlineCueId = null;
    this.setState({
      currentTimeMs: Math.round(video.currentTime * 1000),
      seekGeneration: this.state.seekGeneration + 1,
    });
  };

  private handlePlayState = () => {
    const video = this.videoEl;
    if (!video) return;
    this.setState({
      isPlaying: !video.paused && !video.ended,
    });
  };

  seekTo = (startMs: number) => {
    if (this.state.isAdPlaying) return;
    const video = this.videoEl || this.site.video();
    if (!video) return;
    this.pausedByHover = false;
    video.currentTime = Math.max(0, startMs / 1000);
    video.play().catch(() => {});
  };

  handleHoverPauseChange = (hovering: boolean) => {
    if (!this.state.settings.autoPauseOnHover || this.state.isAdPlaying) return;
    const video = this.videoEl || this.site.video();
    if (!video) return;

    if (hovering) {
      if (!video.paused && !video.ended) {
        this.pausedByHover = true;
        video.pause();
      }
    } else if (this.pausedByHover) {
      this.pausedByHover = false;
      video.play().catch(() => {});
    }
  };

  async loadVideo(videoId: string | null, opts?: { preserveRetryCount?: boolean }) {
    const token = ++this.activeLoadToken;
    this.clearAdResumeTimer();
    if (!opts?.preserveRetryCount) {
      this.adRaceRetryCount = 0;
    }
    this.pausedByHover = false;
    this.lastInlineCueId = null;
    this.lastPlayed = -1;
    this.clipPlayer.stop();
    const clip = location.hash
      .match(/^#tubelex=([\d.,-]+)$/)?.[1]
      ?.split(',')
      .map(Number);
    this.clipRequest =
      clip && clip.length === 4
        ? { startMs: clip[0]!, endMs: clip[1]!, rate: clip[2]!, repeat: clip[3]! }
        : undefined;
    this.startPendingClip();

    this.setState({
      videoId,
      status: 'loading',
      errorMessage: undefined,
      track: null,
      items: [],
      timeline: [],
      allTimeline: [],
      watched: new Set(),
      aiMap: {},
      aiNotice: null,
      aiBatchLoading: false,
      aiSingleLoadingLemma: null,
      positioningMode: false,
      seekGeneration: this.state.seekGeneration + 1,
    });

    if (!videoId) return;

    const loadStart = performance.now();
    logger.info('Loading video subtitles and vocabulary', { videoId });

    try {
      const [dict, outcome, cachedAI] = await Promise.all([
        this.dictEngine ? Promise.resolve(this.dictEngine) : loadDictionaryEngine(),
        this.site.subtitles(videoId),
        getVideoAICache(videoId),
      ]);

      if (token !== this.activeLoadToken) return;
      this.dictEngine = dict;

      if (outcome.status === 'ad_waiting') {
        logger.info('Deferring subtitle load while ad is playing', {
          videoId,
          elapsedMs: Math.round(performance.now() - loadStart),
        });
        this.setState({
          status: 'ad_waiting',
          track: null,
          items: [],
          timeline: [],
          aiMap: {},
        });
        if (!this.isAdCurrentlyPlaying() && this.adRaceRetryCount < 2) {
          this.adRaceRetryCount += 1;
          this.scheduleAdRecoveryReload(videoId, 500);
        }
        return;
      }

      if (outcome.status === 'no_english') {
        logger.info('Video has no English subtitles', {
          videoId,
          elapsedMs: Math.round(performance.now() - loadStart),
        });
        this.setState({
          status: 'no_english',
          track: null,
          items: [],
          timeline: [],
          aiMap: {},
        });
        return;
      }

      if (outcome.status === 'error') {
        if (this.isAdCurrentlyPlaying()) {
          logger.info('Subtitle error occurred during ad playback; waiting for ad end', {
            videoId,
            message: outcome.message,
            elapsedMs: Math.round(performance.now() - loadStart),
          });
          this.setState({
            status: 'ad_waiting',
            track: null,
            items: [],
            timeline: [],
            aiMap: {},
          });
          return;
        }
        logger.warn('Subtitle extraction returned error', {
          videoId,
          message: outcome.message,
          elapsedMs: Math.round(performance.now() - loadStart),
        });
        this.setState({
          status: 'error',
          errorMessage: outcome.message,
        });
        return;
      }

      this.setState({
        status: 'ready',
        track: outcome.track,
        dictEngine: dict,
        aiMap: cachedAI,
      });
      this.recomputeVocabulary();
      logger.info('Video ready', {
        videoId,
        cues: outcome.track.cues.length,
        vocabCount: this.state.items.length,
        isAutoGenerated: outcome.track.isAutoGenerated,
        elapsedMs: Math.round(performance.now() - loadStart),
      });
      // Silently append this video's context to any already-saved words that appear here
      void this.syncSavedWordEncounters(outcome.track, cachedAI);
    } catch (err) {
      if (token !== this.activeLoadToken) return;
      logger.error('Failed to load dictionary or subtitles', { videoId, err });
      this.setState({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '加载离线词典或字幕失败',
      });
    }
  }

  private recomputeVocabulary() {
    const { track, settings, knownWords, aiMap } = this.state;
    if (!track || !this.dictEngine) return;

    const { items, timeline, allTimeline } = this.dictEngine.extractVocabulary(
      track.cues,
      settings,
      knownWords,
    );

    const enriched = items.map((item) => ({
      ...item,
      aiExplanation: lookupAIExplanation(aiMap, {
        lemma: item.lemma,
        surface: item.sampleSurface,
        sentence: item.sampleSentence,
      }),
    }));

    this.setState({
      items: enriched,
      timeline,
      allTimeline,
    });
  }

  updateUserSettings = async (patch: Partial<UserSettings>) => {
    const prev = this.state.settings;
    const next = await updateSettings(patch);
    this.setState({
      settings: next,
      isDark: resolvePageDarkTheme(next.theme),
      positioningMode:
        next.playerOverlayMode === 'floating' ? this.state.positioningMode : false,
    });
    if (filterSignature(prev) !== filterSignature(next)) {
      this.recomputeVocabulary();
    }
  };

  updateFloatingPosition = (pos: FloatingPosition) => {
    void this.updateUserSettings({ floatingPosition: pos });
  };

  setPositioningMode = (active: boolean) => {
    if (active && this.state.settings.playerOverlayMode !== 'floating') {
      void this.updateUserSettings({ playerOverlayMode: 'floating' });
    }
    this.setState({ positioningMode: active });
  };

  togglePositioningMode = () => {
    this.setPositioningMode(!this.state.positioningMode);
  };

  markKnown = async (lemma: string) => {
    const nextKnown = await addKnownWords([lemma]);
    this.setState({ knownWords: nextKnown });
    this.recomputeVocabulary();
  };

  private async syncSavedWordEncounters(
    track: SubtitleTrackResult,
    aiMap: Record<string, AIWordExplanation>,
  ) {
    if (!this.dictEngine || this.state.savedLemmas.size === 0) return;
    const matches = this.dictEngine.findSavedWordMatches(track.cues, this.state.savedLemmas);
    if (matches.length === 0) return;

    const { updatedCount, list } = await recordSavedWordEncounters(
      matches.map((m) => ({
        lemma: m.lemma,
        videoId: track.videoId,
        videoTitle: track.videoTitle,
        sentence: m.sentence,
        timestampSec: Math.floor(m.startMs / 1000),
        surface: m.surface,
        spans: m.spans,
        cueStartMs: m.cueStartMs,
        cueEndMs: m.cueEndMs,
        aiMeaning: lookupAIExplanation(aiMap, {
          lemma: m.lemma,
          surface: m.surface || m.lemma,
          sentence: m.sentence,
        })?.meaning,
      })),
    );

    if (updatedCount > 0) {
      this.setState({
        savedWords: list,
        savedLemmas: new Set(list.map((w) => w.lemma.toLowerCase())),
      });
    }
  }

  toggleSaveWord = async (item: VideoVocabItem, occ?: WordOccurrence) => {
    const { track } = this.state;
    const source = occ ?? item.occurrences[0];
    const sentence = source?.sentence || item.sampleSentence;
    const surface = source?.surface || item.sampleSurface;
    const aiMeaning =
      lookupAIExplanation(this.state.aiMap, { lemma: item.lemma, surface, sentence })?.meaning ??
      item.aiExplanation?.meaning;
    const { list } = await toggleSavedWord({
      surface: source?.surface,
      spans: source?.spans,
      cueStartMs: source?.cueStartMs,
      cueEndMs: source?.cueEndMs,
      lemma: item.lemma,
      phonetic: item.entry.phonetic,
      translation: item.entry.translation,
      aiMeaning,
      tags: item.entry.tags,
      sentence,
      videoId: track?.videoId || this.state.videoId || '',
      videoTitle: track?.videoTitle || document.title,
      timestampSec: Math.floor((source?.startMs ?? item.firstStartMs) / 1000),
      savedAt: Date.now(),
    });
    this.setState({
      savedWords: list,
      savedLemmas: new Set(list.map((w) => w.lemma.toLowerCase())),
    });
  };

  explainAllWithAI = async () => {
    const token = this.activeLoadToken;
    const { videoId, items, settings } = this.state;
    if (!videoId || items.length === 0) return;

    // Limit single batch click to top 60 words to protect token cost
    const targetItems = items.slice(0, 60);
    const sources = targetItems.map((it) => ({
      lemma: it.lemma,
      surface: it.sampleSurface,
      sentence: it.sampleSentence,
      fallbackMeaning: it.entry.translation,
    }));
    this.setState({ aiBatchLoading: true, aiNotice: null });
    try {
      const merged = await explainWordsWithAI(videoId, sources, settings.ai);
      if (token !== this.activeLoadToken) return;
      const resolvedCount = sources.filter((src) => Boolean(merged[contextKey(src)])).length;
      this.setState({
        aiMap: merged,
        aiNotice: `已完成 ${resolvedCount} / ${sources.length} 条原句语境精析并缓存到本地`,
      });
      this.recomputeVocabulary();
      if (this.state.track) void this.syncSavedWordEncounters(this.state.track, merged);
    } catch (err) {
      if (token !== this.activeLoadToken) return;
      logger.error('AI batch explanation failed', { videoId, err });
      this.setState({
        aiNotice: err instanceof Error ? err.message : 'AI 精析失败',
      });
    } finally {
      if (token === this.activeLoadToken) this.setState({ aiBatchLoading: false });
    }
  };

  explainSingleWithAI = async (item: VideoVocabItem, occ?: WordOccurrence) => {
    const token = this.activeLoadToken;
    const { videoId, settings } = this.state;
    if (!videoId) return;
    this.setState({ aiSingleLoadingLemma: item.lemma, aiNotice: null });
    try {
      const merged = await explainWordsWithAI(
        videoId,
        [
          {
            lemma: item.lemma,
            surface: occ?.surface ?? item.sampleSurface,
            sentence: occ?.sentence ?? item.sampleSentence,
            fallbackMeaning: item.entry.translation,
          },
        ],
        settings.ai,
      );
      if (token !== this.activeLoadToken) return;
      this.setState({ aiMap: merged });
      this.recomputeVocabulary();
      if (this.state.track) void this.syncSavedWordEncounters(this.state.track, merged);
    } catch (err) {
      if (token !== this.activeLoadToken) return;
      logger.error('AI single-word explanation failed', { videoId, lemma: item.lemma, err });
      this.setState({
        aiNotice: err instanceof Error ? err.message : 'AI 精解失败',
      });
    } finally {
      if (token === this.activeLoadToken) this.setState({ aiSingleLoadingLemma: null });
    }
  };

  openOptions = (tab?: string) => {
    browser.runtime.sendMessage({ type: 'TUBELEX_OPEN_OPTIONS', tab }).catch(() => {});
  };
}

function useTubeLexStore(store: TubeLexStore): AppState {
  const [state, setState] = useState(store.getState);
  useEffect(() => {
    setState(store.getState());
    return store.subscribe(() => setState(store.getState()));
  }, [store]);
  return state;
}

const SidebarApp: React.FC<{ store: TubeLexStore }> = ({ store }) => {
  const s = useTubeLexStore(store);
  return (
    <SidebarPanel
      status={s.status}
      isAdPlaying={s.isAdPlaying}
      errorMessage={s.errorMessage}
      track={s.track}
      items={s.items}
      timeline={s.timeline}
      currentTimeMs={s.currentTimeMs}
      settings={s.settings}
      isDark={s.isDark}
      savedLemmas={s.savedLemmas}
      aiMap={s.aiMap}
      aiBatchLoading={s.aiBatchLoading}
      aiSingleLoadingLemma={s.aiSingleLoadingLemma}
      aiNotice={s.aiNotice}
      positioningMode={s.positioningMode}
      onTogglePositioningMode={store.togglePositioningMode}
      onUpdateSettings={store.updateUserSettings}
      onRefresh={() => s.videoId && store.loadVideo(s.videoId)}
      onSeek={store.seekTo}
      onMarkKnown={store.markKnown}
      onToggleSave={store.toggleSaveWord}
      onAIExplainAll={store.explainAllWithAI}
      onAIExplainSingle={store.explainSingleWithAI}
      onOpenOptions={store.openOptions}
    />
  );
};

const PlayerOverlayApp: React.FC<{ store: TubeLexStore }> = ({ store }) => {
  const s = useTubeLexStore(store);
  if (s.isAdPlaying) return null;
  if (s.status !== 'ready' && !s.positioningMode) return null;

  if (!s.positioningMode && s.settings.playerOverlayMode === 'inline') {
    const displayCues = s.track?.displayCues ?? s.track?.cues ?? [];
    return (
      <InlineSubtitleOverlay
        cues={displayCues}
        dictEngine={s.dictEngine}
        items={s.items}
        currentTimeMs={s.currentTimeMs}
        seekGeneration={s.seekGeneration}
        settings={s.settings}
        isDark={s.isDark}
        controlsVisible={s.controlsVisible}
        savedLemmas={s.savedLemmas}
        knownWords={s.knownWords}
        aiMap={s.aiMap}
        onMarkKnown={store.markKnown}
        onToggleSave={store.toggleSaveWord}
        onUpdateSettings={store.updateUserSettings}
        onHoverPauseChange={store.handleHoverPauseChange}
      />
    );
  }

  return (
    <FloatingStrip
      items={s.items}
      timeline={s.timeline}
      currentTimeMs={s.currentTimeMs}
      isPlaying={s.isPlaying}
      seekGeneration={s.seekGeneration}
      settings={s.settings}
      isDark={s.isDark}
      savedLemmas={s.savedLemmas}
      aiMap={s.aiMap}
      positioningMode={s.positioningMode}
      onExitPositioningMode={() => store.setPositioningMode(false)}
      onMarkKnown={store.markKnown}
      onToggleSave={store.toggleSaveWord}
      onUpdatePosition={store.updateFloatingPosition}
      onTogglePositionLock={(locked) =>
        store.updateUserSettings({
          floatingPositionLocked:
            typeof locked === 'boolean' ? locked : !s.settings.floatingPositionLocked,
        })
      }
      onHideFloating={() => store.updateUserSettings({ playerOverlayMode: 'off' })}
      onHoverPauseChange={store.handleHoverPauseChange}
    />
  );
};

function createShadowHost(id: string): { host: HTMLElement; mountPoint: HTMLDivElement } {
  const host = document.createElement('div');
  host.id = id;
  const shadow = host.attachShadow({ mode: 'open' });
  const styleEl = document.createElement('style');
  styleEl.textContent = shadowCss;
  shadow.appendChild(styleEl);
  const mountPoint = document.createElement('div');
  shadow.appendChild(mountPoint);
  return { host, mountPoint };
}

export default defineContentScript({
  matches: ['https://www.youtube.com/*', 'https://www.bilibili.com/*'],
  runAt: 'document_idle',
  async main(ctx) {
    const site = location.hostname === 'www.bilibili.com' ? bilibili : youtube;
    await initExtensionLogging('content', syncBridgeLogLevel);

    if (site === youtube) {
      ctx.addEventListener(window, LOG_BRIDGE_EVENT, (ev: Event) => {
        const entry = (ev as CustomEvent<DiagnosticLogEntry>).detail;
        if (entry && typeof entry.message === 'string') {
          ingestDiagnosticLogEntry(entry);
        }
      });
    }

    site.init?.().catch((err) => {
      logger.error('Site initialization failed', err);
    });

    const store = new TubeLexStore(site);
    await store.init();

    let sidebarHost: HTMLElement | null = null;
    let sidebarRoot: ReactDOM.Root | null = null;
    let floatingHost: HTMLElement | null = null;
    let floatingRoot: ReactDOM.Root | null = null;
    let currentVideoId: string | null = null;

    function unmountAll() {
      sidebarRoot?.unmount();
      sidebarRoot = null;
      sidebarHost?.remove();
      sidebarHost = null;

      floatingRoot?.unmount();
      floatingRoot = null;
      floatingHost?.remove();
      floatingHost = null;

      store.attachVideoElement(null);
      store.attachPlayerElement(null);
      store.cleanup();
      void store.loadVideo(null);
    }

    function ensureMountedOnWatchPage() {
      const sidebar = site.sidebar();
      if (sidebar && sidebarHost?.parentElement !== sidebar) {
        sidebarRoot?.unmount();
        sidebarHost?.remove();
        const { host, mountPoint } = createShadowHost('tubelex-sidebar-host');
        host.style.width = '100%';
        site.insertSidebar(sidebar, host);
        sidebarHost = host;
        sidebarRoot = ReactDOM.createRoot(mountPoint);
        sidebarRoot.render(<SidebarApp store={store} />);
      }

      const moviePlayer = site.player();
      if (moviePlayer && floatingHost?.parentElement !== moviePlayer) {
        floatingRoot?.unmount();
        floatingHost?.remove();
        const { host, mountPoint } = createShadowHost('tubelex-floating-host');
        host.style.position = 'absolute';
        host.style.inset = '0';
        host.style.pointerEvents = 'none';
        host.style.zIndex = '45';
        mountPoint.style.position = 'relative';
        mountPoint.style.width = '100%';
        mountPoint.style.height = '100%';
        moviePlayer.appendChild(host);
        floatingHost = host;
        floatingRoot = ReactDOM.createRoot(mountPoint);
        floatingRoot.render(<PlayerOverlayApp store={store} />);
      }

      store.attachPlayerElement(moviePlayer);
      store.attachVideoElement(site.video());
    }

    function syncRoute() {
      const videoId = site.videoId(window.location.href);
      if (!videoId) {
        if (currentVideoId) {
          currentVideoId = null;
          unmountAll();
        }
        return;
      }

      ensureMountedOnWatchPage();

      if (videoId !== currentVideoId) {
        currentVideoId = videoId;
        void store.loadVideo(videoId);
      }
    }

    if (site === youtube) ctx.addEventListener(window, 'yt-navigate-finish', syncRoute);
    ctx.addEventListener(window, 'wxt:locationchange', syncRoute);
    // Players and sidebars can appear late or be replaced without a URL change.
    ctx.setInterval(syncRoute, 900);
    ctx.onInvalidated(() => {
      unmountAll();
      store.dispose();
    });
    syncRoute();
  },
});
