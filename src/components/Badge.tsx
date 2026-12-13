import React from 'react';
import { TAG_LABELS } from '../lib/constants';
import type { ExamTag } from '../lib/types';

const TAG_STYLES: Record<ExamTag, string> = {
  zk: 'bg-slate-100 text-slate-600 border-slate-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  gk: 'bg-slate-100 text-slate-700 border-slate-200/80 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  cet4: 'bg-sky-50 text-sky-700 border-sky-200/70 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/25',
  cet6: 'bg-blue-50 text-blue-700 border-blue-200/70 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/25',
  ky: 'bg-indigo-50 text-indigo-700 border-indigo-200/70 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/25',
  ielts: 'bg-emerald-50 text-emerald-700 border-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/25',
  toefl: 'bg-amber-50 text-amber-700 border-amber-200/70 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25',
  gre: 'bg-rose-50 text-rose-700 border-rose-200/70 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25',
  oxford: 'bg-teal-50 text-teal-700 border-teal-200/70 dark:bg-teal-500/15 dark:text-teal-300 dark:border-teal-500/25',
};

const DISPLAY_PRIORITY: ExamTag[] = ['ielts', 'toefl', 'gre', 'ky', 'cet6', 'cet4', 'gk', 'zk'];

export function ExamTagBadges({ tags, max = 3 }: { tags: ExamTag[]; max?: number }) {
  const ordered = DISPLAY_PRIORITY.filter((t) => tags.includes(t)).slice(0, max);
  if (ordered.length === 0) return null;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {ordered.map((tag) => (
        <span
          key={tag}
          className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium leading-none rounded border ${TAG_STYLES[tag]}`}
        >
          {TAG_LABELS[tag]}
        </span>
      ))}
    </div>
  );
}
