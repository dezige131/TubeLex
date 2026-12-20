import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  GripVertical,
  Lock,
  Move,
  RotateCcw,
  Sparkles,
  Star,
  Unlock,
  Volume2,
  X,
} from 'lucide-react';
import { playPronunciation } from '../lib/audio';
import { DEFAULT_SETTINGS } from '../lib/constants';
import type {
  FloatingPosition,
  UserSettings,
  VideoVocabItem,
  WordOccurrence,
} from '../lib/types';

interface FloatingStripProps {
  items: VideoVocabItem[];
  timeline: WordOccurrence[];
  currentTimeMs: number;
  isPlaying: boolean;
  seekGeneration: number;
  settings: UserSettings;
  isDark: boolean;
  savedLemmas: Set<string>;
  positioningMode: boolean;
  onExitPositioningMode: () => void;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem, occ: WordOccurrence) => void;
  onUpdatePosition: (pos: FloatingPosition) => void;
  onTogglePositionLock: (locked?: boolean) => void;
  onHideFloating: () => void;
  onHoverPauseChange: (hovering: boolean) => void;
}

interface ActiveFloatingCard {
  key: string;
  occ: WordOccurrence;
  lemma: string;
  appearedAt: number;
  durationMs: number;
  remainingMs: number;
}

const QUICK_POSITIONS: { label: string; pos: FloatingPosition }[] = [
  { label: '字幕上方', pos: { xPct: 50, yPct: 14 } },
  { label: '顶部居中', pos: { xPct: 50, yPct: 82 } },
  { label: '左上', pos: { xPct: 24, yPct: 80 } },
  { label: '右上', pos: { xPct: 76, yPct: 80 } },
  { label: '左下', pos: { xPct: 24, yPct: 16 } },
  { label: '右下', pos: { xPct: 76, yPct: 16 } },
];

const PREVIEW_SAMPLES = [
  {
    lemma: 'ubiquitous',
    phonetic: 'juːˈbɪkwɪtəs',
    meaning: 'adj. 无所不在的，普遍存在的',
  },
  {
    lemma: 'mitigate',
    phonetic: 'ˈmɪtɪɡeɪt',
    meaning: 'v. 减轻，缓和（风险/延迟）',
  },
];

function clampPosition(xPct: number, yPct: number): FloatingPosition {
  // Gentle magnetic snap to horizontal center (50%) when within ±2.2%
  let snappedX = Math.max(10, Math.min(90, xPct));
  if (Math.abs(snappedX - 50) < 2.2) snappedX = 50;
  const clampedY = Math.max(6, Math.min(86, yPct));
  return {
    xPct: Math.round(snappedX * 10) / 10,
    yPct: Math.round(clampedY * 10) / 10,
  };
}

export const FloatingStrip: React.FC<FloatingStripProps> = ({
  items,
  timeline,
  currentTimeMs,
  isPlaying,
  seekGeneration,
  settings,
  isDark,
  savedLemmas,
  positioningMode,
  onExitPositioningMode,
  onMarkKnown,
  onToggleSave,
  onUpdatePosition,
  onTogglePositionLock,
  onHideFloating,
  onHoverPauseChange,
}) => {
  const [cards, setCards] = useState<ActiveFloatingCard[]>([]);
  const [isHovered, setIsHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<FloatingPosition | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const triggeredIdsRef = useRef<Set<string>>(new Set());
  const lastTickRef = useRef<number>(Date.now());
  const prevTimeMsRef = useRef<number>(0);

  const itemByLemma = useMemo(() => {
    const map = new Map<string, VideoVocabItem>();
    for (const it of items) map.set(it.lemma, it);
    return map;
  }, [items]);

  // Remove cards whose lemma was just marked known / filtered out
  useEffect(() => {
    setCards((prev) => prev.filter((c) => itemByLemma.has(c.lemma)));
  }, [itemByLemma]);

  // Reset queue cleanly on seek or video/timeline reset
  useEffect(() => {
    triggeredIdsRef.current.clear();
    const now = Date.now();
    const windowStart = Math.max(0, currentTimeMs - 1200);
    const windowEnd = currentTimeMs + 450;
    const seeded: ActiveFloatingCard[] = [];
    for (const occ of timeline) {
      if (occ.startMs >= windowStart && occ.startMs <= windowEnd && itemByLemma.has(occ.lemma)) {
        triggeredIdsRef.current.add(occ.id);
        const dur = Math.max(settings.floatingLingerMs, occ.endMs - occ.startMs + 1200);
        if (!seeded.some((s) => s.lemma === occ.lemma)) {
          seeded.push({
            key: `${occ.id}_${now}`,
            occ,
            lemma: occ.lemma,
            appearedAt: now,
            durationMs: dur,
            remainingMs: dur,
          });
        }
      }
    }
    setCards(seeded.slice(-settings.floatingMaxCards));
    prevTimeMsRef.current = currentTimeMs;
  }, [seekGeneration, timeline]);

  // Push newly reached occurrences into rolling queue as playback progresses
  useEffect(() => {
    if (!settings.floatingEnabled || timeline.length === 0) return;

    const prevTime = prevTimeMsRef.current;
    if (Math.abs(currentTimeMs - prevTime) > 4000) {
      triggeredIdsRef.current.clear();
    }
    prevTimeMsRef.current = currentTimeMs;

    const leadMs = 420;
    const newlyReached: WordOccurrence[] = [];

    for (const occ of timeline) {
      if (occ.startMs > currentTimeMs + leadMs) break;
      if (triggeredIdsRef.current.has(occ.id)) continue;
      if (currentTimeMs - occ.startMs <= 2500 && itemByLemma.has(occ.lemma)) {
        triggeredIdsRef.current.add(occ.id);
        newlyReached.push(occ);
      } else if (currentTimeMs - occ.startMs > 2500) {
        triggeredIdsRef.current.add(occ.id);
      }
    }

    if (newlyReached.length > 0) {
      const now = Date.now();
      setCards((prev) => {
        const next = [...prev];
        for (const occ of newlyReached) {
          const dur = Math.max(settings.floatingLingerMs, occ.endMs - occ.startMs + 1200);
          const existingIdx = next.findIndex((c) => c.lemma === occ.lemma);
          const card: ActiveFloatingCard = {
            key: `${occ.id}_${now}`,
            occ,
            lemma: occ.lemma,
            appearedAt: now,
            durationMs: dur,
            remainingMs: dur,
          };
          if (existingIdx >= 0) {
            next[existingIdx] = card;
          } else {
            next.push(card);
          }
        }
        return next.slice(-settings.floatingMaxCards);
      });
    }
  }, [
    currentTimeMs,
    timeline,
    itemByLemma,
    settings.floatingEnabled,
    settings.floatingLingerMs,
    settings.floatingMaxCards,
  ]);

  // Smooth countdown expiration loop (pauses when hovered, dragging, positioning, or video paused)
  useEffect(() => {
    lastTickRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;

      if (isHovered || dragging || positioningMode || !isPlaying) return;

      setCards((prev) => {
        if (prev.length === 0) return prev;
        let changed = false;
        const next: ActiveFloatingCard[] = [];
        for (const card of prev) {
          const remaining = card.remainingMs - delta;
          if (remaining > 0) {
            next.push({ ...card, remainingMs: remaining });
          } else {
            changed = true;
          }
        }
        return changed ? next : prev.map((c) => ({ ...c, remainingMs: c.remainingMs - delta }));
      });
    }, 250);

    return () => window.clearInterval(timer);
  }, [isHovered, dragging, positioningMode, isPlaying]);

  const isLocked = settings.floatingPositionLocked && !positioningMode;

  /**
   * Smooth offset-preserving pointer drag (works from drag handle OR any non-button area on the strip).
   * Disabled completely when position is locked (outside positioningMode) to prevent accidental moves.
   */
  const beginDrag = (e: React.PointerEvent, immediate = false) => {
    if (isLocked) return;
    if (e.button !== 0) return;
    // Do not start drag if user clicked an interactive button inside the strip
    const targetEl = e.target as HTMLElement | null;
    if (!immediate && targetEl?.closest('button, a, input, select')) {
      return;
    }

    const container = wrapperRef.current;
    const stripEl = stripRef.current;
    if (!container || !stripEl) return;

    e.stopPropagation();
    if (immediate) e.preventDefault();

    const containerRect = container.getBoundingClientRect();
    const stripRect = stripEl.getBoundingClientRect();
    const startClientX = e.clientX;
    const startClientY = e.clientY;

    // Anchor offset between pointer and strip center-bottom so the strip doesn't jump under cursor
    const anchorX = stripRect.left + stripRect.width / 2;
    const anchorY = stripRect.bottom;
    const offsetX = startClientX - anchorX;
    const offsetY = startClientY - anchorY;

    let started = immediate;
    let latestPos: FloatingPosition = dragPos ?? settings.floatingPosition;

    if (immediate) {
      setDragging(true);
    }

    const computePos = (clientX: number, clientY: number): FloatingPosition => {
      const centerX = clientX - offsetX;
      const bottomY = clientY - offsetY;
      const xPct = ((centerX - containerRect.left) / containerRect.width) * 100;
      const yPct = ((containerRect.bottom - bottomY) / containerRect.height) * 100;
      return clampPosition(xPct, yPct);
    };

    const onMove = (moveEv: PointerEvent) => {
      if (!started) {
        const dist = Math.hypot(moveEv.clientX - startClientX, moveEv.clientY - startClientY);
        if (dist < 8) return;
        started = true;
        setDragging(true);
      }
      moveEv.preventDefault();
      latestPos = computePos(moveEv.clientX, moveEv.clientY);
      setDragPos(latestPos);
    };

    const onUp = (upEv: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (started) {
        latestPos = computePos(upEv.clientX, upEv.clientY);
        setDragging(false);
        setDragPos(null);
        onUpdatePosition(latestPos);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Stop player click/dblclick handlers from triggering when interacting with the strip
  const swallowPlayerEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  if (!positioningMode && (!settings.floatingEnabled || cards.length === 0)) {
    return null;
  }

  const pos = dragPos ?? settings.floatingPosition;
  const isCenteredSnap = dragging && pos.xPct === 50;

  return (
    <div
      ref={wrapperRef}
      style={{ zIndex: 45, colorScheme: isDark ? 'dark' : 'light' }}
      className={`${isDark ? 'dark' : ''} pointer-events-none absolute inset-0 overflow-hidden select-none`}
    >
      {/* Subtle vertical center guide line while snapping to 50% */}
      {isCenteredSnap && (
        <div className="pointer-events-none absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-[1px] bg-rose-400/70 shadow-[0_0_8px_rgba(244,63,94,0.8)]" />
      )}

      {/* Subtle framing overlay during positioning mode */}
      {positioningMode && (
        <div className="pointer-events-none absolute inset-3 rounded-2xl border-2 border-dashed border-rose-400/50 bg-black/[0.08]" />
      )}

      <div
        ref={stripRef}
        onPointerDown={(e) => beginDrag(e, false)}
        onClick={swallowPlayerEvent}
        onMouseDown={swallowPlayerEvent}
        onDoubleClick={swallowPlayerEvent}
        onMouseEnter={() => {
          setIsHovered(true);
          if (!positioningMode) onHoverPauseChange(true);
        }}
        onMouseLeave={() => {
          setIsHovered(false);
          if (!positioningMode) onHoverPauseChange(false);
        }}
        style={{
          left: `${pos.xPct}%`,
          bottom: `${pos.yPct}%`,
          transform: 'translate(-50%, 0)',
        }}
        className={`pointer-events-auto absolute max-w-[92%] flex flex-col items-center gap-1.5 group/strip ${
          isLocked ? 'cursor-default' : dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        {/* Positioning Mode Control Toolbar */}
        {positioningMode && (
          <div className="flex items-center gap-1.5 flex-wrap justify-center px-2.5 py-1.5 rounded-xl backdrop-blur-md shadow-xl border bg-white/95 border-rose-300 text-slate-800 dark:bg-[#14141a]/95 dark:border-rose-500/50 dark:text-zinc-100 animate-fade-in">
            <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-rose-600 dark:text-rose-400 pr-1">
              <Move className="w-3.5 h-3.5" />
              拖动调整位置
              <span className="font-mono text-[10.5px] font-medium text-slate-400 dark:text-zinc-400 ml-0.5">
                ({Math.round(pos.xPct)}%, {Math.round(pos.yPct)}%)
              </span>
            </span>

            <div className="flex items-center gap-1">
              {QUICK_POSITIONS.map((qp) => (
                <button
                  key={qp.label}
                  type="button"
                  onClick={() => onUpdatePosition(qp.pos)}
                  className="px-1.5 py-0.5 rounded-md text-[10.5px] font-medium bg-slate-100 hover:bg-rose-500 hover:text-white text-slate-700 dark:bg-white/[0.08] dark:text-zinc-200 dark:hover:bg-rose-500 transition-colors"
                >
                  {qp.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 pl-1 border-l border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => onUpdatePosition(DEFAULT_SETTINGS.floatingPosition)}
                title="恢复默认位置"
                className="p-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/10 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  onTogglePositionLock(true);
                  onExitPositioningMode();
                }}
                title="固定在此位置并完成（播放时防误拖）"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 transition-colors"
              >
                <Lock className="w-3 h-3" />
                固定并完成
              </button>
              <button
                type="button"
                onClick={onExitPositioningMode}
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-rose-500 hover:bg-rose-600 text-white transition-colors"
              >
                <Check className="w-3 h-3" />
                完成
              </button>
            </div>
          </div>
        )}

        {/* Main Strip Row: Drag / Lock Handle + Cards */}
        <div className="flex items-stretch gap-2">
          {/* Control Rail: Grip (when unlocked) + Lock/Unlock toggle + Quick Hide */}
          <div
            onPointerDown={(e) => {
              if (!isLocked) beginDrag(e, true);
            }}
            title={
              isLocked
                ? '悬浮窗位置已固定（点击锁图标可解锁拖动）'
                : '按住拖动自定义悬浮窗位置，或点下方锁图标固定位置'
            }
            className={`self-stretch flex flex-col items-center justify-center gap-1 px-1.5 rounded-xl backdrop-blur-md shadow-lg border transition-all ${
              isLocked
                ? 'cursor-default opacity-0 group-hover/strip:opacity-95 bg-white/90 text-slate-500 border-slate-200/90 dark:bg-[#141418]/90 dark:text-zinc-400 dark:border-white/15'
                : dragging
                  ? 'cursor-grabbing bg-rose-500 text-white border-rose-500 scale-105'
                  : 'cursor-grab bg-white/90 text-slate-500 border-slate-200/90 opacity-75 hover:opacity-100 hover:text-rose-600 hover:border-rose-300 dark:bg-[#141418]/90 dark:text-zinc-400 dark:border-white/15 dark:hover:text-rose-300 dark:hover:border-rose-500/40'
            }`}
          >
            {!isLocked && <GripVertical className="w-3.5 h-3.5" />}

            {!positioningMode && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePositionLock();
                }}
                title={
                  isLocked
                    ? '已固定位置（点击解锁拖动）'
                    : '固定当前位置（防止看视频时误拖）'
                }
                className={`p-0.5 rounded transition-colors ${
                  isLocked
                    ? 'text-amber-500 hover:text-amber-600 dark:text-amber-400'
                    : 'hover:text-amber-500'
                }`}
              >
                {isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
              </button>
            )}

            {!positioningMode && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onHideFloating();
                }}
                title="暂时隐藏悬浮生词条（可在右侧栏重新开启）"
                className="p-0.5 rounded hover:text-rose-500 transition-colors"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Rolling Word Pills (or Sample Preview Pills in Positioning Mode) */}
          <div
            className={`flex items-stretch gap-2 flex-wrap justify-center ${
              positioningMode ? 'ring-2 ring-rose-500/60 rounded-xl p-1 bg-rose-500/10' : ''
            }`}
          >
            {positioningMode && cards.length === 0
              ? PREVIEW_SAMPLES.map((sample) => (
                  <div
                    key={sample.lemma}
                    className="relative overflow-hidden rounded-xl border px-3 py-2 min-w-[175px] max-w-[255px] backdrop-blur-md shadow-xl bg-white/[0.92] border-slate-200/90 text-slate-900 dark:bg-[#111115]/[0.88] dark:border-white/15 dark:text-zinc-50"
                  >
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[14.5px] font-bold tracking-tight text-slate-950 dark:text-white">
                        {sample.lemma}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        /{sample.phonetic}/
                      </span>
                    </div>
                    <div className="mt-0.5 text-[12.5px] leading-snug text-slate-700 dark:text-zinc-200 truncate">
                      {sample.meaning}
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-gradient-to-r from-rose-500 to-violet-500" />
                  </div>
                ))
              : cards.map((card) => {
                  const item = itemByLemma.get(card.lemma);
                  if (!item) return null;
                  const isSaved = savedLemmas.has(item.lemma);
                  const primaryMeaning = item.aiExplanation?.meaning || item.entry.translation;

                  return (
                    <div
                      key={card.key}
                      className="animate-slide-in-up relative overflow-hidden rounded-xl border px-3 py-2 min-w-[170px] max-w-[265px] backdrop-blur-md shadow-xl transition-all bg-white/[0.92] border-slate-200/90 text-slate-900 dark:bg-[#111115]/[0.88] dark:border-white/15 dark:text-zinc-50"
                    >
                      {/* Top line: word + phonetic + audio + quick actions */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-1.5 min-w-0">
                          <span className="text-[14.5px] font-bold tracking-tight shrink-0 max-w-full truncate text-slate-950 dark:text-white">
                            {item.lemma}
                          </span>
                          {item.entry.phonetic && (
                            <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                              /{item.entry.phonetic}/
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playPronunciation(item.lemma, settings.accent);
                            }}
                            title="播放发音"
                            className="p-1 rounded-md text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-300 dark:hover:text-rose-300 dark:hover:bg-white/10 transition-colors"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleSave(item, card.occ);
                            }}
                            title={isSaved ? '移出生词本' : '收藏到生词本'}
                            className={`p-1 rounded-md transition-colors ${
                              isSaved
                                ? 'text-amber-500'
                                : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-amber-400 dark:hover:bg-white/10'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onMarkKnown(item.lemma);
                            }}
                            title="已掌握，不再提示"
                            className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:text-zinc-400 dark:hover:text-emerald-400 dark:hover:bg-white/10 transition-colors"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Meaning */}
                      <div className="mt-0.5 flex items-center gap-1 text-[12.5px] leading-snug text-slate-700 dark:text-zinc-200 line-clamp-2">
                        {item.aiExplanation && (
                          <Sparkles className="w-3 h-3 text-violet-500 dark:text-violet-300 shrink-0" />
                        )}
                        <span className="truncate">{primaryMeaning}</span>
                      </div>

                      {/* Delicate linger progress bar */}
                      <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-slate-200/40 dark:bg-white/[0.08]">
                        <div
                          className={`h-full bg-gradient-to-r from-rose-500 to-violet-500 tl-linger-bar ${
                            isHovered || dragging || positioningMode || !isPlaying
                              ? 'tl-linger-paused'
                              : ''
                          }`}
                          style={{ animationDuration: `${card.durationMs}ms` }}
                        />
                      </div>
                    </div>
                  );
                })}
          </div>
        </div>
      </div>
    </div>
  );
};
