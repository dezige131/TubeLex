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
import { playPronunciation } from '../lib/audio';
import { formatTimestamp, splitHighlightedSentence } from '../lib/format';
import type { AccentType, VideoVocabItem } from '../lib/types';
import { ExamTagBadges } from './Badge';

interface FlashcardViewProps {
  items: VideoVocabItem[];
  accent: AccentType;
  savedLemmas: Set<string>;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem) => void;
  onSeek: (startMs: number) => void;
  onFinishToWatch: () => void;
}

export const FlashcardView: React.FC<FlashcardViewProps> = ({
  items,
  accent,
  savedLemmas,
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
        <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-3">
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
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] font-medium border border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-zinc-200 dark:hover:bg-white/[0.06] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              再刷一遍
            </button>
          )}
          <button
            type="button"
            onClick={onFinishToWatch}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-sm transition-colors"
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
        <div className="w-28 h-1.5 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-rose-500 to-violet-500 rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main Flashcard */}
      <div className="rounded-2xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/70 dark:from-[#202026] dark:to-[#18181c] dark:border-white/10 p-4 shadow-sm">
        <div className="flex items-start justify-between gap-2">
          <ExamTagBadges tags={current.entry.tags} />
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleSave(current)}
              title={isSaved ? '移出生词本' : '收藏到生词本'}
              className={`p-1.5 rounded-lg transition-colors ${
                isSaved
                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-500/15'
                  : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Star className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => onSeek(current.firstStartMs)}
              title="跳到视频原处试听"
              className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-rose-500 hover:text-white dark:bg-white/[0.07] dark:text-zinc-300 dark:hover:bg-rose-500 transition-colors"
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              {formatTimestamp(current.firstStartMs)}
            </button>
          </div>
        </div>

        {/* Center Headword */}
        <div className="my-4 text-center">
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
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11.5px] font-medium bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25 transition-colors"
            >
              <Volume2 className="w-3.5 h-3.5" />
              {accent === 'uk' ? '英音' : '美音'}
            </button>
          </div>
        </div>

        {/* Context Sentence Clue */}
        {current.sampleSentence && (
          <div className="rounded-xl px-3 py-2 bg-slate-100/80 dark:bg-black/30 text-[12.5px] leading-relaxed text-slate-600 dark:text-zinc-300 border border-slate-200/60 dark:border-white/[0.05]">
            {segments.map((seg, i) =>
              seg.highlighted ? (
                <span
                  key={i}
                  className="font-semibold text-rose-600 dark:text-rose-300 underline decoration-rose-400/60 underline-offset-2"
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
        <div className="mt-3">
          {revealed ? (
            <div className="animate-fade-in rounded-xl p-3 bg-white dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.08]">
              {current.aiExplanation && (
                <div className="mb-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-violet-700 dark:text-violet-300">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>{current.aiExplanation.meaning}</span>
                </div>
              )}
              <div className="text-[13.5px] font-medium text-slate-800 dark:text-zinc-100 leading-snug">
                {current.entry.translation}
              </div>
              {current.aiExplanation?.note && (
                <div className="mt-1 text-[11.5px] text-slate-500 dark:text-zinc-400">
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
              className="w-full py-2.5 rounded-xl border border-dashed border-slate-300 dark:border-white/15 text-[12.5px] font-medium text-slate-600 dark:text-zinc-300 hover:border-rose-400 hover:text-rose-600 dark:hover:border-rose-400/60 dark:hover:text-rose-300 flex items-center justify-center gap-1.5 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
              点击查看释义并朗读
            </button>
          )}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="grid grid-cols-12 gap-2">
        <button
          type="button"
          disabled={index === 0}
          onClick={goPrev}
          title="上一个"
          className="col-span-2 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-35 flex items-center justify-center transition-colors"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={handleMarkKnownAndAdvance}
          className="col-span-5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-semibold text-[12.5px] flex items-center justify-center gap-1 transition-colors"
        >
          <Check className="w-3.5 h-3.5" />
          已掌握，过滤
        </button>
        <button
          type="button"
          onClick={goNext}
          className="col-span-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-semibold text-[12.5px] flex items-center justify-center gap-1 shadow-sm transition-colors"
        >
          保留生词
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
