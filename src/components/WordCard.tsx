import React, { useState } from 'react';
import { Check, Play, Sparkles, Star, Volume2 } from 'lucide-react';
import { lookupAIExplanation } from '../lib/ai';
import type { ResolvedSentenceHighlightVisuals } from '../lib/appearance';
import { playPronunciation } from '../lib/audio';
import { formatTimestamp, splitHighlightedSentence } from '../lib/format';
import type {
  AccentType,
  AIWordExplanation,
  VideoVocabItem,
  WordOccurrence,
} from '../lib/types';
import { ExamTagBadges } from './Badge';

interface WordCardProps {
  item: VideoVocabItem;
  occurrence?: WordOccurrence;
  accent: AccentType;
  isSaved: boolean;
  isActive?: boolean;
  isUpcoming?: boolean;
  aiMap?: Record<string, AIWordExplanation>;
  aiEnabled: boolean;
  aiLoading?: boolean;
  highlightVisuals?: ResolvedSentenceHighlightVisuals;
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
  aiMap,
  aiEnabled,
  aiLoading = false,
  highlightVisuals,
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

  const explanation =
    lookupAIExplanation(aiMap, { lemma: item.lemma, surface, sentence }) ?? item.aiExplanation;
  const segments = splitHighlightedSentence(sentence, surface, item.lemma, activeOcc?.spans);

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
      className={`group relative rounded-xl p-3 transition-all duration-200 ${
        isActive
          ? 'bg-white ring-1 ring-slate-900/25 shadow-sm dark:bg-[#242424] dark:ring-white/30'
          : isUpcoming
            ? 'bg-white ring-1 ring-black/[0.08] dark:bg-[#202020] dark:ring-white/[0.12]'
            : 'bg-white hover:shadow-sm dark:bg-[#212121] dark:hover:bg-[#262626]'
      }`}
    >
      {/* Status ribbon for live timeline */}
      {(isActive || isUpcoming) && (
        <div className="mb-1.5 flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${
              isActive
                ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                : 'bg-black/[0.06] text-slate-600 dark:bg-white/[0.08] dark:text-zinc-300'
            }`}
          >
            {isActive && (
              <span className="w-1.5 h-1.5 rounded-full bg-white dark:bg-zinc-950 animate-pulse" />
            )}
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
            {item.lemma.includes(' ') && (
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-black/[0.05] text-slate-600 dark:bg-white/[0.08] dark:text-zinc-300">
                短语
              </span>
            )}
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
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950 scale-95'
                  : 'text-slate-500 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.1]'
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
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08] transition-colors disabled:opacity-40"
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
                ? 'text-slate-900 bg-black/[0.06] hover:bg-black/[0.1] dark:text-zinc-100 dark:bg-white/[0.1] dark:hover:bg-white/[0.16]'
                : 'text-slate-400 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08]'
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
            title="标为已掌握（以后不再显示）"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 hover:bg-black/[0.06] dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* AI Contextual Meaning (if available) */}
      {explanation && (
        <div className="mt-1.5 rounded-lg px-2.5 py-1.5 bg-[#f4f5f7] dark:bg-white/[0.06]">
          <div className="flex items-center gap-1 text-[12.5px] font-medium text-slate-900 dark:text-zinc-100">
            <Sparkles className="w-3 h-3 text-slate-500 dark:text-zinc-400 shrink-0" />
            <span>{explanation.meaning}</span>
          </div>
          {explanation.note && (
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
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
            className="inline-flex items-center gap-1 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 hover:bg-slate-900 hover:text-white dark:bg-white/[0.08] dark:text-zinc-300 dark:hover:bg-zinc-100 dark:hover:text-zinc-950 transition-colors"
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
          className="mt-2 w-full text-left text-[12px] leading-relaxed px-2.5 py-1.5 rounded-lg bg-[#f4f5f7] hover:bg-[#eceef1] text-slate-600 dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:text-zinc-400 transition-colors"
        >
          {segments.map((seg, i) =>
            seg.highlighted ? (
              <span
                key={i}
                style={highlightVisuals?.highlightStyle}
                className={
                  highlightVisuals
                    ? 'font-semibold'
                    : 'font-semibold text-slate-900 dark:text-zinc-100 bg-black/[0.07] dark:bg-white/[0.12] px-1 rounded'
                }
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
