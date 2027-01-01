import { describe, expect, it } from 'vitest';
import { dailyPlan, enqueueStorage, schedules, studyDay, updateSchedule, validateLearning, type LearningData } from '../learning';
import { bookStats, difficultWords, studyStats } from '../study-stats';
import type { SavedWordRecord } from '../types';

const at = (date: number) => new Date(2026, 11, date, 10).getTime();
const words = ['run out of', 'mitigate', 'cafe', 'school'].map((lemma, i) =>
  ({lemma, savedAt: at(i+1)}) as SavedWordRecord);

describe('long-term reviews', () => {
  it('uses local days over month boundaries and a maximum of 180 days', () => {
    const initial = updateSchedule(undefined, 'good', new Date(2026,11,31,23,59).getTime());
    expect(initial.due).toBe(studyDay(new Date(2027,0,3,0,1).getTime()));
    const easy = updateSchedule(initial, 'easy', at(34));
    expect(easy.interval).toBe(9);
    expect(updateSchedule({...easy, interval: 120}, 'good', at(43)).interval).toBe(180);
  });
  it('rebuilds the same schedule on restore and keeps next-day review after a same-session retry', () => {
    const events: LearningData['events'] = [
      {id:'3',at:at(4)+1,lemma:'mitigate',action:'easy'},
      {id:'2',at:at(4),lemma:'mitigate',action:'again'},
      {id:'1',at:at(1),lemma:'mitigate',action:'good'},
    ];
    const entries = schedules(events);
    expect(entries.get('mitigate')).toMatchObject({ due: studyDay(at(5)), lapses: 1, correct: 1 });
    const plan = dailyPlan(words, new Set(['cafe']), entries, 1, studyDay(at(5)));
    expect(plan.pending.map(w=>w.lemma)).toEqual(['mitigate','run out of']);
    expect(dailyPlan(words, new Set(['mitigate']), entries, 0, studyDay(at(5))).pending).toHaveLength(0);
  });
  it('does not count a second play as practice or mastery', () => {
    const exposure = {lemma:'run out of', at:at(1), videoId:'vid'};
    const stats = studyStats({events:[],exposures:[exposure,exposure]},studyDay(at(1)));
    expect(stats.streak).toBe(0);
    expect(stats.accuracy).toBeNull();
    expect(stats.videos.get('vid')?.size).toBe(1);
    expect(bookStats(['run out of','run out of'], new Set(), new Set(), new Map(), stats))
      .toMatchObject({total:1,mastered:0,studying:0,seen:1,unseen:1});
  });
  it('measures weak items, mastery history and exposure independently', () => {
    const data: LearningData = {exposures:[],events:[
      {id:'1',at:at(1),lemma:'cafe',action:'master'},
      {id:'2',at:at(5),lemma:'mitigate',action:'again'},
      {id:'3',at:at(6),lemma:'school',action:'hard'},
      {id:'4',at:at(7),lemma:'school',action:'good'},
    ]};
    const stats = studyStats(data,studyDay(at(8)));
    expect(stats.streak).toBe(3);
    expect(stats.accuracy).toBe(33);
    expect(difficultWords(words,new Set(),stats.forgotten).map(w=>w.lemma)).toEqual(['mitigate']);
    const counts = bookStats(words.map(w=>w.lemma), new Set(['cafe']),new Set(['school','mitigate']),
      schedules(data.events),stats,studyDay(at(8)));
    expect(counts).toMatchObject({week:0, month:1, due:1, seen:0, mastered:1, studying:2, unseen:1, forgotten:1});
  });
  it('queues reviews behind restores and unblocks the next write after a failure', async () => {
    const trace: string[] = [];
    const failed = enqueueStorage(async () => {
      trace.push('snapshot');
      await Promise.resolve();
      trace.push('rollback');
      throw new Error('quota');
    });
    const grade = enqueueStorage(async () => { trace.push('grade'); });
    await expect(failed).rejects.toThrow('quota');
    await grade;
    expect(trace).toEqual(['snapshot', 'rollback', 'grade']);
  });
  it('rejects malformed learning backup and duplicate event IDs before import', () => {
    const row = {id:'1',at:at(7),lemma:'school',action:'good'};
    expect(validateLearning({events:[row],exposures:[]})).toBe(true);
    expect(validateLearning({events:[row,row],exposures:[]})).toBe(false);
    expect(validateLearning({events:[{...row,action:'bad'}],exposures:[]})).toBe(false);
    expect(validateLearning({events:[],exposures:[{lemma:'x',at:-1}]})).toBe(false);
  });
});
