import type { UserSettings, VideoVocabItem } from './types';

/** First occurrence strictly after t. */
export function after(list: readonly {startMs: number}[], t: number) {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (list[mid]!.startMs <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function rankPrompt(item: VideoVocabItem, due: Set<string>, settings: UserSettings) {
  if (due.has(item.lemma)) return 5;
  const target = item.entry.tags.some(t => settings.targetWordlists.includes(t));
  if (target) return item.lemma.includes(' ') ? 4 : 3;
  return item.count > 1 ? 2 : 1;
}

export function filterSignature(s: UserSettings) {
  return JSON.stringify([s.filterMode,s.levelPreset,s.customFreqRank,s.targetWordlists,
    s.wordlistExcludeLevel,s.wordlistExcludeFreqRank,s.sortMode,s.cet6Only]);
}

export interface Clip { startMs:number; endMs:number; rate:number; repeat:number; }
export class ClipPlayer {
  private stopCurrent?: () => void;
  stop() { this.stopCurrent?.(); }
  start(video: HTMLVideoElement, clip: Clip) {
    this.stop();
    const start = Math.max(0, clip.startMs / 1000);
    const end = Math.max(start + .35, clip.endMs / 1000);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    let count = Math.max(1, Math.min(10, Math.floor(clip.repeat) || 1));
    const originalRate = video.playbackRate;
    video.playbackRate = Math.min(2, Math.max(.25, clip.rate || 1));
    const play = () => {
      video.currentTime = start;
      video.play().catch(() => { if (this.stopCurrent === stop) this.stop(); });
    };
    const advance = () => {
      if (video.seeking || video.paused) return;
      if (video.currentTime < start - 0.4 || video.currentTime > end + .75) return this.stop();
      if (video.currentTime < end) return;
      if (--count > 0) play();
      else {
        video.pause();
        // 停在本句最后一个时间点，下一句紧接时仍能重复当前原句。
        if (video.currentTime >= end) video.currentTime = end - .001;
        this.stop();
      }
    };
    const timer = setInterval(advance, 65);
    const stop = () => {
      clearInterval(timer);
      video.playbackRate = originalRate;
      this.stopCurrent = undefined;
    };
    this.stopCurrent = stop;
    play();
  }
}
