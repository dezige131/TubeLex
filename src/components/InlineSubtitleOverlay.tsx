import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Layers, Sparkles, Star, Volume2, X } from 'lucide-react';
import { playPronunciation } from '../lib/audio';
import type { DictionaryEngine } from '../lib/dictionary';
import { annotateCueText, findActiveCue } from '../lib/inline-subtitle';
import type {
  AIWordExplanation,
  CaptionCue,
  DictEntry,
  InlineAnnotationStyle,
  UserSettings,
  VideoVocabItem,
  WordOccurrence,
} from '../lib/types';
import { ExamTagBadges } from './Badge';

interface InlineSubtitleOverlayProps {
  cues: CaptionCue[];
  dictEngine: DictionaryEngine | null;
  items: VideoVocabItem[];
  currentTimeMs: number;
  seekGeneration: number;
  settings: UserSettings;
  isDark: boolean;
  controlsVisible: boolean;
  savedLemmas: Set<string>;
  knownWords: Set<string>;
  aiMap: Record<string, AIWordExplanation>;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem, occ?: WordOccurrence) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onHoverPauseChange: (hovering: boolean) => void;
}

interface HoveredWordState {
  lemma: string;
  surface: string;
  entry: DictEntry;
  aiExplanation?: AIWordExplanation;
  anchorX: number;
  anchorBottom: number;
}

const POPOVER_HALF_WIDTH = 148;

export const InlineSubtitleOverlay: React.FC<InlineSubtitleOverlayProps> = ({
  cues,
  dictEngine,
  items,
  currentTimeMs,
  seekGeneration,
  settings,
  isDark,
  controlsVisible,
  savedLemmas,
  knownWords,
  aiMap,
  onMarkKnown,
  onToggleSave,
  onUpdateSettings,
  onHoverPauseChange,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const closePopoverTimerRef = useRef<number | null>(null);

  const [isBarHovered, setIsBarHovered] = useState(false);
  const [isPopoverHovered, setIsPopoverHovered] = useState(false);
  const [frozenCue, setFrozenCue] = useState<CaptionCue | null>(null);
  const [hoveredWord, setHoveredWord] = useState<HoveredWordState | null>(null);

  const itemByLemma = useMemo(() => {
    const map = new Map<string, VideoVocabItem>();
    for (const it of items) map.set(it.lemma, it);
    return map;
  }, [items]);

  const liveCue = useMemo(() => findActiveCue(cues, currentTimeMs), [cues, currentTimeMs]);

  const anyHovered = isBarHovered || isPopoverHovered || Boolean(hoveredWord);
  const activeCue = anyHovered && frozenCue ? frozenCue : liveCue;

  // Release frozen cue & popover cleanly on seek or track switch
  useEffect(() => {
    setFrozenCue(null);
    setHoveredWord(null);
  }, [seekGeneration, cues]);

  // Keep video paused while hovering either the subtitle bar or the anchored word popover
  useEffect(() => {
    onHoverPauseChange(anyHovered);
  }, [anyHovered, onHoverPauseChange]);

  // Always resume playback and clear timers on unmount (e.g. mode switched while hovered)
  useEffect(() => {
    return () => {
      if (closePopoverTimerRef.current) {
        window.clearTimeout(closePopoverTimerRef.current);
      }
      onHoverPauseChange(false);
    };
  }, [onHoverPauseChange]);

  // Close popover if its word was just marked known
  useEffect(() => {
    if (hoveredWord && knownWords.has(hoveredWord.lemma)) {
      setHoveredWord(null);
      setIsPopoverHovered(false);
    }
  }, [knownWords, hoveredWord]);

  const segments = useMemo(() => {
    if (!activeCue) return [];
    return annotateCueText(activeCue.text, dictEngine, settings, knownWords, aiMap);
  }, [activeCue, dictEngine, settings, knownWords, aiMap]);

  const cancelScheduledClose = () => {
    if (closePopoverTimerRef.current) {
      window.clearTimeout(closePopoverTimerRef.current);
      closePopoverTimerRef.current = null;
    }
  };

  const scheduleClosePopover = (delayMs = 170) => {
    cancelScheduledClose();
    closePopoverTimerRef.current = window.setTimeout(() => {
      setHoveredWord(null);
      setIsPopoverHovered(false);
    }, delayMs);
  };

  const handleBarMouseEnter = () => {
    cancelScheduledClose();
    if (!isBarHovered && liveCue) {
      setFrozenCue(liveCue);
    }
    setIsBarHovered(true);
  };

  const handleBarMouseLeave = () => {
    setIsBarHovered(false);
    scheduleClosePopover(170);
  };

  const handleWordEnter = (
    e: React.MouseEvent<HTMLElement>,
    lemma: string,
    surface: string,
    entry: DictEntry,
    aiExplanation?: AIWordExplanation,
  ) => {
    cancelScheduledClose();
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const wrapperRect = wrapper.getBoundingClientRect();
    const wordRect = e.currentTarget.getBoundingClientRect();

    const rawCenterX = wordRect.left + wordRect.width / 2 - wrapperRect.left;
    const minX = Math.min(POPOVER_HALF_WIDTH + 10, wrapperRect.width / 2);
    const maxX = Math.max(minX, wrapperRect.width - POPOVER_HALF_WIDTH - 10);
    const anchorX = Math.max(minX, Math.min(maxX, rawCenterX));
    const anchorBottom = Math.max(20, wrapperRect.bottom - wordRect.top + 10);

    if (liveCue && !frozenCue) {
      setFrozenCue(liveCue);
    }
    setHoveredWord({
      lemma,
      surface,
      entry,
      aiExplanation,
      anchorX,
      anchorBottom,
    });
  };

  const handleWordLeave = () => {
    scheduleClosePopover(170);
  };

  const swallowPlayerEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  const toggleInlineStyle = (style: InlineAnnotationStyle) => {
    onUpdateSettings({ inlineStyle: style });
  };

  const handleSaveHovered = () => {
    if (!hoveredWord || !activeCue) return;
    const existingItem = itemByLemma.get(hoveredWord.lemma);
    const occ: WordOccurrence = {
      id: `${hoveredWord.lemma}@${activeCue.startMs}@inline`,
      lemma: hoveredWord.lemma,
      surface: hoveredWord.surface,
      startMs: activeCue.startMs,
      endMs: activeCue.endMs,
      sentence: activeCue.text,
      cueIndex: activeCue.id,
    };
    const item: VideoVocabItem = existingItem ?? {
      lemma: hoveredWord.lemma,
      entry: hoveredWord.entry,
      occurrences: [occ],
      count: 1,
      firstStartMs: activeCue.startMs,
      sampleSentence: activeCue.text,
      sampleSurface: hoveredWord.surface,
      aiExplanation: hoveredWord.aiExplanation,
    };
    onToggleSave(item, occ);
  };

  if (!activeCue) {
    return null;
  }

  const isRuby = settings.inlineStyle !== 'bracket';
  const bottomOffset = controlsVisible
    ? 'clamp(58px, 11%, 92px)'
    : 'clamp(18px, 4.5%, 44px)';

  return (
    <div
      ref={wrapperRef}
      style={{ zIndex: 45, colorScheme: isDark ? 'dark' : 'light' }}
      className={`${isDark ? 'dark' : ''} tl-inline-stage pointer-events-none absolute inset-0 overflow-hidden select-none`}
    >
      {/* Anchored Hover Mini-Card above the hovered target word */}
      {hoveredWord && (
        <div
          onMouseEnter={() => {
            cancelScheduledClose();
            setIsPopoverHovered(true);
          }}
          onMouseLeave={() => {
            setIsPopoverHovered(false);
            scheduleClosePopover(130);
          }}
          onClick={swallowPlayerEvent}
          onMouseDown={swallowPlayerEvent}
          onPointerDown={swallowPlayerEvent}
          onDoubleClick={swallowPlayerEvent}
          style={{
            left: `${hoveredWord.anchorX}px`,
            bottom: `${hoveredWord.anchorBottom}px`,
            transform: 'translateX(-50%)',
            width: `${POPOVER_HALF_WIDTH * 2}px`,
          }}
          className="pointer-events-auto absolute z-50 animate-fade-in rounded-xl border px-3 py-2.5 backdrop-blur-md shadow-2xl bg-white/[0.96] border-slate-200/90 text-slate-900 dark:bg-[#14141a]/[0.95] dark:border-white/15 dark:text-zinc-50"
        >
          {/* Top row: lemma, surface, phonetic & quick actions */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span className="text-[15px] font-bold tracking-tight text-slate-950 dark:text-white">
                  {hoveredWord.lemma}
                </span>
                {hoveredWord.surface.toLowerCase() !== hoveredWord.lemma && (
                  <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-white/[0.08] dark:text-zinc-400">
                    {hoveredWord.surface}
                  </span>
                )}
              </div>
              {hoveredWord.entry.phonetic && (
                <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                  /{hoveredWord.entry.phonetic}/
                </div>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void playPronunciation(hoveredWord.lemma, settings.accent);
                }}
                title="播放发音"
                className="p-1.5 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-300 dark:hover:text-rose-300 dark:hover:bg-white/10 transition-colors"
              >
                <Volume2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSaveHovered();
                }}
                title={savedLemmas.has(hoveredWord.lemma) ? '移出生词本' : '收藏到生词本'}
                className={`p-1.5 rounded-lg transition-colors ${
                  savedLemmas.has(hoveredWord.lemma)
                    ? 'text-amber-500 bg-amber-50 dark:bg-amber-500/15'
                    : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-amber-400 dark:hover:bg-white/10'
                }`}
              >
                <Star
                  className={`w-3.5 h-3.5 ${savedLemmas.has(hoveredWord.lemma) ? 'fill-current' : ''}`}
                />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMarkKnown(hoveredWord.lemma);
                }}
                title="已掌握，移除该词注释"
                className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:text-zinc-400 dark:hover:text-emerald-400 dark:hover:bg-white/10 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* AI Contextual Meaning */}
          {hoveredWord.aiExplanation && (
            <div className="mt-1.5 rounded-lg px-2 py-1 bg-violet-50 border border-violet-200/70 dark:bg-violet-500/15 dark:border-violet-500/25">
              <div className="flex items-center gap-1 text-[12px] font-semibold text-violet-900 dark:text-violet-200">
                <Sparkles className="w-3 h-3 text-violet-500 dark:text-violet-300 shrink-0" />
                <span>{hoveredWord.aiExplanation.meaning}</span>
              </div>
              {hoveredWord.aiExplanation.note && (
                <div className="mt-0.5 text-[10.5px] text-violet-700/90 dark:text-violet-300/80 leading-snug">
                  {hoveredWord.aiExplanation.note}
                </div>
              )}
            </div>
          )}

          {/* Full Offline Dictionary Meaning */}
          <div
            className={`mt-1.5 leading-snug ${
              hoveredWord.aiExplanation
                ? 'text-[11px] text-slate-500 dark:text-zinc-400'
                : 'text-[12.5px] text-slate-700 dark:text-zinc-200'
            }`}
          >
            {hoveredWord.entry.translation}
          </div>

          {hoveredWord.entry.tags.length > 0 && (
            <div className="mt-1.5">
              <ExamTagBadges tags={hoveredWord.entry.tags} max={4} />
            </div>
          )}
        </div>
      )}

      {/* Main Inline Annotated Subtitle Pill */}
      <div
        onMouseEnter={handleBarMouseEnter}
        onMouseLeave={handleBarMouseLeave}
        onClick={swallowPlayerEvent}
        onMouseDown={swallowPlayerEvent}
        onPointerDown={swallowPlayerEvent}
        onDoubleClick={swallowPlayerEvent}
        style={{
          bottom: bottomOffset,
          transition: 'bottom 180ms ease',
        }}
        className="group/caption pointer-events-auto absolute left-1/2 -translate-x-1/2 max-w-[88%] flex flex-col items-center"
      >
        <div
          className={`relative rounded-xl bg-[#0b0c10]/[0.8] backdrop-blur-md border border-white/[0.12] shadow-[0_8px_28px_rgba(0,0,0,0.45)] text-center ${
            isRuby ? 'px-4 pt-3 pb-2' : 'px-4 py-2'
          }`}
        >
          {/* Subtle Hover-Only Style/Mode Switcher (with zero-gap hover bridge) */}
          <div
            className={`transition-opacity duration-150 absolute bottom-full right-0 pb-1.5 ${
              hoveredWord
                ? 'opacity-0 pointer-events-none'
                : 'opacity-0 pointer-events-none group-hover/caption:opacity-100 group-hover/caption:pointer-events-auto'
            }`}
          >
            <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#0e0f14]/92 border border-white/15 text-[11px] text-zinc-300 shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => toggleInlineStyle('ruby')}
                title="词顶注音样式"
                className={`px-1.5 py-0.5 rounded font-medium transition-colors ${
                  isRuby
                    ? 'bg-amber-400/20 text-amber-200'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                顶注
              </button>
              <button
                type="button"
                onClick={() => toggleInlineStyle('bracket')}
                title="行内括号夹注样式"
                className={`px-1.5 py-0.5 rounded font-medium transition-colors ${
                  !isRuby
                    ? 'bg-amber-400/20 text-amber-200'
                    : 'text-zinc-400 hover:text-white hover:bg-white/10'
                }`}
              >
                夹注
              </button>
              <span className="w-[1px] h-3 bg-white/15 mx-0.5" />
              <button
                type="button"
                onClick={() => onUpdateSettings({ playerOverlayMode: 'floating' })}
                title="切换回悬浮生词条模式"
                className="p-0.5 rounded text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <Layers className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ playerOverlayMode: 'off' })}
                title="关闭播放器内显示"
                className="p-0.5 rounded text-zinc-400 hover:text-rose-400 hover:bg-white/10 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Annotated Subtitle Text */}
          <p
            className={`tl-inline-caption font-medium tracking-[0.005em] text-white/95 ${
              isRuby ? 'tl-inline-caption-ruby' : 'tl-inline-caption-bracket'
            }`}
          >
            {segments.map((seg, idx) => {
              if (seg.type === 'text') {
                return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
              }

              if (!seg.isTarget || !seg.lemma || !seg.entry) {
                return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
              }

              const hasAI = Boolean(seg.aiExplanation);
              const isWordActive = hoveredWord?.lemma === seg.lemma;
              const wordHighlightClass = hasAI
                ? `text-violet-100 border-b-[1.5px] border-dotted border-violet-300/80 ${
                    isWordActive ? 'bg-violet-400/25' : 'hover:bg-violet-400/20'
                  }`
                : `text-amber-100 border-b-[1.5px] border-dotted border-amber-300/80 ${
                    isWordActive ? 'bg-amber-400/25' : 'hover:bg-amber-400/20'
                  }`;
              const glossColorClass = hasAI ? 'text-violet-200' : 'text-amber-300';

              const onEnter = (e: React.MouseEvent<HTMLElement>) =>
                handleWordEnter(e, seg.lemma!, seg.text, seg.entry!, seg.aiExplanation);

              if (!seg.showGloss || !seg.shortGloss) {
                return (
                  <span
                    key={idx}
                    onMouseEnter={onEnter}
                    onMouseLeave={handleWordLeave}
                    onClick={() => void playPronunciation(seg.lemma!, settings.accent)}
                    className={`rounded-[3px] px-[2px] cursor-pointer transition-colors ${wordHighlightClass}`}
                  >
                    {seg.text}
                  </span>
                );
              }

              if (isRuby) {
                return (
                  <ruby
                    key={idx}
                    onMouseEnter={onEnter}
                    onMouseLeave={handleWordLeave}
                    onClick={() => void playPronunciation(seg.lemma!, settings.accent)}
                    className="tl-ruby cursor-pointer rounded-[3px] transition-colors"
                  >
                    <span className={`rounded-[3px] px-[2px] ${wordHighlightClass}`}>
                      {seg.text}
                    </span>
                    <rp>(</rp>
                    <rt className={`tl-ruby-gloss px-[2px] ${glossColorClass}`}>
                      {seg.shortGloss}
                    </rt>
                    <rp>)</rp>
                  </ruby>
                );
              }

              return (
                <span
                  key={idx}
                  onMouseEnter={onEnter}
                  onMouseLeave={handleWordLeave}
                  onClick={() => void playPronunciation(seg.lemma!, settings.accent)}
                  className="inline-flex items-baseline whitespace-nowrap cursor-pointer rounded-[3px] px-[2px] hover:bg-white/[0.08] transition-colors"
                >
                  <span className={wordHighlightClass}>{seg.text}</span>
                  <span className={`tl-bracket-gloss ${glossColorClass}`}>
                    ({seg.shortGloss})
                  </span>
                </span>
              );
            })}
          </p>
        </div>
      </div>
    </div>
  );
};
