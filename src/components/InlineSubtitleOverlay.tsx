import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Layers, Sparkles, Star, Volume2, X } from 'lucide-react';
import { resolveInlineBarVisuals, resolveInlinePopoverVisuals } from '../lib/appearance';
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

const BASE_POPOVER_WIDTH = 296;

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

  const barVisuals = useMemo(
    () => resolveInlineBarVisuals(settings.appearance.inlineBar),
    [settings.appearance.inlineBar],
  );
  const popoverVisuals = useMemo(
    () => resolveInlinePopoverVisuals(settings.appearance.inlinePopover, isDark),
    [settings.appearance.inlinePopover, isDark],
  );
  const popoverWidth = Math.round(BASE_POPOVER_WIDTH * popoverVisuals.scale);
  const popoverHalfWidth = popoverWidth / 2;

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
    const minX = Math.min(popoverHalfWidth + 10, wrapperRect.width / 2);
    const maxX = Math.max(minX, wrapperRect.width - popoverHalfWidth - 10);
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
            ...popoverVisuals.cardStyle,
            left: `${hoveredWord.anchorX}px`,
            bottom: `${hoveredWord.anchorBottom}px`,
            transform: 'translateX(-50%)',
            width: `${popoverWidth}px`,
            maxWidth: 'calc(100% - 20px)',
            padding: `${Math.round(10 * popoverVisuals.scale)}px ${Math.round(12 * popoverVisuals.scale)}px`,
          }}
          className="pointer-events-auto absolute z-50 animate-fade-in border shadow-2xl"
        >
          {/* Top row: lemma, surface, phonetic & quick actions */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span
                  style={{
                    color: popoverVisuals.textColor,
                    fontSize: `${(15 * popoverVisuals.scale).toFixed(1)}px`,
                  }}
                  className="font-bold tracking-tight leading-tight"
                >
                  {hoveredWord.lemma}
                </span>
                {hoveredWord.surface.toLowerCase() !== hoveredWord.lemma && (
                  <span
                    style={{
                      backgroundColor: popoverVisuals.mutedChipBg,
                      color: popoverVisuals.secondaryTextColor,
                      fontSize: `${(10.5 * popoverVisuals.scale).toFixed(1)}px`,
                    }}
                    className="px-1.5 py-0.5 rounded leading-none"
                  >
                    {hoveredWord.surface}
                  </span>
                )}
              </div>
              {hoveredWord.entry.phonetic && (
                <div
                  style={{
                    color: popoverVisuals.secondaryTextColor,
                    fontSize: `${(11 * popoverVisuals.scale).toFixed(1)}px`,
                  }}
                  className="mt-0.5 font-mono"
                >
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
                style={{ color: popoverVisuals.secondaryTextColor }}
                className={`p-1.5 rounded-lg hover:text-rose-500 transition-colors ${
                  popoverVisuals.isLightSurface ? 'hover:bg-black/[0.07]' : 'hover:bg-white/10'
                }`}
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
                style={
                  savedLemmas.has(hoveredWord.lemma)
                    ? undefined
                    : { color: popoverVisuals.secondaryTextColor }
                }
                className={`p-1.5 rounded-lg transition-colors ${
                  savedLemmas.has(hoveredWord.lemma)
                    ? 'text-amber-500 bg-amber-500/15'
                    : popoverVisuals.isLightSurface
                      ? 'hover:text-amber-500 hover:bg-black/[0.07]'
                      : 'hover:text-amber-400 hover:bg-white/10'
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
                style={{ color: popoverVisuals.secondaryTextColor }}
                className={`p-1.5 rounded-lg hover:text-emerald-500 transition-colors ${
                  popoverVisuals.isLightSurface ? 'hover:bg-black/[0.07]' : 'hover:bg-white/10'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* AI Contextual Meaning */}
          {hoveredWord.aiExplanation && (
            <div
              style={popoverVisuals.aiBoxStyle}
              className="mt-1.5 rounded-lg px-2 py-1 border"
            >
              <div
                style={{ fontSize: `${(12 * popoverVisuals.scale).toFixed(1)}px` }}
                className="flex items-center gap-1 font-semibold leading-snug"
              >
                <Sparkles
                  style={{ color: popoverVisuals.accentColor }}
                  className="w-3 h-3 shrink-0"
                />
                <span>{hoveredWord.aiExplanation.meaning}</span>
              </div>
              {hoveredWord.aiExplanation.note && (
                <div
                  style={{
                    color: popoverVisuals.aiNoteColor,
                    fontSize: `${(10.5 * popoverVisuals.scale).toFixed(1)}px`,
                  }}
                  className="mt-0.5 leading-snug"
                >
                  {hoveredWord.aiExplanation.note}
                </div>
              )}
            </div>
          )}

          {/* Full Offline Dictionary Meaning */}
          <div
            style={{
              color: hoveredWord.aiExplanation
                ? popoverVisuals.secondaryTextColor
                : popoverVisuals.meaningColor,
              fontSize: `${((hoveredWord.aiExplanation ? 11 : 12.5) * popoverVisuals.scale).toFixed(1)}px`,
            }}
            className="mt-1.5 leading-snug"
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
          style={barVisuals.containerStyle}
          className={`relative border text-center ${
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
            style={
              {
                '--tl-inline-scale': barVisuals.scale,
                '--tl-gloss-scale': barVisuals.glossScale,
                color: barVisuals.textColor,
                textShadow: barVisuals.captionTextShadow,
              } as React.CSSProperties
            }
            className={`tl-inline-caption font-medium tracking-[0.005em] ${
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
              const underlineColor = hasAI
                ? barVisuals.aiUnderlineColor
                : barVisuals.glossUnderlineColor;
              const activeBg = hasAI
                ? barVisuals.aiHighlightActiveBg
                : barVisuals.glossHighlightActiveBg;
              const wordStyle: React.CSSProperties = {
                borderBottom: `1.5px dotted ${underlineColor}`,
                backgroundColor: isWordActive ? activeBg : undefined,
              };
              const glossStyle: React.CSSProperties = {
                color: hasAI ? barVisuals.aiGlossColor : barVisuals.glossColor,
                textShadow: barVisuals.glossTextShadow,
              };

              const onEnter = (e: React.MouseEvent<HTMLElement>) =>
                handleWordEnter(e, seg.lemma!, seg.text, seg.entry!, seg.aiExplanation);

              if (!seg.showGloss || !seg.shortGloss) {
                return (
                  <span
                    key={idx}
                    onMouseEnter={onEnter}
                    onMouseLeave={handleWordLeave}
                    onClick={() => void playPronunciation(seg.lemma!, settings.accent)}
                    style={wordStyle}
                    className="rounded-[3px] px-[2px] cursor-pointer transition-colors"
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
                    <span style={wordStyle} className="rounded-[3px] px-[2px]">
                      {seg.text}
                    </span>
                    <rp>(</rp>
                    <rt style={glossStyle} className="tl-ruby-gloss px-[2px]">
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
                  className="inline-flex items-baseline whitespace-nowrap cursor-pointer rounded-[3px] px-[2px] transition-colors"
                >
                  <span style={wordStyle} className="rounded-[3px] px-[1px]">
                    {seg.text}
                  </span>
                  <span style={glossStyle} className="tl-bracket-gloss">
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
