import React from 'react';
import { TAG_LABELS } from '../lib/constants';
import type { ExamTag } from '../lib/types';

const NEUTRAL_TAG_STYLE =
  'bg-slate-100/90 text-slate-600 border-slate-200/80 dark:bg-white/[0.06] dark:text-zinc-300 dark:border-white/[0.1]';

const DISPLAY_PRIORITY: ExamTag[] = ['ielts', 'toefl', 'gre', 'ky', 'cet6', 'cet4', 'gk', 'zk'];

export function ExamTagBadges({ tags, max = 3 }: { tags: ExamTag[]; max?: number }) {
  const ordered = DISPLAY_PRIORITY.filter((t) => tags.includes(t)).slice(0, max);
  if (ordered.length === 0) return null;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {ordered.map((tag) => (
        <span
          key={tag}
          className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium leading-none rounded border ${NEUTRAL_TAG_STYLE}`}
        >
          {TAG_LABELS[tag]}
        </span>
      ))}
    </div>
  );
}
