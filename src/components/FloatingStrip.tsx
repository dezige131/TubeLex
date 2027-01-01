import { clampCenter, floatingCardStyle, floatingLayout, shortMeaning } from '../lib/floating';
import { useFloatingPosition } from './useFloatingPosition';
import { after, rankPrompt } from '../lib/playback';
import type { AIWordExplanation } from '../lib/types';
import { contextKey } from '../lib/ai';
import type { Grade } from '../lib/learning';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  due:Set<string>;
  aiMap:Record<string, AIWordExplanation>;
  onGrade:(lemma:string, value:Grade)=>Promise<void>;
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
  items, due, aiMap, onGrade,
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
  const [selected, setSelected] = useState<string | null>(null);
  const [detailOffset, setDetailOffset] = useState(0);
  const visible = positioningMode || (settings.floatingEnabled && cards.length > 0);
  const isHovered = !positioningMode && visible && cards.some(c => c.key === selected);
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<FloatingPosition | null>(null);

  const pos = dragPos ?? settings.floatingPosition;
  const { wrapperRef, stripRef, size, left, bottom } = useFloatingPosition(pos, visible);
  const wordsOnly = settings.floatingMode === 'word';
  const { available, count, gap, cardMaxWidth } = floatingLayout(
    size.width || 1000, settings.floatingMaxCards, wordsOnly, settings.floatingScale,
  );
  const recent = useRef(new Map<string,number>());
  const [revealed,setRevealed]=useState<string | null>(null);
  const [grading,setGrading]=useState(false);
  const [failed,setFailed]=useState(false);
  const cursor=useRef(-1);
  const dragCleanup = useRef<(() => void) | null>(null);
  const selectedRef = useRef<HTMLDivElement>(null);
  const revealedPanel = useRef<HTMLDivElement>(null);
  const prevTimeMsRef = useRef<number>(0);

  const itemByLemma = useMemo(() => {
    const map = new Map<string, VideoVocabItem>();
    for (const it of items) map.set(it.lemma, it);
    return map;
  }, [items]);

  // Keep the expanded card inside the player without moving the word under the pointer.
  useLayoutEffect(() => {
    const node = selectedRef.current, panel = revealedPanel.current, host = wrapperRef.current;
    if (!node || !panel || !host) return;
    const rect = node.getBoundingClientRect();
    const parent = host.getBoundingClientRect();
    const center = rect.left - parent.left + rect.width / 2;
    setDetailOffset(clampCenter(center, panel.offsetWidth, parent.width) - center);
  }, [selected, size, dragPos, settings.floatingPosition, settings.floatingScale, cards, wordsOnly, dragging]);

  useEffect(() => {
    if (!isHovered || !settings.autoPauseOnHover) return;
    let paused = false;
    const pause = () => { paused = true; onHoverPauseChange(true); };
    let timer: number | undefined;
    if (settings.hoverPauseDelayMs === 0) pause();
    else timer = window.setTimeout(pause, settings.hoverPauseDelayMs);
    return () => {
      window.clearTimeout(timer);
      if (paused) onHoverPauseChange(false);
    };
  }, [isHovered, settings.autoPauseOnHover, settings.hoverPauseDelayMs, onHoverPauseChange]);

  useEffect(() => {
    if (!isHovered) { setSelected(null); setRevealed(null); return; }
    const dismiss = (e: PointerEvent) => {
      if (stripRef.current && !e.composedPath().includes(stripRef.current)) setSelected(null);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [isHovered]);
  useEffect(() => () => dragCleanup.current?.(), []);

  // Remove cards whose lemma was just marked known / filtered out
  useEffect(() => {
    setCards((prev) => prev.filter((c) => itemByLemma.has(c.lemma)).slice(0,count));
  }, [itemByLemma,count]);

  useEffect(() => {
    recent.current.clear();
    setSelected(null);
    setRevealed(null);
    // Reset the queue around the actual seek position, independent of the playback lead.
    const windowStart = Math.max(0, currentTimeMs - 1200);
    const windowEnd = currentTimeMs + 450;
    const seeded: ActiveFloatingCard[] = [];
    for (const occ of timeline) {
      if (occ.startMs >= windowStart && occ.startMs <= windowEnd && itemByLemma.has(occ.lemma)) {
        if (!seeded.some((s) => s.lemma === occ.lemma)) {
          seeded.push({ key: `${occ.id}@${seekGeneration}`, occ, lemma: occ.lemma });
          recent.current.set(occ.lemma, occ.startMs);
        }
      }
    }
    setCards(seeded.slice(-count));
    prevTimeMsRef.current = currentTimeMs;
    cursor.current = after(timeline, windowEnd);
  }, [seekGeneration, timeline, settings.floatingEnabled]);

  useEffect(() => {
    if (!settings.floatingEnabled || !timeline.length || isHovered || dragging || positioningMode) return;
    const t=currentTimeMs+settings.leadMs;
    if (Math.abs(currentTimeMs-prevTimeMsRef.current)>4000 || currentTimeMs<prevTimeMsRef.current) {
      cursor.current=-1;
      recent.current.clear();
    }
    prevTimeMsRef.current=currentTimeMs;
    const begin = Math.max(cursor.current, after(timeline, t - Math.min(1600, settings.floatingLingerMs)));
    const end=after(timeline,t);
    cursor.current=Math.max(cursor.current,end);
    const reached = timeline.slice(begin,end).filter(o=>o.startMs-(recent.current.get(o.lemma) ?? -Infinity)>=settings.cooldownSec*1000);
    if (!reached.length) return;
    const additions: ActiveFloatingCard[]=[];
    for (const occ of reached) {
      const item=itemByLemma.get(occ.lemma);
      if(!item) continue;
      // 完整表达占用一个位置，组成单词仍可在侧栏查看。
      if(!due.has(occ.lemma) && !occ.lemma.includes(' ') && reached.some(p=>p.lemma.includes(' ') &&
        p.sentence===occ.sentence && p.spans?.some(([a,b])=>occ.spans?.some(([x,y])=>x>=a&&y<=b)))) continue;
      recent.current.set(occ.lemma,occ.startMs);
      additions.push({key:occ.id,lemma:occ.lemma,occ});
    }
    setCards(previous=>{
      const unique=new Map([...previous,...additions].filter(c=>itemByLemma.has(c.lemma)).map(c=>[c.lemma,c]));
      const score=(c:ActiveFloatingCard)=>rankPrompt(itemByLemma.get(c.lemma)!,due,settings);
      return [...unique.values()].sort((a,b)=>score(b)-score(a)||b.occ.startMs-a.occ.startMs).slice(0,count);
    });
  },[currentTimeMs,settings,timeline,itemByLemma,due,seekGeneration,isHovered,dragging,positioningMode,count]);

  // CSS animation is the countdown clock. Pausing or changing duration affects the visible bar
  // and the card lifetime together, with no per-frame React updates.
  const expire = (key: string) => setCards(prev => prev.filter(card => card.key !== key));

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
    if (!immediate && !targetEl?.closest('.tl-pill') && targetEl?.closest('button, a, input, select')) {
      return;
    }

    const container = wrapperRef.current;
    const stripEl = stripRef.current;
    if (!container || !stripEl || targetEl?.closest('.tl-details') && !immediate) return;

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

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      dragCleanup.current = null;
    };
    const onUp = (upEv: PointerEvent) => {
      cleanup();
      if (started) {
        setSelected(null);
        if (upEv.type !== 'pointercancel') latestPos = computePos(upEv.clientX, upEv.clientY);
        setDragging(false);
        setDragPos(null);
        onUpdatePosition(latestPos);
      }
    };

    dragCleanup.current?.();
    dragCleanup.current = cleanup;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Stop YouTube player click/dblclick handlers from triggering when interacting with the strip
  const swallowPlayerEvent = (e: React.SyntheticEvent) => {
    e.stopPropagation();
  };

  if (!visible) {
    return null;
  }

  const isCenteredSnap = dragging && pos.xPct === 50;
  const openDown = bottom + size.stripHeight / 2 > size.height / 2;
  const cardStyle = floatingCardStyle(settings.floatingTransparency, settings.floatingScale);
  const detailHeight = Math.max(50, (openDown ? bottom : size.height - bottom - size.stripHeight) - 10);
  const close = () => { setSelected(null); setRevealed(null); setFailed(false); };
  const select = (key: string) => {
    if (key !== selected) { setSelected(key); setRevealed(null); setFailed(false); }
  };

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
        onMouseLeave={() => { if (!dragging) close(); }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget) && !e.currentTarget.matches(':hover')) close(); }}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); close(); }
          if (e.key === ' ' || e.key === 'Enter') e.stopPropagation();
        }}
        style={{
          left,
          bottom,
          transform: 'translateX(-50%)',
          width: 'max-content',
          maxWidth: available,
        }}
        className={`pointer-events-auto absolute flex flex-col items-center gap-1.5 ${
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

            <div className="flex items-center justify-center flex-wrap gap-1">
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

        <div className="tl-pills" data-tl-row="" style={{ gap }}>
          {positioningMode && !cards.length ? PREVIEW_SAMPLES.slice(0,count).map(sample =>
            <div key={sample.lemma} className="tl-card" style={{ maxWidth: cardMaxWidth }}>
              <div className="tl-pill" style={cardStyle}>
                <strong>{sample.lemma}</strong>
                {!wordsOnly && <span className="tl-gloss">{shortMeaning(sample.meaning)}</span>}
              </div>
            </div>
          ) : cards.map(card => {
            const item = itemByLemma.get(card.lemma);
            if (!item) return null;
            const saved = savedLemmas.has(item.lemma);
            const explanation = aiMap[contextKey(card.occ)];
            const meaning = explanation?.meaning || item.entry.translation;
            const review = due.has(item.lemma);
            const hidden = review && revealed !== card.key;
            const open = isHovered && selected === card.key;
            return <div key={card.key} className="tl-card" style={{ maxWidth: cardMaxWidth }} ref={open ? selectedRef : undefined}
              onMouseEnter={() => { if (!dragging && !positioningMode) select(card.key); }}
              onFocus={() => { if (!positioningMode) select(card.key); }}>
              <button type="button" aria-expanded={open} className="tl-pill" data-review={review} style={cardStyle}
                onClick={() => { if (!positioningMode) select(card.key); }}>
                <strong>{item.lemma}</strong>
                {hidden ? <span className="tl-review-label">复习</span> :
                  !wordsOnly && <span className="tl-gloss">{shortMeaning(meaning)}</span>}
                <span className="tl-linger-bar" aria-hidden="true"
                  onAnimationEnd={e => { if (e.animationName === 'tlProgressShrink') expire(card.key); }}
                  style={{ animationDuration: settings.floatingLingerMs + 'ms',
                    animationPlayState: isHovered || dragging || positioningMode || !isPlaying ? 'paused' : 'running' }} />
              </button>
              {open && !dragging && <div className="tl-popover" ref={revealedPanel}
                style={{ [openDown ? 'top' : 'bottom']: '100%', left: 'calc(50% + ' + detailOffset + 'px)',
                  width: Math.min(284, size.width - 16) }}>
                <div className="tl-details tl-scroll" style={{maxHeight:detailHeight}}>
                  <div className="flex items-center gap-1.5">
                    <strong className="text-[15px] break-words min-w-0">{item.lemma}</strong>
                    {item.entry.phonetic && <span className="text-[11px] opacity-75">/{item.entry.phonetic}/</span>}
                  </div>
                  {hidden ? <button className="tl-recall" type="button"
                    onClick={()=>{setRevealed(card.key);setFailed(false);}}>今日复习 · 回忆后查看释义</button> :
                    <div className="tl-definition">
                      {explanation && <Sparkles size={12} className="inline mr-1"/>}{meaning}
                    </div>}
                  {review && !hidden && <div className="tl-grades">
                    {([['again','忘了'],['hard','有点难'],['good','记得'],['easy','简单']] as const).map(([value,label]) =>
                      <button type="button" key={value} disabled={grading} onClick={async()=>{
                        setGrading(true);
                        try { await onGrade(item.lemma,value); close(); expire(card.key); }
                        catch { setFailed(true); } finally { setGrading(false); }
                      }}>{label}</button>)}
                    {failed && <span>请重试</span>}
                  </div>}
                  <div className="tl-actions">
                    <button type="button" title="播放发音" onClick={()=>void playPronunciation(item.lemma,settings.accent)}>
                      <Volume2 size={16}/>
                    </button>
                    <button type="button" title={saved?'移出生词本':'收藏到生词本'} onClick={()=>onToggleSave(item,card.occ)}>
                      <Star size={15} className={saved?'fill-current text-amber-500':''}/>
                    </button>
                    <button type="button" title="已掌握，不再提示" onClick={()=>onMarkKnown(item.lemma)}>
                      <Check size={16}/>
                    </button>
                    <span className="flex-1"/>
                    {!isLocked && <button type="button" className="cursor-grab" title="拖动悬浮条"
                      onPointerDown={e=>beginDrag(e,true)}><GripVertical size={15}/></button>}
                    <button type="button" onClick={()=>onTogglePositionLock()} title={isLocked?'解锁位置':'固定位置'}>
                      {isLocked?<Lock size={14}/>:<Unlock size={14}/>}
                    </button>
                    <button type="button" onClick={onHideFloating} title="隐藏悬浮条"><X size={15}/></button>
                  </div>
                </div>
              </div>}
            </div>;
          })}
        </div>
      </div>
    </div>
  );
};
