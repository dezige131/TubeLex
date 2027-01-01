import React, { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { ArrowLeft, Check, Headphones, Shuffle, Volume2 } from 'lucide-react';
import { playPronunciation } from '../lib/audio';
import { splitHighlightedSentence, formatTimestamp } from '../lib/format';
import { gradeWord, grades, type Grade } from '../lib/learning';
import { pickPrimaryContext } from '../lib/storage';
import { buildVideoTimestampUrl } from '../lib/video-url';
import type { AccentType, SavedWordRecord } from '../lib/types';
import { ExamTagBadges } from './Badge';

interface Props {
  words: SavedWordRecord[];
  preferredVideoId?: string;
  accent: AccentType;
  scopeLabel: string;
  onMasterWord: (lemma: string) => Promise<void>;
  onExit: () => void;
}

const labels = { again: '忘记了', hard: '有点难', good: '记得', easy: '很简单' };
const modes = { en: '英译中', zh: '中译英', cloze: '原句 / 短语填空', listen: '听原声猜词' };
type Mode = keyof typeof modes;
const control = 'inline-flex items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-white/10 px-3 py-2 text-xs font-medium hover:bg-slate-200 dark:hover:bg-white/20 disabled:opacity-40';
const card = 'rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#17171c] p-5 shadow-sm';
const primary = 'rounded-xl bg-rose-600 hover:bg-rose-700 px-5 py-3 text-sm font-semibold text-white disabled:opacity-50';
const colors = {
  again: 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200',
  hard: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  good: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-200',
  easy: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
};

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

export function WordbookReview({ words, preferredVideoId, accent, scopeLabel, onMasterWord, onExit }: Props) {
  const [queue, setQueue] = useState(() => [...words]);
  const [cursor, setCursor] = useState(0);
  const [mode, setMode] = useState<Mode>('en');
  const [revealed, setRevealed] = useState(false);
  const [contextIndex, setContextIndex] = useState(0);
  const [auto, setAuto] = useState(false);
  const [hint, setHint] = useState(true);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [rate, setRate] = useState(1);
  const [repeat, setRepeat] = useState(1);
  const [guess, setGuess] = useState('');
  const [mastered, setMastered] = useState(new Set<string>());
  const [forgotten, setForgotten] = useState(0);
  const locked = useRef(false);
  const item = queue[cursor];
  const initial = item && pickPrimaryContext(item, preferredVideoId);
  const contexts = initial ? [initial, ...item!.contexts.filter(c => c !== initial)] : [];
  const ctx = contexts[contextIndex] ?? initial;
  const segments = ctx && item
    ? splitHighlightedSentence(ctx.sentence, ctx.surface || item.lemma, item.lemma, ctx.spans) : [];
  const canHide = segments.some(s => s.highlighted);
  const showWord = revealed || mode === 'en';
  const meaning = ctx?.aiMeaning || item?.translation;
  const answer = segments.filter(s => s.highlighted).map(s => s.text).join(' ') || ctx?.surface || item?.lemma;
  const progress = queue.length ? Math.round(cursor / queue.length * 100) : 0;
  const say = () => item && void playPronunciation(item.lemma, accent);
  const reset = () => {
    setRevealed(false);
    setContextIndex(0);
    setGuess('');
    setStatus('');
  };
  useEffect(() => {
    if (auto && item && mode === 'en') void playPronunciation(item.lemma, accent);
  }, [cursor, auto, item, mode, accent]);

  async function assess(mark: Grade | 'master' | 'skip') {
    if (!item || locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      if (mark === 'master') {
        await onMasterWord(item.lemma);
        setMastered(prev => new Set([...prev, item.lemma]));
        setQueue(prev => prev.filter((w, i) => i <= cursor || w.lemma !== item.lemma));
      } else if (mark !== 'skip') {
        await gradeWord(item.lemma, mark, ctx?.videoId);
        if (mark === 'again') {
          setForgotten(n => n + 1);
          setQueue(prev => {
            const copy = [...prev];
            copy.splice(Math.min(cursor + 4, copy.length), 0, item);
            return copy;
          });
        }
      }
      setCursor(n => n + 1);
      reset();
    } catch (e) {
      setStatus('保存失败，请重试。' + String(e));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function reveal() {
    setRevealed(true);
    if (mode !== 'listen') say();
  }
  async function playClip() {
    if (!ctx?.videoId) return;
    const startMs = ctx.cueStartMs ?? Math.max(0, ctx.timestampSec * 1000 - 1200);
    const endMs = ctx.cueEndMs ?? startMs + 6000;
    setStatus('正在定位原句…');
    try {
      const result = await browser.runtime.sendMessage({
        type: 'TUBELEX_PLAY_CLIP', videoId: ctx.videoId, startMs, endMs, rate, repeat,
      }) as { ok: boolean; error?: string } | undefined;
      setStatus(result?.ok ? '已在视频页定位原句' : result?.error || '原声暂不可用，请打开原片重试');
    } catch {
      setStatus('暂时无法播放，请打开原片重试');
    }
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || busy) return;
      if (e.key === 'Escape') { onExit(); return; }
      if (!item || ['INPUT','TEXTAREA','SELECT'].includes(target?.tagName)) return;
      if (['BUTTON','A'].includes(target?.tagName) && e.key === 'Enter') return;
      if (e.code === 'Space') revealed ? say() : reveal();
      else if (e.key.toLowerCase() === 'r') mode === 'listen' ? void playClip() : say();
      else if (e.key === 'ArrowRight') void assess('skip');
      else if (e.key === 'Enter') void assess('master');
      else if (e.key === 'ArrowLeft') void assess('again');
      else if (revealed && /^[1-4]$/.test(e.key)) void assess(grades[Number(e.key) - 1]!);
      else return;
      e.preventDefault();
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const remaining = words.filter(w => !mastered.has(w.lemma));
  if (!item) return (
    <div className={card + ' text-center space-y-4'}>
      <Check className="mx-auto w-8 h-8 text-emerald-500" />
      <h2 className="font-bold text-xl">本轮练习完成</h2>
      <p>浏览 {cursor} 次 · 重考 {forgotten} 次 · 标熟 {mastered.size} 项</p>
      <div className="flex flex-wrap gap-3 justify-center">
        <button className={primary} onClick={onExit}>返回</button>
        {remaining.length > 0 && [false, true].map(random => (
          <button key={String(random)} className={control} onClick={() => {
            setQueue(random ? shuffle(remaining) : [...remaining]);
            setCursor(0); setForgotten(0); setMastered(new Set()); reset();
          }}>{random ? '随机再刷' : '顺序再刷'}</button>
        ))}
      </div>
    </div>
  );

  return (
    <section className="space-y-4 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <button className={control} disabled={busy} onClick={onExit}><ArrowLeft size={14}/>返回</button>
        <h2 className="font-semibold flex-1">{scopeLabel}</h2>
        <button className={control} disabled={busy || cursor + 1 >= queue.length} onClick={() => {
          setQueue([...queue.slice(0, cursor), ...shuffle(queue.slice(cursor))]); reset();
        }}><Shuffle size={14}/>打乱剩余</button>
      </div>
      <div className={card + ' space-y-5'}>
        <div className="flex items-center gap-2 flex-wrap">
          {(Object.keys(modes) as Mode[]).map(m => <button key={m} aria-pressed={mode === m}
            onClick={() => { setMode(m); reset(); }}
            className={mode === m ? 'px-3 py-2 rounded-lg text-xs font-semibold text-white bg-slate-900 dark:text-slate-900 dark:bg-white' : control}>
            {modes[m]}</button>)}
          <span className="ml-auto font-mono text-xs">{cursor + 1} / {queue.length}</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-white/10">
          <div className="h-full rounded-full bg-rose-500 transition-all" style={{ width: progress + '%' }} />
        </div>
        <div className="text-center space-y-4 py-3">
          {showWord && <>
            <div className="flex justify-center gap-3 items-center flex-wrap">
              <h3 className="text-3xl font-bold tracking-tight">{item.lemma}</h3>
              <button className={control} title="听词典读音 (R)" onClick={say}><Volume2 size={17}/></button>
            </div>
            {item.phonetic && <p className="text-slate-500 dark:text-zinc-400">/{item.phonetic}/</p>}
            <div className="flex justify-center"><ExamTagBadges tags={item.tags} /></div>
          </>}
          {!showWord && mode === 'listen' && <h3 className="text-xl font-semibold">听原句，回忆{item.lemma.includes(' ') ? '短语' : '单词'}</h3>}
          {(mode === 'zh' || revealed || mode === 'cloze' || (mode === 'listen' && hint)) &&
            <div className="text-lg font-semibold leading-relaxed">{meaning}</div>}
          {revealed && ctx?.aiMeaning && <p>{item.translation}</p>}
          {!!ctx?.sentence && (revealed || (hint && mode === 'en') || (mode === 'cloze' && canHide) || (mode === 'zh' && hint && canHide)) &&
            <blockquote className="rounded-xl bg-slate-50 dark:bg-black/25 px-4 py-4 text-base leading-loose">
              {segments.map((s, i) => s.highlighted
                ? <mark key={i} className="bg-transparent text-rose-600 dark:text-rose-300 font-bold">{showWord ? s.text : ' ____ '}</mark>
                : <span key={i}>{s.text}</span>)}
            </blockquote>}
          {!revealed && mode === 'cloze' && !canHide && <p>旧例句缺少准确位置，请根据释义回忆。</p>}
          {!showWord && <input className="rounded-lg border dark:border-white/15 bg-transparent px-3 py-2 max-w-full"
            value={guess} onChange={e => setGuess(e.target.value)} placeholder="输入答案（可选），回车核对"
            onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); reveal(); } }} />}
          {revealed && guess && <div>你的回答 <b>{guess}</b> · 原句用法 <b>{answer}</b></div>}
          {ctx?.videoId && <>
            <div className="flex flex-wrap justify-center gap-2">
              <button onClick={playClip} className={control}><Headphones size={15}/>播放原句</button>
              <select aria-label="播放速度" value={rate} className={control} onChange={e => setRate(+e.target.value)}>
                {[0.5,0.75,1,1.25,1.5].map(n => <option value={n} key={n}>{n}×</option>)}
              </select>
              <select aria-label="播放次数" value={repeat} className={control} onChange={e => setRepeat(+e.target.value)}>
                {[1,2,3,5].map(n => <option value={n} key={n}>{n} 遍</option>)}
              </select>
              {contexts.length > 1 && <button className={control} onClick={() => {
                setContextIndex((contextIndex + 1) % contexts.length);
                setGuess(''); setStatus('');
              }}>换例句 {contextIndex+1} / {contexts.length}</button>}
            </div>
            <a href={buildVideoTimestampUrl(ctx.videoId, ctx.timestampSec)} target="_blank" rel="noopener noreferrer"
               className="block truncate text-xs text-slate-500 dark:text-zinc-400 hover:underline">
              {formatTimestamp(ctx.timestampSec*1000)} · {ctx.videoTitle}
            </a>
          </>}
          {mode === 'listen' && !ctx?.videoId && <button onClick={say} className={control}>没有原片，听词典发音</button>}
          {status && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">{status}</p>}
        </div>
        {!revealed ? <button onClick={reveal} className={primary+' w-full'}>查看答案 · 空格</button> :
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {grades.map((g,i) => <button disabled={busy} key={g} onClick={() => assess(g)}
              className={'p-3 rounded-xl font-semibold hover:brightness-95 ' + colors[g]}>
              {i + 1} · {labels[g]}</button>)}
          </div>}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label><input type="checkbox" checked={hint} onChange={() => setHint(!hint)}/> 提示</label>
          <label><input type="checkbox" checked={auto} onChange={() => setAuto(!auto)}/> 英译中自动发音</label>
          <button className={control+' ml-auto'} disabled={busy} onClick={() => assess('skip')}>跳过</button>
          <button className={control} disabled={busy} onClick={() => assess('master')}>标熟归档</button>
        </div>
      </div>
      <p className="text-xs text-center text-slate-500 dark:text-zinc-400 leading-6">
        空格翻卡 · R 重听 · 1–4 自评 · ← 重考 · → 跳过 · Enter 标熟 · Esc 返回<br/>
        首次复习按难度安排在明天、3 天或 7 天后。忘记的词本轮还会出现。
      </p>
    </section>
  );
}
