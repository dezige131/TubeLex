import type { CaptionCue, WordOccurrence } from './types';

// Keep apostrophes, internal dashes and common abbreviations intact.
const TOKEN = /(?:[A-Za-z]\.)+[A-Za-z]\.?|[A-Za-z]+(?:['’][A-Za-z]+)*(?:[-‐‑][A-Za-z]+)*/g;

export interface CaptionToken {
  text: string;
  key: string;
  index: number;
  offset: number;
  startMs: number;
  endMs: number;
  boundary: boolean;
}

/**
 * Preserve the coordinates of every displayed word before filtering.
 * Keep even the shortest words here so "out of" can complete "run out of".
 */
export function tokenize(cues: CaptionCue[]): CaptionToken[] {
  const result: CaptionToken[] = [];
  let tail = '';
  let previousEnd = 0;
  for (let index = 0; index < cues.length; index++) {
    const cue = cues[index]!;
    const pieces = cue.words;
    const cueDur = Math.max(1200, cue.endMs - cue.startMs);
    const totalChars = Math.max(1, cue.text.length);
    let offset = 0;
    let previous = 0;
    let first = true;
    let part = 0;
    for (const match of cue.text.matchAll(TOKEN)) {
      const text = match[0];
      const idx = match.index!;
      let piece = pieces?.[part];
      if (piece && !offset) offset = Math.max(0, cue.text.indexOf(piece.text));
      while (piece && offset + piece.text.length <= idx) {
        const end = offset + piece.text.length;
        piece = pieces?.[++part];
        if (piece) offset = Math.max(end, cue.text.indexOf(piece.text, end));
      }
      // Original word timestamps, or the original whole-cue estimate for untimed text.
      const ratio = idx >= 0 ? Math.min(0.85, idx / totalChars) : 0;
      const approxStart = Math.round(cue.startMs + cueDur * ratio * 0.65);
      const startMs = piece ? piece.startMs : approxStart;
      const endMs = piece ? Math.max(piece.endMs, piece.startMs + 1200) : cue.endMs;
      const separator = (first ? tail : '') + cue.text.slice(previous, idx);
      const boundary = /[.!?。！？,，;；:：\d]/.test(separator) ||
        startMs - previousEnd > 900;
      const key = text.toLowerCase().replace(/’/g, "'").replace(/[‐‑]/g, '-');
      result.push({ text, key, index, offset: idx, startMs, endMs, boundary });
      previous = idx + text.length;
      previousEnd = piece?.endMs ?? cue.endMs;
      first = false;
    }
    tail = first ? '.' : cue.text.slice(previous);
  }
  return result;
}

/** Spans are relative to the saved sentence, even across caption boundaries. */
export function makeOccurrence(
  cues: CaptionCue[], lemma: string, parts: CaptionToken[],
): WordOccurrence {
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  let sentence = cues[first.index]!.text;
  let cursor = first.index;
  let base = 0;
  const spans: [number, number][] = [];
  for (const part of parts) {
    while (cursor < part.index) {
      base = sentence.length + 1;
      sentence += ' ' + cues[++cursor]!.text;
    }
    const begin = base + part.offset;
    const end = begin + part.text.length;
    const lastSpan = spans[spans.length - 1];
    if (lastSpan && /^\s*$/.test(sentence.slice(lastSpan[1], begin))) {
      lastSpan[1] = end;
    } else {
      spans.push([begin, end]);
    }
  }
  return {
    id: [lemma, first.startMs, first.index, first.offset].join('@'),
    lemma, sentence, spans,
    surface: sentence.slice(first.offset, spans[spans.length - 1]![1]),
    startMs: first.startMs, endMs: Math.max(first.startMs, last.endMs),
    cueIndex: first.index, cueStartMs: cues[first.index]!.startMs, cueEndMs: cues[last.index]!.endMs,
  };
}
