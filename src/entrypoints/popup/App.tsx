import React, { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  BookMarked,
  CheckCircle2,
  ExternalLink,
  Monitor,
  Moon,
  Palette,
  Settings,
  Sparkles,
  Subtitles,
  Sun,
  Volume2,
} from 'lucide-react';
import { dailyPlan, getSchedule } from '../../lib/learning';
import { isAIConfigured } from '../../lib/ai';
import {
  DEFAULT_SETTINGS,
  LEVEL_PRESET_OPTIONS,
  WORDLIST_EXCLUDE_OPTIONS,
} from '../../lib/constants';
import { resolveSystemDarkTheme } from '../../lib/format';
import { initExtensionLogging } from '../../lib/log-store';
import { getKnownWords, getSavedWords, getSettings, updateSettings } from '../../lib/storage';
import type {
  LevelPreset,
  ThemePreference,
  UserSettings,
  WordlistExcludeLevel,
} from '../../lib/types';

export default function PopupApp() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [task, setTask] = useState('');
  const [knownCount, setKnownCount] = useState(0);
  const [savedCount, setSavedCount] = useState(0);
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    void initExtensionLogging('popup');
    Promise.all([getSettings(), getKnownWords(), getSavedWords()]).then(([s, known, saved]) => {
      setSettings(s);
      setKnownCount(known.size);
      setSavedCount(saved.length);
      void getSchedule().then(states => {
        const plan = dailyPlan(saved, known, states, s.dailyNewLimit);
        setTask('到期 ' + plan.due.length + ' · 待新学 ' + plan.additions.length + ' · 今日已学 ' + (plan.reviewedToday + plan.newToday));
      }).catch(() => setTask('查看复习中心'));
      setIsDark(resolveSystemDarkTheme(s.theme));
    });
  }, []);

  useEffect(() => {
    setIsDark(resolveSystemDarkTheme(settings.theme));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setIsDark(resolveSystemDarkTheme(settings.theme));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.theme]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }, [isDark]);

  const patchSettings = async (patch: Partial<UserSettings>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  };

  const openOptionsTab = (hash = '') => {
    const url = hash
      ? browser.runtime.getURL(`/options.html#${hash}`)
      : browser.runtime.getURL('/options.html');
    browser.tabs.create({ url });
  };

  const cycleTheme = () => {
    const order: ThemePreference[] = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    void patchSettings({ theme: next });
  };

  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="w-[348px] bg-slate-50 text-slate-900 dark:bg-[#121216] dark:text-zinc-100 transition-colors">
        {/* Header */}
        <div className="px-4 py-3.5 bg-white dark:bg-[#18181d] border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-violet-600 text-white font-black text-[15px] flex items-center justify-center shadow-sm">
              T
            </div>
            <div>
              <div className="text-[14.5px] font-bold tracking-tight leading-tight">TubeLex</div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                YouTube / B 站英语生词伴学
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={cycleTheme}
            title="切换主题（自动 / 浅色 / 深色）"
            className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors"
          >
            {settings.theme === 'dark' ? (
              <Moon className="w-4 h-4" />
            ) : settings.theme === 'light' ? (
              <Sun className="w-4 h-4" />
            ) : (
              <Monitor className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5">
          <div className="rounded-xl flex gap-2 justify-between items-center px-3 py-2.5 bg-slate-900 dark:bg-white/10 text-white">
            <button className="text-left text-[11px] text-slate-200" onClick={() => openOptionsTab('overview')}>
              <b className="block text-[13px] text-white mb-0.5">今日任务</b>{task || '读取中…'}
            </button>
            <button onClick={() => openOptionsTab('review')} className="rounded-lg text-xs font-bold px-3 py-2 bg-rose-600 hover:bg-rose-500">去复习</button>
          </div>
          {/* Stats */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openOptionsTab('wordbook')}
              className="text-left p-3 rounded-xl bg-white dark:bg-[#1a1a20] border border-slate-200/80 dark:border-white/[0.08] hover:border-amber-400/70 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-zinc-400">
                <BookMarked className="w-3.5 h-3.5 text-amber-500" />
                收藏生词本
              </div>
              <div className="mt-1 text-[20px] font-bold font-mono text-slate-900 dark:text-white">
                {savedCount}
              </div>
            </button>

            <button
              type="button"
              onClick={() => openOptionsTab('known')}
              className="text-left p-3 rounded-xl bg-white dark:bg-[#1a1a20] border border-slate-200/80 dark:border-white/[0.08] hover:border-emerald-400/70 transition-colors"
            >
              <div className="flex items-center gap-1.5 text-[11.5px] text-slate-500 dark:text-zinc-400">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                已掌握熟词
              </div>
              <div className="mt-1 text-[20px] font-bold font-mono text-slate-900 dark:text-white">
                {knownCount}
              </div>
            </button>
          </div>

          {/* Quick Controls Card */}
          <div className="p-3 rounded-xl bg-white dark:bg-[#1a1a20] border border-slate-200/80 dark:border-white/[0.08] space-y-3">
            {/* Filter Mode */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-medium text-slate-700 dark:text-zinc-300">
                生词筛选模式
              </span>
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.07]">
                <button
                  type="button"
                  onClick={() => patchSettings({ filterMode: 'level' })}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold transition-all ${
                    settings.filterMode === 'level'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-[#2a2a33] dark:text-white'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  按水平
                </button>
                <button
                  type="button"
                  onClick={() => patchSettings({ filterMode: 'wordlist' })}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold transition-all ${
                    settings.filterMode === 'wordlist'
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-[#2a2a33] dark:text-white'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  考纲词书
                </button>
              </div>
            </div>

            {settings.filterMode === 'level' ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-slate-700 dark:text-zinc-300">
                  当前水平档位
                </span>
                <select
                  value={settings.levelPreset}
                  onChange={(e) => patchSettings({ levelPreset: e.target.value as LevelPreset })}
                  className="px-2.5 py-1 rounded-lg text-[12px] font-medium bg-slate-100 dark:bg-[#24242d] text-slate-800 dark:text-zinc-100 border border-slate-200/80 dark:border-white/10 focus:border-rose-400 focus:outline-none cursor-pointer"
                >
                  {LEVEL_PRESET_OPTIONS.map((opt) => (
                    <option
                      key={opt.id}
                      value={opt.id}
                      className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                    >
                      {opt.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-slate-700 dark:text-zinc-300">
                  排除基础词汇
                </span>
                <select
                  value={settings.wordlistExcludeLevel}
                  onChange={(e) =>
                    patchSettings({
                      wordlistExcludeLevel: e.target.value as WordlistExcludeLevel,
                    })
                  }
                  className="px-2.5 py-1 rounded-lg text-[12px] font-medium bg-slate-100 dark:bg-[#24242d] text-slate-800 dark:text-zinc-100 border border-slate-200/80 dark:border-white/10 focus:border-rose-400 focus:outline-none cursor-pointer"
                >
                  {WORDLIST_EXCLUDE_OPTIONS.map((opt) => (
                    <option
                      key={opt.id}
                      value={opt.id}
                      className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                    >
                      {opt.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Player Display Mode & Accent Controls */}
            <div className="pt-2 border-t border-slate-100 dark:border-white/[0.06] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-medium text-slate-700 dark:text-zinc-300">
                  播放器显示
                </span>
                <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-white/[0.07]">
                  {(
                    [
                      { id: 'inline', label: '行内注释' },
                      { id: 'floating', label: '悬浮条' },
                      { id: 'off', label: '关闭' },
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => patchSettings({ playerOverlayMode: mode.id })}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-all ${
                        settings.playerOverlayMode === mode.id
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-[#2a2a33] dark:text-white'
                          : 'text-slate-500 dark:text-zinc-400'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    patchSettings({ accent: settings.accent === 'us' ? 'uk' : 'us' })
                  }
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[12px] font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-700 dark:bg-white/[0.06] dark:hover:bg-white/[0.11] dark:text-zinc-200 transition-colors"
                >
                  <Volume2 className="w-3.5 h-3.5 text-rose-500" />
                  {settings.accent === 'uk' ? '英式发音 (UK)' : '美式发音 (US)'}
                </button>

                {settings.playerOverlayMode === 'inline' && (
                  <button
                    type="button"
                    onClick={() =>
                      patchSettings({
                        inlineStyle: settings.inlineStyle === 'ruby' ? 'bracket' : 'ruby',
                      })
                    }
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[12px] font-medium bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/25 transition-colors"
                  >
                    <Subtitles className="w-3.5 h-3.5" />
                    {settings.inlineStyle === 'ruby' ? '词顶注音' : '行内夹注'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openOptionsTab('appearance')}
                  title="自定义卡片大小、颜色与透明度"
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium bg-slate-100 hover:bg-violet-50 hover:text-violet-700 text-slate-600 dark:bg-white/[0.06] dark:text-zinc-300 dark:hover:bg-violet-500/15 dark:hover:text-violet-300 transition-colors"
                >
                  <Palette className="w-3.5 h-3.5" />
                  <span>外观</span>
                </button>
              </div>
            </div>
          </div>

          {/* Optional AI Status Pill */}
          <button
            type="button"
            onClick={() => openOptionsTab('ai')}
            className="w-full px-3 py-2 rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-white dark:bg-[#1a1a20] hover:border-violet-400/60 flex items-center justify-between text-[12px] transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-zinc-300">
              <Sparkles className="w-3.5 h-3.5 text-violet-500" />
              AI 语境精析（可选）
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                isAIConfigured(settings.ai)
                  ? 'bg-violet-500/15 text-violet-600 dark:text-violet-300'
                  : 'bg-slate-100 text-slate-500 dark:bg-white/[0.07] dark:text-zinc-400'
              }`}
            >
              {isAIConfigured(settings.ai) ? '已启用' : '离线模式'}
            </span>
          </button>

          {/* Footer Buttons */}
          <div className="flex items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => openOptionsTab('wordbook')}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-[12.5px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 shadow-sm transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
              词本与完整设置
            </button>
            <button
              type="button"
              onClick={() => browser.tabs.create({ url: 'https://www.youtube.com' })}
              title="打开 YouTube"
              className="px-2.5 py-2.5 rounded-xl text-[12.5px] font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-sm inline-flex items-center gap-1 transition-colors"
            >
              YouTube
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => browser.tabs.create({ url: 'https://www.bilibili.com/' })}
              title="打开哔哩哔哩"
              className="px-2.5 py-2.5 rounded-xl text-[12.5px] font-semibold bg-sky-500 hover:bg-sky-600 text-white shadow-sm inline-flex items-center gap-1 transition-colors"
            >
              B 站
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
