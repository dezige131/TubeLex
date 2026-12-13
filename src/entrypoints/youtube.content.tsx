import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { browser } from 'wxt/browser';
import { FloatingStrip } from '../components/FloatingStrip';
import { SidebarPanel, type PanelStatus } from '../components/SidebarPanel';
import { explainWordsWithAI } from '../lib/ai';
import { DEFAULT_SETTINGS } from '../lib/constants';
import { DictionaryEngine, loadDictionaryEngine } from '../lib/dictionary';
import { resolveYouTubeDarkTheme } from '../lib/format';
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
  FloatingPosition,
  SavedWordRecord,
  SubtitleTrackResult,
  UserSettings,
  VideoVocabItem,
  WordOccurrence,
} from '../lib/types';
import {
  ensureMainBridgeInjected,
  extractVideoIdFromUrl,
  fetchYouTubeSubtitles,
} from '../lib/youtube-extractor';
import shadowCss from '../styles/shadow.css?inline';

interface AppState {
  videoId: string | null;
  status: PanelStatus;
  errorMessage?: string;
  track: SubtitleTrackResult | null;
  items: VideoVocabItem[];
  timeline: WordOccurrence[];
  currentTimeMs: number;
  isPlaying: boolean;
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

class TubeLexStore {
  private state: AppState;
  private listeners = new Set<() => void>();
  private dictEngine: DictionaryEngine | null = null;
  private activeLoadToken = 0;
  private pausedByHover = false;
  private videoEl: HTMLVideoElement | null = null;
  private lastTimeEmit = 0;

  constructor() {
    this.state = {
      videoId: null,
      status: 'loading',
      track: null,
      items: [],
      timeline: [],
      currentTimeMs: 0,
      isPlaying: false,
      seekGeneration: 0,
      settings: structuredClone(DEFAULT_SETTINGS),
      isDark: resolveYouTubeDarkTheme('auto'),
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
    this.listeners.forEach((fn) => fn());
  }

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
      isDark: resolveYouTubeDarkTheme(settings.theme),
    });

    // Listen for theme attribute changes on <html>
    const themeObserver = new MutationObserver(() => {
      const nextDark = resolveYouTubeDarkTheme(this.state.settings.theme);
      if (nextDark !== this.state.isDark) {
        this.setState({ isDark: nextDark });
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['dark'],
    });

    // Sync cross-tab storage updates (e.g. from Options/Popup)
    onStorageChanges({
      onSettings: (nextSettings) => {
        this.setState({
          settings: nextSettings,
          isDark: resolveYouTubeDarkTheme(nextSettings.theme),
        });
        this.recomputeVocabulary();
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
      this.videoEl.removeEventListener('timeupdate', this.handleTimeUpdate);
      this.videoEl.removeEventListener('seeked', this.handleSeeked);
      this.videoEl.removeEventListener('play', this.handlePlayState);
      this.videoEl.removeEventListener('pause', this.handlePlayState);
    }
    this.videoEl = video;
    if (video) {
      video.addEventListener('timeupdate', this.handleTimeUpdate);
      video.addEventListener('seeked', this.handleSeeked);
      video.addEventListener('play', this.handlePlayState);
      video.addEventListener('pause', this.handlePlayState);
      this.setState({
        currentTimeMs: Math.round(video.currentTime * 1000),
        isPlaying: !video.paused && !video.ended,
      });
    }
  }

  private handleTimeUpdate = () => {
    const video = this.videoEl;
    if (!video) return;
    const now = performance.now();
    if (now - this.lastTimeEmit < 160) return;
    this.lastTimeEmit = now;
    this.setState({
      currentTimeMs: Math.round(video.currentTime * 1000),
      isPlaying: !video.paused && !video.ended,
    });
  };

  private handleSeeked = () => {
    const video = this.videoEl;
    if (!video) return;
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
    const video =
      this.videoEl ||
      (document.querySelector('video.html5-main-video') as HTMLVideoElement | null);
    if (!video) return;
    this.pausedByHover = false;
    video.currentTime = Math.max(0, startMs / 1000);
    video.play().catch(() => {});
  };

  handleHoverPauseChange = (hovering: boolean) => {
    if (!this.state.settings.autoPauseOnHover) return;
    const video =
      this.videoEl ||
      (document.querySelector('video.html5-main-video') as HTMLVideoElement | null);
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

  async loadVideo(videoId: string, force = false) {
    if (!force && this.state.videoId === videoId && this.state.status === 'ready') {
      return;
    }

    const token = ++this.activeLoadToken;
    this.pausedByHover = false;

    this.setState({
      videoId,
      status: 'loading',
      errorMessage: undefined,
      track: null,
      items: [],
      timeline: [],
      aiMap: {},
      aiNotice: null,
      positioningMode: false,
      seekGeneration: this.state.seekGeneration + 1,
    });

    try {
      const [dict, outcome, cachedAI] = await Promise.all([
        this.dictEngine ? Promise.resolve(this.dictEngine) : loadDictionaryEngine(),
        fetchYouTubeSubtitles(videoId),
        getVideoAICache(videoId),
      ]);

      if (token !== this.activeLoadToken) return;
      this.dictEngine = dict;

      if (outcome.status === 'no_english') {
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
        this.setState({
          status: 'error',
          errorMessage: outcome.message,
        });
        return;
      }

      this.setState({
        status: 'ready',
        track: outcome.track,
        aiMap: cachedAI,
      });
      this.recomputeVocabulary();
      // Silently append this video's context to any already-saved words that appear here
      void this.syncSavedWordEncounters(outcome.track, cachedAI);
    } catch (err) {
      if (token !== this.activeLoadToken) return;
      this.setState({
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '加载离线词典或字幕失败',
      });
    }
  }

  private recomputeVocabulary() {
    const { track, settings, knownWords, aiMap } = this.state;
    if (!track || !this.dictEngine) return;

    const { items, timeline } = this.dictEngine.extractVocabulary(
      track.cues,
      settings,
      knownWords,
    );

    const enriched = items.map((item) => ({
      ...item,
      aiExplanation: aiMap[item.lemma],
    }));

    this.setState({
      items: enriched,
      timeline,
    });
  }

  updateUserSettings = async (patch: Partial<UserSettings>) => {
    const next = await updateSettings(patch);
    this.setState({
      settings: next,
      isDark: resolveYouTubeDarkTheme(next.theme),
    });
    this.recomputeVocabulary();
  };

  updateFloatingPosition = (pos: FloatingPosition) => {
    void this.updateUserSettings({ floatingPosition: pos });
  };

  setPositioningMode = (active: boolean) => {
    if (active && !this.state.settings.floatingEnabled) {
      void this.updateUserSettings({ floatingEnabled: true });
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
        aiMeaning: aiMap[m.lemma]?.meaning,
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
    const { list } = await toggleSavedWord({
      lemma: item.lemma,
      phonetic: item.entry.phonetic,
      translation: item.entry.translation,
      aiMeaning: item.aiExplanation?.meaning,
      tags: item.entry.tags,
      sentence: occ?.sentence || item.sampleSentence,
      videoId: track?.videoId || this.state.videoId || '',
      videoTitle: track?.videoTitle || document.title.replace(/\s*-\s*YouTube$/, ''),
      timestampSec: Math.floor((occ?.startMs ?? item.firstStartMs) / 1000),
      savedAt: Date.now(),
    });
    this.setState({
      savedWords: list,
      savedLemmas: new Set(list.map((w) => w.lemma.toLowerCase())),
    });
  };

  explainAllWithAI = async () => {
    const { videoId, items, settings } = this.state;
    if (!videoId || items.length === 0) return;

    // Limit single batch click to top 60 words to protect token cost
    const targetItems = items.slice(0, 60);
    this.setState({ aiBatchLoading: true, aiNotice: null });
    try {
      const merged = await explainWordsWithAI(
        videoId,
        targetItems.map((it) => ({
          lemma: it.lemma,
          surface: it.sampleSurface,
          sentence: it.sampleSentence,
          fallbackMeaning: it.entry.translation,
        })),
        settings.ai,
      );
      this.setState({
        aiMap: merged,
        aiNotice: `已完成 ${Object.keys(merged).length} 个生词的语境精析并缓存到本地`,
      });
      this.recomputeVocabulary();
      if (this.state.track) void this.syncSavedWordEncounters(this.state.track, merged);
    } catch (err) {
      this.setState({
        aiNotice: err instanceof Error ? err.message : 'AI 精析失败',
      });
    } finally {
      this.setState({ aiBatchLoading: false });
    }
  };

  explainSingleWithAI = async (item: VideoVocabItem) => {
    const { videoId, settings } = this.state;
    if (!videoId) return;
    this.setState({ aiSingleLoadingLemma: item.lemma, aiNotice: null });
    try {
      const merged = await explainWordsWithAI(
        videoId,
        [
          {
            lemma: item.lemma,
            surface: item.sampleSurface,
            sentence: item.sampleSentence,
            fallbackMeaning: item.entry.translation,
          },
        ],
        settings.ai,
      );
      this.setState({ aiMap: merged });
      this.recomputeVocabulary();
      if (this.state.track) void this.syncSavedWordEncounters(this.state.track, merged);
    } catch (err) {
      this.setState({
        aiNotice: err instanceof Error ? err.message : 'AI 精解失败',
      });
    } finally {
      this.setState({ aiSingleLoadingLemma: null });
    }
  };

  openOptions = () => {
    browser.runtime.sendMessage({ type: 'TUBELEX_OPEN_OPTIONS' }).catch(() => {});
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
      errorMessage={s.errorMessage}
      track={s.track}
      items={s.items}
      timeline={s.timeline}
      currentTimeMs={s.currentTimeMs}
      settings={s.settings}
      isDark={s.isDark}
      savedLemmas={s.savedLemmas}
      aiBatchLoading={s.aiBatchLoading}
      aiSingleLoadingLemma={s.aiSingleLoadingLemma}
      aiNotice={s.aiNotice}
      positioningMode={s.positioningMode}
      onTogglePositioningMode={store.togglePositioningMode}
      onUpdateSettings={store.updateUserSettings}
      onRefresh={() => s.videoId && store.loadVideo(s.videoId, true)}
      onSeek={store.seekTo}
      onMarkKnown={store.markKnown}
      onToggleSave={store.toggleSaveWord}
      onAIExplainAll={store.explainAllWithAI}
      onAIExplainSingle={store.explainSingleWithAI}
      onOpenOptions={store.openOptions}
    />
  );
};

const FloatingApp: React.FC<{ store: TubeLexStore }> = ({ store }) => {
  const s = useTubeLexStore(store);
  if (s.status !== 'ready' && !s.positioningMode) return null;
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
      onHideFloating={() => store.updateUserSettings({ floatingEnabled: false })}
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
  matches: ['https://www.youtube.com/*'],
  runAt: 'document_idle',
  async main() {
    // Inject MAIN-world bridge early so passive /api/timedtext capture works from the very first video
    ensureMainBridgeInjected().catch(() => {});

    const store = new TubeLexStore();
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
    }

    function ensureMountedOnWatchPage() {
      // 1. Mount Right Sidebar above #related inside #secondary-inner
      const secondaryInner =
        document.querySelector('ytd-watch-flexy #secondary-inner') ||
        document.querySelector('#secondary-inner') ||
        document.querySelector('#secondary');

      if (secondaryInner && (!sidebarHost || !document.contains(sidebarHost))) {
        sidebarRoot?.unmount();
        const { host, mountPoint } = createShadowHost('tubelex-sidebar-host');
        host.style.width = '100%';
        const related = secondaryInner.querySelector('#related');
        if (related && related.parentElement === secondaryInner) {
          secondaryInner.insertBefore(host, related);
        } else {
          secondaryInner.prepend(host);
        }
        sidebarHost = host;
        sidebarRoot = ReactDOM.createRoot(mountPoint);
        sidebarRoot.render(<SidebarApp store={store} />);
      }

      // 2. Mount Floating Strip inside #movie_player (persists in Default, Theater, AND Fullscreen!)
      const moviePlayer = document.getElementById('movie_player');
      if (moviePlayer && (!floatingHost || !document.contains(floatingHost))) {
        floatingRoot?.unmount();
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
        floatingRoot.render(<FloatingApp store={store} />);
      }

      // 3. Attach HTML5 video element
      const video = document.querySelector('video.html5-main-video') as HTMLVideoElement | null;
      if (video) {
        store.attachVideoElement(video);
      }
    }

    function syncRoute() {
      const videoId = extractVideoIdFromUrl(window.location.href);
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

    // YouTube SPA navigation listeners + DOM readiness watcher
    window.addEventListener('yt-navigate-finish', syncRoute);
    window.addEventListener('popstate', syncRoute);

    // Lightweight periodic guard for delayed YouTube polymer DOM rendering
    window.setInterval(() => {
      if (extractVideoIdFromUrl(window.location.href)) {
        syncRoute();
      } else if (currentVideoId) {
        syncRoute();
      }
    }, 900);

    syncRoute();
  },
});
