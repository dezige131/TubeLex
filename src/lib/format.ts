import type { ThemePreference } from './types';

export function formatTimestamp(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export interface HighlightSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Splits a sentence so the target surface word (or lemma stem) can be visually emphasized.
 */
export function splitHighlightedSentence(
  sentence: string,
  surface: string,
  lemma: string,
  spans?: [number, number][],
): HighlightSegment[] {
  if (!sentence) return [];
  if (spans?.length) {
    let offset = 0;
    const segments: HighlightSegment[] = [];
    for (const [start, end] of spans) {
      if (!Number.isInteger(start) || !Number.isInteger(end) ||
          start < offset || end <= start || end > sentence.length) {
        segments.length = 0;
        break;
      }
      if (offset < start) segments.push({ text: sentence.slice(offset, start), highlighted: false });
      segments.push({ text: sentence.slice(start, end), highlighted: true });
      offset = end;
    }
    if (segments.length) {
      if (offset < sentence.length) segments.push({ text: sentence.slice(offset), highlighted: false });
      return segments;
    }
  }
  const targets = Array.from(new Set([surface, lemma].filter(Boolean)))
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);

  if (targets.length === 0) return [{ text: sentence, highlighted: false }];

  const regex = new RegExp(`\\b(${targets.join('|')})\\b`, 'gi');
  const segments: HighlightSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(sentence)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: sentence.slice(lastIndex, match.index), highlighted: false });
    }
    segments.push({ text: match[0], highlighted: true });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < sentence.length) {
    segments.push({ text: sentence.slice(lastIndex), highlighted: false });
  }
  return segments.length > 0 ? segments : [{ text: sentence, highlighted: false }];
}

export function resolvePageDarkTheme(pref: ThemePreference): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  const root = document.documentElement;
  return (
    root.hasAttribute('dark') ||
    root.dataset.theme === 'dark' ||
    root.dataset.prefersColorScheme === 'dark'
  );
}

export function resolveSystemDarkTheme(pref: ThemePreference): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}
