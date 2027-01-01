import { contextKey } from '../lib/ai';
import type { AIWordExplanation } from '../lib/types';
import React, { useState } from 'react';
import { Check, Play, Sparkles, Star, Volume2 } from 'lucide-react';
import { playPronunciation } from '../lib/audio';
import { formatTimestamp, splitHighlightedSentence } from '../lib/format';
import type { AccentType, VideoVocabItem, WordOccurrence } from '../lib/types';
import { ExamTagBadges } from './Badge';

interface WordCardProps {
  item: VideoVocabItem;
  occurrence?: WordOccurrence;
  accent: AccentType;
  isSaved: boolean;
  isActive?: boolean;
  isUpcoming?: boolean;
  known?: boolean;
  aiMap: Record<string,AIWordExplanation>;
  aiEnabled: boolean;
  aiLoading?: boolean;
  onSeek: (startMs: number) => void;
  onMarkKnown: (lemma: string) => void;
  onToggleSave: (item: VideoVocabItem, occ?: WordOccurrence) => void;
  onAIExplainSingle?: (item: VideoVocabItem, occ?: WordOccurrence) => void;
}

export const WordCard: React.FC<WordCardProps> = ({
  item,
  occurrence,
  accent,
  isSaved,
  isActive = false,
  isUpcoming = false,
  known, aiMap, aiEnabled,
  aiLoading = false,
  onSeek,
  onMarkKnown,
  onToggleSave,
  onAIExplainSingle,
}) => {
  const [occCursor, setOccCursor] = useState(0);
  const [playingAudio, setPlayingAudio] = useState(false);

  const activeOcc = occurrence ?? item.occurrences[occCursor % item.occurrences.length];
  const sentence = activeOcc?.sentence || item.sampleSentence;
  const surface = activeOcc?.surface || item.sampleSurface;
  const timestampMs = activeOcc?.startMs ?? item.firstStartMs;

  const explanation = aiMap[contextKey({lemma:item.lemma,surface,sentence})];
  const segments = splitHighlightedSentence(sentence, surface, item.lemma,activeOcc?.spans);

  const handlePlayAudio = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setPlayingAudio(true);
    try {
      await playPronunciation(item.lemma, accent);
    } finally {
      setTimeout(() => setPlayingAudio(false), 450);
    }
  };

  const handleCycleOccurrence = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (occurrence || item.occurrences.length <= 1) {
      onSeek(timestampMs);
      return;
    }
    const nextIdx = (occCursor + 1) % item.occurrences.length;
    setOccCursor(nextIdx);
    const nextOcc = item.occurrences[nextIdx];
    if (nextOcc) onSeek(nextOcc.startMs);
  };

  return (
    <div
      className={`group relative rounded-xl border p-3 transition-all duration-200 ${
        isActive
          ? 'bg-rose-50/75 border-rose-300/90 shadow-sm ring-1 ring-rose-200/70 dark:bg-rose-500/[0.12] dark:border-rose-500/45 dark:ring-rose-500/20'
          : isUpcoming
            ? 'bg-amber-50/50 border-amber-200/80 dark:bg-amber-500/[0.07] dark:border-amber-500/25'
            : 'bg-white border-slate-200/80 hover:border-slate-300 hover:shadow-sm dark:bg-[#1c1c20] dark:border-white/[0.07] dark:hover:border-white/[0.15]'
      }`}
    >
      {/* Status ribbon for live timeline */}
      {(isActive || isUpcoming) && (
        <div className="mb-1.5 flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
              isActive
                ? 'bg-rose-500 text-white'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
            }`}
          >
            {isActive && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
            {isActive ? '正在播放' : '即将出现'}
          </span>
        </div>
      )}

      {/* Top row: Word, phonetic, audio & quick actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              {item.lemma}
            </span>
            {surface.toLowerCase() !== item.lemma && (
              <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-white/[0.06] dark:text-zinc-400">
                {surface}
              </span>
            )}
            {item.entry.phonetic && (
              <span className="font-mono text-[11.5px] text-slate-500 dark:text-zinc-400">
                /{item.entry.phonetic}/
              </span>
            )}
            <button
              type="button"
              onClick={handlePlayAudio}
              title={`播放${accent === 'uk' ? '英式' : '美式'}发音`}
              className={`inline-flex items-center justify-center w-6 h-6 rounded-full transition-colors ${
                playingAudio
                  ? 'bg-rose-500 text-white scale-95'
                  : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:bg-rose-500/15'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex items-center gap-0.5 shrink-0">
          {aiEnabled && onAIExplainSingle && !explanation && (
            <button
              type="button"
              disabled={aiLoading}
              onClick={(e) => {
                e.stopPropagation();
                onAIExplainSingle(item,activeOcc);
              }}
              title="AI 语境精解"
              className="p-1.5 rounded-lg text-slate-400 hover:text-violet-600 hover:bg-violet-50 dark:text-zinc-400 dark:hover:text-violet-300 dark:hover:bg-violet-500/15 transition-colors disabled:opacity-40"
            >
              <Sparkles className={`w-3.5 h-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSave(item, activeOcc);
            }}
            title={isSaved ? '移出生词本' : '收藏到生词本'}
            className={`p-1.5 rounded-lg transition-colors ${
              isSaved
                ? 'text-amber-500 bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25'
                : 'text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-amber-400 dark:hover:bg-white/[0.06]'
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
            title={known?'取消掌握':'标为已掌握'} aria-pressed={!!known}
            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:text-zinc-400 dark:hover:text-emerald-400 dark:hover:bg-emerald-500/15 transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {(known || item.filterReason || item.lemma.includes(' ')) &&
        <div className="mt-1 flex gap-2 text-[11px] text-violet-600 dark:text-violet-300">
          {item.lemma.includes(' ') && <b>短语</b>}
          {known ? <button onClick={()=>onMarkKnown(item.lemma)}>已掌握 · 撤销</button> : item.filterReason}
        </div>}
      {/* AI Contextual Meaning (if available) */}
      {explanation && (
        <div className="mt-1.5 rounded-lg px-2 py-1.5 bg-violet-50/90 border border-violet-200/70 dark:bg-violet-500/[0.12] dark:border-violet-500/25">
          <div className="flex items-center gap-1 text-[12.5px] font-medium text-violet-900 dark:text-violet-200">
            <Sparkles className="w-3 h-3 text-violet-500 shrink-0" />
            <span>{explanation.meaning}</span>
          </div>
          {explanation.note && (
            <p className="mt-0.5 text-[11px] text-violet-700/85 dark:text-violet-300/80 leading-snug">
              {explanation.note}
            </p>
          )}
        </div>
      )}

      {/* Base Dictionary Translation */}
      <p
        className={`mt-1.5 leading-snug ${
          explanation
            ? 'text-[11.5px] text-slate-500 dark:text-zinc-400'
            : 'text-[13px] text-slate-700 dark:text-zinc-200'
        }`}
      >
        {item.entry.translation}
      </p>

      {/* Meta tags + occurrence jump */}
      <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
        <ExamTagBadges tags={item.entry.tags} />

        <div className="flex items-center gap-1.5 ml-auto">
          {!occurrence && item.count > 1 && (
            <button
              type="button"
              onClick={handleCycleOccurrence}
              title="点击切换该词在片中的下一处出现"
              className="text-[10.5px] font-medium px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.07] dark:text-zinc-300 dark:hover:bg-white/[0.12] transition-colors"
            >
              ×{item.count} ({(occCursor % item.occurrences.length) + 1}/{item.count})
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSeek(timestampMs);
            }}
            title="跳转到视频此处"
            className="inline-flex items-center gap-1 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 hover:bg-rose-500 hover:text-white dark:bg-white/[0.08] dark:text-zinc-300 dark:hover:bg-rose-500 dark:hover:text-white transition-colors"
          >
            <Play className="w-2.5 h-2.5 fill-current" />
            {formatTimestamp(timestampMs)}
          </button>
        </div>
      </div>

      {/* Highlighted Original Video Sentence */}
      {sentence && (
        <button
          type="button"
          onClick={() => onSeek(timestampMs)}
          className="mt-2 w-full text-left text-[12px] leading-relaxed px-2.5 py-1.5 rounded-lg bg-slate-50/90 hover:bg-slate-100/90 text-slate-600 dark:bg-black/25 dark:hover:bg-black/40 dark:text-zinc-400 border border-slate-100 dark:border-white/[0.04] transition-colors"
        >
          {segments.map((seg, i) =>
            seg.highlighted ? (
              <span
                key={i}
                className="font-semibold text-rose-600 dark:text-rose-300 bg-rose-100/75 dark:bg-rose-500/20 px-0.5 rounded"
              >
                {seg.text}
              </span>
            ) : (
              <React.Fragment key={i}>{seg.text}</React.Fragment>
            ),
          )}
        </button>
      )}
    </div>
  );
};
