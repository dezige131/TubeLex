import { checkBackup } from './backup-validation';
import { dumpLearning, restoreLearning, logMastery, enqueueStorage, saveRecoverySnapshot } from './learning';
import { browser, type Browser } from 'wxt/browser';
import { normalizeOverlayAppearance } from './appearance';
import { normalizeLogLevel } from './logger';
import { buildVideoTimestampUrl } from './video-url';
import { DEFAULT_SETTINGS, STORAGE_KEYS } from './constants';
import type {
  AIWordExplanation,
  BackupPayload,
  InlineAnnotationStyle,
  PlayerOverlayMode,
  SavedWordRecord,
  UserSettings,
  WordContextSource,
} from './types';

// 所有页面的读改写在扩展后台串行执行，避免两个 YouTube 标签页相互覆盖。
let isWriter = false;
type Change = 'updateSettings'|'addKnownWords'|'removeKnownWord'|'setKnownWords'|'toggleSavedWord'|
  'recordSavedWordEncounters'|'removeSavedWordContext'|'removeSavedWord'|'setVideoAICache'|'clearAICache'|'backup'|'restore';
async function writeData<T>(op: Change, args: unknown[]): Promise<T> {
  const reply = await browser.runtime.sendMessage({type:'TUBELEX_STORAGE', op, args});
  if (!reply?.ok) throw new Error(reply?.error || '本地数据保存失败');
  return reply.result as T;
}

export function registerStorage() {
  isWriter = true;
  const handlers = {
    updateSettings, addKnownWords, removeKnownWord, setKnownWords, toggleSavedWord, recordSavedWordEncounters,
    removeSavedWordContext, removeSavedWord, setVideoAICache, clearAICache,
    restore: restoreBackupPayload, backup: createBackupPayload,
  };
  browser.runtime.onMessage.addListener((message, sender, respond) => {
    if (!message || message.type !== 'TUBELEX_STORAGE' || !Object.hasOwn(handlers,message.op) || !Array.isArray(message.args)) return false;
    if ((message.op === 'restore' || message.op === 'backup') && !sender.url?.startsWith(browser.runtime.getURL('/options.html'))) return false;
    void enqueueStorage(async () => {
      try {
        const action = handlers[message.op as Change] as (...params: unknown[]) => Promise<unknown>;
        const result = await action(...message.args);
        respond({ok:true,result: result instanceof Set ? [...result] : result});
      } catch (e) {
        respond({ok:false,error: e instanceof Error ? e.message : '写入失败'});
      }
    }).catch(() => {});
    return true;
  });
}

function cueFields(c: Partial<WordContextSource>) {
  return {surface: c.surface, spans: c.spans, cueStartMs: c.cueStartMs, cueEndMs: c.cueEndMs};
}

const MAX_CONTEXTS_PER_WORD = 10;
const MAX_SEEN_VIDEO_IDS = 120;

/**
 * Normalize legacy single-source SavedWordRecord into multi-video contexts format seamlessly.
 */
export function normalizeSavedWordRecord(raw: Partial<SavedWordRecord> & { lemma: string }): SavedWordRecord {
  const lemma = raw.lemma.trim().toLowerCase();
  const savedAt = raw.savedAt ?? Date.now();

  let contexts: WordContextSource[] = [];
  if (Array.isArray(raw.contexts) && raw.contexts.length > 0) {
    // Deduplicate by videoId (keep newest)
    const seen = new Set<string>();
    for (const ctx of [...raw.contexts].sort((a, b) => (b.addedAt ?? 0) - (a.addedAt ?? 0))) {
      const key = ctx.videoId || `${ctx.sentence}:${ctx.timestampSec}`;
      if (seen.has(key)) continue;
      seen.add(key);
      contexts.push({
        ...cueFields(ctx),
        videoId: ctx.videoId || '',
        videoTitle: ctx.videoTitle || '未命名视频',
        sentence: ctx.sentence || '',
        timestampSec: Math.max(0, Math.floor(ctx.timestampSec || 0)),
        aiMeaning: ctx.aiMeaning,
        addedAt: ctx.addedAt || savedAt,
      });
    }
    contexts = contexts.slice(0, MAX_CONTEXTS_PER_WORD);
  } else if (raw.videoId || raw.sentence) {
    contexts = [
      {
        ...cueFields(raw),
        videoId: raw.videoId || '',
        videoTitle: raw.videoTitle || '未命名视频',
        sentence: raw.sentence || '',
        timestampSec: Math.max(0, Math.floor(raw.timestampSec || 0)),
        aiMeaning: raw.aiMeaning,
        addedAt: savedAt,
      },
    ];
  }

  const primary = contexts[0];
  const seenSet = new Set<string>(
    Array.isArray(raw.seenVideoIds) ? raw.seenVideoIds.filter(Boolean) : [],
  );
  for (const ctx of contexts) {
    if (ctx.videoId) seenSet.add(ctx.videoId);
  }
  const seenVideoIds = Array.from(seenSet).slice(-MAX_SEEN_VIDEO_IDS);
  const encounterCount = Math.max(
    raw.encounterCount ?? 0,
    seenVideoIds.length,
    contexts.length,
    1,
  );

  return {
    lemma,
    phonetic: raw.phonetic ?? '',
    translation: raw.translation ?? '',
    ...cueFields(primary ?? raw),
    aiMeaning: primary?.aiMeaning,
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    sentence: primary?.sentence ?? raw.sentence ?? '',
    videoId: primary?.videoId ?? raw.videoId ?? '',
    videoTitle: primary?.videoTitle ?? raw.videoTitle ?? '',
    timestampSec: primary?.timestampSec ?? Math.max(0, Math.floor(raw.timestampSec ?? 0)),
    savedAt,
    contexts,
    encounterCount,
    seenVideoIds,
  };
}

function normalizeOverlayMode(
  mode: unknown,
  floatingEnabled?: boolean,
): PlayerOverlayMode {
  if (mode === 'floating' || mode === 'inline' || mode === 'off') {
    return mode;
  }
  if (typeof floatingEnabled === 'boolean') {
    return floatingEnabled ? 'floating' : 'off';
  }
  return DEFAULT_SETTINGS.playerOverlayMode;
}

function normalizeInlineStyle(style: unknown): InlineAnnotationStyle {
  return style === 'bracket' ? 'bracket' : 'ruby';
}

export function mergeSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  const playerOverlayMode = normalizeOverlayMode(raw.playerOverlayMode, raw.floatingEnabled);
  const clamp = (val: unknown, fallback: number, min: number, max: number) =>
    typeof val === 'number' && Number.isFinite(val)
      ? Math.max(min, Math.min(max, Math.round(val)))
      : fallback;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    cet6Only: typeof raw.cet6Only === 'boolean' ? raw.cet6Only : DEFAULT_SETTINGS.cet6Only,
    leadMs: clamp(raw.leadMs, DEFAULT_SETTINGS.leadMs, -5000, 5000),
    cooldownSec: clamp(raw.cooldownSec, DEFAULT_SETTINGS.cooldownSec, 0, 3600),
    dailyNewLimit: clamp(raw.dailyNewLimit, DEFAULT_SETTINGS.dailyNewLimit, 0, 1000),
    hoverPauseDelayMs: clamp(raw.hoverPauseDelayMs, DEFAULT_SETTINGS.hoverPauseDelayMs, 0, 2000),
    playerOverlayMode,
    inlineStyle: normalizeInlineStyle(raw.inlineStyle),
    inlineHideNativeCaptions:
      typeof raw.inlineHideNativeCaptions === 'boolean'
        ? raw.inlineHideNativeCaptions
        : DEFAULT_SETTINGS.inlineHideNativeCaptions,
    floatingEnabled: playerOverlayMode === 'floating',
    floatingPosition: {
      ...DEFAULT_SETTINGS.floatingPosition,
      ...(raw.floatingPosition ?? {}),
    },
    appearance: normalizeOverlayAppearance(raw.appearance),
    ai: {
      ...DEFAULT_SETTINGS.ai,
      ...(raw.ai ?? {}),
    },
    logLevel: normalizeLogLevel(raw.logLevel, DEFAULT_SETTINGS.logLevel),
  };
}

export async function getSettings(): Promise<UserSettings> {
  const res = await browser.storage.local.get(STORAGE_KEYS.SETTINGS);
  return mergeSettings(res[STORAGE_KEYS.SETTINGS] as Partial<UserSettings> | undefined);
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  if (!isWriter) return writeData('updateSettings', [patch]);
  const current = await getSettings();
  let nextOverlayMode = current.playerOverlayMode;
  if (patch.playerOverlayMode !== undefined) {
    nextOverlayMode = normalizeOverlayMode(patch.playerOverlayMode, patch.floatingEnabled);
  } else if (typeof patch.floatingEnabled === 'boolean') {
    if (patch.floatingEnabled) {
      nextOverlayMode = 'floating';
    } else if (current.playerOverlayMode === 'floating') {
      nextOverlayMode = 'off';
    }
  }
  const next: UserSettings = {
    ...current,
    ...patch,
    playerOverlayMode: nextOverlayMode,
    inlineStyle:
      patch.inlineStyle !== undefined
        ? normalizeInlineStyle(patch.inlineStyle)
        : current.inlineStyle,
    floatingEnabled: nextOverlayMode === 'floating',
    floatingPosition: patch.floatingPosition
      ? { ...current.floatingPosition, ...patch.floatingPosition }
      : current.floatingPosition,
    appearance: patch.appearance
      ? normalizeOverlayAppearance({
          inlineBar: { ...current.appearance.inlineBar, ...(patch.appearance.inlineBar ?? {}) },
          inlinePopover: {
            ...current.appearance.inlinePopover,
            ...(patch.appearance.inlinePopover ?? {}),
          },
          floatingCard: {
            ...current.appearance.floatingCard,
            ...(patch.appearance.floatingCard ?? {}),
          },
          sentenceHighlight: {
            ...current.appearance.sentenceHighlight,
            ...(patch.appearance.sentenceHighlight ?? {}),
          },
        })
      : current.appearance,
    ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
    logLevel:
      patch.logLevel !== undefined
        ? normalizeLogLevel(patch.logLevel, current.logLevel)
        : current.logLevel,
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
  if (!isWriter) return new Set(await writeData<string[]>('addKnownWords', [words]));
  const set = await getKnownWords();
  const before = new Set(set);
  for (const w of words) {
    const clean = w.trim().toLowerCase();
    if (clean) set.add(clean);
  }
  await browser.storage.local.set({ [STORAGE_KEYS.KNOWN_WORDS]: Array.from(set) });
  const added = Array.from(set).filter(w=>!before.has(w));
  if (added.length) await logMastery(added,[]);
  return set;
}

export async function removeKnownWord(word: string): Promise<Set<string>> {
  if (!isWriter) return new Set(await writeData<string[]>('removeKnownWord', [word]));
  const set = await getKnownWords();
  const removed = set.delete(word.trim().toLowerCase());
  await browser.storage.local.set({ [STORAGE_KEYS.KNOWN_WORDS]: Array.from(set) });
  if (removed) await logMastery([],[word.trim().toLowerCase()]);
  return set;
}

export async function setKnownWords(words: string[]): Promise<Set<string>> {
  if (!isWriter) return new Set(await writeData<string[]>('setKnownWords', [words]));
  const set = new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean));
  await browser.storage.local.set({ [STORAGE_KEYS.KNOWN_WORDS]: Array.from(set) });
  return set;
}

export async function getSavedWords(): Promise<SavedWordRecord[]> {
  const res = await browser.storage.local.get(STORAGE_KEYS.SAVED_WORDS);
  const rawList = (res[STORAGE_KEYS.SAVED_WORDS] as Array<Partial<SavedWordRecord> & { lemma: string }> | undefined) ?? [];
  return rawList.map(normalizeSavedWordRecord).sort((a, b) => b.savedAt - a.savedAt);
}

export async function toggleSavedWord(
  record: Partial<SavedWordRecord> & { lemma: string },
): Promise<{ saved: boolean; list: SavedWordRecord[] }> {
  if (!isWriter) return writeData('toggleSavedWord', [record]);
  const list = await getSavedWords();
  const key = record.lemma.trim().toLowerCase();
  const existingIdx = list.findIndex((item) => item.lemma.toLowerCase() === key);
  let saved = false;
  if (existingIdx >= 0) {
    list.splice(existingIdx, 1);
    saved = false;
  } else {
    list.unshift(normalizeSavedWordRecord({ ...record, lemma: key, savedAt: Date.now() }));
    saved = true;
  }
  await browser.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: list });
  return { saved, list };
}

export interface EncounterUpdateInput extends Pick<WordContextSource, 'surface' | 'spans' | 'cueStartMs' | 'cueEndMs'> {
  lemma: string;
  videoId: string;
  videoTitle: string;
  sentence: string;
  timestampSec: number;
  aiMeaning?: string;
}

/**
 * Pure helper to merge new video encounters into existing saved word records.
 * Deduplicates strictly by videoId so refreshing/rewatching the same video never double-counts.
 */
export function mergeSavedWordEncounters(
  list: SavedWordRecord[],
  encounters: EncounterUpdateInput[],
  now: number = Date.now(),
): { changed: boolean; updatedCount: number; list: SavedWordRecord[] } {
  if (encounters.length === 0 || list.length === 0) {
    return { changed: false, updatedCount: 0, list };
  }

  const byLemma = new Map<string, EncounterUpdateInput>();
  for (const enc of encounters) {
    const key = enc.lemma.trim().toLowerCase();
    if (key && enc.videoId && !byLemma.has(key)) {
      byLemma.set(key, { ...enc, lemma: key });
    }
  }

  let changed = false;
  let updatedCount = 0;

  const nextList = list.map((raw) => {
    const record = normalizeSavedWordRecord(raw);
    const enc = byLemma.get(record.lemma);
    if (!enc) return record;

    const seenSet = new Set(record.seenVideoIds ?? []);
    const existingCtxIdx = record.contexts.findIndex((c) => c.videoId === enc.videoId);

    // If this video was already recorded, only update aiMeaning if newly enriched
    if (existingCtxIdx >= 0 || seenSet.has(enc.videoId)) {
      if (existingCtxIdx >= 0 && enc.aiMeaning && record.contexts[existingCtxIdx]?.sentence === enc.sentence && !record.contexts[existingCtxIdx]?.aiMeaning) {
        const nextContexts = [...record.contexts];
        const target = nextContexts[existingCtxIdx]!;
        nextContexts[existingCtxIdx] = { ...target, aiMeaning: enc.aiMeaning };
        changed = true;
        return normalizeSavedWordRecord({
          ...record,
          aiMeaning: record.aiMeaning || enc.aiMeaning,
          contexts: nextContexts,
        });
      }
      return record;
    }

    // New distinct video encounter! Prepend context (capped) & increment encounterCount
    const newCtx: WordContextSource = {
      ...cueFields(enc),
      videoId: enc.videoId,
      videoTitle: enc.videoTitle || '未命名视频',
      sentence: enc.sentence,
      timestampSec: Math.max(0, Math.floor(enc.timestampSec)),
      aiMeaning: enc.aiMeaning,
      addedAt: now,
    };

    const nextContexts = [newCtx, ...record.contexts].slice(0, MAX_CONTEXTS_PER_WORD);
    seenSet.add(enc.videoId);
    const nextSeen = Array.from(seenSet).slice(-MAX_SEEN_VIDEO_IDS);

    changed = true;
    updatedCount += 1;

    return {
      ...record,
      ...cueFields(newCtx),
      aiMeaning: enc.aiMeaning,
      sentence: newCtx.sentence,
      videoId: newCtx.videoId,
      videoTitle: newCtx.videoTitle,
      timestampSec: newCtx.timestampSec,
      contexts: nextContexts,
      encounterCount: Math.max(record.encounterCount + 1, nextSeen.length, nextContexts.length),
      seenVideoIds: nextSeen,
    };
  });

  return { changed, updatedCount, list: nextList };
}

export async function recordSavedWordEncounters(
  encounters: EncounterUpdateInput[],
): Promise<{ updatedCount: number; list: SavedWordRecord[] }> {
  if (!isWriter) return writeData('recordSavedWordEncounters', [encounters]);
  const current = await getSavedWords();
  const res = mergeSavedWordEncounters(current, encounters);
  if (res.changed) {
    await browser.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: res.list });
  }
  return { updatedCount: res.updatedCount, list: res.list };
}

export async function removeSavedWordContext(
  lemma: string,
  videoId: string,
): Promise<SavedWordRecord[]> {
  if (!isWriter) return writeData('removeSavedWordContext', [lemma, videoId]);
  const list = await getSavedWords();
  const key = lemma.trim().toLowerCase();
  const next: SavedWordRecord[] = [];

  for (const item of list) {
    if (item.lemma.toLowerCase() !== key) {
      next.push(item);
      continue;
    }
    const remainingContexts = item.contexts.filter((c) => c.videoId !== videoId);
    if (remainingContexts.length === 0) {
      // If user removed the only remaining context, keep word with empty context or drop?
      // Keeping the word itself (just clearing context) prevents accidental loss of the word.
      next.push({
        ...item,
        ...cueFields({}), aiMeaning: undefined,
        sentence: '',
        videoId: '',
        videoTitle: '',
        timestampSec: 0,
        contexts: [],
        encounterCount: 0,
        seenVideoIds: (item.seenVideoIds ?? []).filter((id) => id !== videoId),
      });
    } else {
      const primary = remainingContexts[0]!;
      const nextSeen = (item.seenVideoIds ?? []).filter((id) => id !== videoId);
      next.push({
        ...item,
        ...cueFields(primary), aiMeaning: primary.aiMeaning,
        sentence: primary.sentence,
        videoId: primary.videoId,
        videoTitle: primary.videoTitle,
        timestampSec: primary.timestampSec,
        contexts: remainingContexts,
        encounterCount: Math.max(remainingContexts.length, nextSeen.length),
        seenVideoIds: nextSeen,
      });
    }
  }

  await browser.storage.local.set({ [STORAGE_KEYS.SAVED_WORDS]: next });
  return next;
}

export async function removeSavedWord(lemma: string): Promise<SavedWordRecord[]> {
  if (!isWriter) return writeData('removeSavedWord', [lemma]);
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
  if (!isWriter) return writeData('setVideoAICache', [videoId, entries]);
  const res = await browser.storage.local.get(STORAGE_KEYS.AI_CACHE);
  const all: VideoAICacheMap = {
    ...((res[STORAGE_KEYS.AI_CACHE] as VideoAICacheMap | undefined) ?? {}),
  };
  all[videoId] = {
    ...(all[videoId] ?? {}),
    ...entries,
  };
  // Keep latest 40 videos in AI cache to stay lean
  const current = all[videoId]!;
  delete all[videoId];
  all[videoId] = Object.fromEntries(Object.entries(current).slice(-100));
  const videoIds = Object.keys(all);
  if (videoIds.length > 40) {
    for (const oldId of videoIds.slice(0, videoIds.length - 40)) {
      delete all[oldId];
    }
  }
  await browser.storage.local.set({ [STORAGE_KEYS.AI_CACHE]: all });
}

export async function clearAICache(): Promise<void> {
  if (!isWriter) return writeData('clearAICache', []);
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
      const list =
        (savedChange.newValue as Array<Partial<SavedWordRecord> & { lemma: string }> | undefined) ??
        [];
      handlers.onSavedWords(
        list.map(normalizeSavedWordRecord).sort((a, b) => b.savedAt - a.savedAt),
      );
    }
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

export async function createBackupPayload(): Promise<BackupPayload> {
  if (!isWriter) return writeData('backup', []);
  const [settings, knownSet, savedWords, learning] = await Promise.all([
    getSettings(), getKnownWords(), getSavedWords(), dumpLearning(),
  ]);
  // 接口地址可能包含鉴权参数，连接信息仅限当前设备。
  return {
    schemaVersion: 2, exportedAt: new Date().toISOString(),
    settings: { ...settings, ai: { enabled: false, baseUrl: '', model: settings.ai.model } },
    knownWords: Array.from(knownSet).sort(), savedWords, learning,
  };
}

export async function previewBackup(payload: unknown) {
  checkBackup(payload);
  const local = new Set((await getSavedWords()).map(w => w.lemma));
  const names = new Set(payload.savedWords.map(w => w.lemma.trim().toLowerCase()));
  const overlap = Array.from(names).filter(key => local.has(key)).length;
  return { saved: names.size, known: new Set(payload.knownWords).size, added: names.size - overlap, overlap };
}

export function mergeWordbooks(local: SavedWordRecord[], incoming: SavedWordRecord[]) {
  const combined = new Map(local.map(w => [w.lemma, w]));
  for (const raw of incoming) {
    const word = normalizeSavedWordRecord(raw);
    const old = combined.get(word.lemma);
    if (!old) { combined.set(word.lemma, word); continue; }
    // 合并保留双方原句，同一视频仍只累计一次。
    const seen = new Set([...(old.seenVideoIds || []), ...(word.seenVideoIds || [])]);
    const contexts = [...old.contexts, ...word.contexts];
    combined.set(word.lemma, normalizeSavedWordRecord({
      ...old, tags: Array.from(new Set([...old.tags, ...word.tags])),
      contexts, seenVideoIds: [...seen],
      encounterCount: Math.max(old.encounterCount, word.encounterCount, seen.size),
    }));
  }
  return [...combined.values()].sort((a,b) => b.savedAt - a.savedAt);
}

export async function restoreBackupPayload(payload: unknown, mode: 'merge'|'replace' = 'merge'): Promise<void> {
  checkBackup(payload);
  if (!isWriter) return writeData('restore', [payload, mode]);
  const [current, previous] = await Promise.all([getSettings(), createBackupPayload()]);
  const { knownWords: known, savedWords: saved, learning } = previous;
  const replace = mode === 'replace';
  const nextSettings = mergeSettings({ ...payload.settings, ai: current.ai });
  const nextKnown = new Set(replace ? [] : known);
  for (const w of payload.knownWords) nextKnown.add(w.trim().toLowerCase());
  const nextSaved = mergeWordbooks(replace ? [] : saved, payload.savedWords);
  await saveRecoverySnapshot(previous);
  await restoreLearning(payload.learning ?? { events: [], exposures: [] }, replace);
  try {
    await browser.storage.local.set({
      [STORAGE_KEYS.SETTINGS]: nextSettings,
      [STORAGE_KEYS.KNOWN_WORDS]: [...nextKnown],
      [STORAGE_KEYS.SAVED_WORDS]: nextSaved,
    });
  } catch (err) {
    await restoreLearning(learning ?? { events: [], exposures: [] }, true);
    throw err;
  }
}

function escapeCsvCell(value: string): string {
  const safe = (/^\s*[=+@-]/.test(value) ? "'" + value : value).replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function pickPrimaryContext(
  word: SavedWordRecord,
  preferredVideoId?: string,
): WordContextSource | null {
  if (word.contexts.length === 0) {
    if (!word.sentence && !word.videoId) return null;
    return {
      videoId: word.videoId,
      videoTitle: word.videoTitle,
      sentence: word.sentence,
      timestampSec: word.timestampSec,
      aiMeaning: word.aiMeaning,
      addedAt: word.savedAt,
    };
  }
  if (preferredVideoId) {
    const matched = word.contexts.find((c) => c.videoId === preferredVideoId);
    if (matched) return matched;
  }
  return word.contexts[0] ?? null;
}

export function exportSavedWordsToCSV(
  words: SavedWordRecord[],
  preferredVideoId?: string,
): string {
  const header = [
    'Word',
    'Phonetic',
    'Meaning',
    'AI Context Meaning',
    'Video Count',
    'Example Sentence',
    'Tags',
    'Video Title',
    'Video Link',
  ];
  const rows = words.map((w) => {
    const ctx = pickPrimaryContext(w, preferredVideoId);
    return [
      w.lemma,
      w.phonetic ? `/${w.phonetic}/` : '',
      w.translation,
      ctx?.aiMeaning ?? '',
      String(w.encounterCount),
      ctx?.sentence ?? w.sentence,
      w.tags.join(' '),
      ctx?.videoTitle ?? w.videoTitle,
      ctx?.videoId ? buildVideoTimestampUrl(ctx.videoId, ctx.timestampSec) : '',
    ];
  });
  const lines = [header, ...rows].map((row) => row.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\n');
}

export function exportSavedWordsToAnkiTSV(
  words: SavedWordRecord[],
  preferredVideoId?: string,
): string {
  // Tab-separated format ready for Anki import (Front \t Back \t Tags)
  const cleanTab = (s: string) => s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
  const lines = [
    '#separator:tab',
    '#html:true',
    '#tags column:3',
    ...words.map((w) => {
      const front = `<b>${cleanTab(w.lemma)}</b>${w.phonetic ? ` <span style="color:#64748b">/${cleanTab(w.phonetic)}/</span>` : ''}`;
      const primary = pickPrimaryContext(w, preferredVideoId);
      const aiText = primary?.aiMeaning;
      const meaning = aiText
        ? `<div><b>[语境]</b> ${cleanTab(aiText)}</div><div style="color:#64748b;font-size:0.9em">${cleanTab(w.translation)}</div>`
        : `<div>${cleanTab(w.translation)}</div>`;

      // Include up to 2 example sentences (prioritizing filtered video if active)
      const orderedContexts = preferredVideoId
        ? [
            ...w.contexts.filter((c) => c.videoId === preferredVideoId),
            ...w.contexts.filter((c) => c.videoId !== preferredVideoId),
          ]
        : w.contexts;
      const contextBlocks = (orderedContexts.length > 0 ? orderedContexts.slice(0, 2) : primary ? [primary] : [])
        .map((ctx) => {
          const url = ctx.videoId ? buildVideoTimestampUrl(ctx.videoId, ctx.timestampSec) : '';
          const linkHtml = url
            ? `<div style="margin-top:2px;font-size:0.82em"><a href="${url}">${cleanTab(ctx.videoTitle)} (${Math.floor(ctx.timestampSec)}s)</a></div>`
            : '';
          return `<div style="margin-top:6px;font-style:italic">${cleanTab(ctx.sentence)}</div>${linkHtml}`;
        })
        .join('');

      const back = `${meaning}${contextBlocks}`;
      const tags = ['TubeLex', ...w.tags].join(' ');
      return `${front}\t${back}\t${tags}`;
    }),
  ];
  return lines.join('\n');
}
