import { WordWindow } from './WordWindow';
import { after, type Clip } from '../lib/playback';
import { exportSavedWordsToCSV, normalizeSavedWordRecord } from '../lib/storage';
import type { AIWordExplanation } from '../lib/types';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Layers,
  Moon,
  Move,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Monitor,
  Volume2,
} from 'lucide-react';
import { isAIConfigured } from '../lib/ai';
import {
  EXAM_WORDLIST_OPTIONS,
  FLOATING_SCALE,
  isExcludeShadowingTargets,
  LEVEL_PRESET_OPTIONS,
  WORDLIST_EXCLUDE_OPTIONS,
} from '../lib/constants';
import type {
  ExamTag,
  SidebarTab,
  SortMode,
  SubtitleTrackResult,
  ThemePreference,
  UserSettings,
  VideoVocabItem,
  WordOccurrence,
} from '../lib/types';
import { FlashcardView } from './FlashcardView';
import { WordCard } from './WordCard';

export type PanelStatus = 'loading' | 'ready' | 'no_english' | 'error';

const keyByLemma = (i: VideoVocabItem) => i.lemma;
const TimelineWordCard = React.memo(WordCard);
interface SidebarPanelProps {
  allItems: VideoVocabItem[];
  aiMap: Record<string,AIWordExplanation>;
  known: Set<string>; recentlyKnown:string|null;
  initialSaved:Set<string>; initialKnown:Set<string>; repeated:Set<string>;
  watched:Set<string>; due:Set<string>; ended:boolean; durationMs:number;
  status: PanelStatus;
  errorMessage?: string;
  track: SubtitleTrackResult | null;
  items: VideoVocabItem[];
  timeline: WordOccurrence[];
  currentTimeMs: number;
  settings: UserSettings;
  isDark: boolean;
  savedLemmas: Set<string>;
  aiBatchLoading: boolean;
  aiSingleLoadingLemma: string | null;
  aiNotice?: string | null;
  positioningMode: boolean;
  onTogglePositioningMode: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onRefresh: () => void;
  onSeek: (startMs: number) => void;
  onPlayClip: (clip: Clip) => void;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem, occ?: WordOccurrence) => void;
  onAIExplainAll: () => void;
  onAIExplainSingle: (item: VideoVocabItem,occ?:WordOccurrence) => void;
  onOpenOptions: (tab?:string) => void;
}

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  auto: 'light',
  light: 'dark',
  dark: 'auto',
};

const THEME_TITLE: Record<ThemePreference, string> = {
  auto: '主题：跟随 YouTube（点击切浅色）',
  light: '主题：浅色模式（点击切深色）',
  dark: '主题：深色模式（点击跟随 YouTube）',
};

export const SidebarPanel: React.FC<SidebarPanelProps> = ({
  allItems,aiMap,known,recentlyKnown,initialSaved,initialKnown,repeated,watched,due,ended,durationMs,
  status,
  errorMessage,
  track,
  items,
  timeline,
  currentTimeMs,
  settings,
  isDark,
  savedLemmas,
  aiBatchLoading,
  aiSingleLoadingLemma,
  aiNotice,
  positioningMode,
  onTogglePositioningMode,
  onUpdateSettings,
  onRefresh,
  onSeek,
  onPlayClip,
  onMarkKnown,
  onToggleSave,
  onAIExplainAll,
  onAIExplainSingle,
  onOpenOptions,
}) => {
  const [activeTab, setActiveTab] = useState<SidebarTab>('preview');
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [rate, setRate] = useState(1);
  const [repeat, setRepeat] = useState(1);
  const cues = track?.cues ?? [];
  const currentCue = Math.max(0, after(cues, currentTimeMs) - 1);
  const listen = (delta: number) => {
    const cue = cues[currentCue + delta];
    if (cue) onPlayClip({ startMs:cue.startMs, endMs:cue.endMs, rate, repeat });
  };
  const [autoFollow, setAutoFollow] = useState(true);

  const timelineContainerRef = useRef<HTMLDivElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);

  const [scope, setScope] = useState<'learn'|'all'|'phrases'|'saved'>('learn');
  const aiEnabled = isAIConfigured(settings.ai);
  const itemByLemma = useMemo(() => new Map(items.map(i=>[i.lemma,i])),[items]);
  const flashItems = useMemo(() => [...items].sort((a,b)=>Number(due.has(b.lemma))-Number(due.has(a.lemma)) || b.count-a.count),[items,due]);
  const stats = useMemo(() => {
    const cues=track?.cues ?? [];
    const minutes=Math.max(1/60,(durationMs || cues[cues.length-1]?.endMs || 0)/60000);
    const wpm=cues.reduce((n,c)=>n+c.text.split(/\s+/).length,0)/minutes;
    const phrases=allItems.filter(i=>i.lemma.includes(' '));
    const saved=allItems.filter(i=>savedLemmas.has(i.lemma));
    const familiar=allItems.filter(i=>known.has(i.lemma)).length;
    const basic=allItems.filter(i=>!known.has(i.lemma)&&!itemByLemma.has(i.lemma)).length;
    const density=items.length/minutes;
    const score=density+items.filter(i=>i.lemma.includes(' ')).length/minutes*.5+Math.max(0,wpm-145)/65;
    const level=score<1?'轻松':score<2.5?'适中':score<5?'较难':'挑战';
    // 单词已经由引擎筛选。始终开放的短语中只计入符合所选考纲的条目。
    const examHits = allItems.length - phrases.length + phrases.filter(i =>
      i.entry.tags.some(tag => settings.targetWordlists.includes(tag) &&
        !(tag === 'cet6' && settings.cet6Only && i.entry.tags.includes('cet4')))).length;
    return {phrases, saved, familiar,basic,level,density,minutes,wpm,examHits};
  },[allItems,items,track,durationMs,savedLemmas,known,itemByLemma,settings.targetWordlists,settings.cet6Only]);
  const filteredPreviewItems = useMemo(()=>{
    const list=scope==='all'?allItems:scope==='phrases'?stats.phrases:scope==='saved'?stats.saved:items;
    const q=searchQuery.toLowerCase().trim();
    if(!q) return list;
    return list.filter(it=>it.lemma.includes(q) || it.entry.translation.toLowerCase().includes(q) ||
      it.occurrences.some(o=>o.surface.toLowerCase().includes(q)) || it.aiExplanation?.meaning.toLowerCase().includes(q));
  },[scope,searchQuery,stats,items,allItems]);

  // Determine current active index & upcoming indices in timeline
  const { activeTimelineIdx, upcomingIndices } = useMemo(() => {
    if (timeline.length === 0) return { activeTimelineIdx: -1, upcomingIndices: new Set<number>() };
    let activeIdx = -1;
    // Find latest occurrence whose startMs <= currentTimeMs + 350ms
    for (let i = 0; i < timeline.length; i++) {
      const occ = timeline[i];
      if (!occ) continue;
      if (occ.startMs <= currentTimeMs + 350) {
        if (currentTimeMs <= Math.max(occ.endMs + 2200, occ.startMs + settings.floatingLingerMs)) {
          activeIdx = i;
        }
      } else {
        break;
      }
    }

    // Next 1-2 upcoming words after currentTimeMs
    const upcoming = new Set<number>();
    for (let i = 0; i < timeline.length && upcoming.size < 2; i++) {
      const occ = timeline[i];
      if (i > activeIdx && occ && occ.startMs > currentTimeMs + 350) {
        upcoming.add(i);
      }
    }
    return { activeTimelineIdx: activeIdx, upcomingIndices: upcoming };
  }, [timeline, currentTimeMs, settings.floatingLingerMs]);

  // The upcoming anchor can also change when seeking from one silent gap to another.
  const anchorIdx = activeTimelineIdx === -1 ? upcomingIndices.values().next().value : activeTimelineIdx;
  useEffect(() => {
    if (activeTab !== 'timeline' || !autoFollow) return;
    const container = timelineContainerRef.current;
    const targetEl = activeItemRef.current;
    if (!container || !targetEl) return;

    const topOffset = targetEl.offsetTop - container.offsetTop - 52;
    container.scrollTo({
      top: Math.max(0, topOffset),
      behavior: 'smooth',
    });
  }, [anchorIdx, activeTab, autoFollow, timeline]);

  // A long smooth scroll can outlast a timeout. Only manual input suspends follow.
  const handleTimelineScroll = () => setAutoFollow(false);

  const watch = () => {
    setActiveTab('timeline');
    const video=document.querySelector<HTMLVideoElement>('video.html5-main-video');
    if(video?.ended) video.currentTime=0;
    void video?.play().catch(()=>{});
  };
  const preview = () => {
    document.querySelector<HTMLVideoElement>('video.html5-main-video')?.pause();
    setActiveTab('flashcard');
  };
  const summary=ended ? [...watched] : [];
  const exportVideo = () => {
    const records=allItems.map(it=>normalizeSavedWordRecord({
      lemma:it.lemma,phonetic:it.entry.phonetic,translation:it.entry.translation,tags:it.entry.tags,
      videoId:track?.videoId, videoTitle:track?.videoTitle, sentence:it.sampleSentence, timestampSec:it.firstStartMs/1000,
      aiMeaning:it.aiExplanation?.meaning,
    }));
    const url=URL.createObjectURL(new Blob([exportSavedWordsToCSV(records)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=url; a.download='TubeLex-'+track?.videoId+'.csv'; a.click();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  };

  const toggleExamWordlist = (tag: ExamTag) => {
    const exists = settings.targetWordlists.includes(tag);
    const next = exists
      ? settings.targetWordlists.filter((t) => t !== tag)
      : [...settings.targetWordlists, tag];
    onUpdateSettings({ targetWordlists: next });
  };

  const themeIcon =
    settings.theme === 'dark' ? (
      <Moon className="w-3.5 h-3.5" />
    ) : settings.theme === 'light' ? (
      <Sun className="w-3.5 h-3.5" />
    ) : (
      <Monitor className="w-3.5 h-3.5" />
    );

  // Silent minimal bar when video has no English subtitles
  if (status === 'no_english') {
    return (
      <div className={isDark ? 'dark' : ''}>
        <div className="mb-3 rounded-2xl border border-slate-200/80 bg-white/95 dark:bg-[#161619] dark:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-5 h-5 rounded-md bg-gradient-to-br from-rose-500 to-violet-600 text-white text-[11px] font-bold flex items-center justify-center shrink-0">
              T
            </span>
            <span className="text-[12.5px] text-slate-500 dark:text-zinc-400 truncate">
              TubeLex · 本视频暂无英文字幕
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onRefresh}
              title="重新检测字幕"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-white/[0.06] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={()=>onOpenOptions()}
              title="打开生词本与设置"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-white/[0.06] transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={isDark ? 'dark' : ''} style={{ colorScheme: isDark ? 'dark' : 'light' }}>
      <div className="mb-3 rounded-2xl border border-slate-200/90 bg-white text-slate-900 shadow-sm overflow-hidden dark:bg-[#16161a] dark:border-white/[0.09] dark:text-zinc-100 transition-colors">
        {/* Top Brand Header */}
        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-1.5 bg-gradient-to-r from-slate-50/90 via-white to-rose-50/40 dark:from-[#1b1b20] dark:via-[#18181c] dark:to-rose-950/20 border-b border-slate-200/70 dark:border-white/[0.07]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-violet-600 text-white text-[12px] font-black flex items-center justify-center shadow-sm shrink-0">
              T
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-white">
                  TubeLex
                </span>
                {status === 'ready' && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full whitespace-nowrap text-[10.5px] font-semibold bg-rose-500/[0.12] text-rose-600 dark:bg-rose-500/20 dark:text-rose-300">
                    {items.length} 项
                  </span>
                )}
                {track && (
                  <span
                    className={`hidden sm:inline-flex whitespace-nowrap items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                      track.isAutoGenerated
                        ? 'bg-amber-500/[0.12] text-amber-700 dark:text-amber-300'
                        : 'bg-emerald-500/[0.12] text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {track.isAutoGenerated ? 'ASR' : '人工'}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Header Toolbar Icons */}
          <div className="flex items-center gap-0.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ accent: settings.accent === 'us' ? 'uk' : 'us' })
              }
              title="切换美音 / 英音"
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg text-[10.5px] font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08] transition-colors"
            >
              <Volume2 className="w-3 h-3" />
              {settings.accent === 'uk' ? 'UK' : 'US'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ floatingEnabled: !settings.floatingEnabled })}
              title={settings.floatingEnabled ? '隐藏播放器悬浮生词条' : '显示播放器悬浮生词条'}
              className={`p-1.5 rounded-lg transition-colors ${
                settings.floatingEnabled
                  ? 'text-rose-600 bg-rose-50 dark:text-rose-300 dark:bg-rose-500/15'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]'
              }`}
            >
              {settings.floatingEnabled ? (
                <Eye className="w-3.5 h-3.5" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={onTogglePositioningMode}
              title={positioningMode ? '完成悬浮窗位置调整' : '在视频画面上拖动调整悬浮窗位置'}
              className={`p-1.5 rounded-lg transition-colors ${
                positioningMode
                  ? 'text-white bg-rose-500 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Move className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: NEXT_THEME[settings.theme] })}
              title={THEME_TITLE[settings.theme]}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
            >
              {themeIcon}
            </button>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              title="生词筛选设置"
              className={`p-1.5 rounded-lg transition-colors ${
                showFilters
                  ? 'text-indigo-600 bg-indigo-50 dark:text-indigo-300 dark:bg-indigo-500/15'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={()=>onOpenOptions()}
              title="打开生词本与完整设置"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ sidebarCollapsed: !settings.sidebarCollapsed })}
              title={settings.sidebarCollapsed ? '展开面板' : '折叠面板'}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.06] transition-colors"
            >
              {settings.sidebarCollapsed ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronUp className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Body */}
        {!settings.sidebarCollapsed && (
          <div>
            {/* Expandable Quick Filter Drawer */}
            {showFilters && (
              <div className="px-3.5 py-3 bg-slate-50/90 dark:bg-[#121215] border-b border-slate-200/70 dark:border-white/[0.07] space-y-2.5 animate-fade-in">
                <details className="rounded-xl bg-white dark:bg-white/[.06] border border-slate-200 dark:border-white/10 text-[12px]">
                  <summary className="cursor-pointer px-3 py-2 font-medium">
                    悬浮词卡 · {settings.floatingMode==='word'?'仅英文':'英文加短释'} · {settings.floatingLingerMs/1000} 秒
                  </summary>
                  <div className="grid grid-cols-2 gap-2 px-3 pb-3">
                    <label>显示方式
                      <select aria-label="悬浮显示方式" className="block w-full bg-transparent border rounded-lg mt-1 px-1 py-1.5"
                        value={settings.floatingMode} onChange={e=>onUpdateSettings({floatingMode:e.target.value as UserSettings['floatingMode']})}>
                        <option value="compact">英文加短释</option><option value="word">仅英文</option>
                      </select>
                    </label>
                    <label>同屏上限
                      <select aria-label="悬浮同屏上限" className="block w-full bg-transparent border rounded-lg mt-1 px-1 py-1.5"
                        value={settings.floatingMaxCards} onChange={e=>onUpdateSettings({floatingMaxCards:Number(e.target.value)})}>
                        {[1,2,3,4].map(n=><option key={n} value={n}>{n} 张</option>)}
                      </select>
                    </label>
                    <label className="col-span-2 flex items-center justify-between gap-1">
                      显示时长
                      <input className="flex-1 min-w-0 mx-2 accent-rose-500" aria-label="悬浮显示时长" type="range" min={1000} max={12000} step={100}
                        value={settings.floatingLingerMs} onChange={e=>onUpdateSettings({floatingLingerMs:+e.target.value})}/>
                      <span className="w-14 text-right tabular-nums">{(settings.floatingLingerMs / 1000).toFixed(1)} 秒</span>
                    </label>
                    <label className="col-span-2 flex items-center justify-between gap-1">
                      词卡大小
                      <input className="flex-1 min-w-0 mx-2 accent-rose-500" type="range"
                        aria-label="词卡大小" aria-valuetext={`${settings.floatingScale}%`}
                        {...FLOATING_SCALE} value={settings.floatingScale}
                        onChange={e => onUpdateSettings({ floatingScale: e.currentTarget.valueAsNumber })} />
                      <span className="w-14 text-right tabular-nums">{settings.floatingScale}%</span>
                    </label>
                    <label className="col-span-2 flex items-center justify-between gap-1">
                      背景透明度
                      <input className="flex-1 min-w-0 mx-2 accent-rose-500" type="range"
                        aria-label="词卡背景透明度" aria-valuetext={`${settings.floatingTransparency}%`}
                        min={0} max={100} step={1} value={settings.floatingTransparency}
                        onChange={e => onUpdateSettings({ floatingTransparency: e.currentTarget.valueAsNumber })} />
                      <span className="w-14 text-right tabular-nums">{settings.floatingTransparency}%</span>
                    </label>
                    <label className="col-span-2 flex items-center gap-1.5">
                      <input type="checkbox" className="accent-rose-500" checked={settings.autoPauseOnHover}
                        onChange={e=>onUpdateSettings({autoPauseOnHover:e.target.checked})}/> 悬停时暂停视频
                    </label>
                    {settings.autoPauseOnHover && <label className="col-span-2 flex items-center justify-between gap-1">
                      暂停延迟
                      <input className="flex-1 min-w-0 mx-2 accent-rose-500" aria-label="悬浮暂停延迟" type="range" min={0} max={2000} step={100}
                        value={settings.hoverPauseDelayMs} onChange={e=>onUpdateSettings({hoverPauseDelayMs:+e.target.value})}/>
                      <span className="w-16 text-right tabular-nums">{settings.hoverPauseDelayMs?settings.hoverPauseDelayMs+' 毫秒':'立即'}</span>
                    </label>}
                  </div>
                </details>
                {/* Filter Mode Toggle */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-slate-600 dark:text-zinc-300">
                    筛选模式
                  </span>
                  <div className="inline-flex rounded-lg p-0.5 bg-slate-200/75 dark:bg-white/[0.07]">
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ filterMode: 'level' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                        settings.filterMode === 'level'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262d] dark:text-white'
                          : 'text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      按水平过滤
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ filterMode: 'wordlist' })}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-all ${
                        settings.filterMode === 'wordlist'
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262d] dark:text-white'
                          : 'text-slate-600 dark:text-zinc-400'
                      }`}
                    >
                      目标考纲词书
                    </button>
                  </div>
                </div>

                {settings.filterMode === 'level' ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1.5">
                      {LEVEL_PRESET_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => onUpdateSettings({ levelPreset: opt.id })}
                          title={opt.desc}
                          className={`px-2 py-1.5 rounded-lg text-[11.5px] font-medium border transition-all ${
                            settings.levelPreset === opt.id
                              ? 'bg-rose-500 text-white border-rose-500 shadow-sm'
                              : 'bg-white text-slate-700 border-slate-200/80 hover:border-slate-300 dark:bg-[#1c1c22] dark:text-zinc-300 dark:border-white/[0.08] dark:hover:border-white/20'
                          }`}
                        >
                          {opt.shortLabel}
                        </button>
                      ))}
                    </div>
                    {settings.levelPreset === 'custom' && (
                      <div className="pt-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                          <span>过滤前 N 高频常用词</span>
                          <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                            Top {settings.customFreqRank}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={1000}
                          max={20000}
                          step={500}
                          value={settings.customFreqRank}
                          onChange={(e) =>
                            onUpdateSettings({ customFreqRank: Number(e.target.value) })
                          }
                          className="w-full accent-rose-500 cursor-pointer"
                        />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1.5">
                        目标词书（多选）
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {EXAM_WORDLIST_OPTIONS.map((opt) => {
                          const selected = settings.targetWordlists.includes(opt.tag);
                          return (
                            <button
                              key={opt.tag}
                              type="button"
                              onClick={() => toggleExamWordlist(opt.tag)}
                              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition-all ${
                                selected
                                  ? 'bg-indigo-500 text-white border-indigo-500 shadow-sm'
                                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 dark:bg-[#1c1c22] dark:text-zinc-300 dark:border-white/[0.08]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                          排除基础词汇（滤除低阶重叠词）
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {WORDLIST_EXCLUDE_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => onUpdateSettings({ wordlistExcludeLevel: opt.id })}
                            title={opt.desc}
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition-all ${
                              settings.wordlistExcludeLevel === opt.id
                                ? 'bg-rose-500 text-white border-rose-500 shadow-sm'
                                : 'bg-white text-slate-700 border-slate-200/80 hover:border-slate-300 dark:bg-[#1c1c22] dark:text-zinc-300 dark:border-white/[0.08] dark:hover:border-white/20'
                            }`}
                          >
                            {opt.shortLabel}
                          </button>
                        ))}
                      </div>

                      {settings.wordlistExcludeLevel === 'custom' && (
                        <div className="pt-0.5">
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 mb-1">
                            <span>排除语料前 N 高频基础词</span>
                            <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                              Top {settings.wordlistExcludeFreqRank}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={500}
                            max={15000}
                            step={500}
                            value={settings.wordlistExcludeFreqRank}
                            onChange={(e) =>
                              onUpdateSettings({
                                wordlistExcludeFreqRank: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-500 cursor-pointer"
                          />
                        </div>
                      )}

                      {settings.targetWordlists.includes('cet6') && <label className="flex gap-2 text-[12px]">
                        <input type="checkbox" checked={settings.cet6Only} onChange={e=>onUpdateSettings({cet6Only:e.target.checked})}/> 六级仅看增量词</label>}
                      {isExcludeShadowingTargets(
                        settings.targetWordlists,
                        settings.wordlistExcludeLevel,
                      ) && (
                        <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/25 rounded-lg px-2 py-1.5">
                          当前排除范围已覆盖全部所选目标词书，建议调低排除档位（如「排中高考」）或勾选更高阶词书。
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Loading State */}
            {status === 'loading' && (
              <div className="p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-[12.5px] text-slate-500 dark:text-zinc-400">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-rose-500" />
                  <span>正在提取英文字幕并匹配离线词库…</span>
                </div>
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="h-20 rounded-xl bg-slate-100 dark:bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            )}

            {/* Error State */}
            {status === 'error' && (
              <div className="p-5 text-center space-y-2.5">
                <p className="text-[12.5px] text-slate-600 dark:text-zinc-400">
                  {errorMessage || '未能获取当前视频字幕'}
                </p>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold bg-rose-500 hover:bg-rose-600 text-white transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  重新提取
                </button>
              </div>
            )}

            {/* Ready State */}
            {status === 'ready' && (
              <div>
                <section className="mx-3 mt-3 rounded-xl bg-slate-50 px-3 py-2.5 text-[12px] text-slate-600 dark:bg-white/[0.05] dark:text-zinc-300">
                  <div className="flex justify-between items-center gap-2">
                    <strong className="text-[13px] text-slate-900 dark:text-white">{ended?'本片学习总结':'预计难度 · '+stats.level}</strong>
                    <span>{Math.ceil(stats.minutes)} 分钟 · {Math.round(stats.wpm)} 词/分钟</span>
                  </div>
                  {ended ? <p className="mt-1 leading-relaxed">实际遇到 {watched.size} 词条（含 {summary.filter(w=>w.includes(' ')).length} 个短语） · 新收藏 {stats.saved.filter(i=>!initialSaved.has(i.lemma)).length} · 新掌握 {allItems.filter(i=>known.has(i.lemma)&&!initialKnown.has(i.lemma)).length} · 跨视频重遇 {summary.filter(w=>repeated.has(w)).length} · 待复习 {summary.filter(w=>due.has(w)).length}</p> :
                    <p className="mt-1">{settings.filterMode==='wordlist' && <>考纲命中 {stats.examHits} · </>}每分钟 {stats.density<.1 && stats.density>0?'<0.1':stats.density.toFixed(1)} 个推荐 · 已掌握 {stats.familiar} · 基础词 {stats.basic}</p>}
                  <div className="mt-1.5 flex flex-wrap gap-3 font-semibold text-rose-600 dark:text-rose-300">
                    <button onClick={preview}>{ended?'复习本片重点':'先预习重点'}</button>
                    {ended ? <>{stats.phrases.length>0 && <button onClick={()=>{setActiveTab('preview');setScope('phrases');setSearchQuery('');}}>重点短语</button>}<button onClick={()=>onOpenOptions('video='+track?.videoId)}>本片生词本</button><button onClick={exportVideo}>导出本片 CSV</button></> :
                      <button onClick={watch}>直接观看</button>}
                  </div>
                </section>
                {recentlyKnown && known.has(recentlyKnown) && <div className="px-4 mt-2 text-[12px] text-emerald-600 dark:text-emerald-300">
                  已掌握 {recentlyKnown}　<button className="underline" onClick={()=>onMarkKnown(recentlyKnown)}>撤销</button></div>}
                {/* Segmented Tabs */}
                <div className="px-3 pt-2.5 pb-2 border-b border-slate-100 dark:border-white/[0.06] flex items-center gap-1.5">
                  {(
                    [
                      { id: 'preview', label: '看前生词', icon: BookOpen },
                      { id: 'timeline', label: '随播时间轴', icon: Clock },
                      { id: 'flashcard', label: '速刷卡片', icon: Layers },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-xl text-[12px] font-semibold transition-all ${
                          active
                            ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-zinc-950'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {/* Optional AI Notice Banner */}
                {aiNotice && (
                  <div className="mx-3 mt-2 px-2.5 py-1.5 rounded-lg text-[11.5px] bg-violet-50 text-violet-700 border border-violet-200/70 dark:bg-violet-500/15 dark:text-violet-200 dark:border-violet-500/25">
                    {aiNotice}
                  </div>
                )}

                {/* TAB 1: PRE-WATCH LIST */}
                {activeTab === 'preview' && (
                  <div>
                    <div className="grid grid-cols-4 gap-1 px-3 pt-2 text-[11px]">
                      {([['learn','推荐学习',items.length],['all','全部命中',allItems.length],['phrases','常用短语',stats.phrases.length],['saved','已收藏',stats.saved.length]] as const).map(([key,label,count])=>
                        <button key={key} aria-pressed={scope===key} onClick={()=>{setScope(key);setSearchQuery('');}} className={scope===key?'rounded-lg bg-rose-50 text-rose-600 py-1.5 dark:bg-rose-500/15 dark:text-rose-300':'py-1.5 text-slate-500 dark:text-zinc-400'}>
                          {label}<strong className="block text-[14px]">{count}</strong>
                        </button>)}
                    </div>
                    {/* Search + Sort + Optional AI Batch Button */}
                    <div className="px-3 py-2 flex items-center gap-1.5 border-b border-slate-100 dark:border-white/[0.05]">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="搜索本片生词或释义…"
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg text-[12px] bg-slate-100/90 dark:bg-white/[0.06] text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-transparent focus:border-rose-400/60 focus:outline-none"
                        />
                      </div>
                      <select
                        value={settings.sortMode}
                        onChange={(e) =>
                          onUpdateSettings({ sortMode: e.target.value as SortMode })
                        }
                        title="排序方式"
                        className="px-2 py-1.5 rounded-lg text-[11.5px] font-medium bg-slate-100/90 dark:bg-[#23232b] text-slate-700 dark:text-zinc-200 border border-slate-200/70 dark:border-white/10 focus:border-rose-400/60 focus:outline-none cursor-pointer"
                      >
                        <option
                          value="order"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          按出场
                        </option>
                        <option
                          value="frequency"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          按频次
                        </option>
                        <option
                          value="difficulty"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          按难度
                        </option>
                      </select>
                      {aiEnabled && items.length > 0 && (
                        <button
                          type="button"
                          disabled={aiBatchLoading}
                          onClick={onAIExplainAll}
                          title="调用自定义 AI 批量结合原句做语境消歧（按视频缓存）"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold bg-violet-600 hover:bg-violet-700 text-white shadow-sm disabled:opacity-50 shrink-0 transition-colors"
                        >
                          <Sparkles
                            className={`w-3.5 h-3.5 ${aiBatchLoading ? 'animate-spin' : ''}`}
                          />
                          {aiBatchLoading ? '精析中' : 'AI 精析'}
                        </button>
                      )}
                    </div>

                    {filteredPreviewItems.length === 0 ? (
                      <div className="py-10 px-4 text-center space-y-2">
                        <p className="text-[13px] font-medium text-slate-600 dark:text-zinc-300">
                          {items.length === 0
                            ? '当前筛选没有推荐词，试试全部命中'
                            : '此分类下暂无匹配的词条'}
                        </p>
                        {items.length === 0 && (
                          <button
                            type="button"
                            onClick={() => setShowFilters(true)}
                            className="text-[12px] font-semibold text-rose-600 dark:text-rose-400 hover:underline"
                          >
                            调低筛选门槛或切换目标考纲
                          </button>
                        )}
                      </div>
                    ) : (
                      <WordWindow rows={filteredPreviewItems} key={scope+searchQuery} rowKey={keyByLemma}
                        render={item=><WordCard item={item} accent={settings.accent} aiMap={aiMap} known={known.has(item.lemma)} isSaved={savedLemmas.has(item.lemma)}
                        aiEnabled={aiEnabled} aiLoading={aiSingleLoadingLemma === item.lemma}
                        onSeek={onSeek} onMarkKnown={onMarkKnown} onToggleSave={onToggleSave} onAIExplainSingle={onAIExplainSingle} />} />
                    )}
                  </div>
                )}

                {/* TAB 2: LIVE SYNCHRONIZED TIMELINE */}
                {activeTab === 'timeline' && (
                  <div className="relative">
                    {cues.length > 0 && <div className="mx-3 mt-2 px-2 py-2 rounded-xl bg-slate-50 dark:bg-white/[.05] text-[12px]">
                      <div className="flex flex-wrap items-center justify-between gap-1 [&>button]:p-1 [&>button]:font-semibold [&>button:disabled]:opacity-35">
                        <button onClick={()=>listen(-1)} disabled={!currentCue}>上一句</button>
                        <button onClick={()=>listen(0)} className="text-rose-600 dark:text-rose-300">重播本句</button>
                        <button onClick={()=>listen(1)} disabled={currentCue+1>=cues.length}>下一句</button>
                        <select aria-label="原句倍速" className="bg-transparent p-1" value={rate} onChange={e=>setRate(+e.target.value)}>
                          {[.5,.75,1,1.25,1.5,2].map(v=><option key={v} value={v}>{v}×</option>)}
                        </select>
                        <select aria-label="原句遍数" className="bg-transparent p-1" value={repeat} onChange={e=>setRepeat(+e.target.value)}>
                          {[1,2,3,5].map(v=><option key={v} value={v}>{v} 遍</option>)}
                        </select>
                      </div>
                      <p className="px-1 pt-1 leading-relaxed break-words text-slate-600 dark:text-zinc-300">{cues[currentCue]?.text}</p>
                    </div>}
                    {timeline.length === 0 ? (
                      <div className="py-10 px-4 text-center text-[12.5px] text-slate-500 dark:text-zinc-400">
                        暂无时间轴生词，可在右上角筛选设置调整门槛
                      </div>
                    ) : (
                      <>
                        <div
                          ref={timelineContainerRef}
                          onWheel={handleTimelineScroll}
                          onTouchMove={handleTimelineScroll}
                          onPointerDown={e => { if (e.target === e.currentTarget) handleTimelineScroll(); }}
                          className="tl-scroll max-h-[480px] overflow-y-auto p-3 space-y-2.5"
                        >
                          {timeline.map((occ, idx) => {
                            const item = itemByLemma.get(occ.lemma);
                            if (!item) return null;
                            const isActive = idx === activeTimelineIdx;
                            const isUpcoming = upcomingIndices.has(idx);
                            const isAnchor = idx === anchorIdx;

                            return (
                              <div key={occ.id} data-row={occ.id} ref={isAnchor ? activeItemRef : undefined}>
                                <TimelineWordCard
                                  item={item}
                                  occurrence={occ}
                                  aiMap={aiMap}
                                  known={known.has(item.lemma)}
                                  accent={settings.accent}
                                  isSaved={savedLemmas.has(item.lemma)}
                                  isActive={isActive}
                                  isUpcoming={isUpcoming}
                                  aiEnabled={aiEnabled}
                                  aiLoading={aiSingleLoadingLemma === item.lemma}
                                  onSeek={onSeek}
                                  onMarkKnown={onMarkKnown}
                                  onToggleSave={onToggleSave}
                                  onAIExplainSingle={onAIExplainSingle}
                                />
                              </div>
                            );
                          })}
                        </div>

                        {!autoFollow && (
                          <button
                            type="button"
                            onClick={() => setAutoFollow(true)}
                            className="absolute bottom-3 right-4 inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11.5px] font-semibold bg-slate-900/90 text-white dark:bg-white/95 dark:text-zinc-950 shadow-lg backdrop-blur hover:scale-105 transition-transform"
                          >
                            <ArrowDownToLine className="w-3.5 h-3.5" />
                            回到当前进度
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* TAB 3: PRE-WATCH FLASHCARDS */}
                {activeTab === 'flashcard' && (
                  <FlashcardView
                    items={flashItems}
                    accent={settings.accent}
                    savedLemmas={savedLemmas}
                    onMarkKnown={onMarkKnown}
                    onToggleSave={(it) => onToggleSave(it)}
                    onSeek={onSeek}
                    onFinishToWatch={watch}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
