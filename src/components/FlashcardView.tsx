import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Volume2,
} from 'lucide-react';
import type { ResolvedSentenceHighlightVisuals } from '../lib/appearance';
import { playPronunciation } from '../lib/audio';
import { formatTimestamp, splitHighlightedSentence } from '../lib/format';
import type { AccentType, VideoVocabItem } from '../lib/types';
import { ExamTagBadges } from './Badge';

interface FlashcardViewProps {
  items: VideoVocabItem[];
  accent: AccentType;
  savedLemmas: Set<string>;
  highlightVisuals?: ResolvedSentenceHighlightVisuals;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem) => void;
  onSeek: (startMs: number) => void;
  onFinishToWatch: () => void;
}

export const FlashcardView: React.FC<FlashcardViewProps> = ({
  items,
  accent,
  savedLemmas,
  highlightVisuals,
  onMarkKnown,
  onToggleSave,
  onSeek,
  onFinishToWatch,
}) => {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [knownCount, setKnownCount] = useState(0);

  // Clamp index if items shrink after marking known
  useEffect(() => {
    if (items.length === 0) {
      setCompleted(true);
    } else if (index >= items.length) {
      setIndex(items.length - 1);
    }
  }, [items.length, index]);

  const current = items[index];

  const goNext = () => {
    setRevealed(false);
    if (index + 1 >= items.length) {
      setCompleted(true);
    } else {
      setIndex(index + 1);
    }
  };

  const goPrev = () => {
    setRevealed(false);
    setIndex((prev) => Math.max(0, prev - 1));
  };

  const handleMarkKnownAndAdvance = () => {
    if (!current) return;
    setKnownCount((c) => c + 1);
    setRevealed(false);
    const wasLast = index >= items.length - 1;
    onMarkKnown(current.lemma);
    if (wasLast) {
      setCompleted(true);
    }
  };

  if (items.length === 0 || completed || !current) {
    return (
      <div className="flex flex-col items-center justify-center text-center py-10 px-5">
        <div className="w-12 h-12 rounded-2xl bg-black/[0.06] text-slate-800 dark:bg-white/[0.08] dark:text-zinc-100 flex items-center justify-center mb-3">
          <Check className="w-6 h-6" />
        </div>
        <h3 className="text-[15px] font-bold text-slate-900 dark:text-zinc-100">
          看前速刷完成！
        </h3>
        <p className="mt-1 text-[12.5px] text-slate-500 dark:text-zinc-400">
          {knownCount > 0
            ? `本次共标熟 ${knownCount} 个单词，剩余 ${items.length} 个生词将在播放时自动随播提示。`
            : `已过完本片生词，接下来可以安心看视频，生词会自动随播浮现。`}
        </p>
        <div className="mt-4 flex items-center gap-2">
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setIndex(0);
                setRevealed(false);
                setCompleted(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-white text-slate-700 hover:bg-black/[0.05] dark:bg-white/[0.07] dark:text-zinc-200 dark:hover:bg-white/[0.12] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              再刷一遍
            </button>
          )}
          <button
            type="button"
            onClick={onFinishToWatch}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            切到随播时间轴
          </button>
        </div>
      </div>
    );
  }

  const isSaved = savedLemmas.has(current.lemma);
  const segments = splitHighlightedSentence(
    current.sampleSentence,
    current.sampleSurface,
    current.lemma,
    current.occurrences[0]?.spans,
  );
  const progressPct = Math.round(((index + 1) / items.length) * 100);

  return (
    <div className="p-3 flex flex-col gap-3">
      {/* Progress Header */}
      <div className="flex items-center justify-between text-[11.5px] text-slate-500 dark:text-zinc-400">
        <span>
          速刷进度 <strong className="text-slate-800 dark:text-zinc-100">{index + 1}</strong> /{' '}
          {items.length}
        </span>
        <div className="w-28 h-1.5 rounded-full bg-black/[0.07] dark:bg-white/10 overflow-hidden">
          <div
            className="h-full bg-slate-800 dark:bg-zinc-200 rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main Flashcard (flat inside tonal panel, no double-nested card border) */}
      <div className="px-1 py-1">
        <div className="flex items-start justify-between gap-2">
          <ExamTagBadges tags={current.entry.tags} />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleSave(current)}
              title={isSaved ? '移出生词本' : '收藏到生词本'}
              className={`p-1.5 rounded-lg transition-colors ${
                isSaved
                  ? 'text-slate-900 bg-black/[0.06] dark:text-zinc-100 dark:bg-white/[0.1]'
                  : 'text-slate-400 hover:text-slate-800 hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08]'
              }`}
            >
              <Star className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onSeek(current.firstStartMs)}
              title="跳到视频原处试听"
              className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-1 rounded-lg bg-white text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:bg-white/[0.07] dark:text-zinc-300 dark:hover:bg-white/[0.14] dark:hover:text-zinc-100 transition-colors"
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              {formatTimestamp(current.firstStartMs)}
            </button>
          </div>
        </div>

        {/* Center Headword */}
        <div className="my-5 text-center">
          <div className="text-[24px] font-extrabold tracking-tight text-slate-900 dark:text-white">
            {current.lemma}
          </div>
          <div className="mt-1.5 flex items-center justify-center gap-2">
            {current.entry.phonetic && (
              <span className="font-mono text-[13px] text-slate-500 dark:text-zinc-400">
                /{current.entry.phonetic}/
              </span>
            )}
            <button
              type="button"
              onClick={() => playPronunciation(current.lemma, accent)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-white text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:bg-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.14] dark:hover:text-zinc-100 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
              {accent === 'uk' ? '英音' : '美音'}
            </button>
          </div>
        </div>

        {/* Context Sentence Clue */}
        {current.sampleSentence && (
          <div className="rounded-xl px-3 py-2 bg-transparent text-center text-balance text-[12.5px] leading-relaxed text-slate-600 dark:text-zinc-300">
            {segments.map((seg, i) =>
              seg.highlighted ? (
                <span
                  key={i}
                  style={highlightVisuals?.highlightStyle}
                  className={
                    highlightVisuals
                      ? `font-semibold${
                          highlightVisuals.isTransparent
                            ? ' underline decoration-current underline-offset-2'
                            : ''
                        }`
                      : 'font-semibold text-slate-900 dark:text-zinc-100 underline decoration-slate-400/80 dark:decoration-zinc-500 underline-offset-2'
                  }
                >
                  {seg.text}
                </span>
              ) : (
                <React.Fragment key={i}>{seg.text}</React.Fragment>
              ),
            )}
          </div>
        )}

        {/* Answer Reveal Area */}
        <div className="mt-2.5">
          {revealed ? (
            <div className="animate-fade-in rounded-xl px-3 py-2.5 bg-transparent text-center">
              {current.aiExplanation && (
                <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[13px] font-semibold text-slate-900 dark:text-zinc-100">
                  <Sparkles className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400 shrink-0" />
                  <span>{current.aiExplanation.meaning}</span>
                </div>
              )}
              <div className="text-[13.5px] font-medium text-slate-800 dark:text-zinc-100 leading-snug text-balance">
                {current.entry.translation}
              </div>
              {current.aiExplanation?.note && (
                <div className="mt-1 text-[11.5px] text-slate-500 dark:text-zinc-400 text-balance">
                  {current.aiExplanation.note}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setRevealed(true);
                playPronunciation(current.lemma, accent);
              }}
              className="w-full py-2.5 rounded-xl bg-transparent hover:bg-black/[0.04] text-[12.5px] font-medium text-slate-500 hover:text-slate-900 dark:hover:bg-white/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              点击查看释义并朗读
            </button>
          )}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={index === 0}
          onClick={goPrev}
          title="上一个"
          aria-label="上一个"
          className="py-2 rounded-xl bg-white text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:bg-white/[0.06] dark:text-zinc-300 dark:hover:bg-white/[0.12] dark:hover:text-zinc-100 disabled:opacity-35 disabled:pointer-events-none flex items-center justify-center transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleMarkKnownAndAdvance}
          title="已掌握，过滤"
          aria-label="已掌握，过滤"
          className="py-2 rounded-xl bg-white text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:bg-white/[0.06] dark:text-zinc-300 dark:hover:bg-white/[0.12] dark:hover:text-zinc-100 flex items-center justify-center transition-colors"
        >
          <Check className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={goNext}
          title="保留生词，下一个"
          aria-label="保留生词，下一个"
          className="py-2 rounded-xl bg-white text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:bg-white/[0.06] dark:text-zinc-300 dark:hover:bg-white/[0.12] dark:hover:text-zinc-100 flex items-center justify-center transition-colors"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
