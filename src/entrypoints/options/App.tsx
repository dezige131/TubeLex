import React, { useEffect, useMemo, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import {
  ArrowUpDown,
  BookMarked,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Filter,
  Layers,
  Lock,
  Monitor,
  Moon,
  Move,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Unlock,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { AppearanceCustomizer } from '../../components/AppearanceCustomizer';
import { ExamTagBadges } from '../../components/Badge';
import { SelectField } from '../../components/ui/SelectField';
import { WordbookReview } from '../../components/WordbookReview';
import { BackupPreview, type ImportState } from './BackupPreview';
import { StudyOverview } from './StudyOverview';
import { StudySettings } from './StudySettings';
import { testAIConnection } from '../../lib/ai';
import { playPronunciation } from '../../lib/audio';
import {
  DEFAULT_SETTINGS,
  EXAM_WORDLIST_OPTIONS,
  isExcludeShadowingTargets,
  LEVEL_PRESET_OPTIONS,
  LOG_LEVEL_OPTIONS,
  WORDLIST_EXCLUDE_OPTIONS,
} from '../../lib/constants';
import {
  formatTimestamp,
  resolveSystemDarkTheme,
  splitHighlightedSentence,
} from '../../lib/format';
import {
  dailyPlan,
  deleteRecoverySnapshot,
  dumpLearning,
  readRecoverySnapshot,
  schedules,
  studyDay,
  type LearningData,
} from '../../lib/learning';
import {
  clearDiagnosticLogs,
  getDiagnosticLogs,
  initExtensionLogging,
} from '../../lib/log-store';
import { formatDiagnosticReport } from '../../lib/logger';
import {
  addKnownWords,
  clearAICache,
  createBackupPayload,
  exportSavedWordsToAnkiTSV,
  exportSavedWordsToCSV,
  getKnownWords,
  getSavedWords,
  getSettings,
  onStorageChanges,
  pickPrimaryContext,
  previewBackup,
  removeKnownWord,
  removeSavedWord,
  removeSavedWordContext,
  restoreBackupPayload,
  updateSettings,
} from '../../lib/storage';
import type {
  DiagnosticLogEntry,
  ExamTag,
  LogLevel,
  SavedWordRecord,
  ThemePreference,
  UserSettings,
} from '../../lib/types';
import { buildVideoTimestampUrl, parseBilibiliVideoId } from '../../lib/video-url';

const OPTIONS_TABS = [
  'overview',
  'review',
  'wordbook',
  'known',
  'settings',
  'appearance',
  'ai',
  'backup',
] as const;
type OptionsTab = (typeof OPTIONS_TABS)[number];

function parseRoute(): { tab: OptionsTab; video: string } {
  const hash = window.location.hash.slice(1).replace(/^video%3D/i, 'video=');
  const id = new URLSearchParams(hash).get('video') ?? '';
  const validVideo = Boolean(id && (/^[a-zA-Z0-9_-]+$/.test(id) || parseBilibiliVideoId(id)));
  const tab: OptionsTab = validVideo
    ? 'wordbook'
    : (OPTIONS_TABS.find((k) => k === hash) ?? 'overview');
  return { tab, video: validVideo ? id : 'all' };
}
type WordbookTagFilter = 'all' | 'untagged' | ExamTag;
type WordbookSort = 'recent' | 'encounters' | 'alpha';

const WORDBOOK_TAG_FILTERS: { id: WordbookTagFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'cet4', label: '四级' },
  { id: 'cet6', label: '六级' },
  { id: 'ky', label: '考研' },
  { id: 'ielts', label: '雅思' },
  { id: 'toefl', label: '托福' },
  { id: 'gre', label: 'GRE' },
  { id: 'untagged', label: '无考纲词' },
];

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
  const [tab, setTab] = useState<OptionsTab>(() => parseRoute().tab);
  const [learning, setLearning] = useState<LearningData>({ events: [], exposures: [] });
  const [today, setToday] = useState(() => studyDay());
  const [studyLoaded, setStudyLoaded] = useState(false);
  const [backup, setBackup] = useState<ImportState>();
  const [restoring, setRestoring] = useState(false);
  const [recoveryDate, setRecoveryDate] = useState('');
  const [review, setReview] = useState<{
    words: SavedWordRecord[];
    label: string;
    videoId?: string;
  }>();
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [savedWords, setSavedWords] = useState<SavedWordRecord[]>([]);
  const [knownWords, setKnownWords] = useState<string[]>([]);
  const [isDark, setIsDark] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Wordbook & Known search/filter/sort state
  const [wordbookQuery, setWordbookQuery] = useState('');
  const [wordbookTagFilter, setWordbookTagFilter] = useState<WordbookTagFilter>('all');
  const [wordbookVideoFilter, setWordbookVideoFilter] = useState<string>(() => parseRoute().video);
  const [wordbookKindFilter, setWordbookKindFilter] = useState<'all' | 'word' | 'phrase'>('all');
  const [wordbookSort, setWordbookSort] = useState<WordbookSort>('recent');
  const [expandedLemmas, setExpandedLemmas] = useState<Set<string>>(() => new Set());
  const [knownQuery, setKnownQuery] = useState('');
  const [knownBatchInput, setKnownBatchInput] = useState('');
  const [batchPhrases, setBatchPhrases] = useState(false);

  const knownSet = useMemo(() => new Set(knownWords), [knownWords]);
  const states = useMemo(() => schedules(learning.events), [learning]);
  const plan = useMemo(
    () => dailyPlan(savedWords, knownSet, states, settings.dailyNewLimit, today),
    [savedWords, knownSet, states, settings.dailyNewLimit, today],
  );

  // AI form local state
  const [aiDraft, setAiDraft] = useState(DEFAULT_SETTINGS.ai);
  const [showApiKey, setShowApiKey] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [diagLogs, setDiagLogs] = useState<DiagnosticLogEntry[]>([]);
  const [diagLoading, setDiagLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 3200);
  };

  const refreshDiagLogs = async () => {
    setDiagLoading(true);
    try {
      const entries = await getDiagnosticLogs();
      setDiagLogs(entries);
    } finally {
      setDiagLoading(false);
    }
  };

  const loadStudy = async () => {
    setToday(studyDay());
    try {
      setLearning(await dumpLearning());
      setStudyLoaded(true);
    } catch {
      setStudyLoaded(false);
      showToast('读取学习记录失败，请重试');
    }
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
    await loadStudy();
  };

  useEffect(() => {
    void initExtensionLogging('options');
    void reloadAll();
    const unsubStorage = onStorageChanges({
      onSettings: (s) => {
        setSettings(s);
        setAiDraft(s.ai);
      },
      onSavedWords: (saved) => setSavedWords(saved),
      onKnownWords: (known) => setKnownWords(Array.from(known).sort()),
    });
    const onHash = () => {
      const next = parseRoute();
      setTab(next.tab);
      setReview(undefined);
      if (next.video !== 'all') setWordbookVideoFilter(next.video);
    };
    window.addEventListener('hashchange', onHash);
    return () => {
      unsubStorage();
      window.removeEventListener('hashchange', onHash);
    };
  }, []);

  useEffect(() => {
    if (tab !== 'backup') return;
    void refreshDiagLogs();
    if (restoring) return;
    let cancelled = false;
    void readRecoverySnapshot()
      .then((value) => {
        if (!cancelled) setRecoveryDate(value?.exportedAt ?? '');
      })
      .catch(() => {
        if (!cancelled) showToast('读取恢复副本失败');
      });
    return () => {
      cancelled = true;
    };
  }, [tab, restoring]);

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

  const patchSettings = async (patch: Partial<UserSettings>, notice?: string) => {
    const next = await updateSettings(patch);
    setSettings(next);
    if (notice) showToast(notice);
  };

  // Aggregate all distinct source videos across saved words for the video filter dropdown
  const videoFilterOptions = useMemo(() => {
    const map = new Map<string, { videoId: string; title: string; count: number; latestAt: number }>();
    for (const w of savedWords) {
      const seenForWord = new Set<string>();
      for (const ctx of w.contexts) {
        if (!ctx.videoId || seenForWord.has(ctx.videoId)) continue;
        seenForWord.add(ctx.videoId);
        const existing = map.get(ctx.videoId);
        if (existing) {
          existing.count += 1;
          existing.latestAt = Math.max(existing.latestAt, ctx.addedAt);
        } else {
          map.set(ctx.videoId, {
            videoId: ctx.videoId,
            title: ctx.videoTitle || ctx.videoId,
            count: 1,
            latestAt: ctx.addedAt,
          });
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || b.latestAt - a.latestAt);
  }, [savedWords]);

  // Reset video filter if the selected video no longer exists after deletions
  useEffect(() => {
    if (
      wordbookVideoFilter !== 'all' &&
      !videoFilterOptions.some((v) => v.videoId === wordbookVideoFilter)
    ) {
      setWordbookVideoFilter('all');
    }
  }, [wordbookVideoFilter, videoFilterOptions]);

  // Words scoped by selected video (used to calculate dynamic exam-tag counts)
  const videoScopedSaved = useMemo(() => {
    if (wordbookVideoFilter === 'all') return savedWords;
    return savedWords.filter((w) => w.contexts.some((c) => c.videoId === wordbookVideoFilter));
  }, [savedWords, wordbookVideoFilter]);

  const tagFilterCounts = useMemo(() => {
    const counts: Record<WordbookTagFilter, number> = {
      all: videoScopedSaved.length,
      untagged: 0,
      zk: 0,
      gk: 0,
      cet4: 0,
      cet6: 0,
      ky: 0,
      ielts: 0,
      toefl: 0,
      gre: 0,
      oxford: 0,
    };
    const coreTags: ExamTag[] = ['cet4', 'cet6', 'ky', 'ielts', 'toefl', 'gre'];
    for (const w of videoScopedSaved) {
      let matchedCore = false;
      for (const t of coreTags) {
        if (w.tags.includes(t)) {
          counts[t] += 1;
          matchedCore = true;
        }
      }
      if (!matchedCore) counts.untagged += 1;
    }
    return counts;
  }, [videoScopedSaved]);

  const filteredSaved = useMemo(() => {
    const q = wordbookQuery.trim().toLowerCase();
    const coreTags: ExamTag[] = ['cet4', 'cet6', 'ky', 'ielts', 'toefl', 'gre'];

    const list = videoScopedSaved.filter((w) => {
      // Kind filter (word vs phrase)
      if (wordbookKindFilter === 'word' && w.lemma.includes(' ')) return false;
      if (wordbookKindFilter === 'phrase' && !w.lemma.includes(' ')) return false;

      // Tag filter
      if (wordbookTagFilter === 'untagged') {
        if (w.tags.some((t) => coreTags.includes(t))) return false;
      } else if (wordbookTagFilter !== 'all') {
        if (!w.tags.includes(wordbookTagFilter)) return false;
      }

      // Search query (matches word, meaning, AI meaning, or any recorded video sentence/title)
      if (q) {
        const hitMeta =
          w.lemma.toLowerCase().includes(q) ||
          w.translation.toLowerCase().includes(q) ||
          (w.aiMeaning?.toLowerCase().includes(q) ?? false);
        const hitCtx = w.contexts.some(
          (c) =>
            c.sentence.toLowerCase().includes(q) ||
            c.videoTitle.toLowerCase().includes(q) ||
            (c.aiMeaning?.toLowerCase().includes(q) ?? false),
        );
        if (!hitMeta && !hitCtx) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (wordbookSort === 'encounters') {
      sorted.sort((a, b) => b.encounterCount - a.encounterCount || b.savedAt - a.savedAt);
    } else if (wordbookSort === 'alpha') {
      sorted.sort((a, b) => a.lemma.localeCompare(b.lemma));
    } else {
      sorted.sort((a, b) => b.savedAt - a.savedAt);
    }
    return sorted;
  }, [videoScopedSaved, wordbookKindFilter, wordbookTagFilter, wordbookQuery, wordbookSort]);

  const hasActiveWordbookFilter =
    wordbookKindFilter !== 'all' ||
    wordbookTagFilter !== 'all' ||
    wordbookVideoFilter !== 'all' ||
    wordbookQuery.trim().length > 0;

  const toggleExpandContexts = (lemma: string) => {
    setExpandedLemmas((prev) => {
      const next = new Set(prev);
      if (next.has(lemma)) next.delete(lemma);
      else next.add(lemma);
      return next;
    });
  };

  const handleRemoveSingleContext = async (lemma: string, videoId: string) => {
    const next = await removeSavedWordContext(lemma, videoId);
    setSavedWords(next);
    showToast(`已移除 ${lemma} 的该视频来源`);
  };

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
      .split(batchPhrases ? /[,，;；\n]+/ : /[\s,，;；\n]+/)
      .map((s) => s.trim().toLowerCase().replace(/\s+/g, ' '))
      .filter((s) => s.length >= 2 && s.length <= 160 && /^[a-z]+(?:[’' .-][a-z]+)*$/.test(s));
    if (tokens.length === 0) {
      showToast('请输入有效的英文单词或短语');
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
    showToast('已导出全量 JSON 备份（已自动排除 API Key）');
  };

  const handleImportJSON = async (file: File) => {
    setBackup(undefined);
    try {
      const payload: unknown = JSON.parse(await file.text());
      const summary = await previewBackup(payload);
      setBackup({ name: file.name, payload, summary });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入失败：文件格式无效');
    }
  };

  const previewRecovery = async () => {
    try {
      const payload = await readRecoverySnapshot();
      if (!payload) {
        setRecoveryDate('');
        return;
      }
      const summary = await previewBackup(payload);
      setBackup({ name: '上次导入前的本机副本', payload, summary });
    } catch {
      showToast('无法读取本机恢复副本');
    }
  };

  const applyBackup = async (mode: 'merge' | 'replace') => {
    if (!backup || restoring) return;
    setRestoring(true);
    try {
      await restoreBackupPayload(backup.payload, mode);
      setBackup(undefined);
      await reloadAll();
      showToast(mode === 'replace' ? '已覆盖恢复备份数据，并保留导入前副本' : '已合并恢复备份数据');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '恢复失败，未更改本机记录');
    } finally {
      setRestoring(false);
    }
  };

  const navItems: { id: OptionsTab; label: string; icon: React.FC<any>; badge?: number }[] = [
    { id: 'overview', label: '学习概览', icon: ChartNoAxesCombined },
    { id: 'review', label: '每日复习', icon: CalendarDays, badge: plan.pending.length },
    { id: 'wordbook', label: '收藏生词本', icon: BookMarked, badge: savedWords.length },
    { id: 'known', label: '已掌握熟词', icon: CheckCircle2, badge: knownWords.length },
    { id: 'settings', label: '筛选与显示', icon: Sliders },
    { id: 'appearance', label: '外观样式', icon: Palette },
    { id: 'ai', label: 'AI 语境精析', icon: Sparkles },
    { id: 'backup', label: '备份与诊断', icon: Database },
  ];

  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0e0e11] dark:text-zinc-100 transition-colors">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 backdrop-blur-md bg-white/85 dark:bg-[#141418]/85 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="w-full px-5 sm:px-6 h-16 flex items-center justify-between gap-4">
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
        <div className="flex-1 w-full px-5 sm:px-6 py-5 flex flex-col md:flex-row gap-6 items-stretch">
          {/* Left Navigation */}
          <aside className="w-full md:w-[208px] shrink-0 space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setReview(undefined);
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
          <main className="w-full md:flex-1 min-w-0 flex flex-col space-y-5">
            {/* ACTIVE REVIEW SESSION */}
            {review && (
              <WordbookReview
                words={review.words}
                preferredVideoId={review.videoId}
                accent={settings.accent}
                scopeLabel={review.label}
                onMasterWord={handleMasterSavedWord}
                onExit={() => {
                  setReview(undefined);
                  void loadStudy();
                }}
              />
            )}

            {/* TAB 0: STUDY OVERVIEW & DAILY REVIEW */}
            {!review && (tab === 'overview' || tab === 'review') && (
              <>
                {!studyLoaded && (
                  <div className="rounded-xl px-4 py-2.5 bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/25 flex items-center justify-between gap-2 text-[12.5px] text-amber-800 dark:text-amber-200">
                    <span>学习记录尚未加载完成或读取失败</span>
                    <button
                      type="button"
                      onClick={() => void loadStudy()}
                      className="font-semibold underline"
                    >
                      重试读取
                    </button>
                  </div>
                )}
                <StudyOverview
                  reviewOnly={tab === 'review'}
                  learning={learning}
                  saved={savedWords}
                  known={knownSet}
                  states={states}
                  limit={settings.dailyNewLimit}
                  today={today}
                  onStart={(words, label) => setReview({ words, label })}
                  onOpen={(nextTab) => {
                    const target = OPTIONS_TABS.find((k) => k === nextTab) ?? 'overview';
                    setTab(target);
                    window.location.hash = target;
                  }}
                />
              </>
            )}

            {/* TAB 1: WORDBOOK */}
            {!review && tab === 'wordbook' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-[20px] font-bold tracking-tight">收藏生词本</h2>
                    <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                      已收藏的词在新视频再次出现时会自动追加新语境；点时间链接即可回跳原片重听
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      disabled={filteredSaved.length === 0}
                      onClick={() => {
                        const parts: string[] = [];
                        if (wordbookVideoFilter !== 'all') {
                          const vid = videoFilterOptions.find(
                            (v) => v.videoId === wordbookVideoFilter,
                          );
                          if (vid) {
                            parts.push(
                              vid.title.length > 22 ? `${vid.title.slice(0, 22)}…` : vid.title,
                            );
                          }
                        }
                        if (wordbookTagFilter !== 'all') {
                          const tagOpt = WORDBOOK_TAG_FILTERS.find(
                            (t) => t.id === wordbookTagFilter,
                          );
                          if (tagOpt) parts.push(tagOpt.label);
                        }
                        if (wordbookKindFilter === 'word') parts.push('单词');
                        if (wordbookKindFilter === 'phrase') parts.push('短语');
                        const scopeName = parts.length > 0 ? parts.join(' · ') : '全部收藏生词';
                        setReview({
                          words: filteredSaved,
                          label: `${scopeName}（共 ${filteredSaved.length} 项）`,
                          videoId:
                            wordbookVideoFilter !== 'all' ? wordbookVideoFilter : undefined,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-gradient-to-r from-rose-500 to-violet-600 hover:from-rose-600 hover:to-violet-700 text-white shadow-sm disabled:opacity-40 transition-all"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      速刷复习 ({filteredSaved.length})
                    </button>
                    <button
                      type="button"
                      disabled={filteredSaved.length === 0}
                      onClick={() => {
                        const prefVid =
                          wordbookVideoFilter !== 'all' ? wordbookVideoFilter : undefined;
                        downloadTextFile(
                          `tubelex-anki-${new Date().toISOString().slice(0, 10)}.tsv`,
                          exportSavedWordsToAnkiTSV(filteredSaved, prefVid),
                          'text/tab-separated-values;charset=utf-8',
                        );
                        showToast(`已导出 ${filteredSaved.length} 条生词到 Anki (.tsv)`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-white dark:bg-[#1a1a20] border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 disabled:opacity-40 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出 Anki ({filteredSaved.length})
                    </button>
                    <button
                      type="button"
                      disabled={filteredSaved.length === 0}
                      onClick={() => {
                        const prefVid =
                          wordbookVideoFilter !== 'all' ? wordbookVideoFilter : undefined;
                        downloadTextFile(
                          `tubelex-wordbook-${new Date().toISOString().slice(0, 10)}.csv`,
                          exportSavedWordsToCSV(filteredSaved, prefVid),
                          'text/csv;charset=utf-8',
                        );
                        showToast(`已导出 ${filteredSaved.length} 条生词到 CSV`);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[12.5px] font-semibold bg-white dark:bg-[#1a1a20] border border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 disabled:opacity-40 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导出 CSV ({filteredSaved.length})
                    </button>
                  </div>
                </div>

                {/* Multi-dimensional Search, Video Filter, Exam Tag Filter & Sort Panel */}
                <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-3.5 space-y-3 shadow-sm">
                  {/* Row 1: Search + Video dropdown + Sort dropdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="relative sm:col-span-5">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={wordbookQuery}
                        onChange={(e) => setWordbookQuery(e.target.value)}
                        placeholder="搜索单词、释义、原句或视频…"
                        className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-black/30 border border-slate-200/80 dark:border-white/[0.09] text-[13px] focus:outline-none focus:border-rose-400"
                      />
                    </div>

                    <div className="relative sm:col-span-4">
                      <Film className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        value={wordbookVideoFilter}
                        onChange={(e) => setWordbookVideoFilter(e.target.value)}
                        title="按来源视频筛选"
                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#22222a] border border-slate-200/80 dark:border-white/[0.09] text-[12.5px] font-medium text-slate-700 dark:text-zinc-200 focus:outline-none focus:border-rose-400 cursor-pointer truncate"
                      >
                        <option
                          value="all"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          全部来源视频 ({videoFilterOptions.length} 个视频)
                        </option>
                        {videoFilterOptions.map((v) => (
                          <option
                            key={v.videoId}
                            value={v.videoId}
                            className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                          >
                            {v.title.length > 34 ? `${v.title.slice(0, 34)}…` : v.title} ({v.count} 词)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="relative sm:col-span-3">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <select
                        value={wordbookSort}
                        onChange={(e) => setWordbookSort(e.target.value as WordbookSort)}
                        title="生词本排序方式"
                        className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#22222a] border border-slate-200/80 dark:border-white/[0.09] text-[12.5px] font-medium text-slate-700 dark:text-zinc-200 focus:outline-none focus:border-rose-400 cursor-pointer"
                      >
                        <option
                          value="recent"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          按最近收藏
                        </option>
                        <option
                          value="encounters"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          按跨视频频次
                        </option>
                        <option
                          value="alpha"
                          className="bg-white text-slate-900 dark:bg-[#1c1c22] dark:text-zinc-100"
                        >
                          按字母 A-Z
                        </option>
                      </select>
                    </div>
                  </div>

                  {/* Row 2: Kind filter + Exam tag pills + active filter summary */}
                  <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <div className="inline-flex rounded-lg p-0.5 bg-slate-100 dark:bg-white/[0.06] mr-1">
                        {(
                          [
                            { id: 'all', label: '全部' },
                            { id: 'word', label: '单词' },
                            { id: 'phrase', label: '短语' },
                          ] as const
                        ).map((k) => (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => setWordbookKindFilter(k.id)}
                            className={`px-2 py-0.5 rounded-md text-[11.5px] font-semibold transition-all ${
                              wordbookKindFilter === k.id
                                ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262f] dark:text-white'
                                : 'text-slate-500 dark:text-zinc-400'
                            }`}
                          >
                            {k.label}
                          </button>
                        ))}
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-slate-400 dark:text-zinc-500 mr-0.5">
                        <Filter className="w-3 h-3" />
                        考纲:
                      </span>
                      {WORDBOOK_TAG_FILTERS.map((f) => {
                        const active = wordbookTagFilter === f.id;
                        const cnt = tagFilterCounts[f.id] ?? 0;
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setWordbookTagFilter(f.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-semibold transition-all border ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-zinc-950 dark:border-white shadow-sm'
                                : 'bg-slate-50 text-slate-600 border-slate-200/80 hover:border-slate-300 dark:bg-white/[0.04] dark:text-zinc-300 dark:border-white/[0.08] dark:hover:border-white/20'
                            }`}
                          >
                            <span>{f.label}</span>
                            <span
                              className={`text-[10.5px] font-mono ${
                                active
                                  ? 'text-white/75 dark:text-zinc-700'
                                  : 'text-slate-400 dark:text-zinc-500'
                              }`}
                            >
                              {cnt}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {hasActiveWordbookFilter && (
                      <button
                        type="button"
                        onClick={() => {
                          setWordbookQuery('');
                          setWordbookKindFilter('all');
                          setWordbookTagFilter('all');
                          setWordbookVideoFilter('all');
                        }}
                        className="inline-flex items-center gap-1 text-[12px] font-semibold text-rose-600 dark:text-rose-400 hover:underline ml-auto"
                      >
                        <X className="w-3.5 h-3.5" />
                        重置筛选 ({filteredSaved.length}/{savedWords.length})
                      </button>
                    )}
                  </div>
                </div>

                {filteredSaved.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 bg-white/70 dark:bg-[#15151a] py-16 px-6 text-center">
                    <BookMarked className="w-10 h-10 mx-auto text-slate-300 dark:text-zinc-600 mb-3" />
                    <p className="text-[14.5px] font-semibold text-slate-700 dark:text-zinc-300">
                      {savedWords.length === 0 ? '生词本还是空的' : '当前筛选条件下没有匹配的生词'}
                    </p>
                    <p className="mt-1 text-[12.5px] text-slate-500 dark:text-zinc-400">
                      {savedWords.length === 0
                        ? '打开带英文字幕的 YouTube 或 B 站视频，点击词卡上的 ☆ 即可连同原句时间戳一起收藏到这里。'
                        : '可以切换其他考纲标签、来源视频或清空搜索关键词试试。'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredSaved.map((w) => {
                      const preferredVid =
                        wordbookVideoFilter !== 'all' ? wordbookVideoFilter : undefined;
                      const primaryCtx = pickPrimaryContext(w, preferredVid);
                      const otherContexts = primaryCtx
                        ? w.contexts.filter((c) => c.videoId !== primaryCtx.videoId)
                        : [];
                      const isExpanded = expandedLemmas.has(w.lemma);
                      const activeAiMeaning = primaryCtx?.aiMeaning || w.aiMeaning;
                      const segs = primaryCtx?.sentence
                        ? splitHighlightedSentence(
                            primaryCtx.sentence,
                            primaryCtx.surface || w.lemma,
                            w.lemma,
                            primaryCtx.spans,
                          )
                        : [];

                      return (
                        <div
                          key={w.lemma}
                          className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-4 shadow-sm hover:border-slate-300 dark:hover:border-white/15 transition-colors"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[18px] font-bold tracking-tight">
                                  {w.lemma}
                                </span>
                                {w.lemma.includes(' ') && (
                                  <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-600 dark:bg-white/[0.08] dark:text-zinc-300">
                                    短语
                                  </span>
                                )}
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
                                {w.encounterCount > 1 && (
                                  <span
                                    title={`已在 ${w.encounterCount} 个不同视频中遇到`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-violet-50 text-violet-700 border border-violet-200/80 dark:bg-violet-500/15 dark:text-violet-300 dark:border-violet-500/25"
                                  >
                                    <Film className="w-3 h-3" />
                                    出现于 {w.encounterCount} 个视频
                                  </span>
                                )}
                              </div>
                              {activeAiMeaning && (
                                <div className="mt-1.5 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-violet-700 dark:text-violet-300">
                                  <Sparkles className="w-3.5 h-3.5" />
                                  {activeAiMeaning}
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
                                title="删除整个词条"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-500 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 transition-colors"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {/* Primary Context Sentence */}
                          {primaryCtx && primaryCtx.sentence && (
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

                          {/* Primary Video Source Row + Multi-Video Expander */}
                          {primaryCtx && primaryCtx.videoId && (
                            <div className="mt-2.5 flex items-center justify-between gap-2 flex-wrap text-[12px] text-slate-500 dark:text-zinc-400">
                              <a
                                href={buildVideoTimestampUrl(
                                  primaryCtx.videoId,
                                  primaryCtx.timestampSec,
                                )}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 hover:underline font-medium truncate max-w-[68%]"
                              >
                                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">{primaryCtx.videoTitle}</span>
                                <span className="font-mono shrink-0 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-[11px]">
                                  {formatTimestamp(primaryCtx.timestampSec * 1000)}
                                </span>
                              </a>

                              <div className="flex items-center gap-2 ml-auto">
                                {otherContexts.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandContexts(w.lemma)}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11.5px] font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/[0.07] dark:text-zinc-300 dark:hover:bg-white/[0.12] transition-colors"
                                  >
                                    {isExpanded ? (
                                      <>
                                        收起其他语境
                                        <ChevronUp className="w-3.5 h-3.5" />
                                      </>
                                    ) : (
                                      <>
                                        +{otherContexts.length} 个其他视频语境
                                        <ChevronDown className="w-3.5 h-3.5" />
                                      </>
                                    )}
                                  </button>
                                )}
                                <span className="text-[11px]">
                                  {new Date(w.savedAt).toLocaleDateString()}
                                </span>
                              </div>
                            </div>
                          )}

                          {/* Expanded Additional Video Contexts */}
                          {isExpanded && otherContexts.length > 0 && (
                            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-2 animate-fade-in">
                              <div className="text-[11.5px] font-semibold text-slate-400 dark:text-zinc-500">
                                其他视频中的出现语境（共记录 {w.contexts.length} 条）
                              </div>
                              {otherContexts.map((ctx) => {
                                const ctxSegs = splitHighlightedSentence(
                                  ctx.sentence,
                                  ctx.surface || w.lemma,
                                  w.lemma,
                                  ctx.spans,
                                );
                                return (
                                  <div
                                    key={ctx.videoId}
                                    className="group/ctx rounded-xl px-3 py-2 bg-slate-50/80 dark:bg-black/20 border border-slate-200/60 dark:border-white/[0.05] space-y-1.5"
                                  >
                                    {ctx.aiMeaning && (
                                      <div className="inline-flex items-center gap-1 text-[12px] font-semibold text-violet-700 dark:text-violet-300">
                                        <Sparkles className="w-3 h-3" />
                                        {ctx.aiMeaning}
                                      </div>
                                    )}
                                    {ctx.sentence && (
                                      <p className="text-[12.5px] text-slate-600 dark:text-zinc-300 leading-relaxed">
                                        {ctxSegs.map((s, idx) =>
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
                                      </p>
                                    )}
                                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                      <a
                                        href={buildVideoTimestampUrl(
                                          ctx.videoId,
                                          ctx.timestampSec,
                                        )}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="inline-flex items-center gap-1.5 text-rose-600 dark:text-rose-400 hover:underline font-medium truncate max-w-[82%]"
                                      >
                                        <ExternalLink className="w-3 h-3 shrink-0" />
                                        <span className="truncate">{ctx.videoTitle}</span>
                                        <span className="font-mono shrink-0 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-[10.5px]">
                                          {formatTimestamp(ctx.timestampSec * 1000)}
                                        </span>
                                      </a>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleRemoveSingleContext(w.lemma, ctx.videoId)
                                        }
                                        title="移除此条视频来源"
                                        className="p-1 rounded text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/15 opacity-70 group-hover/ctx:opacity-100 transition-all"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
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
            {!review && tab === 'known' && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight">
                    已掌握熟词表（{knownWords.length}）
                  </h2>
                  <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                    这里的单词与短语将在所有视频中被永久静默过滤，点叉可恢复为生词
                  </p>
                </div>

                {/* Batch import */}
                <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-[13px] font-semibold">批量添加已掌握单词或短语</label>
                    <label className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 dark:text-zinc-400 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={batchPhrases}
                        onChange={(e) => setBatchPhrases(e.target.checked)}
                        className="w-3.5 h-3.5 accent-rose-500"
                      />
                      仅按逗号/换行分隔（支持短语如 figure out）
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      value={knownBatchInput}
                      onChange={(e) => setKnownBatchInput(e.target.value)}
                      placeholder={
                        batchPhrases
                          ? '每行或用逗号分隔一个短语/单词，例如：figure out, take for granted, mitigate'
                          : '粘贴英文单词，支持空格、逗号或换行分隔，例如：mitigate, resilient, ubiquitous'
                      }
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
            {!review && tab === 'settings' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight">筛选与显示设置</h2>
                  <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                    所有修改会实时同步到已打开的 YouTube 和 B 站视频页面
                  </p>
                </div>

                {/* SRS Daily Limit & Playback Timing Controls */}
                <StudySettings settings={settings} onChange={patchSettings} />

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
                        {settings.targetWordlists.includes('cet6') && (
                          <label className="mt-2.5 inline-flex items-center gap-2 text-[12.5px] font-medium text-slate-700 dark:text-zinc-300 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={settings.cet6Only}
                              onChange={(e) => patchSettings({ cet6Only: e.target.checked })}
                              className="w-4 h-4 accent-indigo-500 cursor-pointer"
                            />
                            <span>仅保留六级增量词（排除四级词）</span>
                          </label>
                        )}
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[15px] font-bold">随播显示模式与读音偏好</h3>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('appearance');
                        window.location.hash = 'appearance';
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-violet-50 text-violet-700 hover:bg-violet-100 dark:bg-violet-500/15 dark:text-violet-300 dark:hover:bg-violet-500/25 transition-colors"
                    >
                      <Palette className="w-3.5 h-3.5" />
                      自定义大小 / 颜色 / 透明度
                    </button>
                  </div>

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

                  {/* Player Display Mode Picker */}
                  <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-2.5">
                    <div>
                      <div className="text-[13.5px] font-semibold">播放器内生词显示模式</div>
                      <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                        可在常规、影院与全屏模式下实时切换，随时在右侧栏顶部一键切换
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {(
                        [
                          {
                            id: 'inline',
                            title: '行内注释字幕',
                            badge: 'NEW',
                            desc: '直接在英文字幕中嵌入极简中文注释，零视线跳转，悬停查全义/标熟/收藏',
                            activeClass:
                              'border-violet-500 bg-violet-50/70 dark:bg-violet-500/[0.12] ring-1 ring-violet-500/30',
                          },
                          {
                            id: 'floating',
                            title: '悬浮生词条',
                            desc: '在画面上方独立队列展示生词卡，可自由拖动定位，不遮挡原生字幕',
                            activeClass:
                              'border-rose-500 bg-rose-50/70 dark:bg-rose-500/[0.12] ring-1 ring-rose-500/30',
                          },
                          {
                            id: 'off',
                            title: '关闭播放器内显示',
                            desc: '播放器画面保持纯净，仅使用右侧栏生词预习与随播时间轴',
                            activeClass:
                              'border-slate-500 bg-slate-100/80 dark:bg-white/[0.08] ring-1 ring-slate-400/30',
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => patchSettings({ playerOverlayMode: opt.id })}
                          className={`text-left p-3 rounded-xl border transition-all ${
                            settings.playerOverlayMode === opt.id
                              ? opt.activeClass
                              : 'border-slate-200 dark:border-white/10 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-[13px] font-bold">
                            <span>{opt.title}</span>
                            {'badge' in opt && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-violet-500 text-white leading-none">
                                {opt.badge}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-[11.5px] leading-relaxed text-slate-500 dark:text-zinc-400">
                            {opt.desc}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Inline Mode Specific Settings */}
                  {settings.playerOverlayMode === 'inline' && (
                    <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-3.5">
                      <div className="flex items-center justify-between gap-4 flex-wrap">
                        <div>
                          <div className="text-[13.5px] font-semibold">行内注释排版样式</div>
                          <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                            词顶注音不打断英文横向语流；行内夹注单行更紧凑
                          </p>
                        </div>
                        <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-white/[0.07]">
                          {(
                            [
                              { id: 'ruby', label: '词顶注音（推荐）' },
                              { id: 'bracket', label: '行内括号夹注' },
                            ] as const
                          ).map((st) => (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => patchSettings({ inlineStyle: st.id })}
                              className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all ${
                                settings.inlineStyle === st.id
                                  ? 'bg-white text-slate-900 shadow-sm dark:bg-[#26262f] dark:text-white'
                                  : 'text-slate-500 dark:text-zinc-400'
                              }`}
                            >
                              {st.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-4">
                        <div>
                          <div className="text-[13.5px] font-semibold">自动隐藏平台原生字幕</div>
                          <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                            开启行内注释时隐藏 YouTube / B 站原生字幕层避免重叠，切换模式后无损恢复
                          </p>
                        </div>
                        <input
                          type="checkbox"
                          checked={settings.inlineHideNativeCaptions}
                          onChange={(e) =>
                            patchSettings({ inlineHideNativeCaptions: e.target.checked })
                          }
                          className="w-5 h-5 accent-violet-500 cursor-pointer"
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-[13.5px] font-semibold">鼠标悬停字幕/词卡自动暂停视频</div>
                        <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                          方便从容听发音、看完整释义或点击标熟/收藏，移开鼠标自动恢复播放
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={settings.autoPauseOnHover}
                        onChange={(e) => patchSettings({ autoPauseOnHover: e.target.checked })}
                        className="w-5 h-5 accent-rose-500 cursor-pointer"
                      />
                    </div>
                    {settings.autoPauseOnHover && (
                      <div>
                        <div className="flex justify-between text-[12.5px] font-medium mb-1">
                          <span className="text-slate-600 dark:text-zinc-300">
                            悬停暂停延迟（避免鼠标扫过时误暂停）
                          </span>
                          <span className="font-mono font-semibold text-rose-600 dark:text-rose-400">
                            {settings.hoverPauseDelayMs === 0
                              ? '立即暂停'
                              : `${settings.hoverPauseDelayMs} 毫秒`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2000}
                          step={50}
                          value={settings.hoverPauseDelayMs}
                          onChange={(e) =>
                            patchSettings({ hoverPauseDelayMs: Number(e.target.value) })
                          }
                          className="w-full accent-rose-500"
                        />
                      </div>
                    )}
                  </div>

                  {settings.playerOverlayMode === 'floating' && (
                    <>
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

                  {/* Interactive Floating Window Position Customizer */}
                  <div className="pt-3 border-t border-slate-100 dark:border-white/[0.06] space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <div className="text-[13.5px] font-semibold flex items-center gap-1.5">
                          <Move className="w-3.5 h-3.5 text-rose-500" />
                          悬浮生词条位置
                        </div>
                        <p className="text-[12px] text-slate-500 dark:text-zinc-400">
                          播放视频时可直接按住词卡或把手拖动，也可点右侧栏「移动」图标预览定位，或在此直接拖拽/微调
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            patchSettings(
                              { floatingPositionLocked: !settings.floatingPositionLocked },
                              settings.floatingPositionLocked
                                ? '已解锁悬浮窗拖动'
                                : '已固定悬浮窗位置，播放时防误拖',
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold border transition-colors ${
                            settings.floatingPositionLocked
                              ? 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 dark:bg-white/[0.04] dark:text-zinc-300 dark:border-white/10'
                          }`}
                        >
                          {settings.floatingPositionLocked ? (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              位置已固定
                            </>
                          ) : (
                            <>
                              <Unlock className="w-3.5 h-3.5" />
                              固定位置
                            </>
                          )}
                        </button>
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
                          恢复默认
                        </button>
                      </div>
                    </div>

                    {/* 6 Quick Presets */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                      {(
                        [
                          { label: '左上', pos: { xPct: 24, yPct: 80 } },
                          { label: '顶部居中', pos: { xPct: 50, yPct: 82 } },
                          { label: '右上', pos: { xPct: 76, yPct: 80 } },
                          { label: '左下', pos: { xPct: 24, yPct: 16 } },
                          { label: '字幕上方', pos: { xPct: 50, yPct: 14 } },
                          { label: '右下', pos: { xPct: 76, yPct: 16 } },
                        ] as const
                      ).map((preset) => {
                        const isMatch =
                          Math.abs(settings.floatingPosition.xPct - preset.pos.xPct) < 2 &&
                          Math.abs(settings.floatingPosition.yPct - preset.pos.yPct) < 2;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => patchSettings({ floatingPosition: preset.pos })}
                            className={`px-2 py-1.5 rounded-lg text-[12px] font-medium border transition-all ${
                              isMatch
                                ? 'bg-rose-500 text-white border-rose-500 shadow-sm'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300 dark:bg-white/[0.04] dark:text-zinc-300 dark:border-white/10'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Interactive 16:9 Mini Video Preview (click or drag to place!) */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                      <div
                        onPointerDown={(e) => {
                          const box = e.currentTarget;
                          const updateFromEvent = (ev: PointerEvent | React.PointerEvent) => {
                            const rect = box.getBoundingClientRect();
                            let xPct = ((ev.clientX - rect.left) / rect.width) * 100;
                            let yPct = ((rect.bottom - ev.clientY) / rect.height) * 100;
                            xPct = Math.max(10, Math.min(90, xPct));
                            if (Math.abs(xPct - 50) < 3) xPct = 50;
                            yPct = Math.max(6, Math.min(86, yPct));
                            void patchSettings({
                              floatingPosition: {
                                xPct: Math.round(xPct),
                                yPct: Math.round(yPct),
                              },
                            });
                          };
                          updateFromEvent(e);
                          const onMove = (mv: PointerEvent) => updateFromEvent(mv);
                          const onUp = () => {
                            window.removeEventListener('pointermove', onMove);
                            window.removeEventListener('pointerup', onUp);
                          };
                          window.addEventListener('pointermove', onMove);
                          window.addEventListener('pointerup', onUp);
                        }}
                        title="点击或按住拖动调整悬浮条在视频中的位置"
                        className="sm:col-span-7 relative aspect-video rounded-xl overflow-hidden cursor-crosshair select-none bg-gradient-to-br from-slate-800 via-slate-900 to-zinc-950 border border-slate-300/60 dark:border-white/15 shadow-inner"
                      >
                        {/* Subtle center crosshair */}
                        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-[1px] bg-white/10" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-[6%] text-center text-[10px] text-white/35">
                          字幕与控制栏区域
                        </div>
                        {/* Mini Floating Pill Preview */}
                        <div
                          style={{
                            left: `${settings.floatingPosition.xPct}%`,
                            bottom: `${settings.floatingPosition.yPct}%`,
                            transform: 'translate(-50%, 0)',
                          }}
                          className="pointer-events-none absolute px-2.5 py-1 rounded-lg bg-white/95 text-slate-900 dark:bg-[#141418]/90 dark:text-white border border-rose-400/70 shadow-lg text-[10.5px] font-semibold whitespace-nowrap"
                        >
                          ubiquitous · 无所不在的
                        </div>
                      </div>

                      {/* X/Y Precision Sliders */}
                      <div className="sm:col-span-5 space-y-3">
                        <div>
                          <div className="flex justify-between text-[12px] font-medium mb-1">
                            <span className="text-slate-600 dark:text-zinc-300">水平位置 (X)</span>
                            <span className="font-mono text-rose-600 dark:text-rose-400">
                              {Math.round(settings.floatingPosition.xPct)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={90}
                            step={1}
                            value={Math.round(settings.floatingPosition.xPct)}
                            onChange={(e) =>
                              patchSettings({
                                floatingPosition: {
                                  ...settings.floatingPosition,
                                  xPct: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full accent-rose-500"
                          />
                        </div>

                        <div>
                          <div className="flex justify-between text-[12px] font-medium mb-1">
                            <span className="text-slate-600 dark:text-zinc-300">距底高度 (Y)</span>
                            <span className="font-mono text-rose-600 dark:text-rose-400">
                              {Math.round(settings.floatingPosition.yPct)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={6}
                            max={86}
                            step={1}
                            value={Math.round(settings.floatingPosition.yPct)}
                            onChange={(e) =>
                              patchSettings({
                                floatingPosition: {
                                  ...settings.floatingPosition,
                                  yPct: Number(e.target.value),
                                },
                              })
                            }
                            className="w-full accent-rose-500"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                    </>
                  )}
                </section>
              </div>
            )}

            {/* TAB 3.5: APPEARANCE STUDIO */}
            {!review && tab === 'appearance' && (
              <AppearanceCustomizer
                appearance={settings.appearance}
                inlineStyle={settings.inlineStyle}
                playerOverlayMode={settings.playerOverlayMode}
                isDark={isDark}
                onPatchSettings={patchSettings}
              />
            )}

            {/* TAB 4: OPTIONAL AI CONFIG */}
            {!review && tab === 'ai' && (
              <div className="space-y-5">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[20px] font-bold tracking-tight">AI 语境精析（可选）</h2>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      默认无需配置
                    </span>
                  </div>
                  <p className="mt-1 text-[13px] text-slate-500 dark:text-zinc-400">
                    配置兼容 OpenAI 格式的接口后，可在视频右侧栏按需点击「AI 精析」或单卡 ✨ 按钮，结合当前字幕原句精准消除一词多义。结果按视频 ID 本地缓存，绝不自动偷跑费用。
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

            {/* TAB 5: BACKUP & DIAGNOSTICS */}
            {!review && tab === 'backup' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-[20px] font-bold tracking-tight">备份与诊断</h2>
                  <p className="text-[13px] text-slate-500 dark:text-zinc-400">
                    所有数据均保存在本地浏览器中，导入前支持差异预览、合并/覆盖选择，并自动保留恢复副本
                  </p>
                </div>

                {recoveryDate && (
                  <section className="rounded-2xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200/80 dark:border-indigo-500/25 p-4 flex flex-wrap items-center justify-between gap-3 text-[13px]">
                    <span>
                      本机保存有上次导入前的自动恢复副本（{new Date(recoveryDate).toLocaleString()}）
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={restoring}
                        className="font-semibold text-indigo-600 dark:text-indigo-300 hover:underline disabled:opacity-50"
                        onClick={() => void previewRecovery()}
                      >
                        预览副本
                      </button>
                      <button
                        type="button"
                        disabled={restoring}
                        className="text-slate-500 dark:text-zinc-400 hover:text-rose-500 disabled:opacity-50"
                        onClick={async () => {
                          if (!window.confirm('删除这份本机副本？当前学习记录会保留。')) return;
                          try {
                            await deleteRecoverySnapshot();
                            setRecoveryDate('');
                            showToast('已删除恢复副本');
                          } catch {
                            showToast('删除副本失败');
                          }
                        }}
                      >
                        删除副本
                      </button>
                    </div>
                  </section>
                )}

                {backup && (
                  <BackupPreview
                    key={backup.name}
                    backup={backup}
                    current={savedWords.length}
                    known={knownWords.length}
                    busy={restoring}
                    onCancel={() => setBackup(undefined)}
                    onRestore={(mode) => void applyBackup(mode)}
                  />
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 flex flex-col justify-between gap-4">
                    <div>
                      <h3 className="text-[15px] font-bold">导出学习备份（JSON）</h3>
                      <p className="mt-1 text-[12.5px] text-slate-500 dark:text-zinc-400">
                        包含全部偏好设置、{knownWords.length} 项熟词、{savedWords.length}{' '}
                        项收藏及原句、SRS 复习与播放接触记录（自动排除 API Key）。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleExportJSON().catch(() => showToast('备份导出失败，请重试'))
                      }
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
                        选择 TubeLex 备份文件先预览差异，可选择合并或覆盖恢复（兼容新旧版本）。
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
                        disabled={restoring}
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-[13px] font-semibold border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-50 transition-colors"
                      >
                        <Upload className="w-4 h-4" />
                        选择文件并预览
                      </button>
                    </div>
                  </div>
                </div>

                {/* Leveled Logging & Diagnostic Export */}
                <div className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Terminal className="w-4 h-4 text-slate-600 dark:text-zinc-300" />
                      <h3 className="text-[15px] font-bold">分级日志与诊断</h3>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-slate-100 text-slate-600 dark:bg-white/[0.08] dark:text-zinc-300">
                        {diagLogs.length} 条
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-semibold text-slate-600 dark:text-zinc-300 shrink-0">
                        日志等级
                      </span>
                      <SelectField
                        value={settings.logLevel}
                        options={LOG_LEVEL_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                        onValueChange={(v) =>
                          void patchSettings(
                            { logLevel: v as LogLevel },
                            `已切换日志等级为 ${v.toUpperCase()}`,
                          )
                        }
                        ariaLabel="选择日志等级"
                        className="min-w-[168px]"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/80 dark:bg-black/30 max-h-[260px] overflow-y-auto p-3 font-mono text-[11.5px] leading-relaxed">
                    {diagLogs.length === 0 ? (
                      <div className="py-6 text-center text-slate-400 dark:text-zinc-500">
                        暂无记录（可在上方调高日志等级至「信息 / 调试」后刷新视频页排查问题）
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {diagLogs
                          .slice()
                          .reverse()
                          .map((entry, idx) => (
                            <div
                              key={`${entry.ts}-${idx}`}
                              className="flex items-baseline gap-2 break-all text-slate-700 dark:text-zinc-300"
                            >
                              <span className="shrink-0 text-[10.5px] text-slate-400 dark:text-zinc-500">
                                {new Date(entry.ts).toTimeString().slice(0, 8)}
                              </span>
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase leading-none ${
                                  entry.level === 'error'
                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                    : entry.level === 'warn'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : 'bg-slate-200/80 text-slate-600 dark:bg-white/[0.08] dark:text-zinc-300'
                                }`}
                              >
                                {entry.level}
                              </span>
                              <span className="shrink-0 text-slate-500 dark:text-zinc-400">
                                [{entry.context}:{entry.module}]
                              </span>
                              <span>{entry.message}</span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={diagLoading}
                      onClick={() => void refreshDiagLogs()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium bg-slate-100 hover:bg-slate-200/80 text-slate-700 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] dark:text-zinc-200 disabled:opacity-50 transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} />
                      刷新
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const latest = await getDiagnosticLogs();
                        setDiagLogs(latest);
                        const report = formatDiagnosticReport(latest, {
                          version: browser.runtime.getManifest().version,
                          logLevel: settings.logLevel,
                          userAgent: navigator.userAgent,
                        });
                        try {
                          await navigator.clipboard.writeText(report);
                          showToast(`已复制 ${latest.length} 条诊断日志（已自动脱敏）`);
                        } catch {
                          showToast('复制失败，请使用下载日志按钮');
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-slate-900 hover:bg-slate-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      复制诊断日志
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const latest = await getDiagnosticLogs();
                        setDiagLogs(latest);
                        const report = formatDiagnosticReport(latest, {
                          version: browser.runtime.getManifest().version,
                          logLevel: settings.logLevel,
                          userAgent: navigator.userAgent,
                        });
                        downloadTextFile(
                          `tubelex-diagnostics-${new Date().toISOString().slice(0, 10)}.log`,
                          report,
                        );
                        showToast('已下载诊断日志文件');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border border-slate-300 dark:border-white/15 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      下载 .log
                    </button>
                    <button
                      type="button"
                      disabled={diagLogs.length === 0}
                      onClick={async () => {
                        await clearDiagnosticLogs();
                        setDiagLogs([]);
                        showToast('已清空诊断日志');
                      }}
                      className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:text-zinc-400 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 disabled:opacity-40 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      清空日志
                    </button>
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
