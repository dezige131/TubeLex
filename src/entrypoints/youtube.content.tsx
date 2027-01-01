import { after, filterSignature, ClipPlayer, type Clip } from '../lib/playback';
import { getDueLemmas, gradeWord, logExposure } from '../lib/learning';
import { contextKey } from '../lib/ai';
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
  removeKnownWord,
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
  allItems: VideoVocabItem[];
  allTimeline: WordOccurrence[];
  due: Set<string>;
  watched: Set<string>;
  ended: boolean;
  isAd: boolean;
  durationMs: number;
  recentlyKnown: string | null;
  initialSaved: Set<string>;
  initialKnown: Set<string>;
  repeated: Set<string>;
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
  private lastPlayed = -1;
  private clipPlayer = new ClipPlayer();
  private clipRequest?: Clip;
  private aiSerial = 0;
  private knownTimer?: number;

  constructor() {
    this.state = {
      allItems: [], allTimeline: [], due: new Set(), watched: new Set(), ended: false,
      durationMs: 0, isAd: false, recentlyKnown: null, initialKnown: new Set(), initialSaved: new Set(), repeated: new Set(),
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

    browser.runtime.onMessage.addListener((msg, _sender, respond) => {
      if (msg?.type !== 'TUBELEX_PLAY_CLIP' || msg.videoId !== this.state.videoId || !this.videoEl) return false;
      this.clipRequest = msg;
      this.startPendingClip();
      respond({ok:true});
      return false;
    });
    window.addEventListener('focus', this.refreshDue);
    document.addEventListener('visibilitychange', this.refreshDue);
    window.setInterval(this.refreshDue, 60000);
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
      onSettings: this.acceptSettings,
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

  private acceptSettings = (next: UserSettings) => {
    const prev = this.state.settings;
    if (prev.autoPauseOnHover && (!next.autoPauseOnHover || !next.floatingEnabled)) this.handleHoverPauseChange(false);
    this.setState({ settings: next, isDark: resolveYouTubeDarkTheme(next.theme) });
    if (filterSignature(prev) !== filterSignature(next)) this.recomputeVocabulary();
  };

  private refreshDue = async () => {
    if (document.hidden || !this.state.videoId) return;
    const data = await getDueLemmas().catch(() => null);
    if (!data) return;
    const due = new Set(data);
    if (due.size === this.state.due.size && data.every(l => this.state.due.has(l))) return;
    this.setState({ due });
    this.recomputeVocabulary();
  };

  private startPendingClip = () => {
    if (!this.clipRequest || !this.videoEl || !this.videoEl.readyState || this.isAdPlaying()) return;
    this.clipPlayer.start(this.videoEl, this.clipRequest);
    this.clipRequest = undefined;
  };

  private isAdPlaying() {
    const player = this.videoEl?.closest('#movie_player');
    return !!player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
  }

  leaveVideo() {
    ++this.activeLoadToken;
    ++this.aiSerial;
    this.lastPlayed = -1;
    this.clipPlayer.stop();
    this.clipRequest = undefined;
    this.setState({videoId: null, track:null, allItems:[], allTimeline:[], items:[], timeline:[], status:'loading'});
  }

  attachVideoElement(video: HTMLVideoElement | null) {
    if (this.videoEl === video) return;
    if (this.videoEl) {
      this.pausedByHover = false;
      this.clipPlayer.stop();
      this.videoEl.removeEventListener('loadedmetadata', this.startPendingClip);
      this.videoEl.removeEventListener('ended', this.handleEnd);
      this.videoEl.removeEventListener('timeupdate', this.handleTimeUpdate);
      this.videoEl.removeEventListener('seeked', this.handleSeeked);
      this.videoEl.removeEventListener('play', this.handlePlayState);
      this.videoEl.removeEventListener('pause', this.handlePlayState);
    }
    this.videoEl = video;
    if (video) {
      video.addEventListener('loadedmetadata', this.startPendingClip);
      this.startPendingClip();
      video.addEventListener('ended', this.handleEnd);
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

  private handleEnd = () => {
    if (this.isAdPlaying()) return;
    this.clipPlayer.stop();
    this.setState({ ended:true, isPlaying:false });
  };

  private handleTimeUpdate = () => {
    const video = this.videoEl;
    if (!video) return;
    const now = performance.now();
    if (now - this.lastTimeEmit < 160) return;
    this.lastTimeEmit = now;
    const isAd = this.isAdPlaying();
    if (isAd) {
      this.lastPlayed = -1;
      if (!this.state.isAd) { this.clipPlayer.stop(); this.setState({ isAd:true }); }
      return;
    }
    this.startPendingClip();
    const t = Math.round(video.currentTime * 1000);
    const { videoId, watched, allTimeline } = this.state;
    if (!video.seeking && !video.paused && videoId && allTimeline.length) {
      const previous = this.lastPlayed >= 0 && t >= this.lastPlayed && t - this.lastPlayed < 3000
        ? this.lastPlayed : Math.max(-1,t-500);
      const batch = new Set<string>();
      for (let i=after(allTimeline,previous); i<allTimeline.length && allTimeline[i]!.startMs<=t; i++) {
        const lemma = allTimeline[i]!.lemma;
        if (!watched.has(lemma)) batch.add(lemma);
      }
      if (batch.size) {
        this.setState({watched:new Set([...watched,...batch])});
        void logExposure(videoId,[...batch]).catch(() => this.setState({aiNotice:'本次观看记录保存失败'}));
      }
      this.lastPlayed = t;
    }
    this.setState({
      isAd:false, durationMs: Number.isFinite(video.duration) ? video.duration * 1000 : 0,
      currentTimeMs: Math.round(video.currentTime * 1000),
      isPlaying: !video.paused && !video.ended,
    });
  };

  private handleSeeked = () => {
    this.lastPlayed = -1;
    const video = this.videoEl;
    if (!video) return;
    this.setState({
      currentTimeMs: Math.round(video.currentTime * 1000),
      seekGeneration: this.state.seekGeneration + 1,
    });
  };

  private handlePlayState = () => {
    if (this.state.ended && !this.videoEl?.paused) this.setState({ended:false});
    const video = this.videoEl;
    if (!video) return;
    this.setState({
      isPlaying: !video.paused && !video.ended,
    });
  };

  playClip = (clip: Clip) => {
    this.pausedByHover = false;
    this.clipRequest = clip;
    this.startPendingClip();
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

  seekFromCard = (startMs: number) => {
    this.clipRequest = undefined;
    this.clipPlayer.stop();
    this.seekTo(startMs);
  };

  handleHoverPauseChange = (hovering: boolean) => {
    if (hovering && (!this.state.settings.autoPauseOnHover || this.isAdPlaying())) return;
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
      if (video.paused && !video.ended && !this.isAdPlaying()) video.play().catch(() => {});
    }
  };

  async loadVideo(videoId: string, force = false) {
    if (!force && this.state.videoId === videoId && this.state.status === 'ready') {
      return;
    }

    const token = ++this.activeLoadToken;
    ++this.aiSerial;
    this.lastPlayed = -1;
    this.clipPlayer.stop();
    const clip = location.hash.match(/^#tubelex=([\d.,-]+)$/)?.[1]?.split(',').map(Number);
    this.clipRequest = clip && clip.length === 4 ? {startMs:clip[0]!,endMs:clip[1]!,rate:clip[2]!,repeat:clip[3]!} : undefined;
    this.startPendingClip();
    this.pausedByHover = false;

    this.setState({
      videoId,
      status: 'loading', allItems:[], allTimeline:[], watched:new Set(), due:new Set(), ended:false, isAd:false,
      initialKnown:this.state.knownWords, initialSaved:this.state.savedLemmas,
      repeated:new Set(this.state.savedWords.filter(w => w.contexts.some(c=> c.videoId !== videoId)).map(w=>w.lemma)),
      recentlyKnown:null, aiBatchLoading:false, aiSingleLoadingLemma:null, currentTimeMs:Math.round((this.videoEl?.currentTime || 0)*1000),
      durationMs: Number.isFinite(this.videoEl?.duration) ? this.videoEl!.duration * 1000 : 0,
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
      void this.refreshDue();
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
      void this.syncSavedWordEncounters(outcome.track, cachedAI).catch(() => {
        if (this.state.track === outcome.track) this.setState({aiNotice:'本片例句未能保存，请检查本地存储空间'});
      });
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

    const { items, timeline, allItems, allTimeline } = this.dictEngine.extractVocabulary(
      track.cues,
      settings,
      knownWords,
    );

    const index = new Map(items.map(i=>[i.lemma,i]));
    const due = this.state.due;
    const extras = allItems.filter(i => due.has(i.lemma) && !knownWords.has(i.lemma) && !index.has(i.lemma));
    const enrich = (item: VideoVocabItem) => ({
      ...item, aiExplanation: aiMap[contextKey({lemma:item.lemma,surface:item.sampleSurface,sentence:item.sampleSentence})],
    });
    const prompt = [...extras, ...items];
    const extraKeys = new Set(extras.map(i=>i.lemma));
    this.setState({
      items: prompt.map(enrich), allItems: allItems.map(enrich), allTimeline,
      timeline: extras.length ? [...timeline,...allTimeline.filter(o=>extraKeys.has(o.lemma))].sort((a,b)=>a.startMs-b.startMs) : timeline,
    });
  }

  updateUserSettings = async (patch: Partial<UserSettings>) => {
    this.acceptSettings(await updateSettings(patch));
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
    const wasKnown = this.state.knownWords.has(lemma);
    const nextKnown = wasKnown ? await removeKnownWord(lemma) : await addKnownWords([lemma]);
    this.setState({ knownWords: nextKnown, recentlyKnown: wasKnown ? null : lemma });
    window.clearTimeout(this.knownTimer);
    this.knownTimer = window.setTimeout(() => this.setState({recentlyKnown:null}), 6500);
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
        surface:m.surface, spans:m.spans, cueStartMs:m.cueStartMs, cueEndMs:m.cueEndMs,
        aiMeaning: aiMap[contextKey({lemma:m.lemma,sentence:m.sentence,surface:m.surface || m.lemma})]?.meaning,
      })),
    );

    if (this.state.track === track && updatedCount > 0) {
      this.setState({
        savedWords: list,
        savedLemmas: new Set(list.map((w) => w.lemma.toLowerCase())),
      });
    }
  }

  toggleSaveWord = async (item: VideoVocabItem, occ?: WordOccurrence) => {
    const { track } = this.state;
    const source = occ ?? item.occurrences[0];
    const { list } = await toggleSavedWord({
      surface:source?.surface, spans:source?.spans, cueStartMs:source?.cueStartMs, cueEndMs:source?.cueEndMs,
      lemma: item.lemma,
      phonetic: item.entry.phonetic,
      translation: item.entry.translation,
      aiMeaning: source ? this.state.aiMap[contextKey(source)]?.meaning : undefined,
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

  grade = async (lemma:string, value:'again'|'hard'|'good'|'easy') => {
    const videoId=this.state.videoId;
    await gradeWord(lemma, value, videoId ?? undefined);
    if (videoId === this.state.videoId) await this.refreshDue();
  };

  explainAllWithAI = () => this.explain(this.state.items.slice(0,60));
  explainSingleWithAI = (item: VideoVocabItem, occ?: WordOccurrence) => this.explain([item],occ);

  private async explain(items:VideoVocabItem[], selected?:WordOccurrence) {
    const { videoId, settings, track } = this.state;
    if (!videoId || !track || items.length===0) return;
    const token = ++this.aiSerial;
    const sources = items.map(it => ({
      lemma:it.lemma, surface:selected?.surface ?? it.sampleSurface,
      sentence:selected?.sentence ?? it.sampleSentence, fallbackMeaning:it.entry.translation,
    }));
    this.setState({ aiSingleLoadingLemma:selected?.lemma ?? null, aiBatchLoading:!selected, aiNotice:null });
    try {
      const result = await explainWordsWithAI(videoId,sources,settings.ai);
      if (this.state.track !== track) return;
      const aiMap = {...this.state.aiMap, ...result};
      const count=sources.filter(src=>aiMap[contextKey(src)]).length;
      this.setState({aiMap, aiNotice: '本次已解析 ' + count + ' / ' + sources.length + ' 条原句'});
      this.recomputeVocabulary();
      const matches = this.state.savedWords.flatMap(w => {
        const c = w.contexts.find(ctx => ctx.videoId===videoId);
        const source = c && sources.find(src => src.lemma===w.lemma && src.sentence===c.sentence);
        if (!source || !c) return [];
        return [{...c,lemma:w.lemma,aiMeaning:aiMap[contextKey(source)]?.meaning}];
      });
      if (matches.length) await recordSavedWordEncounters(matches);
    } catch (e) {
      if (this.state.track === track) this.setState({aiNotice:e instanceof Error ? e.message : '精析失败'});
    } finally {
      if (token === this.aiSerial) this.setState({aiBatchLoading:false,aiSingleLoadingLemma:null});
    }
  }

  openOptions = (tab?:string) => {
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
      key={s.videoId}
      allItems={s.allItems} known={s.knownWords} recentlyKnown={s.recentlyKnown} aiMap={s.aiMap}
      watched={s.watched} ended={s.ended} durationMs={s.durationMs} due={s.due}
      initialKnown={s.initialKnown} initialSaved={s.initialSaved} repeated={s.repeated}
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
      onSeek={store.seekFromCard}
      onPlayClip={store.playClip}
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
  if (s.isAd || (s.status !== 'ready' && !s.positioningMode)) return null;
  return (
    <FloatingStrip
      due={s.due} onGrade={store.grade} aiMap={s.aiMap}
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
      store.leaveVideo();
    }

    function ensureMountedOnWatchPage() {
      // 1. Mount Right Sidebar above #related inside #secondary-inner
      const secondaryInner =
        document.querySelector('ytd-watch-flexy #secondary-inner') ||
        document.querySelector('#secondary-inner') ||
        document.querySelector('#secondary') ||
        document.querySelector('ytd-watch-flexy #below');

      if (sidebarHost && secondaryInner && sidebarHost.parentElement !== secondaryInner) {
        secondaryInner.prepend(sidebarHost);
      }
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
      store.attachVideoElement(video);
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
