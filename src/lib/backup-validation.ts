import { DEFAULT_SETTINGS, TAG_BITS } from './constants';
import { validateLearning } from './learning';
import type { BackupPayload, SavedWordRecord, UserSettings, WordContextSource } from './types';

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function word(v: unknown): v is string {
  return typeof v === 'string' && !!v.trim() && v.length < 512;
}

function context(x: unknown): x is WordContextSource {
  if (
    !object(x) ||
    typeof x.videoId !== 'string' ||
    typeof x.sentence !== 'string' ||
    !finite(x.timestampSec) ||
    typeof x.videoTitle !== 'string'
  ) {
    return false;
  }
  const sentence = x.sentence;
  if ([x.aiMeaning, x.surface].some((v) => v !== undefined && typeof v !== 'string')) return false;
  if ([x.addedAt, x.cueStartMs, x.cueEndMs].some((v) => v !== undefined && !finite(v))) return false;
  if (finite(x.cueStartMs) && finite(x.cueEndMs) && x.cueEndMs < x.cueStartMs) return false;
  return (
    x.spans === undefined ||
    (Array.isArray(x.spans) &&
      x.spans.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every(Number.isInteger) &&
          p[0] >= 0 &&
          p[0] < p[1] &&
          p[1] <= sentence.length,
      ))
  );
}

function saved(x: unknown): x is SavedWordRecord {
  if (
    !object(x) ||
    !word(x.lemma) ||
    !finite(x.savedAt) ||
    typeof x.translation !== 'string' ||
    (x.phonetic !== undefined && typeof x.phonetic !== 'string')
  ) {
    return false;
  }
  if (
    x.tags !== undefined &&
    (!Array.isArray(x.tags) ||
      !x.tags.every((t) => typeof t === 'string' && Object.hasOwn(TAG_BITS, t)))
  ) {
    return false;
  }
  if (x.encounterCount !== undefined && !finite(x.encounterCount)) return false;
  if (
    x.seenVideoIds !== undefined &&
    (!Array.isArray(x.seenVideoIds) || !x.seenVideoIds.every(word))
  ) {
    return false;
  }
  if (x.contexts !== undefined && (!Array.isArray(x.contexts) || !x.contexts.every(context))) {
    return false;
  }
  return context(x);
}

const choices: Record<string, string[]> = {
  theme: ['auto', 'light', 'dark'],
  filterMode: ['level', 'wordlist'],
  accent: ['us', 'uk'],
  levelPreset: ['elementary', 'highschool', 'cet4', 'cet6', 'advanced', 'custom'],
  sortMode: ['order', 'frequency', 'difficulty'],
  wordlistExcludeLevel: ['none', 'zk', 'gk', 'cet4', 'cet6', 'custom'],
  playerOverlayMode: ['floating', 'inline', 'off'],
  inlineStyle: ['ruby', 'bracket'],
  logLevel: ['silent', 'error', 'warn', 'info', 'debug', 'trace'],
};

// Legacy setting keys from earlier drafts that may exist in exported backups; ignored cleanly on restore.
const LEGACY_IGNORED_KEYS = new Set(['floatingMode', 'floatingScale', 'floatingTransparency']);

function settings(x: unknown): x is UserSettings {
  if (!object(x)) return false;
  return Object.entries(x).every(([key, v]) => {
    if (LEGACY_IGNORED_KEYS.has(key)) return true;
    if (!Object.hasOwn(DEFAULT_SETTINGS, key)) return false;
    if (key === 'ai' || key === 'appearance') return object(v);
    if (key === 'targetWordlists') {
      return Array.isArray(v) && v.every((t) => typeof t === 'string' && Object.hasOwn(TAG_BITS, t));
    }
    if (key === 'floatingPosition') {
      return object(v) && finite(v.xPct) && v.xPct <= 100 && finite(v.yPct) && v.yPct <= 100;
    }
    if (choices[key]) return typeof v === 'string' && choices[key]!.includes(v);
    if (typeof v === 'number') {
      const [min, max] = (
        {
          leadMs: [-5000, 5000],
          dailyNewLimit: [0, 1000],
          cooldownSec: [0, 3600],
          floatingMaxCards: [1, 10],
          hoverPauseDelayMs: [0, 2000],
          floatingLingerMs: [100, 120000],
        } as Record<string, [number, number]>
      )[key] ?? [0, 1000000];
      if (!Number.isFinite(v) || v < min || v > max) return false;
    }
    return typeof v === typeof DEFAULT_SETTINGS[key as keyof UserSettings];
  });
}

export function checkBackup(x: unknown): asserts x is BackupPayload {
  if (!object(x) || (x.schemaVersion !== 1 && x.schemaVersion !== 2)) {
    throw new Error('不支持此备份格式，未更改本机记录');
  }
  const learningValid =
    x.schemaVersion === 1
      ? x.learning === undefined || validateLearning(x.learning)
      : validateLearning(x.learning);

  if (
    !settings(x.settings) ||
    !Array.isArray(x.knownWords) ||
    !x.knownWords.every(word) ||
    !Array.isArray(x.savedWords) ||
    !x.savedWords.every(saved) ||
    !learningValid
  ) {
    throw new Error('备份数据不完整或无效，未更改本机记录');
  }
}
