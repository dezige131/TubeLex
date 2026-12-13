import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, GripVertical, Sparkles, Star, Volume2, X } from 'lucide-react';
import { playPronunciation } from '../lib/audio';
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
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem, occ: WordOccurrence) => void;
  onUpdatePosition: (pos: FloatingPosition) => void;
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

export const FloatingStrip: React.FC<FloatingStripProps> = ({
  items,
  timeline,
  currentTimeMs,
  isPlaying,
  seekGeneration,
  settings,
  isDark,
  savedLemmas,
  onMarkKnown,
  onToggleSave,
  onUpdatePosition,
  onHideFloating,
  onHoverPauseChange,
}) => {
  const [cards, setCards] = useState<ActiveFloatingCard[]>([]);
  const [isHovered, setIsHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<FloatingPosition | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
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
    // Seed any occurrences immediately around the new seek position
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
    // Handle unexpected large jump even without explicit seeked event
    if (Math.abs(currentTimeMs - prevTime) > 4000) {
      triggeredIdsRef.current.clear();
    }
    prevTimeMsRef.current = currentTimeMs;

    const leadMs = 420;
    const newlyReached: WordOccurrence[] = [];

    for (const occ of timeline) {
      if (occ.startMs > currentTimeMs + leadMs) break;
      if (triggeredIdsRef.current.has(occ.id)) continue;
      // Only trigger words within the recent 2.5s window so jumping mid-video doesn't flood old words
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

  // Smooth countdown expiration loop (pauses when hovered or video paused!)
  useEffect(() => {
    lastTickRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const delta = now - lastTickRef.current;
      lastTickRef.current = now;

      if (isHovered || dragging || !isPlaying) return;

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
  }, [isHovered, dragging, isPlaying]);

  // Dragging logic constrained to #movie_player bounds
  const handleDragStart = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const container = wrapperRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    setDragging(true);

    const onMove = (moveEv: PointerEvent) => {
      const xPct = Math.max(8, Math.min(92, ((moveEv.clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(8, Math.min(88, ((rect.bottom - moveEv.clientY) / rect.height) * 100));
      setDragPos({ xPct: Math.round(xPct * 10) / 10, yPct: Math.round(yPct * 10) / 10 });
    };

    const onUp = (upEv: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setDragging(false);
      const xPct = Math.max(8, Math.min(92, ((upEv.clientX - rect.left) / rect.width) * 100));
      const yPct = Math.max(8, Math.min(88, ((rect.bottom - upEv.clientY) / rect.height) * 100));
      const finalPos = {
        xPct: Math.round(xPct * 10) / 10,
        yPct: Math.round(yPct * 10) / 10,
      };
      setDragPos(null);
      onUpdatePosition(finalPos);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  if (!settings.floatingEnabled || cards.length === 0) {
    return null;
  }

  const pos = dragPos ?? settings.floatingPosition;

  return (
    <div
      ref={wrapperRef}
      className={`${isDark ? 'dark' : ''} pointer-events-none absolute inset-0 overflow-hidden select-none`}
      style={{ zIndex: 45 }}
    >
      <div
        onMouseEnter={() => {
          setIsHovered(true);
          onHoverPauseChange(true);
        }}
        onMouseLeave={() => {
          setIsHovered(false);
          onHoverPauseChange(false);
        }}
        style={{
          left: `${pos.xPct}%`,
          bottom: `${pos.yPct}%`,
          transform: 'translate(-50%, 0)',
        }}
        className="pointer-events-auto absolute max-w-[92%] flex items-end gap-2 group/strip"
      >
        {/* Subtle Drag Handle & Quick Hide */}
        <div
          onPointerDown={handleDragStart}
          title="按住拖动悬浮生词条位置"
          className="self-center flex flex-col items-center gap-1 py-1.5 px-1 rounded-xl cursor-grab active:cursor-grabbing opacity-0 group-hover/strip:opacity-100 transition-opacity bg-white/90 text-slate-500 border border-slate-200/80 shadow-md backdrop-blur-md dark:bg-[#141418]/85 dark:text-zinc-400 dark:border-white/15"
        >
          <GripVertical className="w-3.5 h-3.5" />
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
        </div>

        {/* Rolling Word Pills */}
        <div className="flex items-stretch gap-2 flex-wrap justify-center">
          {cards.map((card) => {
            const item = itemByLemma.get(card.lemma);
            if (!item) return null;
            const isSaved = savedLemmas.has(item.lemma);
            const primaryMeaning = item.aiExplanation?.meaning || item.entry.translation;

            return (
              <div
                key={card.key}
                className="animate-slide-in-up relative overflow-hidden rounded-xl border px-3 py-2 min-w-[170px] max-w-[265px] backdrop-blur-md shadow-xl transition-all bg-white/[0.92] border-slate-200/90 text-slate-900 dark:bg-[#111115]/[0.88] dark:border-white/15 dark:text-zinc-50"
              >
                {/* Top line: word + phonetic + audio + hover actions */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className="text-[14.5px] font-bold tracking-tight truncate text-slate-950 dark:text-white">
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
                      isHovered || dragging || !isPlaying ? 'tl-linger-paused' : ''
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
  );
};
