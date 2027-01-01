import React from 'react';
import { useFloatingPosition } from '../../components/useFloatingPosition';
import { FLOATING_SCALE } from '../../lib/constants';
import { floatingCardStyle } from '../../lib/floating';
import type { UserSettings } from '../../lib/types';
import '../../styles/floating-card.css';

type RangeKey = keyof typeof controls;

interface Props {
  settings: UserSettings;
  onChange: (patch: Partial<UserSettings>) => Promise<void>;
}

const controls = {
  floatingScale: { label: '词卡大小', ...FLOATING_SCALE, format: (n: number) => n + '%' },
  floatingTransparency: { label: '词卡背景透明度', min: 0, max: 100, step: 1, format: (n: number) => n + '%' },
  floatingLingerMs: { label: '词卡显示时长', min: 1000, max: 12000, step: 100, format: (n: number) => (n / 1000).toFixed(1) + ' 秒' },
  floatingMaxCards: { label: '同屏最多词卡数', min: 1, max: 4, step: 1, format: (n: number) => n + ' 张' },
  hoverPauseDelayMs: { label: '悬停暂停延迟', min: 0, max: 2000, step: 100, format: (n: number) => n ? n + ' 毫秒' : '立即暂停' },
};

function Range({ field, settings, onChange }: Props & { field: RangeKey }) {
  const { label, min, max, step, format } = controls[field];
  const value = settings[field];
  return (
    <label className="block space-y-1">
      <span className="flex justify-between gap-2 text-[13px] font-semibold">
        {label}
        <span className="tabular-nums text-rose-600 dark:text-rose-400">{format(value)}</span>
      </span>
      <input type="range" aria-label={label} aria-valuetext={format(value)}
        min={min} max={max} step={step} value={value}
        onChange={e => void onChange({ [field]: e.currentTarget.valueAsNumber })}
        className="block w-full accent-rose-500 cursor-pointer" />
      <span className="flex justify-between text-[11px] text-slate-500 dark:text-zinc-400" aria-hidden="true">
        <span>{field === 'floatingTransparency' ? '不透明' : format(min)}</span>
        <span>{field === 'floatingTransparency' ? '全透明' : format(max)}</span>
      </span>
    </label>
  );
}

export function FloatingPreview({ settings }: Pick<Props, 'settings'>) {
  const { wrapperRef, stripRef, left, bottom } = useFloatingPosition(settings.floatingPosition);
  return (
    <div ref={wrapperRef} className="pointer-events-none absolute inset-0">
      <div ref={stripRef} className="absolute -translate-x-1/2 w-max max-w-[86%]" style={{ left, bottom }}>
        <div className="tl-pill" style={floatingCardStyle(settings.floatingTransparency, settings.floatingScale)}>
          <strong>ubiquitous</strong>
          {settings.floatingMode === 'compact' && <span className="tl-gloss">普遍的</span>}
        </div>
      </div>
    </div>
  );
}

export function FloatingSettings({ settings, onChange }: Props) {
  return (
    <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-[13.5px] font-semibold">词卡显示方式</h4>
          <p className="text-xs text-slate-500 dark:text-zinc-400">词卡只占一行，悬停可查看详情和操作。</p>
        </div>
        <div role="group" aria-label="词卡显示方式" className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-white/[0.07]">
          {(['compact', 'word'] as const).map(mode => (
            <button type="button" key={mode} aria-pressed={settings.floatingMode === mode}
              onClick={() => void onChange({ floatingMode: mode })}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-500 dark:text-zinc-400 aria-pressed:bg-white aria-pressed:text-slate-900 aria-pressed:shadow-sm dark:aria-pressed:bg-[#26262f] dark:aria-pressed:text-white">
              {mode === 'compact' ? '英文 + 短释' : '仅英文'}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <Range field="floatingLingerMs" settings={settings} onChange={onChange} />
        <Range field="floatingMaxCards" settings={settings} onChange={onChange} />
        <Range field="floatingScale" settings={settings} onChange={onChange} />
        <Range field="floatingTransparency" settings={settings} onChange={onChange} />
      </div>
      <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-5">
        <label className="flex justify-between gap-3 items-center cursor-pointer">
          <span>
            <span className="block text-[13.5px] font-semibold">悬停时自动暂停视频</span>
            <span className="block text-xs text-slate-500 dark:text-zinc-400 mt-1">鼠标移开后恢复播放。调长延迟可避免鼠标路过时误暂停。</span>
          </span>
          <input type="checkbox" aria-label="悬停时自动暂停视频" checked={settings.autoPauseOnHover}
            onChange={e => void onChange({ autoPauseOnHover: e.currentTarget.checked })}
            className="w-5 h-5 shrink-0 accent-rose-500 cursor-pointer" />
        </label>
        {settings.autoPauseOnHover && <Range field="hoverPauseDelayMs" settings={settings} onChange={onChange} />}
      </div>
    </div>
  );
}
