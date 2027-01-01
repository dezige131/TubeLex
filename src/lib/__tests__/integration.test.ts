import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../constants';
import { checkBackup } from '../backup-validation';
import { floatingLayout } from '../floating';
import { mergeWordbooks, mergeSavedWordEncounters, normalizeSavedWordRecord, exportSavedWordsToCSV, exportSavedWordsToAnkiTSV } from '../storage';
import { after, filterSignature } from '../playback';
import { contextKey } from '../ai';
import type { BackupPayload, WordOccurrence } from '../types';

const initial = { lemma:'run out of', savedAt:100, translation:'用完', sentence:'We ran out of milk.',
  videoId:'abc', timestampSec:2, videoTitle:'Shopping', aiMeaning:'用光', surface:'ran out of',
  spans:[[3,13]] as [number,number][], cueStartMs:1700, cueEndMs:4900 };
const original=normalizeSavedWordRecord(initial);
const backup: BackupPayload = {
  schemaVersion: 2, exportedAt: new Date().toISOString(), settings: DEFAULT_SETTINGS,
  knownWords: ['apple'], savedWords: [original], learning: { events: [], exposures: [] },
};

describe('备份、合并与语境',()=>{
  it('only accepts the current backup format even when all data is present',()=>{
    expect(()=>checkBackup(backup)).not.toThrow();
    for (const schemaVersion of [1, 3, '2', undefined]) {
      expect(()=>checkBackup({...backup, schemaVersion})).toThrow('不支持此备份格式');
    }
  });
  it('requires valid learning records, word lists and settings',()=>{
    for(const data of [{knownWords:undefined},{savedWords:[{...initial,spans:[[3,90]]}]},{settings:{theme:'bad'}},
      {learning:undefined}, {learning:{events:[false],exposures:[]}}, {savedWords:[{...initial,contexts:[null]}]}]){
      expect(()=>checkBackup({...backup,...data})).toThrow('备份数据不完整或无效');
    }
  });
  it('accepts existing preferences without a scale and validates newly saved sizes', () => {
    const { floatingScale, ...previous } = backup.settings;
    expect(floatingScale).toBe(100);
    expect(() => checkBackup({ ...backup, settings: previous })).not.toThrow();
    const checkScale = (value: unknown) => checkBackup({
      ...backup, settings: { ...previous, floatingScale: value },
    });
    for (const scale of [75, 100, 125, 150]) expect(() => checkScale(scale)).not.toThrow();
    for (const scale of [0, 74, 101, 155, '100', null]) expect(() => checkScale(scale)).toThrow();
  });
  it('preserves both videos on repeated merge and associates AI only with the right context',()=>{
    const second=normalizeSavedWordRecord({...initial,videoId:'def',sentence:'We ran out of time.',savedAt:200,aiMeaning:undefined});
    const once=mergeWordbooks([original],[second]);
    const twice=mergeWordbooks(once,[second]);
    expect(once).toEqual(twice);
    expect(once[0]?.contexts).toHaveLength(2);
    expect(once[0]?.contexts[1]?.spans).toEqual(initial.spans);
    expect(exportSavedWordsToCSV(once,'abc')).toContain('用光');
    expect(exportSavedWordsToCSV(once,'def')).not.toContain('用光');
    expect(exportSavedWordsToAnkiTSV(once,'def')).not.toContain('用光');
    expect(contextKey(initial)).not.toBe(contextKey({...initial,sentence:second.sentence}));
    const mismatch=mergeSavedWordEncounters(once,[{...initial,videoId:'def'}]);
    expect(mismatch.changed).toBe(false);
  });
  it('protects exports from active spreadsheet expressions and HTML',()=>{
    const record={...original,translation:'=2+8',lemma:'<b>example</b>'};
    expect(exportSavedWordsToCSV([record])).toContain("'=2+8");
    expect(exportSavedWordsToAnkiTSV([record])).toContain('&lt;b&gt;example');
  });
});

describe('悬浮词卡缩放', () => {
  it('fits cards and gaps in one row while preserving the configured upper limit', () => {
    expect(floatingLayout(320, 4, false, 75).count).toBe(2);
    expect(floatingLayout(320, 4, false, 100).count).toBe(1);
    expect(floatingLayout(550, 4, false, 100).count).toBe(3);
    expect(floatingLayout(550, 4, false, 150).count).toBe(2);
    expect(floatingLayout(550, 4, true, 150).count).toBe(3);
    expect(floatingLayout(1920, 2, false, 75).count).toBe(2);
    expect(floatingLayout(1920, 4, false, 150).count).toBe(4);
  });
  it('reserves player margins and always leaves room for at least one word', () => {
    const layout = floatingLayout(160, 4, false, 150);
    expect(layout.available).toBeLessThanOrEqual(160 - 16);
    expect(layout.count).toBe(1);
    expect(layout.gap).toBe(9);
    expect(layout.cardMaxWidth).toBe(363);
  });
});

describe('长视频定位',()=>{
  const list=Array.from({length:24000},(_,i)=>({startMs:i*500,endMs:i*500+240} as WordOccurrence));
  it('locates the next cue after forward and backward jumps, including exact boundaries',()=>{
    expect(after(list,-1)).toBe(0);
    expect(after(list,12000000)).toBe(list.length);
    expect(after(list,7200100)).toBe(14401);
    expect(after(list,100)).toBe(1);
    expect(after(list,500)).toBe(2);
  });
  it('changing display preferences will not invalidate the vocabulary',()=>{
    expect(filterSignature(DEFAULT_SETTINGS)).toBe(filterSignature({...DEFAULT_SETTINGS,theme:'dark',leadMs:0,floatingScale:150}));
    expect(filterSignature(DEFAULT_SETTINGS)).not.toBe(filterSignature({...DEFAULT_SETTINGS,cet6Only:true}));
  });
});
