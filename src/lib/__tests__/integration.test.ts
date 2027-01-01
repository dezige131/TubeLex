import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { checkBackup } from '../backup-validation';
import {
  mergeWordbooks,
  mergeSavedWordEncounters,
  normalizeSavedWordRecord,
  exportSavedWordsToCSV,
  exportSavedWordsToAnkiTSV,
} from '../storage';
import { after, filterSignature } from '../playback';
import { contextKey, lookupAIExplanation } from '../ai';
import type { BackupPayload, WordOccurrence } from '../types';

const initial = {
  lemma: 'run out of',
  savedAt: 100,
  translation: '用完',
  sentence: 'We ran out of milk.',
  videoId: 'abc',
  timestampSec: 2,
  videoTitle: 'Shopping',
  aiMeaning: '用光',
  surface: 'ran out of',
  spans: [[3, 13]] as [number, number][],
  cueStartMs: 1700,
  cueEndMs: 4900,
};
const original = normalizeSavedWordRecord(initial);
const backup: BackupPayload = {
  schemaVersion: 2,
  exportedAt: new Date().toISOString(),
  settings: DEFAULT_SETTINGS,
  knownWords: ['apple'],
  savedWords: [original],
  learning: { events: [], exposures: [] },
};

describe('备份、合并与语境', () => {
  it('accepts both v1 legacy and v2 backups and rejects unsupported versions', () => {
    expect(() => checkBackup(backup)).not.toThrow();
    const { learning: _omit, ...v1Backup } = backup;
    expect(() => checkBackup({ ...v1Backup, schemaVersion: 1 })).not.toThrow();
    for (const schemaVersion of [0, 3, '2', undefined]) {
      expect(() => checkBackup({ ...backup, schemaVersion })).toThrow('不支持此备份格式');
    }
  });

  it('requires valid learning records, word lists and settings', () => {
    for (const data of [
      { knownWords: undefined },
      { savedWords: [{ ...initial, spans: [[3, 90]] }] },
      { settings: { theme: 'bad' } },
      { learning: undefined },
      { learning: { events: [false], exposures: [] } },
      { savedWords: [{ ...initial, contexts: [null] }] },
    ]) {
      expect(() => checkBackup({ ...backup, ...data })).toThrow('备份数据不完整或无效');
    }
  });

  it('preserves appearance, logLevel, and legacy floating draft keys cleanly', () => {
    expect(() =>
      checkBackup({
        ...backup,
        settings: {
          ...backup.settings,
          playerOverlayMode: 'inline',
          logLevel: 'debug',
          floatingScale: 120,
        },
      }),
    ).not.toThrow();
  });

  it('preserves both videos on repeated merge and associates AI only with the right context', () => {
    const second = normalizeSavedWordRecord({
      ...initial,
      videoId: 'def',
      sentence: 'We ran out of time.',
      savedAt: 200,
      aiMeaning: undefined,
    });
    const once = mergeWordbooks([original], [second]);
    const twice = mergeWordbooks(once, [second]);
    expect(once).toEqual(twice);
    expect(once[0]?.contexts).toHaveLength(2);
    expect(once[0]?.contexts[1]?.spans).toEqual(initial.spans);
    expect(exportSavedWordsToCSV(once, 'abc')).toContain('用光');
    expect(exportSavedWordsToCSV(once, 'def')).not.toContain('用光');
    expect(exportSavedWordsToAnkiTSV(once, 'def')).not.toContain('用光');
    expect(contextKey(initial)).not.toBe(
      contextKey({ ...initial, sentence: second.sentence }),
    );
    const aiMap = {
      [contextKey(initial)]: { meaning: '用光', updatedAt: 100 },
    };
    expect(lookupAIExplanation(aiMap, initial)?.meaning).toBe('用光');
    expect(
      lookupAIExplanation(aiMap, { ...initial, sentence: second.sentence }),
    ).toBeUndefined();
    const mismatch = mergeSavedWordEncounters(once, [{ ...initial, videoId: 'def' }]);
    expect(mismatch.changed).toBe(false);
  });

  it('protects exports from active spreadsheet expressions and HTML', () => {
    const record = { ...original, translation: '=2+8', lemma: '<b>example</b>' };
    expect(exportSavedWordsToCSV([record])).toContain("'=2+8");
    expect(exportSavedWordsToAnkiTSV([record])).toContain('&lt;b&gt;example');
  });
});

describe('长视频定位', () => {
  const list = Array.from(
    { length: 24000 },
    (_, i) => ({ startMs: i * 500, endMs: i * 500 + 240 }) as WordOccurrence,
  );
  it('locates the next cue after forward and backward jumps, including exact boundaries', () => {
    expect(after(list, -1)).toBe(0);
    expect(after(list, 12000000)).toBe(list.length);
    expect(after(list, 7200100)).toBe(14401);
    expect(after(list, 100)).toBe(1);
    expect(after(list, 500)).toBe(2);
  });
  it('changing display preferences will not invalidate the vocabulary', () => {
    expect(filterSignature(DEFAULT_SETTINGS)).toBe(
      filterSignature({
        ...DEFAULT_SETTINGS,
        theme: 'dark',
        leadMs: 0,
        hoverPauseDelayMs: 800,
      }),
    );
    expect(filterSignature(DEFAULT_SETTINGS)).not.toBe(
      filterSignature({ ...DEFAULT_SETTINGS, cet6Only: true }),
    );
  });
});
