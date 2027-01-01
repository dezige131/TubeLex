import React, { useMemo, useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { studyDay, type LearningData, type Schedule, dailyPlan } from '../../lib/learning';
import { bookStats, studyStats, difficultWords } from '../../lib/study-stats';
import { TAG_LABELS } from '../../lib/constants';
import { buildVideoTimestampUrl } from '../../lib/video-url';
import bookData from '../../lib/book-data.json';
import type { SavedWordRecord } from '../../lib/types';

const wrap = 'p-5 rounded-2xl border bg-white border-slate-200 dark:bg-[#17171c] dark:border-white/10 shadow-sm';
const minor = 'text-xs leading-relaxed text-slate-500 dark:text-zinc-400';
const actionButton = 'inline-flex justify-center items-center gap-2 text-sm font-medium bg-rose-600 hover:bg-rose-700 text-white py-2.5 px-4 rounded-xl disabled:opacity-50';
const smallButton = 'inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-slate-100 dark:bg-white/10 hover:bg-slate-200 dark:hover:bg-white/15 text-xs font-semibold';
const tags = ['cet4','cet6','ky','ielts','toefl','gre'] as const;
const pct = (n: number, total: number) => total ? Math.round(n * 1000 / total) / 10 : 0;

interface Props {
  saved: SavedWordRecord[];
  known: Set<string>;
  learning: LearningData;
  states: Map<string, Schedule>;
  limit: number;
  onStart: (words: SavedWordRecord[], label: string) => void;
  onOpen: (target: string) => void;
  today: number;
  reviewOnly?: boolean;
}

export function StudyOverview({ saved, known, learning, states, limit, onStart, onOpen, today, reviewOnly }: Props) {
  const [period, setPeriod] = useState(7);
  const plan = useMemo(() => dailyPlan(saved, known, states, limit, today), [saved, known, states, limit, today]);
  const stats = useMemo(() => studyStats(learning, today), [learning, today]);
  const savedKeys = useMemo(() => new Set(saved.map(w => w.lemma)), [saved]);
  const difficult = useMemo(() => difficultWords(saved, known, stats.forgotten), [saved, known, stats]);
  const books = useMemo(() => tags.map(tag => ({
    tag, ...bookStats(bookData.books[tag], known, savedKeys, states, stats, today),
  })), [known, savedKeys, states, stats, today]);
  const trend = Array.from({length: period}, (_, i) => {
    const date = today - period + i + 1;
    const d = new Date(date * 86400000);
    return { count: stats.byDay.get(date) || 0, label: (d.getUTCMonth()+1) + '/' + d.getUTCDate() };
  });
  const max = Math.max(1, ...trend.map(t => t.count));
  const dates = Array.from(states.entries()).filter(([_, s]) => studyDay(s.first) === today);
  const newPhrases = dates.filter(([lemma]) => lemma.includes(' ')).length;
  const knownPhrases = Array.from(known).filter(lemma => lemma.includes(' ')).length;
  const titles = new Map(saved.flatMap(w => w.contexts.map(c => [c.videoId, c.videoTitle] as const)));
  const sources = Array.from(stats.videos).sort((a,b) => b[1].size - a[1].size).slice(0, 5);
  const fresh = plan.additions.length;
  const due = plan.due.length;
  const remaining = saved.filter(w => !known.has(w.lemma));
  const todayLabel = new Date().toLocaleDateString('zh-CN', {month:'long', day:'numeric', weekday:'short'});
  return <div className="space-y-4">
    <header className="flex items-center justify-between gap-2">
      <h2 className="text-xl font-bold tracking-tight">{reviewOnly ? '复习中心' : '学习概览'}</h2>
      <span className={minor}>{todayLabel}</span>
    </header>
    <section className={wrap}>
      <div className="flex flex-wrap gap-4 items-center justify-between mb-5">
        <div>
          <h3 className="font-bold text-lg">{plan.pending.length ? '今天还要练习 ' + plan.pending.length + ' 项'
            : !saved.length ? '从视频中收藏第一条原句' : '今天的任务已完成'}</h3>
          <p className={minor}>{!saved.length ? '在 YouTube 英文视频中点词卡上的星标，即可开始学习。'
            : '先复习 ' + due + ' 项，再新学 ' + fresh + ' 项。每日新学上限为 ' + limit + ' 项。'}</p>
        </div>
        <div className="flex gap-2">
          {reviewOnly && remaining.length > 0 && <button className={smallButton} onClick={() => onStart(remaining, '自由练习')}>自由练习</button>}
          <button className={actionButton} onClick={() => {
            if (plan.pending.length) onStart(plan.pending, '今日任务');
            else if (!saved.length) onOpen('settings');
            else onOpen('wordbook');
          }}>{plan.pending.length ? '开始今日练习' : !saved.length ? '选择学习水平' : '浏览收藏'} <ArrowRight size={16}/></button>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          ['已复习', plan.reviewedToday + ' / ' + (plan.reviewedToday + due), '按不同词条计'],
          ['今日新学', plan.newToday + ' / ' + limit, (dates.length - newPhrases) + ' 单词 · ' + newPhrases + ' 短语'],
          ['近 7 天记得率', stats.accuracy === null ? '—' : stats.accuracy + '%', '选记得或很简单'],
          ['连续练习', stats.streak + ' 天', '按自评日期计'],
        ].map(([name,val,note]) => <div className="p-3 bg-slate-50 dark:bg-white/5 rounded-xl" key={name}>
          <div className={minor}>{name}</div>
          <strong className="block py-1 text-xl tabular-nums">{val}</strong>
          <p className={minor}>{note}</p>
        </div>)}
      </div>
    </section>
    {reviewOnly && <section className={wrap}>
      <h3 className="font-bold text-base mb-2">今日安排</h3>
      <p className={minor}>每次自评后自动保存。跳过的词条会留在待办中。忘记的词本轮重考，明天再复习。</p>
      <div className="mt-4 divide-y divide-slate-100 dark:divide-white/10">
        {plan.pending.slice(0,50).map((w,i) => <div key={w.lemma} className="flex py-2.5 gap-2 items-center">
          <span className={minor}>{i < due ? '到期' : '新学'}</span>
          <b className="text-sm">{w.lemma}</b>
          <button className={smallButton + ' ml-auto'} onClick={() => onStart([w], '单项练习')}>练习</button></div>)}
        {plan.pending.length > 50 && <p className={minor}>仅列出前 50 项，开始练习会包含全部任务。</p>}
      </div>
    </section>}
    {!reviewOnly && <section className={wrap}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h3 className="font-bold text-base">练习趋势</h3>
          <p className={minor}>共自评 {trend.reduce((sum,x) => sum + x.count, 0)} 次 · 累计掌握 {known.size - knownPhrases} 个单词、{knownPhrases} 个短语</p></div>
        <div className="flex gap-1">{[7,30].map(n => <button key={n} onClick={() => setPeriod(n)}
          aria-pressed={period===n} className={smallButton+(period===n?' text-rose-600 dark:text-rose-300':'')}>{n} 天</button>)}</div>
      </div>
      <div className="flex gap-1.5 items-end mt-5">
        {trend.map(({count,label},i) => <div title={label+' · '+count+' 次'} aria-label={label+' 练习 '+count+' 次'}
            className="flex-1 min-w-0 flex flex-col justify-end items-center" key={label}>
          {period===7 && <span className={minor}>{count}</span>}
          <div className={'w-full max-w-10 rounded-t-md '+(count?'bg-rose-500':'bg-slate-200 dark:bg-zinc-600')}
            style={{height:Math.max(3,94*count/max)}}/>
          <div className="text-[10px] text-slate-500 dark:text-zinc-400 h-5 pt-1">{period===7 || i%7===2 ? label : ''}</div>
        </div>)}
      </div>
    </section>}
    <div className={'grid gap-4 ' + (reviewOnly ? '' : 'sm:grid-cols-2')}>
      <section className={wrap}>
        <div className="flex gap-2 justify-between items-center mb-3">
          <h3 className="text-base font-bold">近 30 天易忘词</h3>
          {difficult.length > 0 && <button onClick={() => onStart(difficult, '易忘词强化')} className={smallButton}>强化练习</button>}
        </div>
        {!difficult.length ? <p className={minor}>选择“忘记了”的在学词会出现在这里。</p> :
          difficult.slice(0,5).map(w => <button key={w.lemma} onClick={() => onStart([w], '易忘词强化')}
            className="w-full flex py-1.5 text-sm items-center gap-2 hover:text-rose-500">
            <span className="truncate">{w.lemma}</span><span className={minor+' ml-auto shrink-0'}>{stats.forgotten.get(w.lemma)} 次</span>
            <ChevronRight size={14}/></button>)}
      </section>
      {!reviewOnly && <section className={wrap+' min-w-0'}>
        <h3 className="text-base font-bold mb-3">视频贡献</h3>
        {!sources.length && <p className={minor}>开始观看后，这里会按不同词条数列出视频。</p>}
        {sources.map(([id, words]) => <a key={id} title={titles.get(id) || id}
            target="_blank" rel="noopener noreferrer" href={buildVideoTimestampUrl(id, 0)}
            className="flex items-center py-1.5 text-sm gap-2 hover:text-rose-500">
          <span className="truncate">{titles.get(id)||id}</span><span className={minor+' ml-auto shrink-0'}>{words.size} 项</span></a>)}
      </section>}
    </div>
    {!reviewOnly && <section className={wrap}>
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h3 className="font-bold text-base">内置词书覆盖率</h3>
        <button className={smallButton} onClick={() => onOpen('settings')}>选择目标词书</button>
      </div>
      <p className={minor+' mt-2'}>词库 {bookData.version} · 按标准词条去重。六级含四级，雅思、托福与 GRE 为精选备考词。接触率取自播放记录，掌握率只计手动标熟。</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {books.map(b => <article key={b.tag} className="p-3.5 border rounded-xl border-slate-200/80 dark:border-white/10">
          <div className="flex gap-2 items-center justify-between">
            <h4 className="font-bold text-sm">{TAG_LABELS[b.tag]} · {b.total.toLocaleString()}</h4>
            <span className={minor}>掌握 {pct(b.mastered,b.total)}% · 接触 {pct(b.seen,b.total)}%</span>
          </div>
          <div className="my-3 flex h-1.5 rounded-full overflow-hidden bg-slate-100 dark:bg-white/10">
            <span className="bg-emerald-500" style={{width:pct(b.mastered,b.total)+'%'}}/>
            <span className="bg-indigo-400" style={{width:pct(b.studying,b.total)+'%'}}/>
          </div>
          <p className={minor}><b className="text-emerald-700 dark:text-emerald-400">掌握 {b.mastered}</b> · 在学 {b.studying} · 未学 {b.unseen}</p>
          <p className={minor}>到期 {b.due} · 30 天遗忘 {b.forgotten} · 近 7 / 30 天标熟 {b.week} / {b.month}</p>
        </article>)}
      </div>
    </section>}
  </div>;
}
