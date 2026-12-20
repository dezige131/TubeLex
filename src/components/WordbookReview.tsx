import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Layers,
  RotateCcw,
  Shuffle,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { playPronunciation } from '../lib/audio';
import { formatTimestamp, splitHighlightedSentence } from '../lib/format';
import { pickPrimaryContext } from '../lib/storage';
import { buildVideoTimestampUrl } from '../lib/video-url';
import type { AccentType, SavedWordRecord, WordContextSource } from '../lib/types';
import { ExamTagBadges } from './Badge';

interface WordbookReviewProps {
  words: SavedWordRecord[];
  preferredVideoId?: string;
  accent: AccentType;
  scopeLabel: string;
  onMasterWord: (lemma: string) => Promise<void>;
  onExit: () => void;
}

function shuffleList<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export const WordbookReview: React.FC<WordbookReviewProps> = ({
  words,
  preferredVideoId,
  accent,
  scopeLabel,
  onMasterWord,
  onExit,
}) => {
  const [queue, setQueue] = useState<SavedWordRecord[]>(() => [...words]);
  const [cursor, setCursor] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [showSentenceHint, setShowSentenceHint] = useState(true);
  const [autoAudio, setAutoAudio] = useState(false);
  const [contextCursor, setContextCursor] = useState(0);

  // Session stats
  const [masteredCount, setMasteredCount] = useState(0);
  const [repeatedCount, setRepeatedCount] = useState(0);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [masteredLemmas, setMasteredLemmas] = useState<Set<string>>(() => new Set());
  const [finished, setFinished] = useState(words.length === 0);

  const current = queue[cursor];

  // Auto-pronounce when advancing card if user toggled autoAudio on
  useEffect(() => {
    if (!finished && current && autoAudio) {
      void playPronunciation(current.lemma, accent);
    }
  }, [cursor, finished, current?.lemma, autoAudio, accent]);

  // Reset per-card state when card changes
  useEffect(() => {
    setRevealed(false);
    setContextCursor(0);
  }, [cursor, current?.lemma]);

  const advanceOrFinish = useCallback(
    (nextQueue: SavedWordRecord[], nextCursor: number) => {
      if (nextCursor >= nextQueue.length) {
        setFinished(true);
      } else {
        setCursor(nextCursor);
      }
    },
    [],
  );

  const handleReveal = useCallback(() => {
    if (!current || revealed) return;
    setRevealed(true);
    void playPronunciation(current.lemma, accent);
  }, [current, revealed, accent]);

  const handleRepeatLater = useCallback(() => {
    if (!current) return;
    setRepeatedCount((c) => c + 1);
    setReviewedCount((c) => c + 1);

    // Reinsert current card 3~4 slots ahead in this session for active recall
    const nextQueue = [...queue];
    const insertIdx = Math.min(nextQueue.length, cursor + 4);
    nextQueue.splice(insertIdx, 0, current);
    setQueue(nextQueue);
    advanceOrFinish(nextQueue, cursor + 1);
  }, [current, queue, cursor, advanceOrFinish]);

  const handleKeepNext = useCallback(() => {
    if (!current) return;
    setReviewedCount((c) => c + 1);
    advanceOrFinish(queue, cursor + 1);
  }, [current, queue, cursor, advanceOrFinish]);

  const handleMaster = useCallback(async () => {
    if (!current) return;
    const lemma = current.lemma;
    setMasteredCount((c) => c + 1);
    setReviewedCount((c) => c + 1);
    setMasteredLemmas((prev) => new Set(prev).add(lemma));

    await onMasterWord(lemma);

    // Remove any future repeated copies of this mastered word in the current queue
    const nextQueue = queue.filter((w, idx) => idx <= cursor || w.lemma !== lemma);
    setQueue(nextQueue);
    advanceOrFinish(nextQueue, cursor + 1);
  }, [current, queue, cursor, onMasterWord, advanceOrFinish]);

  const handleRestart = (shuffled: boolean) => {
    const remaining = words.filter((w) => !masteredLemmas.has(w.lemma));
    const next = shuffled ? shuffleList(remaining) : [...remaining];
    setQueue(next);
    setCursor(0);
    setRevealed(false);
    setContextCursor(0);
    setRepeatedCount(0);
    setReviewedCount(0);
    setFinished(next.length === 0);
  };

  const handleShuffleRemaining = () => {
    if (finished || cursor >= queue.length - 1) return;
    const past = queue.slice(0, cursor);
    const rest = shuffleList(queue.slice(cursor));
    setQueue([...past, ...rest]);
    setRevealed(false);
    setContextCursor(0);
  };

  // Keyboard shortcuts for effortless rapid review
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onExit();
        return;
      }

      if (finished || !current) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (!revealed) {
          handleReveal();
        } else {
          void playPronunciation(current.lemma, accent);
        }
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void playPronunciation(current.lemma, accent);
      } else if (e.key === '1' || e.key === 'ArrowLeft') {
        e.preventDefault();
        handleRepeatLater();
      } else if (e.key === '2' || e.key === 'ArrowRight') {
        e.preventDefault();
        handleKeepNext();
      } else if (e.key === '3' || e.key === 'Enter') {
        e.preventDefault();
        void handleMaster();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    finished,
    current,
    revealed,
    accent,
    onExit,
    handleReveal,
    handleRepeatLater,
    handleKeepNext,
    handleMaster,
  ]);

  // Build ordered contexts for current card (prioritizing filtered video if active)
  const orderedContexts: WordContextSource[] = (() => {
    if (!current) return [];
    if (current.contexts.length === 0) {
      const fallback = pickPrimaryContext(current, preferredVideoId);
      return fallback ? [fallback] : [];
    }
    if (!preferredVideoId) return current.contexts;
    return [
      ...current.contexts.filter((c) => c.videoId === preferredVideoId),
      ...current.contexts.filter((c) => c.videoId !== preferredVideoId),
    ];
  })();

  const activeCtx =
    orderedContexts.length > 0
      ? orderedContexts[contextCursor % orderedContexts.length]
      : undefined;

  // Completion Screen
  if (finished || !current) {
    const remainingWordsCount = words.filter((w) => !masteredLemmas.has(w.lemma)).length;
    return (
      <div className="space-y-4 animate-fade-in">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            返回生词本
          </button>
          <span className="text-[12.5px] text-slate-500 dark:text-zinc-400">{scopeLabel}</span>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-10 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
            <Check className="w-7 h-7" />
          </div>
          <h3 className="text-[20px] font-bold tracking-tight">本轮生词速刷完成！</h3>
          <p className="mt-1.5 text-[13.5px] text-slate-500 dark:text-zinc-400">
            每次结合真实视频原句做主动回忆，记忆留存率比死记词表高得多。
          </p>

          <div className="mt-6 max-w-md mx-auto grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.07]">
              <div className="text-[11.5px] text-slate-500 dark:text-zinc-400">本轮刷词</div>
              <div className="mt-1 text-[20px] font-bold font-mono">{reviewedCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20">
              <div className="text-[11.5px] text-emerald-700 dark:text-emerald-300">新标熟出清</div>
              <div className="mt-1 text-[20px] font-bold font-mono text-emerald-700 dark:text-emerald-300">
                {masteredCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20">
              <div className="text-[11.5px] text-amber-700 dark:text-amber-300">重刷巩固</div>
              <div className="mt-1 text-[20px] font-bold font-mono text-amber-700 dark:text-amber-300">
                {repeatedCount}
              </div>
            </div>
          </div>

          <div className="mt-7 flex items-center justify-center gap-3 flex-wrap">
            {remainingWordsCount > 0 && (
              <button
                type="button"
                onClick={() => handleRestart(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[13px] font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-sm transition-colors"
              >
                <Shuffle className="w-4 h-4" />
                随机再刷剩余 {remainingWordsCount} 词
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[13px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] dark:text-zinc-100 transition-colors"
            >
              返回生词本列表
            </button>
          </div>
        </div>
      </div>
    );
  }

  const progressPct = Math.round(((cursor + 1) / Math.max(1, queue.length)) * 100);
  const segs = activeCtx?.sentence
    ? splitHighlightedSentence(activeCtx.sentence, current.lemma, current.lemma)
    : [];
  const activeAiMeaning = activeCtx?.aiMeaning || current.aiMeaning;

  return (
    <div className="space-y-4 animate-fade-in">
      {/* Top Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onExit}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-zinc-300 dark:hover:bg-white/[0.08] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            返回列表
          </button>
          <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-slate-500 dark:text-zinc-400">
            <Layers className="w-3.5 h-3.5 text-rose-500" />
            {scopeLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setShowSentenceHint((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
              showSentenceHint
                ? 'bg-white text-slate-700 border-slate-200 dark:bg-white/[0.06] dark:text-zinc-200 dark:border-white/10'
                : 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
            }`}
          >
            {showSentenceHint ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            {showSentenceHint ? '显示原句线索' : '纯词盲测'}
          </button>

          <button
            type="button"
            onClick={() => setAutoAudio((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium border transition-colors ${
              autoAudio
                ? 'bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                : 'bg-white text-slate-600 border-slate-200 dark:bg-white/[0.06] dark:text-zinc-300 dark:border-white/10'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            自动朗读
          </button>

          <button
            type="button"
            onClick={handleShuffleRemaining}
            title="随机打乱剩余卡片顺序"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium bg-white text-slate-600 border border-slate-200 hover:border-slate-300 dark:bg-white/[0.06] dark:text-zinc-300 dark:border-white/10 transition-colors"
          >
            <Shuffle className="w-3.5 h-3.5" />
            打乱顺序
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[12px] text-slate-500 dark:text-zinc-400">
          <span>
            进度 <strong className="text-slate-900 dark:text-white">{cursor + 1}</strong> /{' '}
            {queue.length}
            {masteredCount > 0 && (
              <span className="ml-2 text-emerald-600 dark:text-emerald-400">
                · 已标熟 {masteredCount}
              </span>
            )}
            {repeatedCount > 0 && (
              <span className="ml-2 text-amber-600 dark:text-amber-400">
                · 待重刷 {repeatedCount}
              </span>
            )}
          </span>
          <span className="font-mono">{progressPct}%</span>
        </div>
        <div className="h-2 rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-rose-500 to-violet-500 rounded-full transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Main Flashcard */}
      <div className="rounded-3xl bg-white dark:bg-[#17171c] border border-slate-200/90 dark:border-white/[0.09] p-6 sm:p-8 shadow-sm">
        {/* Top Meta Badges */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <ExamTagBadges tags={current.tags} max={4} />
            {current.encounterCount > 1 && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-50 text-violet-700 border border-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/25">
                <Film className="w-3 h-3" />
                出现于 {current.encounterCount} 个视频
              </span>
            )}
          </div>

          {orderedContexts.length > 1 && (
            <button
              type="button"
              onClick={() => setContextCursor((c) => (c + 1) % orderedContexts.length)}
              className="text-[11.5px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.07] dark:text-zinc-300 dark:hover:bg-white/[0.12] transition-colors"
            >
              切换原视频语境 ({(contextCursor % orderedContexts.length) + 1}/{orderedContexts.length})
            </button>
          )}
        </div>

        {/* Center Word + Phonetic + Audio */}
        <div className="my-7 text-center">
          <div className="text-[36px] sm:text-[40px] font-extrabold tracking-tight text-slate-950 dark:text-white leading-tight">
            {current.lemma}
          </div>
          <div className="mt-2.5 flex items-center justify-center gap-2.5">
            {current.phonetic && (
              <span className="font-mono text-[15px] text-slate-500 dark:text-zinc-400">
                /{current.phonetic}/
              </span>
            )}
            <button
              type="button"
              onClick={() => playPronunciation(current.lemma, accent)}
              title="播放发音 (快捷键 R)"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12.5px] font-semibold bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25 transition-colors"
            >
              <Volume2 className="w-4 h-4" />
              {accent === 'uk' ? '英音朗读' : '美音朗读'}
            </button>
          </div>
        </div>

        {/* Context Sentence Clue (visible on front if enabled, or always visible once revealed) */}
        {activeCtx && activeCtx.sentence && (showSentenceHint || revealed) && (
          <div className="rounded-2xl px-4 py-3 bg-slate-50 dark:bg-black/30 border border-slate-200/70 dark:border-white/[0.06] text-[14px] leading-relaxed text-slate-700 dark:text-zinc-200">
            <div>
              {segs.map((s, idx) =>
                s.highlighted ? (
                  <span
                    key={idx}
                    className="font-semibold text-rose-600 dark:text-rose-300 bg-rose-100/80 dark:bg-rose-500/20 px-1 rounded"
                  >
                    {s.text}
                  </span>
                ) : (
                  <React.Fragment key={idx}>{s.text}</React.Fragment>
                ),
              )}
            </div>
            {revealed && activeCtx.videoId && (
              <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-white/[0.06] flex items-center justify-between text-[12px]">
                <a
                  href={buildVideoTimestampUrl(activeCtx.videoId, activeCtx.timestampSec)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 hover:underline font-medium truncate max-w-[85%]"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{activeCtx.videoTitle}</span>
                  <span className="font-mono shrink-0 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-[11px]">
                    {formatTimestamp(activeCtx.timestampSec * 1000)}
                  </span>
                </a>
              </div>
            )}
          </div>
        )}

        {/* Reveal / Answer Area */}
        <div className="mt-4">
          {revealed ? (
            <div className="animate-fade-in rounded-2xl p-4 bg-gradient-to-br from-slate-50 to-white dark:from-white/[0.05] dark:to-white/[0.02] border border-slate-200/90 dark:border-white/[0.09] space-y-1.5">
              {activeAiMeaning && (
                <div className="flex items-center gap-1.5 text-[15px] font-bold text-violet-700 dark:text-violet-300">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>{activeAiMeaning}</span>
                </div>
              )}
              <div className="text-[15.5px] font-semibold text-slate-900 dark:text-zinc-100 leading-relaxed">
                {current.translation}
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleReveal}
              className="w-full py-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/15 text-[14px] font-semibold text-slate-600 dark:text-zinc-300 hover:border-rose-400 hover:text-rose-600 dark:hover:border-rose-400/60 dark:hover:text-rose-300 flex items-center justify-center gap-2 transition-colors"
            >
              <Eye className="w-4 h-4" />
              点击显示释义并朗读
              <kbd className="ml-1 px-1.5 py-0.5 text-[11px] font-mono rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-zinc-400">
                Space
              </kbd>
            </button>
          )}
        </div>
      </div>

      {/* Bottom 3-Action Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={handleRepeatLater}
          className="py-3 px-4 rounded-2xl border border-amber-300/80 bg-amber-50/80 hover:bg-amber-100/90 text-amber-800 dark:bg-amber-500/15 dark:border-amber-500/30 dark:text-amber-200 dark:hover:bg-amber-500/25 font-semibold text-[13.5px] flex items-center justify-center gap-1.5 transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          不熟，稍后再考
          <kbd className="ml-1 px-1.5 py-0.5 text-[10.5px] font-mono rounded bg-amber-200/60 dark:bg-black/25">
            1
          </kbd>
        </button>

        <button
          type="button"
          onClick={handleKeepNext}
          className="py-3 px-4 rounded-2xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 dark:bg-[#1b1b22] dark:border-white/10 dark:text-zinc-100 dark:hover:bg-white/[0.08] font-semibold text-[13.5px] flex items-center justify-center gap-1.5 transition-colors"
        >
          保留生词，下一张
          <ChevronRight className="w-4 h-4" />
          <kbd className="ml-0.5 px-1.5 py-0.5 text-[10.5px] font-mono rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-zinc-400">
            2
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => void handleMaster()}
          className="py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[13.5px] shadow-sm flex items-center justify-center gap-1.5 transition-colors"
        >
          <Check className="w-4 h-4" />
          已掌握，标熟移出
          <kbd className="ml-1 px-1.5 py-0.5 text-[10.5px] font-mono rounded bg-white/20 text-white">
            3
          </kbd>
        </button>
      </div>

      {/* Subtle Keyboard Shortcut Footer */}
      <div className="text-center text-[11.5px] text-slate-400 dark:text-zinc-500">
        快捷键：<kbd className="font-mono">Space</kbd> 翻面 · <kbd className="font-mono">R</kbd> 朗读 ·{' '}
        <kbd className="font-mono">1 / ←</kbd> 稍后再考 · <kbd className="font-mono">2 / →</kbd> 下一张 ·{' '}
        <kbd className="font-mono">3 / Enter</kbd> 标熟 · <kbd className="font-mono">Esc</kbd> 退出
      </div>
    </div>
  );
};
