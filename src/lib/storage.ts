import { browser, type Browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from './constants';
import type {
  AIWordExplanation,
  BackupPayload,
  SavedWordRecord,
  UserSettings,
} from './types';

function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    floatingPosition: {
      ...DEFAULT_SETTINGS.floatingPosition,
      ...(raw.floatingPosition ?? {}),
    },
    ai: {
      ...DEFAULT_SETTINGS.ai,
      ...(raw.ai ?? {}),
    },
  };
}

export async function getSettings(): Promise<UserSettings> {
  const res = await browser.storage.local.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(res[STORAGE_KEYS.SETTINGS] as Partial<UserSettings> | undefined);
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings();
  const next: UserSettings = {
    ...current,
    ...patch,
    floatingPosition: patch.floatingPosition
      ? { ...current.floatingPosition, ...patch.floatingPosition }
      : current.floatingPosition,
    ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
  };
  await browser.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

export async function getKnownWords(): Promise<Set<string>> {
  const res = await browser.storage.local.get(STORAGE_KEYS.KNOWN_WORDS);
  const arr = (res[STORAGE_KEYS.KNOWN_WORDS] as string[] | undefined) ?? [];
  return new Set(arr.map((w) => w.toLowerCase()));
}

export async function addKnownWords(words: string[]): Promise<Set<string>> {
  const set = await getKnownWords();
  for (const w of words) {
    const clean = w.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  await browser.storage.local.set({ [STORAGE_KEYS.KNOWN_WORDS]: Array.from(set) });
  return set;
}

export async function removeKnownWord(word: string): Promise<Set<string>> {
  const set = await getKnownWords();
  set.delete(word.trim().toLowerCase());
  await browser.storage.local.set({ [STORAGE_KEYS.KNOWN_WORDS]: Array.from(set) });
  return set;
}

export async function setKnownWords(words: string[]): Promise<Set<string>> {
  const set = new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean));
  await browser.storage.local.set({ [STORAGE_KEYS.KNOWN_WORDS]: Array.from(set) });
  return set;
}

export async function getSavedWords(): Promise<SavedWordRecord[]> {
  const res = await browser.storage.local.get(STORAGE_KEYS.SAVED_WORDS);
  const list = (res[STORAGE_KEYS.SAVED_WORDS] as SavedWordRecord[] | undefined) ?? [];
  return list.sort((a, b) => b.savedAt - a.savedAt);
}

export async function toggleSavedWord(
  record: SavedWordRecord,
): Promise<{ saved: boolean; list: SavedWordRecord[] }> {
  const list = await getSavedWords();
  const key = record.lemma.toLowerCase();
  const existingIdx = list.findIndex((item) => item.lemma.toLowerCase() === key);
  let saved = false;
  if (existingIdx >= 0) {
    list.splice(existingIdx, 1);
    saved = false;
  } else {
    list.unshift({ ...record, lemma: key, savedAt: Date.now() });
    saved = true;
  }
  await browser.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: list });
  return { saved, list };
}

export async function removeSavedWord(lemma: string): Promise<SavedWordRecord[]> {
  const list = await getSavedWords();
  const next = list.filter((w) => w.lemma.toLowerCase() !== lemma.toLowerCase());
  await browser.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: next });
  return next;
}

export type VideoAICacheMap = Record<string, Record<string, AIWordExplanation>>;

export async function getVideoAICache(
  videoId: string,
): Promise<Record<string, AIWordExplanation>> {
  const res = await browser.storage.local.get(STORAGE_KEYS.AI_CACHE);
  const all = (res[STORAGE_KEYS.AI_CACHE] as VideoAICacheMap | undefined) ?? {};
  return all[videoId] ?? {};
}

export async function setVideoAICache(
  videoId: string,
  entries: Record<string, AIWordExplanation>,
): Promise<void> {
  const res = await browser.storage.local.get(STORAGE_KEYS.AI_CACHE);
  const all: VideoAICacheMap = {
    ...((res[STORAGE_KEYS.AI_CACHE] as VideoAICacheMap | undefined) ?? {}),
  };
  all[videoId] = {
    ...(all[videoId] ?? {}),
    ...entries,
  };
  // Keep latest 80 videos in AI cache to stay lean
  const videoIds = Object.keys(all);
  if (videoIds.length > 80) {
    for (const oldId of videoIds.slice(0, videoIds.length - 80)) {
      delete all[oldId];
    }
  }
  await browser.storage.local.set({ [STORAGE_KEYS.AI_CACHE]: all });
}

export async function clearAICache(): Promise<void> {
  await browser.storage.local.remove(STORAGE_KEYS.AI_CACHE);
}

export function onStorageChanges(handlers: {
  onSettings?: (settings: UserSettings) => void;
  onKnownWords?: (known: Set<string>) => void;
  onSavedWords?: (saved: SavedWordRecord[]) => void;
}): () => void {
  const listener = (
    changes: Record<string, Browser.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    const settingsChange = changes[STORAGE_KEYS.SETTINGS];
    if (settingsChange && handlers.onSettings) {
      handlers.onSettings(
        mergeSettings(settingsChange.newValue as Partial<UserSettings> | undefined),
      );
    }
    const knownChange = changes[STORAGE_KEYS.KNOWN_WORDS];
    if (knownChange && handlers.onKnownWords) {
      const arr = (knownChange.newValue as string[] | undefined) ?? [];
      handlers.onKnownWords(new Set(arr.map((w) => w.toLowerCase())));
    }
    const savedChange = changes[STORAGE_KEYS.SAVED_WORDS];
    if (savedChange && handlers.onSavedWords) {
      const list = (savedChange.newValue as SavedWordRecord[] | undefined) ?? [];
      handlers.onSavedWords([...list].sort((a, b) => b.savedAt - a.savedAt));
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function createBackupPayload(): Promise<BackupPayload> {
  const [settings, knownSet, savedWords] = await Promise.all([
    getSettings(),
    getKnownWords(),
    getSavedWords(),
  ]);
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    settings,
    knownWords: Array.from(knownSet).sort(),
    savedWords,
  };
}

export async function restoreBackupPayload(payload: BackupPayload): Promise<void> {
  if (!payload || payload.schemaVersion !== 1) {
    throw new Error('无效的备份文件格式或版本不兼容');
  }
  const nextSettings = mergeSettings(payload.settings);
  const nextKnown = Array.isArray(payload.knownWords)
    ? Array.from(new Set(payload.knownWords.map((w) => String(w).trim().toLowerCase()).filter(Boolean)))
    : [];
  const nextSaved = Array.isArray(payload.savedWords) ? payload.savedWords : [];
  await browser.storage.local.set({
    [STORAGE_KEYS.SETTINGS]: nextSettings,
    [STORAGE_KEYS.KNOWN_WORDS]: nextKnown,
    [STORAGE_KEYS.SAVED_WORDS]: nextSaved,
  });
}

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildYouTubeTimestampUrl(videoId: string, seconds: number): string {
  const sec = Math.max(0, Math.floor(seconds));
  return `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&t=${sec}s`;
}

export function exportSavedWordsToCSV(words: SavedWordRecord[]): string {
  const header = ['Word', 'Phonetic', 'Meaning', 'AI Context Meaning', 'Example Sentence', 'Tags', 'Video Title', 'YouTube Link'];
  const rows = words.map((w) => [
    w.lemma,
    w.phonetic ? `/${w.phonetic}/` : '',
    w.translation,
    w.aiMeaning ?? '',
    w.sentence,
    w.tags.join(' '),
    w.videoTitle,
    buildYouTubeTimestampUrl(w.videoId, w.timestampSec),
  ]);
  const lines = [header, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\n');
}

export function exportSavedWordsToAnkiTSV(words: SavedWordRecord[]): string {
  // Tab-separated format ready for Anki import (Front \t Back \t Tags)
  const cleanTab = (s: string) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
  const lines = [
    '#separator:tab',
    '#html:true',
    '#tags column:3',
    ...words.map((w) => {
      const front = `<b>${cleanTab(w.lemma)}</b>${w.phonetic ? ` <span style="color:#64748b">/${cleanTab(w.phonetic)}/</span>` : ''}`;
      const meaning = w.aiMeaning
        ? `<div><b>[语境]</b> ${cleanTab(w.aiMeaning)}</div><div style="color:#64748b;font-size:0.9em">${cleanTab(w.translation)}</div>`
        : `<div>${cleanTab(w.translation)}</div>`;
      const url = buildYouTubeTimestampUrl(w.videoId, w.timestampSec);
      const back = `${meaning}<br><div style="margin-top:6px;font-style:italic">${cleanTab(w.sentence)}</div><div style="margin-top:4px;font-size:0.85em"><a href="${url}">${cleanTab(w.videoTitle)} (${Math.floor(w.timestampSec)}s)</a></div>`;
      const tags = ['TubeLex', ...w.tags].join(' ');
      return `${front}\t${back}\t${tags}`;
    }),
  ];
  return lines.join('\n');
}
