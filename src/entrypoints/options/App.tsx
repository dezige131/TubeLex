import React, { useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  BookMarked,
  Check,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Monitor,
  Moon,
  Plus,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { ExamTagBadges } from '../../components/Badge';
import { testAIConnection } from '../../lib/ai';
import { playPronunciation } from '../../lib/audio';
import {
  DEFAULT_SETTINGS,
  EXAM_WORDLIST_OPTIONS,
  isExcludeShadowingTargets,
  LEVEL_PRESET_OPTIONS,
  WORDLIST_EXCLUDE_OPTIONS,
} from '../../lib/constants';
import {
  formatTimestamp,
  resolveSystemDarkTheme,
  splitHighlightedSentence,
} from '../../lib/format';
import {
  addKnownWords,
  buildYouTubeTimestampUrl,
  clearAICache,
  createBackupPayload,
  exportSavedWordsToAnkiTSV,
  exportSavedWordsToCSV,
  getKnownWords,
  getSavedWords,
  getSettings,
  removeKnownWord,
  removeSavedWord,
  restoreBackupPayload,
  updateSettings,
} from '../../lib/storage';
import type {
  BackupPayload,
  ExamTag,
  SavedWordRecord,
  ThemePreference,
  UserSettings,
} from '../../lib/types';

type OptionsTab = 'wordbook' | 'known' | 'settings' | 'ai' | 'backup';

const AI_PRESETS = [
  { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { label: 'Ollama 本地', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
];

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function OptionsApp() {
  const initialHash = window.location.hash.replace('#', '') as OptionsTab;
  const [tab, setTab] = useState<OptionsTab>(
    ['wordbook', 'known', 'settings', 'ai', 'backup'].includes(initialHash)
      ? initialHash
      : 'wordbook',
  );
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [savedWords, setSavedWords] = useState<SavedWordRecord[]>([]);
  const [knownWords, setKnownWords] = useState<string[]>([]);
  const [isDark, setIsDark] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Wordbook & Known search/input
  const [wordbookQuery, setWordbookQuery] = useState('');
  const [knownQuery, setKnownQuery] = useState('');
  const [knownBatchInput, setKnownBatchInput] = useState('');

  // AI form local state
  const [aiDraft, setAiDraft] = useState(DEFAULT_SETTINGS.ai);
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  const reloadAll = async () => {
    const [s, saved, known] = await Promise.all([
      getSettings(),
      getSavedWords(),
      getKnownWords(),
    ]);
    setSettings(s);
    setAiDraft(s.ai);
    setSavedWords(saved);
    setKnownWords(Array.from(known).sort());
    setIsDark(resolveSystemDarkTheme(s.theme));
  };

  useEffect(() => {
    void reloadAll();
  }, []);

  useEffect(() => {
    setIsDark(resolveSystemDarkTheme(settings.theme));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setIsDark(resolveSystemDarkTheme(settings.theme));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [settings.theme]);

  const patchSettings = async (patch: Partial<UserSettings>, notice?: string) => {
    const next = await updateSettings(patch);
    setSettings(next);
    if (notice) showToast(notice);
  };

  const filteredSaved = useMemo(() => {
    const q = wordbookQuery.trim().toLowerCase();
    if (!q) return savedWords;
    return savedWords.filter(
      (w) =>
        w.lemma.toLowerCase().includes(q) ||
        w.translation.toLowerCase().includes(q) ||
        (w.aiMeaning?.toLowerCase().includes(q) ?? false) ||
        w.sentence.toLowerCase().includes(q) ||
        w.videoTitle.toLowerCase().includes(q),
    );
  }, [savedWords, wordbookQuery]);

  const filteredKnown = useMemo(() => {
    const q = knownQuery.trim().toLowerCase();
    if (!q) return knownWords;
    return knownWords.filter((w) => w.includes(q));
  }, [knownWords, knownQuery]);

  const handleDeleteSaved = async (lemma: string) => {
    const next = await removeSavedWord(lemma);
    setSavedWords(next);
    showToast(`已从生词本移除 ${lemma}`);
  };

  const handleMasterSavedWord = async (lemma: string) => {
    const nextKnown = await addKnownWords([lemma]);
    const nextSaved = await removeSavedWord(lemma);
    setKnownWords(Array.from(nextKnown).sort());
    setSavedWords(nextSaved);
    showToast(`已将 ${lemma} 标记为已掌握`);
  };

  const handleBatchAddKnown = async () => {
    const tokens = knownBatchInput
      .split(/[\s,，;；\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => /^[a-z]{2,24}$/.test(s));
    if (tokens.length === 0) {
      showToast('请输入有效的英文单词（以空格、逗号或换行分隔）');
      return;
    }
    const next = await addKnownWords(tokens);
    setKnownWords(Array.from(next).sort());
    setKnownBatchInput('');
    showToast(`已添加 ${tokens.length} 个熟词`);
  };

  const handleRemoveKnown = async (word: string) => {
    const next = await removeKnownWord(word);
    setKnownWords(Array.from(next).sort());
  };

  const handleToggleExamWordlist = (tag: ExamTag) => {
    const exists = settings.targetWordlists.includes(tag);
    const next = exists
      ? settings.targetWordlists.filter((t) => t !== tag)
      : [...settings.targetWordlists, tag];
    void patchSettings({ targetWordlists: next });
  };

  const requestAIOriginPermission = async (baseUrl: string): Promise<boolean> => {
    try {
      const origin = new URL(baseUrl).origin + '/*';
      const has = await browser.permissions.contains({ origins: [origin] });
      if (has) return true;
      return await browser.permissions.request({ origins: [origin] });
    } catch {
      return false;
    }
  };

  const handleSaveAI = async () => {
    setAiStatusMsg(null);
    if (aiDraft.enabled && aiDraft.baseUrl.trim()) {
      await requestAIOriginPermission(aiDraft.baseUrl.trim());
    }
    await patchSettings({ ai: aiDraft }, 'AI 配置已保存');
  };

  const handleTestAI = async () => {
    setAiStatusMsg(null);
    if (!aiDraft.baseUrl.trim() || !aiDraft.apiKey.trim() || !aiDraft.model.trim()) {
      setAiStatusMsg({ ok: false, text: '请先完整填写 Base URL、API Key 和 Model' });
      return;
    }
    const granted = await requestAIOriginPermission(aiDraft.baseUrl.trim());
    if (!granted) {
      setAiStatusMsg({ ok: false, text: '需要授权访问该 API 域名后才能测试连接' });
      return;
    }
    setAiTesting(true);
    try {
      const msg = await testAIConnection({ ...aiDraft, enabled: true });
      setAiStatusMsg({ ok: true, text: msg });
    } catch (err) {
      setAiStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : '测试失败',
      });
    } finally {
      setAiTesting(false);
    }
  };

  const handleExportJSON = async () => {
    const payload = await createBackupPayload();
    const dateStr = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      `tubelex-backup-${dateStr}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8',
    );
    showToast('已导出全量 JSON 备份文件');
  };

  const handleImportJSON = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      await restoreBackupPayload(parsed);
      await reloadAll();
      showToast('备份数据已成功恢复！');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败：文件格式无效');
    }
  };

  const navItems: { id: OptionsTab; label: string; icon: React.FC<any>; badge?: number }[] = [
    { id: 'wordbook', label: '收藏生词本', icon: BookMarked, badge: savedWords.length },
    { id: 'known', label: '已掌握熟词', icon: CheckCircle2, badge: knownWords.length },
    { id: 'settings', label: '筛选与显示', icon: Sliders },
    { id: 'ai', label: 'AI 语境精析', icon: Sparkles },
    { id: 'backup', label: '备份与导出', icon: Database },
  ];

  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#0e0e11] dark:text-zinc-100 transition-colors">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 backdrop-blur-md bg-white/85 dark:bg-[#141418]/85 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-500 to-violet-600 text-white font-black text-[17px] flex items-center justify-center shadow-sm">
                T
              </div>
              <div>
                <h1 className="text-[16px] font-bold tracking-tight leading-none">
                  TubeLex 伴学工作台
                </h1>
                <p className="mt-1 text-[12px] text-slate-500 dark:text-zinc-400">
                  纯本地隐私存储 · 离线词典驱动 · 开源免费
                </p>
              </div>
            </div>

            {/* Theme 3-way Segmented Switch */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/[0.07]">
              {(
                [
                  { id: 'auto', label: '跟随系统', icon: Monitor },
                  { id: 'light', label: '浅色', icon: Sun },
                  { id: 'dark', label: '深色', icon: Moon },
                ] as { id: ThemePreference; label: string; icon: React.FC<any> }[]
              ).map((item) => {
                const Icon = item.icon;
                const active = settings.theme === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => patchSettings({ theme: item.id })}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all ${
                      active
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-[#25252d] dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </header>

        {/* Main Content Grid */}
        <div className="max-w-6xl mx-auto px-6 py-7 grid grid-cols-1 md:grid-cols-12 gap-7">
          {/* Left Navigation */}
          <aside className="md:col-span-3 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    window.location.hash = item.id;
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[13.5px] font-semibold transition-all ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm dark:bg-white dark:text-zinc-950'
                      : 'text-slate-600 hover:bg-slate-200/60 dark:text-zinc-400 dark:hover:bg-white/[0.06] dark:hover:text-zinc-100'
                  }`}
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </span>
                  {typeof item.badge === 'number' && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-mono ${
                        active
                          ? 'bg-white/20 text-white dark:bg-black/15 dark:text-zinc-900'
                          : 'bg-slate-200/80 text-slate-600 dark:bg-white/[0.08] dark:text-zinc-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </aside>

          {/* Right Main Pane */}
          <main className="md:col-span-9 space-y-5">
            {/* TAB 1: WORDBOOK */}
            {tab === 'wordbook' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[20px] font-bold tracking-tight">收藏生词本</h2>
                    <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                      每个生词都保留了原视频语境句，点击时间链接即可回到 YouTube 那一秒重听
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savedWords.length === 0}
                      onClick={() => {
                        downloadTextFile(
                          `tubelex-anki-${new Date().toISOString().slice(0, 10)}.tsv`,
                          exportSavedWordsToAnkiTSV(savedWords),
                          'text/tab-separated-values;charset=utf-8',
                        );
                        showToast('已导出 Anki 卡片文件（.tsv）');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-sm disabled:opacity-40 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出 Anki (.tsv)
                    </button>
                    <button
                      type="button"
                      disabled={savedWords.length === 0}
                      onClick={() => {
                        downloadTextFile(
                          `tubelex-wordbook-${new Date().toISOString().slice(0, 10)}.csv`,
                          exportSavedWordsToCSV(savedWords),
                          'text/csv;charset=utf-8',
                        );
                        showToast('已导出 CSV 表格');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-white dark:bg-[#1a1a20] border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 disabled:opacity-40 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出 CSV
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={wordbookQuery}
                    onChange={(e) => setWordbookQuery(e.target.value)}
                    placeholder="搜索单词、中文释义、原句或来源视频…"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#17171c] border border-slate-200/90 dark:border-white/[0.09] text-[13.5px] focus:outline-none focus:border-rose-400"
                  />
                </div>

                {filteredSaved.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 bg-white/70 dark:bg-[#15151a] py-16 px-6 text-center">
                    <BookMarked className="w-10 h-10 mx-auto text-slate-300 dark:text-zinc-600 mb-3" />
                    <p className="text-[14.5px] font-semibold text-slate-700 dark:text-zinc-300">
                      {savedWords.length === 0 ? '生词本还是空的' : '没有找到匹配的收藏生词'}
                    </p>
                    <p className="mt-1 text-[12.5px] text-slate-500 dark:text-zinc-400">
                      打开任意英文 YouTube 视频，点击词卡上的 ☆ 即可连同原句时间戳一起收藏到这里。
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredSaved.map((w) => {
                      const jumpUrl = buildYouTubeTimestampUrl(w.videoId, w.timestampSec);
                      const segs = splitHighlightedSentence(w.sentence, w.lemma, w.lemma);
                      return (
                        <div
                          key={w.lemma}
                          className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-4 shadow-sm hover:border-slate-300 dark:hover:border-white/15 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-baseline gap-2 flex-wrap">
                                <span className="text-[18px] font-bold tracking-tight">
                                  {w.lemma}
                                </span>
                                {w.phonetic && (
                                  <span className="font-mono text-[13px] text-slate-500 dark:text-zinc-400">
                                    /{w.phonetic}/
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => playPronunciation(w.lemma, settings.accent)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11.5px] font-medium bg-rose-50 text-rose-600 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300 transition-colors"
                                >
                                  <Volume2 className="w-3.5 h-3.5" />
                                  朗读
                                </button>
                                <ExamTagBadges tags={w.tags} />
                              </div>
                              {w.aiMeaning && (
                                <div className="mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-violet-700 dark:text-violet-300">
                                  <Sparkles className="w-3.5 h-3.5" />
                                  {w.aiMeaning}
                                </div>
                              )}
                              <p className="mt-1 text-[13.5px] text-slate-700 dark:text-zinc-200">
                                {w.translation}
                              </p>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleMasterSavedWord(w.lemma)}
                                title="已掌握并移出生词本"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                标熟
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSaved(w.lemma)}
                                title="删除"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-500 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {w.sentence && (
                            <div className="mt-3 px-3 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-100 dark:border-white/[0.05] text-[13px] text-slate-600 dark:text-zinc-300 leading-relaxed">
                              {segs.map((s, idx) =>
                                s.highlighted ? (
                                  <span
                                    key={idx}
                                    className="font-semibold text-rose-600 dark:text-rose-300 bg-rose-100/80 dark:bg-rose-500/20 px-0.5 rounded"
                                  >
                                    {s.text}
                                  </span>
                                ) : (
                                  <React.Fragment key={idx}>{s.text}</React.Fragment>
                                ),
                              )}
                            </div>
                          )}

                          {w.videoId && (
                            <div className="mt-2.5 flex items-center justify-between text-[12px] text-slate-500 dark:text-zinc-400">
                              <a
                                href={jumpUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 hover:underline font-medium truncate max-w-[75%]"
                              >
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{w.videoTitle}</span>
                                <span className="font-mono shrink-0 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-[11px]">
                                  {formatTimestamp(w.timestampSec * 1000)}
                                </span>
                              </a>
                              <span className="text-[11px]">
                                {new Date(w.savedAt).toLocaleDateString()}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: KNOWN WORDS */}
            {tab === 'known' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight">
                    已掌握熟词表（{knownWords.length}）
                  </h2>
                  <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                    这里的单词将在所有 YouTube 视频中被永久静默过滤，点叉可恢复为生词
                  </p>
                </div>

                {/* Batch import */}
                <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-2.5">
                  <label className="text-[13px] font-semibold">批量添加已掌握单词</label>
                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      value={knownBatchInput}
                      onChange={(e) => setKnownBatchInput(e.target.value)}
                      placeholder="粘贴英文单词，支持空格、逗号或换行分隔，例如：mitigate, resilient, ubiquitous"
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 text-[13px] focus:outline-none focus:border-rose-400"
                    />
                    <button
                      type="button"
                      onClick={handleBatchAddKnown}
                      className="px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 font-semibold text-[13px] inline-flex items-center gap-1.5 shrink-0 transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      添加
                    </button>
                  </div>
                </div>

                {/* Search & Chip list */}
                <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={knownQuery}
                      onChange={(e) => setKnownQuery(e.target.value)}
                      placeholder="搜索熟词…"
                      className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200/80 dark:border-white/10 text-[13px] focus:outline-none focus:border-rose-400"
                    />
                  </div>

                  {filteredKnown.length === 0 ? (
                    <p className="py-8 text-center text-[13px] text-slate-400">
                      暂无已掌握熟词记录
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2 max-h-[420px] overflow-y-auto tl-scroll py-1">
                      {filteredKnown.map((word) => (
                        <span
                          key={word}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12.5px] font-medium bg-slate-100 text-slate-700 dark:bg-white/[0.07] dark:text-zinc-200"
                        >
                          {word}
                          <button
                            type="button"
                            onClick={() => handleRemoveKnown(word)}
                            title="移出熟词表"
                            className="text-slate-400 hover:text-rose-500 transition-colors"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: FILTER & DISPLAY SETTINGS */}
            {tab === 'settings' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight">筛选与显示设置</h2>
                  <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                    所有修改会实时同步到已打开的 YouTube 页面
                  </p>
                </div>

                {/* Vocabulary Filtering */}
                <section className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 space-y-4">
                  <h3 className="text-[15px] font-bold">生词判定规则（混合双模式）</h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => patchSettings({ filterMode: 'level' })}
                      className={`text-left p-3.5 rounded-xl border transition-all ${
                        settings.filterMode === 'level'
                          ? 'border-rose-500 bg-rose-50/70 dark:bg-rose-500/[0.12] ring-1 ring-rose-500/30'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-[13.5px] font-bold">按水平/词频过滤超纲词</div>
                      <p className="mt-1 text-[12px] text-slate-500 dark:text-zinc-400">
                        日常泛看推荐：自动滤除当前水平以内的基础词，只高亮真正难词
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => patchSettings({ filterMode: 'wordlist' })}
                      className={`text-left p-3.5 rounded-xl border transition-all ${
                        settings.filterMode === 'wordlist'
                          ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/[0.12] ring-1 ring-indigo-500/30'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-[13.5px] font-bold">目标考纲词书突出</div>
                      <p className="mt-1 text-[12px] text-slate-500 dark:text-zinc-400">
                        备考冲刺推荐：只高亮视频中命中的目标考试核心词（如雅思/托福/GRE）
                      </p>
                    </button>
                  </div>

                  {settings.filterMode === 'level' ? (
                    <div className="space-y-2.5 pt-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {LEVEL_PRESET_OPTIONS.map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => patchSettings({ levelPreset: opt.id })}
                            className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                              settings.levelPreset === opt.id
                                ? 'border-rose-500 bg-rose-500 text-white shadow-sm'
                                : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] hover:border-slate-300'
                            }`}
                          >
                            <div className="text-[13px] font-semibold">{opt.label}</div>
                            <div
                              className={`text-[11.5px] mt-0.5 ${
                                settings.levelPreset === opt.id
                                  ? 'text-white/85'
                                  : 'text-slate-500 dark:text-zinc-400'
                              }`}
                            >
                              {opt.desc}
                            </div>
                          </button>
                        ))}
                      </div>
                      {settings.levelPreset === 'custom' && (
                        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-white/[0.06]">
                          <div className="flex justify-between text-[12.5px] mb-1.5">
                            <span>滤除语料库前 N 高频词</span>
                            <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                              Top {settings.customFreqRank}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={1000}
                            max={20000}
                            step={500}
                            value={settings.customFreqRank}
                            onChange={(e) =>
                              patchSettings({ customFreqRank: Number(e.target.value) })
                            }
                            className="w-full accent-rose-500"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-4 pt-2">
                      <div>
                        <div className="text-[12.5px] font-semibold text-slate-700 dark:text-zinc-300 mb-2">
                          选择目标考纲词书（可多选）
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {EXAM_WORDLIST_OPTIONS.map((opt) => {
                            const checked = settings.targetWordlists.includes(opt.tag);
                            return (
                              <button
                                key={opt.tag}
                                type="button"
                                onClick={() => handleToggleExamWordlist(opt.tag)}
                                className={`text-left p-3 rounded-xl border transition-all ${
                                  checked
                                    ? 'border-indigo-500 bg-indigo-500 text-white shadow-sm'
                                    : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03]'
                                }`}
                              >
                                <div className="text-[13px] font-bold">{opt.label}</div>
                                <div
                                  className={`text-[11px] mt-0.5 ${
                                    checked ? 'text-white/85' : 'text-slate-500 dark:text-zinc-400'
                                  }`}
                                >
                                  {opt.desc}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 dark:border-white/[0.07] space-y-2.5">
                        <div>
                          <div className="text-[13px] font-semibold text-slate-800 dark:text-zinc-200">
                            排除基础词汇（解决考纲词书包含基础重叠词问题）
                          </div>
                          <p className="text-[12px] text-slate-500 dark:text-zinc-400 mt-0.5">
                            四六级、雅思等词书本身包含大量初高中常用词，可在此一键排除已掌握的基础范围
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {WORDLIST_EXCLUDE_OPTIONS.map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => patchSettings({ wordlistExcludeLevel: opt.id })}
                              className={`text-left px-3.5 py-2.5 rounded-xl border transition-all ${
                                settings.wordlistExcludeLevel === opt.id
                                  ? 'border-rose-500 bg-rose-500 text-white shadow-sm'
                                  : 'border-slate-200 dark:border-white/10 bg-slate-50/70 dark:bg-white/[0.03] hover:border-slate-300'
                              }`}
                            >
                              <div className="text-[13px] font-semibold">{opt.label}</div>
                              <div
                                className={`text-[11.5px] mt-0.5 ${
                                  settings.wordlistExcludeLevel === opt.id
                                    ? 'text-white/85'
                                    : 'text-slate-500 dark:text-zinc-400'
                                }`}
                              >
                                {opt.desc}
                              </div>
                            </button>
                          ))}
                        </div>

                        {settings.wordlistExcludeLevel === 'custom' && (
                          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-black/25 border border-slate-200/70 dark:border-white/[0.06]">
                            <div className="flex justify-between text-[12.5px] mb-1.5">
                              <span>排除语料库前 N 个高频基础词</span>
                              <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                                Top {settings.wordlistExcludeFreqRank}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={500}
                              max={15000}
                              step={500}
                              value={settings.wordlistExcludeFreqRank}
                              onChange={(e) =>
                                patchSettings({
                                  wordlistExcludeFreqRank: Number(e.target.value),
                                })
                              }
                              className="w-full accent-rose-500"
                            />
                          </div>
                        )}

                        {isExcludeShadowingTargets(
                          settings.targetWordlists,
                          settings.wordlistExcludeLevel,
                        ) && (
                          <div className="p-3 rounded-xl text-[12.5px] bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/25">
                            提示：当前「排除基础词汇」范围已完全覆盖所选目标词书，建议调低排除档位（例如选四级时配合「排除中高考基础词」）或增加更高阶词书。
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </section>

                {/* Playback Floating Strip & Pronunciation */}
                <section className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 space-y-4">
                  <h3 className="text-[15px] font-bold">随播悬浮条与读音偏好</h3>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-semibold">默认发音口音</div>
                      <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                        优先播放真人词典发音，离线时自动降级浏览器 TTS
                      </p>
                    </div>
                    <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-white/[0.07]">
                      {(['us', 'uk'] as const).map((acc) => (
                        <button
                          key={acc}
                          type="button"
                          onClick={() => patchSettings({ accent: acc })}
                          className={`px-3.5 py-1.5 rounded-lg text-[12px] font-semibold transition-all ${
                            settings.accent === acc
                              ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262f] dark:text-white'
                              : 'text-slate-500 dark:text-zinc-400'
                          }`}
                        >
                          {acc === 'us' ? '美音 US' : '英音 UK'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-semibold">开启播放器内悬浮生词条</div>
                      <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                        兼容常规、影院与全屏模式，不修改 YouTube 原生字幕
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.floatingEnabled}
                      onChange={(e) => patchSettings({ floatingEnabled: e.target.checked })}
                      className="w-5 h-5 accent-rose-500 cursor-pointer"
                    />
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-semibold">鼠标悬停悬浮词卡自动暂停视频</div>
                      <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                        方便从容听发音、看释义或点击标熟/收藏，移开鼠标自动恢复播放
                      </p>
                    </div>
                    <input
                      type="checkbox"
                      checked={settings.autoPauseOnHover}
                      onChange={(e) => patchSettings({ autoPauseOnHover: e.target.checked })}
                      className="w-5 h-5 accent-rose-500 cursor-pointer"
                    />
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <div className="flex justify-between text-[13px] font-semibold mb-1.5">
                        <span>防闪屏最短驻留时间</span>
                        <span className="font-mono text-rose-600 dark:text-rose-400">
                          {(settings.floatingLingerMs / 1000).toFixed(1)} 秒
                        </span>
                      </div>
                      <input
                        type="range"
                        min={2500}
                        max={7500}
                        step={500}
                        value={settings.floatingLingerMs}
                        onChange={(e) =>
                          patchSettings({ floatingLingerMs: Number(e.target.value) })
                        }
                        className="w-full accent-rose-500"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[13px] font-semibold mb-1.5">
                        <span>悬浮条同屏最多词卡数</span>
                        <span className="font-mono text-rose-600 dark:text-rose-400">
                          {settings.floatingMaxCards} 张
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={4}
                        step={1}
                        value={settings.floatingMaxCards}
                        onChange={(e) =>
                          patchSettings({ floatingMaxCards: Number(e.target.value) })
                        }
                        className="w-full accent-rose-500"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        patchSettings(
                          { floatingPosition: DEFAULT_SETTINGS.floatingPosition },
                          '已重置悬浮生词条默认位置',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium text-slate-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      重置悬浮条拖拽位置
                    </button>
                  </div>
                </section>
              </div>
            )}

            {/* TAB 4: OPTIONAL AI CONFIG */}
            {tab === 'ai' && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[20px] font-bold tracking-tight">AI 语境精析（可选）</h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      默认无需配置
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-slate-500 dark:text-zinc-400">
                    配置兼容 OpenAI 格式的接口后，可在 YouTube 右侧栏按需点击「AI 精析」或单卡 ✨ 按钮，结合当前字幕原句精准消除一词多义。结果按视频 ID 本地缓存，绝不自动偷跑费用。
                  </p>
                </div>

                <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[14px] font-bold">启用 AI 语境精析按钮</div>
                      <div className="text-[12px] text-slate-500 dark:text-zinc-400">
                        API Key 仅保存在你的本地浏览器，直连你填写的接口地址
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={aiDraft.enabled}
                      onChange={(e) => setAiDraft({ ...aiDraft, enabled: e.target.checked })}
                      className="w-5 h-5 accent-violet-600 cursor-pointer"
                    />
                  </div>

                  {/* Quick Provider Presets */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[12px] text-slate-500 dark:text-zinc-400">快速填充：</span>
                    {AI_PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() =>
                          setAiDraft({ ...aiDraft, baseUrl: p.baseUrl, model: p.model })
                        }
                        className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium bg-slate-100 hover:bg-violet-50 hover:text-violet-700 dark:bg-white/[0.06] dark:hover:bg-violet-500/15 dark:hover:text-violet-300 transition-colors"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-[12.5px] font-semibold mb-1">
                        API Base URL
                      </label>
                      <input
                        type="text"
                        value={aiDraft.baseUrl}
                        onChange={(e) => setAiDraft({ ...aiDraft, baseUrl: e.target.value })}
                        placeholder="https://api.openai.com/v1"
                        className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 text-[13px] font-mono focus:outline-none focus:border-violet-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[12.5px] font-semibold mb-1">API Key</label>
                      <div className="relative">
                        <input
                          type={showApiKey ? 'text' : 'password'}
                          value={aiDraft.apiKey}
                          onChange={(e) => setAiDraft({ ...aiDraft, apiKey: e.target.value })}
                          placeholder="sk-..."
                          className="w-full pl-3.5 pr-10 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 text-[13px] font-mono focus:outline-none focus:border-violet-400"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-zinc-200"
                        >
                          {showApiKey ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[12.5px] font-semibold mb-1">Model 名称</label>
                      <input
                        type="text"
                        value={aiDraft.model}
                        onChange={(e) => setAiDraft({ ...aiDraft, model: e.target.value })}
                        placeholder="gpt-4o-mini"
                        className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 text-[13px] font-mono focus:outline-none focus:border-violet-400"
                      />
                    </div>
                  </div>

                  {aiStatusMsg && (
                    <div
                      className={`p-3 rounded-xl text-[12.5px] border ${
                        aiStatusMsg.ok
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/25'
                          : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/25'
                      }`}
                    >
                      {aiStatusMsg.text}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={handleSaveAI}
                      className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-violet-600 hover:bg-violet-700 text-white shadow-sm transition-colors"
                    >
                      保存配置
                    </button>
                    <button
                      type="button"
                      disabled={aiTesting}
                      onClick={handleTestAI}
                      className="px-4 py-2 rounded-xl text-[13px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] dark:text-zinc-100 disabled:opacity-50 transition-colors"
                    >
                      {aiTesting ? '测试中…' : '测试连接'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await clearAICache();
                        showToast('已清空本地 AI 语境解析缓存');
                      }}
                      className="ml-auto text-[12px] text-slate-500 hover:text-rose-500 transition-colors"
                    >
                      清空 AI 本地缓存
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: BACKUP & RESTORE */}
            {tab === 'backup' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight">数据备份与迁移</h2>
                  <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                    所有数据均保存在你的本地浏览器中，可随时打包 JSON 迁移到另一台设备
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 flex flex-col justify-between gap-4">
                    <div>
                      <h3 className="text-[15px] font-bold">导出全量备份（JSON）</h3>
                      <p className="mt-1 text-[12.5px] text-slate-500 dark:text-zinc-400">
                        包含全部偏好设置、{knownWords.length} 个已掌握熟词和 {savedWords.length}{' '}
                        条带原句时间戳的收藏生词。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportJSON}
                      className="inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-zinc-200 dark:text-zinc-950 transition-colors"
                    >
                      <Download className="w-4 h-4" />
                      下载 JSON 备份
                    </button>
                  </div>

                  <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 flex flex-col justify-between gap-4">
                    <div>
                      <h3 className="text-[15px] font-bold">从备份恢复（JSON）</h3>
                      <p className="mt-1 text-[12.5px] text-slate-500 dark:text-zinc-400">
                        选择之前导出的 TubeLex JSON 文件，将覆盖恢复设置、熟词表和生词本。
                      </p>
                    </div>
                    <div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImportJSON(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-semibold border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                      >
                        <Upload className="w-4 h-4" />
                        选择 JSON 文件恢复
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>

        {/* Toast Notification */}
        {toast && (
          <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-zinc-950 text-[13px] font-semibold shadow-xl animate-slide-in-up">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}
