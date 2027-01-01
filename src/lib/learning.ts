import { browser } from 'wxt/browser';
import { STORAGE_KEYS } from './constants';
import type { BackupPayload, SavedWordRecord } from './types';

export const grades = ['again', 'hard', 'good', 'easy'] as const;
export type Grade = typeof grades[number];
export interface LearningEvent {
  id: string;
  at: number;
  lemma: string;
  action: Grade | 'master' | 'unmaster';
  videoId?: string;
}
interface Exposure { lemma: string; videoId: string; at: number }
export interface LearningData { events: LearningEvent[]; exposures: Exposure[] }
export interface Schedule {
  first: number;
  last: number;
  due: number;
  interval: number;
  correct: number;
  lapses: number;
  lastGrade: Grade;
}

// Days since the Unix epoch in the learner's local calendar. Adding days stays
// correct across local midnight, leap days and daylight-saving transitions.
export function studyDay(ms = Date.now()) {
  const d = new Date(ms);
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

function nextInterval(previous: Schedule | undefined, grade: Grade, day: number) {
  if (grade === 'again') return 1;
  if (!previous) return { hard: 1, good: 3, easy: 7 }[grade];
  // Repeating a card in a drill does not push tomorrow's assignment further out.
  if (day === studyDay(previous.last)) return previous.interval;
  const factor = { hard: 1.2, good: 2, easy: 3 }[grade];
  return Math.min(180, Math.ceil(previous.interval * factor));
}

export function updateSchedule(previous: Schedule | undefined, grade: Grade, at: number): Schedule {
  const day = studyDay(at);
  const interval = nextInterval(previous, grade, day);
  return {
    first: previous?.first ?? at,
    last: at,
    due: day + interval,
    lastGrade: grade,
    interval,
    correct: grade === 'again' ? 0 : (previous?.correct ?? 0) + 1,
    lapses: (previous?.lapses ?? 0) + Number(grade === 'again'),
  };
}

function chronological(events: LearningEvent[]) {
  return [...events].sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

export function schedules(events: LearningEvent[]) {
  const result = new Map<string, Schedule>();
  for (const { action, at, lemma } of chronological(events)) {
    if (action === 'master' || action === 'unmaster') continue;
    result.set(lemma, updateSchedule(result.get(lemma), action, at));
  }
  return result;
}

export function dailyPlan(
  saved: SavedWordRecord[], known: ReadonlySet<string>, states: ReadonlyMap<string, Schedule>,
  limit: number, today = studyDay(),
) {
  const due: SavedWordRecord[] = [], fresh: SavedWordRecord[] = [];
  let newToday = 0, reviewedToday = 0;
  for (const s of states.values()) {
    if (studyDay(s.first) === today) newToday++;
    else if (studyDay(s.last) === today) reviewedToday++;
  }
  for (const item of saved) {
    if (known.has(item.lemma)) continue;
    const state = states.get(item.lemma);
    if (!state) fresh.push(item);
    else if (state.due <= today) due.push(item);
  }
  due.sort((a, b) => states.get(a.lemma)!.due - states.get(b.lemma)!.due);
  fresh.sort((a, b) => a.savedAt - b.savedAt);
  const additions = fresh.slice(0, Math.max(0, limit - newToday));
  return { newToday, reviewedToday, due, additions, pending: [...due, ...additions] };
}

function cleanText(x: unknown, max: number) {
  return typeof x === 'string' && x.length > 0 && x.length <= max && x.trim() === x;
}

function validTime(at: number) {
  return Number.isSafeInteger(at) && at > 0 && at <= 8_640_000_000_000_000;
}
export function validateLearning(value: unknown): value is LearningData {
  if (!value || typeof value !== 'object') return false;
  const { events, exposures } = value as LearningData;
  if (!Array.isArray(events) || !Array.isArray(exposures)) return false;
  const actions = new Set<string>([...grades, 'master', 'unmaster']);
  const ids = new Set<string>();
  for (const item of events) {
    if (!item || !cleanText(item.id, 128) || ids.has(item.id) || !actions.has(item.action) ||
      !cleanText(item.lemma, 256) || !validTime(item.at) ||
      (item.videoId !== undefined && !cleanText(item.videoId, 128))) return false;
    ids.add(item.id);
  }
  return exposures.every(x => x && validTime(x.at) && cleanText(x.lemma, 256) && cleanText(x.videoId, 128));
}

let background = false;
let dbPromise: Promise<IDBDatabase> | undefined;
function openDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('tubelex-learning', 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('recovery')) db.createObjectStore('recovery');
        if (db.objectStoreNames.contains('events')) return;
        db.createObjectStore('events', { keyPath: 'id' });
        db.createObjectStore('exposures', { keyPath: ['videoId', 'lemma'] });
        db.createObjectStore('schedule', { keyPath: 'lemma' }).createIndex('due', 'due');
      };
      req.onsuccess = () => {
        req.result.onversionchange = () => { req.result.close(); dbPromise = undefined; };
        resolve(req.result);
      };
      req.onerror = () => reject(req.error);
    }).catch(e => { dbPromise = undefined; throw e; });
  }
  return dbPromise;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function transact<T>(names: string[], mode: IDBTransactionMode, fn: (tx: IDBTransaction) => Promise<T>) {
  const tx = (await openDB()).transaction(names, mode);
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || new Error('学习记录写入已中止'));
  });
  try {
    const data = await fn(tx);
    await done;
    return data;
  } catch (err) {
    try { tx.abort(); } catch { /* Already aborted. */ }
    await done.catch(() => undefined);
    throw err;
  }
}

// 单独保存最近一次导入前的副本，恢复学习历史时不清除此表。
export async function saveRecoverySnapshot(payload: BackupPayload) {
  return transact(['recovery'], 'readwrite', tx =>
    request(tx.objectStore('recovery').put(payload, 'previous')));
}

export async function readRecoverySnapshot(): Promise<BackupPayload | undefined> {
  return transact(['recovery'], 'readonly', tx =>
    request(tx.objectStore('recovery').get('previous')));
}

export async function deleteRecoverySnapshot() {
  return transact(['recovery'], 'readwrite', tx =>
    request(tx.objectStore('recovery').delete('previous')));
}

type LearningAction =
  | { op: 'grade'; lemma: string; grade: Grade; videoId?: string }
  | { op: 'expose'; videoId: string; lemmas: string[] }
  | { op: 'mastery'; added: string[]; removed: string[] }
  | { op: 'dump' | 'due' | 'schedule' }
  | { op: 'restore'; data: LearningData; replace: boolean };

type StateRow = Schedule & { lemma: string };

async function execute(action: LearningAction) {
  switch (action.op) {
    case 'expose':
      return transact(['exposures'], 'readwrite', async tx => {
        const store = tx.objectStore('exposures');
        const { videoId } = action;
        // A second play of a video overwrites that video's encounter only.
        for (const lemma of new Set(action.lemmas)) {
          if (cleanText(lemma, 256) && cleanText(videoId, 128)) store.put({ videoId, lemma, at: Date.now() });
        }
      });
    case 'grade':
      return transact(['events', 'schedule'], 'readwrite', async tx => {
        const { lemma, grade, videoId } = action;
        if (!cleanText(lemma, 256) || !grades.includes(grade)) throw new Error('无效复习评分');
        const store = tx.objectStore('schedule');
        const previous: StateRow | undefined = await request(store.get(lemma));
        const at = Math.max(Date.now(), (previous?.last ?? 0) + 1);
        const event: LearningEvent = { id: crypto.randomUUID(), at, lemma, action: grade, videoId: videoId || undefined };
        tx.objectStore('events').add(event);
        store.put({ lemma, ...updateSchedule(previous, grade, at) });
      });
    case 'mastery':
      return transact(['events'], 'readwrite', async tx => {
        const events = tx.objectStore('events');
        const at = Date.now();
        for (const [items, actionName] of [[action.added, 'master'], [action.removed, 'unmaster']] as const) {
          for (const lemma of items) if (cleanText(lemma, 256))
            events.add({ lemma, action: actionName, at, id: crypto.randomUUID() });
        }
      });
    case 'dump':
      return transact(['events', 'exposures'], 'readonly', async tx => {
        const [events, exposures] = await Promise.all([
          request(tx.objectStore('events').getAll()), request(tx.objectStore('exposures').getAll()),
        ]);
        return { events, exposures };
      });
    case 'schedule':
      return transact(['schedule'], 'readonly', tx => request(tx.objectStore('schedule').getAll()));
    case 'due': {
      const rows: StateRow[] = await transact(['schedule'], 'readonly', tx =>
        request(tx.objectStore('schedule').index('due').getAll(IDBKeyRange.upperBound(studyDay()))));
      const result = await browser.storage.local.get([STORAGE_KEYS.KNOWN_WORDS, STORAGE_KEYS.SAVED_WORDS]);
      const archived = new Set(result[STORAGE_KEYS.KNOWN_WORDS] as string[] | undefined);
      const saved = new Set(((result[STORAGE_KEYS.SAVED_WORDS] ?? []) as SavedWordRecord[]).map(w => w.lemma));
      return rows.map(r => r.lemma).filter(key => saved.has(key) && !archived.has(key));
    }
    case 'restore':
      if (!validateLearning(action.data)) throw new Error('复习记录无效');
      return transact(['events', 'exposures', 'schedule'], 'readwrite', async tx => {
        const events = tx.objectStore('events'), exposures = tx.objectStore('exposures');
        const state = tx.objectStore('schedule');
        if (action.replace) { events.clear(); exposures.clear(); }
        for (const row of action.data.events) events.put(row);
        for (const row of action.data.exposures) exposures.put(row);
        state.clear();
        for (const [lemma, entry] of schedules(await request(events.getAll()))) state.put({ lemma, ...entry });
      });
  }
}

// 备份恢复涉及两个存储区，避免在快照与回滚之间插入其他页面的学习事件。
let writes = Promise.resolve();
export function enqueueStorage<T>(task: () => Promise<T>): Promise<T> {
  const result = writes.then(task);
  writes = result.then(() => undefined, () => undefined);
  return result;
}

const channel = 'TUBELEX_LEARNING';
export function registerLearning() {
  if (background) return;
  background = true;
  browser.runtime.onMessage.addListener((msg: unknown, _sender, reply) => {
    const data = msg as { type?: string; action: LearningAction };
    if (data?.type !== channel) return false;
    enqueueStorage(() => execute(data.action)).then(
      value => reply({ ok: true, value }),
      error => reply({ ok: false, message: String(error) }),
    );
    return true;
  });
}

async function rpc<T>(action: LearningAction): Promise<T> {
  if (background) return await execute(action) as T;
  const result = await browser.runtime.sendMessage({ type: channel, action }) as
    { ok: boolean; value: T; message?: string } | undefined;
  if (!result?.ok) throw new Error(result?.message || '学习记录服务暂不可用');
  return result.value;
}

export const gradeWord = (lemma: string, grade: Grade, videoId?: string) =>
  rpc<void>({ op: 'grade', lemma, grade, videoId });
export const getDueLemmas = () => rpc<string[]>({ op: 'due' });
export const logExposure = (videoId: string, lemmas: string[]) =>
  rpc<void>({ op: 'expose', videoId, lemmas });
export const logMastery = (added: string[], removed: string[]) =>
  rpc<void>({ op: 'mastery', added, removed });
export const dumpLearning = () => rpc<LearningData>({ op: 'dump' });
export const restoreLearning = (data: LearningData, replace: boolean) =>
  rpc<void>({ op: 'restore', data, replace });
export const getSchedule = async () =>
  new Map((await rpc<StateRow[]>({ op: 'schedule' })).map(item => [item.lemma, item] as const));
