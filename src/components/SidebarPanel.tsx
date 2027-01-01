import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Layers,
  Moon,
  Palette,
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
import { resolveSentenceHighlightVisuals } from '../lib/appearance';
import {
  EXAM_WORDLIST_OPTIONS,
  isExcludeShadowingTargets,
  LEVEL_PRESET_OPTIONS,
  WORDLIST_EXCLUDE_OPTIONS,
} from '../lib/constants';
import type {
  AIWordExplanation,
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
import { OverlayModeMenu } from './OverlayModeMenu';
import { WordCard } from './WordCard';

export type PanelStatus = 'loading' | 'ad_waiting' | 'ready' | 'no_english' | 'error';

interface SidebarPanelProps {
  status: PanelStatus;
  isAdPlaying?: boolean;
  errorMessage?: string;
  track: SubtitleTrackResult | null;
  items: VideoVocabItem[];
  timeline: WordOccurrence[];
  currentTimeMs: number;
  settings: UserSettings;
  isDark: boolean;
  savedLemmas: Set<string>;
  aiMap?: Record<string, AIWordExplanation>;
  aiBatchLoading: boolean;
  aiSingleLoadingLemma: string | null;
  aiNotice?: string | null;
  positioningMode: boolean;
  onTogglePositioningMode: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onRefresh: () => void;
  onSeek: (startMs: number) => void;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem, occ?: WordOccurrence) => void;
  onAIExplainAll: () => void;
  onAIExplainSingle: (item: VideoVocabItem, occ?: WordOccurrence) => void;
  onOpenOptions: (tab?: string) => void;
}

const PREVIEW_PAGE_SIZE = 5;

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  auto: 'light',
  light: 'dark',
  dark: 'auto',
};

const THEME_TITLE: Record<ThemePreference, string> = {
  auto: '主题：跟随网页（点击切浅色）',
  light: '主题：浅色模式（点击切深色）',
  dark: '主题：深色模式（点击跟随网页）',
};

export const SidebarPanel: React.FC<SidebarPanelProps> = ({
  status,
  isAdPlaying = false,
  errorMessage,
  track,
  items,
  timeline,
  currentTimeMs,
  settings,
  isDark,
  savedLemmas,
  aiMap,
  aiBatchLoading,
  aiSingleLoadingLemma,
  aiNotice,
  positioningMode,
  onTogglePositioningMode,
  onUpdateSettings,
  onRefresh,
  onSeek,
  onMarkKnown,
  onToggleSave,
  onAIExplainAll,
  onAIExplainSingle,
  onOpenOptions,
}) => {
  const [activeTab, setActiveTab] = useState<SidebarTab>('preview');
  const [showFilters, setShowFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [previewPage, setPreviewPage] = useState(1);
  const [autoFollow, setAutoFollow] = useState(true);

  const previewListRef = useRef<HTMLDivElement | null>(null);
  const timelineContainerRef = useRef<HTMLDivElement | null>(null);
  const activeItemRef = useRef<HTMLDivElement | null>(null);
  const userScrollTimerRef = useRef<number | null>(null);
  const isProgrammaticScrollRef = useRef(false);

  const aiEnabled = isAIConfigured(settings.ai);

  const sentenceHighlightVisuals = useMemo(
    () => resolveSentenceHighlightVisuals(settings.appearance.sentenceHighlight, isDark),
    [settings.appearance.sentenceHighlight, isDark],
  );

  const itemByLemma = useMemo(() => {
    const map = new Map<string, VideoVocabItem>();
    for (const it of items) map.set(it.lemma, it);
    return map;
  }, [items]);

  const filteredPreviewItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.lemma.includes(q) ||
        it.entry.translation.toLowerCase().includes(q) ||
        (it.aiExplanation?.meaning.toLowerCase().includes(q) ?? false),
    );
  }, [items, searchQuery]);

  const previewTotalPages = Math.max(
    1,
    Math.ceil(filteredPreviewItems.length / PREVIEW_PAGE_SIZE),
  );
  const currentPreviewPage = Math.min(previewPage, previewTotalPages);

  const paginatedPreviewItems = useMemo(() => {
    const start = (currentPreviewPage - 1) * PREVIEW_PAGE_SIZE;
    return filteredPreviewItems.slice(start, start + PREVIEW_PAGE_SIZE);
  }, [filteredPreviewItems, currentPreviewPage]);

  useEffect(() => {
    setPreviewPage(1);
    previewListRef.current?.scrollTo({ top: 0 });
  }, [searchQuery, settings.sortMode, settings.filterMode, settings.levelPreset, track?.videoId]);

  useEffect(() => {
    if (previewPage > previewTotalPages) {
      setPreviewPage(previewTotalPages);
    }
  }, [previewPage, previewTotalPages]);

  const goToPreviewPage = (nextPage: number) => {
    const clamped = Math.max(1, Math.min(previewTotalPages, nextPage));
    if (clamped === currentPreviewPage) return;
    setPreviewPage(clamped);
    previewListRef.current?.scrollTo({ top: 0 });
  };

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

  // Auto-scroll timeline cleanly when active word changes
  useEffect(() => {
    if (activeTab !== 'timeline' || !autoFollow) return;
    const container = timelineContainerRef.current;
    const targetEl = activeItemRef.current;
    if (!container || !targetEl) return;

    isProgrammaticScrollRef.current = true;
    const topOffset = targetEl.offsetTop - container.offsetTop - 52;
    container.scrollTo({
      top: Math.max(0, topOffset),
      behavior: 'smooth',
    });
    window.setTimeout(() => {
      isProgrammaticScrollRef.current = false;
    }, 450);
  }, [activeTimelineIdx, activeTab, autoFollow]);

  const handleTimelineScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    if (autoFollow) {
      setAutoFollow(false);
    }
    if (userScrollTimerRef.current) {
      window.clearTimeout(userScrollTimerRef.current);
    }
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
        <div className="mb-3 rounded-2xl border border-black/[0.06] bg-[#f8f9fa] dark:bg-[#161616] dark:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between gap-2">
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
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-white/[0.08] transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenOptions()}
              title="打开生词本与设置"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-white/[0.08] transition-colors"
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
      <div className="mb-3 rounded-2xl border border-black/[0.06] bg-[#f8f9fa] text-slate-900 overflow-hidden dark:bg-[#161616] dark:border-white/[0.08] dark:text-zinc-100 transition-colors">
        {/* Top Brand Header */}
        <div className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-black/[0.06] dark:border-white/[0.07]">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-rose-500 to-violet-600 text-white text-[12px] font-black flex items-center justify-center shadow-sm shrink-0">
              T
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-white">
                  TubeLex
                </span>
                {status === 'ready' && isAdPlaying && (
                  <span
                    title="广告播放中，已自动暂停播放器叠加层"
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/[0.15] text-amber-700 dark:text-amber-300"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                    广告中
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Header Toolbar Icons */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ accent: settings.accent === 'us' ? 'uk' : 'us' })
              }
              title="切换美音 / 英音"
              className="inline-flex items-center gap-0.5 px-1.5 py-1 rounded-lg text-[10.5px] font-semibold text-slate-600 hover:bg-black/[0.06] dark:text-zinc-300 dark:hover:bg-white/[0.08] transition-colors"
            >
              <Volume2 className="w-3 h-3" />
              {settings.accent === 'uk' ? 'UK' : 'US'}
            </button>
            <OverlayModeMenu
              mode={settings.playerOverlayMode}
              inlineStyle={settings.inlineStyle}
              hideNativeCaptions={settings.inlineHideNativeCaptions}
              positioningMode={positioningMode}
              onUpdateSettings={onUpdateSettings}
              onTogglePositioningMode={onTogglePositioningMode}
              onOpenOptions={onOpenOptions}
            />
            <button
              type="button"
              onClick={() => onUpdateSettings({ theme: NEXT_THEME[settings.theme] })}
              title={THEME_TITLE[settings.theme]}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
            >
              {themeIcon}
            </button>
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              title="生词筛选设置"
              className={`p-1.5 rounded-lg transition-colors ${
                showFilters
                  ? 'text-slate-900 bg-black/[0.07] dark:text-zinc-100 dark:bg-white/[0.1]'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenOptions()}
              title="打开生词本与完整设置"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ sidebarCollapsed: !settings.sidebarCollapsed })}
              title={settings.sidebarCollapsed ? '展开面板' : '折叠面板'}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
            >
              {settings.sidebarCollapsed ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Body */}
        {!settings.sidebarCollapsed && (
          <div>
            {/* Expandable Quick Filter Drawer */}
            {showFilters && (
              <div className="px-3.5 py-3 bg-black/[0.025] dark:bg-white/[0.025] border-b border-black/[0.06] dark:border-white/[0.07] space-y-2.5 animate-fade-in">
                {/* Player Overlay Mode Quick Switch */}
                <div className="pb-2.5 border-b border-slate-200/70 dark:border-white/[0.07] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-slate-600 dark:text-zinc-300">
                      播放器显示
                    </span>
                    <div className="inline-flex rounded-lg p-0.5 bg-slate-200/75 dark:bg-white/[0.07]">
                      {(
                        [
                          { id: 'inline', label: '行内注释' },
                          { id: 'floating', label: '悬浮词条' },
                          { id: 'off', label: '关闭' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => onUpdateSettings({ playerOverlayMode: m.id })}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all ${
                            settings.playerOverlayMode === m.id
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262d] dark:text-white'
                              : 'text-slate-600 dark:text-zinc-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {settings.playerOverlayMode === 'inline' && (
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <div className="inline-flex rounded-lg p-0.5 bg-slate-200/70 dark:bg-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ inlineStyle: 'ruby' })}
                          className={`px-2 py-0.5 rounded-md font-medium transition-all ${
                            settings.inlineStyle === 'ruby'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262d] dark:text-white'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          词顶注音
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateSettings({ inlineStyle: 'bracket' })}
                          className={`px-2 py-0.5 rounded-md font-medium transition-all ${
                            settings.inlineStyle === 'bracket'
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262d] dark:text-white'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          行内夹注
                        </button>
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-zinc-300 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={settings.inlineHideNativeCaptions}
                          onChange={(e) =>
                            onUpdateSettings({ inlineHideNativeCaptions: e.target.checked })
                          }
                          className="w-3.5 h-3.5 accent-slate-800 dark:accent-zinc-200 cursor-pointer"
                        />
                        <span>隐藏原生字幕</span>
                      </label>
                    </div>
                  )}

                  {settings.playerOverlayMode !== 'off' && (
                    <button
                      type="button"
                      onClick={() => onOpenOptions('appearance')}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-medium bg-white text-slate-700 hover:bg-black/[0.05] dark:bg-white/[0.07] dark:text-zinc-200 dark:hover:bg-white/[0.12] transition-colors"
                    >
                      <Palette className="w-3 h-3" />
                      自定义卡片大小 / 颜色 / 透明度
                    </button>
                  )}
                </div>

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
                          className={`px-2 py-1.5 rounded-lg text-[11.5px] font-medium transition-all ${
                            settings.levelPreset === opt.id
                              ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                              : 'bg-white text-slate-700 hover:bg-black/[0.04] dark:bg-[#212121] dark:text-zinc-300 dark:hover:bg-[#2a2a2a]'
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
                          <span className="font-mono font-semibold text-slate-800 dark:text-zinc-100">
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
                          className="w-full accent-slate-800 dark:accent-zinc-200 cursor-pointer"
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
                              className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-all ${
                                selected
                                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                  : 'bg-white text-slate-600 hover:bg-black/[0.04] dark:bg-[#212121] dark:text-zinc-300 dark:hover:bg-[#2a2a2a]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                      {settings.targetWordlists.includes('cet6') && (
                        <label className="mt-2 inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-zinc-300 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={settings.cet6Only}
                            onChange={(e) => onUpdateSettings({ cet6Only: e.target.checked })}
                            className="w-3.5 h-3.5 accent-slate-800 dark:accent-zinc-200 cursor-pointer"
                          />
                          <span>仅保留六级增量词（排除四级词）</span>
                        </label>
                      )}
                    </div>

                    <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.07] space-y-2">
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
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-medium transition-all ${
                              settings.wordlistExcludeLevel === opt.id
                                ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                : 'bg-white text-slate-700 hover:bg-black/[0.04] dark:bg-[#212121] dark:text-zinc-300 dark:hover:bg-[#2a2a2a]'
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
                            <span className="font-mono font-semibold text-slate-800 dark:text-zinc-100">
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
                            className="w-full accent-slate-800 dark:accent-zinc-200 cursor-pointer"
                          />
                        </div>
                      )}

                      {isExcludeShadowingTargets(
                        settings.targetWordlists,
                        settings.wordlistExcludeLevel,
                      ) && (
                        <p className="text-[11px] leading-snug text-slate-600 dark:text-zinc-300 bg-black/[0.04] dark:bg-white/[0.06] rounded-lg px-2 py-1.5">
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
                  <RefreshCw className="w-3.5 h-3.5 animate-spin text-slate-500 dark:text-zinc-400" />
                  <span>正在提取英文字幕并匹配离线词库…</span>
                </div>
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="h-20 rounded-xl bg-white/80 dark:bg-white/[0.05] animate-pulse"
                  />
                ))}
              </div>
            )}

            {/* Ad Waiting State */}
            {status === 'ad_waiting' && (
              <div className="p-5 text-center space-y-2.5">
                <div className="inline-flex items-center justify-center gap-2 text-[12.5px] font-medium text-amber-700 dark:text-amber-300">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
                  <span>广告播放中，正片开始后自动加载字幕…</span>
                </div>
                <p className="text-[11.5px] text-slate-400 dark:text-zinc-500">
                  跳过或结束广告后将自动恢复，无需手动刷新
                </p>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11.5px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200/80 dark:text-zinc-300 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] transition-colors"
                >
                  <RefreshCw className="w-3 h-3" />
                  立即重试
                </button>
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
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  重新提取
                </button>
              </div>
            )}

            {/* Ready State */}
            {status === 'ready' && (
              <div>
                {/* Segmented Tabs */}
                <div className="px-3 pt-2.5 pb-2 border-b border-black/[0.05] dark:border-white/[0.06] flex items-center gap-1.5">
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
                            : 'text-slate-600 hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-200'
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
                  <div className="mx-3 mt-2 px-2.5 py-1.5 rounded-lg text-[11.5px] bg-white text-slate-700 dark:bg-white/[0.06] dark:text-zinc-200">
                    {aiNotice}
                  </div>
                )}

                {/* TAB 1: PRE-WATCH LIST */}
                {activeTab === 'preview' && (
                  <div>
                    {/* Search + Sort + Optional AI Batch Button */}
                    <div className="px-3 py-2 flex items-center gap-1.5 border-b border-black/[0.05] dark:border-white/[0.06]">
                      <div className="relative flex-1">
                        <Search className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="搜索本片生词或释义…"
                          className="w-full pl-8 pr-2.5 py-1.5 rounded-lg text-[12px] bg-white dark:bg-white/[0.06] text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-black/[0.06] dark:border-white/[0.08] focus:border-slate-400/70 dark:focus:border-white/25 focus:outline-none"
                        />
                      </div>
                      <select
                        value={settings.sortMode}
                        onChange={(e) =>
                          onUpdateSettings({ sortMode: e.target.value as SortMode })
                        }
                        title="排序方式"
                        className="px-2 py-1.5 rounded-lg text-[11.5px] font-medium bg-white dark:bg-[#212121] text-slate-700 dark:text-zinc-200 border border-black/[0.06] dark:border-white/[0.08] focus:border-slate-400/70 dark:focus:border-white/25 focus:outline-none cursor-pointer"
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
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 disabled:opacity-50 shrink-0 transition-colors"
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
                            ? '当前难度下没有筛出生词，词汇量很强！'
                            : '没有匹配搜索条件的生词'}
                        </p>
                        {items.length === 0 && (
                          <button
                            type="button"
                            onClick={() => setShowFilters(true)}
                            className="text-[12px] font-semibold text-slate-800 dark:text-zinc-200 hover:underline"
                          >
                            调低筛选门槛或切换目标考纲
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <div
                          ref={previewListRef}
                          className="tl-scroll max-h-[480px] overflow-y-auto p-3 space-y-2.5"
                        >
                          {paginatedPreviewItems.map((item) => (
                            <WordCard
                              key={item.lemma}
                              item={item}
                              accent={settings.accent}
                              isSaved={savedLemmas.has(item.lemma)}
                              aiMap={aiMap}
                              aiEnabled={aiEnabled}
                              aiLoading={aiSingleLoadingLemma === item.lemma}
                              highlightVisuals={sentenceHighlightVisuals}
                              onSeek={onSeek}
                              onMarkKnown={onMarkKnown}
                              onToggleSave={onToggleSave}
                              onAIExplainSingle={onAIExplainSingle}
                            />
                          ))}
                        </div>

                        {/* Pagination Bar */}
                        <div className="px-3 py-2 border-t border-black/[0.05] dark:border-white/[0.06] flex items-center justify-between gap-2 text-[11.5px] text-slate-500 dark:text-zinc-400">
                          <span className="tabular-nums">
                            共 {filteredPreviewItems.length} 词
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={currentPreviewPage <= 1}
                              onClick={() => goToPreviewPage(currentPreviewPage - 1)}
                              title="上一页"
                              aria-label="上一页"
                              className="p-1 rounded-md text-slate-600 hover:bg-black/[0.06] disabled:opacity-35 disabled:pointer-events-none dark:text-zinc-300 dark:hover:bg-white/[0.08] transition-colors"
                            >
                              <ChevronLeft className="w-3.5 h-3.5" />
                            </button>
                            <span className="px-1.5 font-medium tabular-nums text-slate-700 dark:text-zinc-200">
                              第 {currentPreviewPage} / {previewTotalPages} 页
                            </span>
                            <button
                              type="button"
                              disabled={currentPreviewPage >= previewTotalPages}
                              onClick={() => goToPreviewPage(currentPreviewPage + 1)}
                              title="下一页"
                              aria-label="下一页"
                              className="p-1 rounded-md text-slate-600 hover:bg-black/[0.06] disabled:opacity-35 disabled:pointer-events-none dark:text-zinc-300 dark:hover:bg-white/[0.08] transition-colors"
                            >
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* TAB 2: LIVE SYNCHRONIZED TIMELINE */}
                {activeTab === 'timeline' && (
                  <div className="relative">
                    {timeline.length === 0 ? (
                      <div className="py-10 px-4 text-center text-[12.5px] text-slate-500 dark:text-zinc-400">
                        暂无时间轴生词，可在右上角筛选设置调整门槛
                      </div>
                    ) : (
                      <>
                        <div
                          ref={timelineContainerRef}
                          onScroll={handleTimelineScroll}
                          className="tl-scroll max-h-[480px] overflow-y-auto p-3 space-y-2.5"
                        >
                          {timeline.map((occ, idx) => {
                            const item = itemByLemma.get(occ.lemma);
                            if (!item) return null;
                            const isActive = idx === activeTimelineIdx;
                            const isUpcoming = upcomingIndices.has(idx);
                            // Scroll anchor targets active item, or first upcoming if nothing active yet
                            const isAnchor =
                              isActive || (activeTimelineIdx === -1 && idx === Array.from(upcomingIndices)[0]);

                            return (
                              <div key={occ.id} ref={isAnchor ? activeItemRef : undefined}>
                                <WordCard
                                  item={item}
                                  occurrence={occ}
                                  accent={settings.accent}
                                  isSaved={savedLemmas.has(item.lemma)}
                                  isActive={isActive}
                                  isUpcoming={isUpcoming}
                                  aiMap={aiMap}
                                  aiEnabled={aiEnabled}
                                  aiLoading={aiSingleLoadingLemma === item.lemma}
                                  highlightVisuals={sentenceHighlightVisuals}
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
                    items={items}
                    accent={settings.accent}
                    savedLemmas={savedLemmas}
                    highlightVisuals={sentenceHighlightVisuals}
                    onMarkKnown={onMarkKnown}
                    onToggleSave={(it) => onToggleSave(it)}
                    onSeek={onSeek}
                    onFinishToWatch={() => setActiveTab('timeline')}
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
