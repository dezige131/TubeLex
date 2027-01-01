import { studyDay, type LearningData, type Schedule } from './learning';
import type { SavedWordRecord } from './types';

export function studyStats(data: LearningData, today = studyDay()) {
  const exposed = new Set<string>();
  const videos = new Map<string, Set<string>>();
  const byDay = new Map<number, number>();
  const forgotten = new Map<string, number>();
  const masteredAt = new Map<string, number>();
  let answers = 0, recalled = 0;
  for (const { lemma, videoId } of data.exposures) {
    exposed.add(lemma);
    if (!videos.has(videoId)) videos.set(videoId, new Set());
    videos.get(videoId)!.add(lemma);
  }
  for (const { at, action, lemma } of data.events) {
    const day = studyDay(at);
    if (action === 'master') {
      masteredAt.set(lemma, Math.max(day, masteredAt.get(lemma) ?? 0));
      continue;
    }
    if (action === 'unmaster' || day > today) continue;
    byDay.set(day, (byDay.get(day) ?? 0) + 1);
    if (day >= today - 6) {
      answers++;
      if (action === 'good' || action === 'easy') recalled++;
    }
    if (day >= today - 29 && action === 'again')
      forgotten.set(lemma, 1 + (forgotten.get(lemma) ?? 0));
  }
  let streak = 0;
  const start = byDay.has(today) ? today : today - 1;
  while (byDay.has(start - streak)) streak++;
  return { exposed, videos, byDay, forgotten, masteredAt, streak, accuracy: answers ? Math.round(100 * recalled / answers) : null };
}

export function bookStats(
  source: string[], known: Set<string>, saved: Set<string>, states: Map<string, Schedule>,
  stats: ReturnType<typeof studyStats>, today = studyDay(),
) {
  const unique = new Set(source.map(s => s.toLowerCase()));
  let mastered = 0, studying = 0, due = 0, seen = 0, week = 0, month = 0, forgotten = 0;
  for (const word of unique) {
    if (stats.exposed.has(word)) seen++;
    if (stats.forgotten.has(word)) forgotten++;
    if (known.has(word)) {
      mastered++;
      const day = stats.masteredAt.get(word);
      if (day !== undefined && day >= today - 6) week++;
      if (day !== undefined && day >= today - 29) month++;
    } else if (saved.has(word)) {
      studying++;
      if ((states.get(word)?.due ?? Infinity) <= today) due++;
    }
  }
  return { total: unique.size, mastered, studying, due, seen, week, month, forgotten,
    unseen: unique.size - mastered - studying };
}

export function difficultWords(saved: SavedWordRecord[], known: Set<string>, missed: Map<string, number>) {
  return saved.filter(w => !known.has(w.lemma) && missed.has(w.lemma))
    .sort((a,b) => missed.get(b.lemma)! - missed.get(a.lemma)!);
}
