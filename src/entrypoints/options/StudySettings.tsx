import React from 'react';
import type { UserSettings } from '../../lib/types';

const fields = [
  ['dailyNewLimit', '每日新学上限', 0, 1000, 1, '项', '填 0 时只安排到期复习。'],
  ['leadMs', '提示提前量', -5000, 5000, 50, '毫秒', '正数提前，负数延后，0 与字幕同步。'],
  ['cooldownSec', '重复提示间隔', 0, 3600, 1, '秒', '主动回跳后可以再次提示。'],
] as const;

export function StudySettings({ settings, onChange }: {
  settings: UserSettings;
  onChange: (patch: Partial<UserSettings>) => Promise<void>;
}) {
  return <section className="rounded-2xl bg-white dark:bg-[#17171c] p-5 border border-slate-200 dark:border-white/10 space-y-4">
    <h3 className="text-[15px] font-bold">学习安排与随播节奏</h3>
    {fields.map(([field, label, min, max, step, unit, help]) =>
      <label key={field} className="flex items-center justify-between gap-3">
        <div className="text-[13px] font-semibold">{label}<p className="text-xs font-normal text-slate-500 dark:text-zinc-400 mt-1">{help}</p></div>
        <span className="text-xs flex items-center gap-2">
          <input aria-label={label} type="number" className="rounded-lg bg-slate-100 dark:bg-white/10 p-2 w-24"
            min={min} max={max} step={step} key={settings[field]} defaultValue={settings[field]}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onBlur={e => {
              const n = e.currentTarget.valueAsNumber;
              const value = Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : settings[field];
              e.currentTarget.value = String(value);
              if (value !== settings[field]) void onChange({ [field]: value });
            }}/>
          {unit}
        </span>
      </label>)}
  </section>;
}
