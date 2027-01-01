import type {
  ExamTag,
  LevelPreset,
  LogLevel,
  OverlayAppearanceSettings,
  UserSettings,
  WordlistExcludeLevel,
} from './types';

export const LOG_LEVEL_OPTIONS: ReadonlyArray<{
  value: LogLevel;
  label: string;
}> = [
  { value: 'silent', label: '关闭（Silent）' },
  { value: 'error', label: '仅错误（Error）' },
  { value: 'warn', label: '告警（Warn · 默认）' },
  { value: 'info', label: '信息（Info）' },
  { value: 'debug', label: '调试（Debug）' },
  { value: 'trace', label: '详细追踪（Trace）' },
];

export const TAG_BITS: Record<ExamTag, number> = {
  zk: 1 << 0,
  gk: 1 << 1,
  cet4: 1 << 2,
  cet6: 1 << 3,
  ky: 1 << 4,
  toefl: 1 << 5,
  ielts: 1 << 6,
  gre: 1 << 7,
  oxford: 1 << 8,
};

export const TAG_LABELS: Record<ExamTag, string> = {
  zk: '中考',
  gk: '高考',
  cet4: '四级',
  cet6: '六级',
  ky: '考研',
  toefl: '托福',
  ielts: '雅思',
  gre: 'GRE',
  oxford: '牛津3000',
};

export const EXAM_WORDLIST_OPTIONS: { tag: ExamTag; label: string; desc: string }[] = [
  { tag: 'cet4', label: 'CET-4 四级', desc: '2016 大纲四级主词及派生词' },
  { tag: 'cet6', label: 'CET-6 六级', desc: '2016 大纲累计或六级增量' },
  { tag: 'ky', label: '考研', desc: '考研备考参考词表' },
  { tag: 'ielts', label: 'IELTS 雅思', desc: '雅思高频学术/场景词' },
  { tag: 'toefl', label: 'TOEFL 托福', desc: '托福听力与阅读核心词' },
  { tag: 'gre', label: 'GRE', desc: '高阶学术与GRE词库' },
];

export const LEVEL_PRESET_OPTIONS: {
  id: LevelPreset;
  label: string;
  shortLabel: string;
  desc: string;
  skipTagMask: number;
  maxSkipFreqRank: number;
  minSkipCollins: number;
}[] = [
  {
    id: 'elementary',
    label: '入门（保留高中及以上生词）',
    shortLabel: '入门',
    desc: '过滤中考基础词及最常用 1500 词',
    skipTagMask: TAG_BITS.zk,
    maxSkipFreqRank: 1500,
    minSkipCollins: 5,
  },
  {
    id: 'highschool',
    label: '高中（保留四级及以上生词）',
    shortLabel: '高中',
    desc: '过滤中高考词汇及前 3000 高频词',
    skipTagMask: TAG_BITS.zk | TAG_BITS.gk,
    maxSkipFreqRank: 3000,
    minSkipCollins: 4,
  },
  {
    id: 'cet4',
    label: '四级（推荐 · 保留六级/雅思等生词）',
    shortLabel: '四级',
    desc: '过滤四级、牛津3000及前 4500 常用词',
    skipTagMask: TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.cet4 | TAG_BITS.oxford,
    maxSkipFreqRank: 4500,
    minSkipCollins: 4,
  },
  {
    id: 'cet6',
    label: '六级（保留考研/托福/GRE生词）',
    shortLabel: '六级',
    desc: '过滤六级及前 7000 常用词',
    skipTagMask: TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.cet4 | TAG_BITS.cet6 | TAG_BITS.oxford,
    maxSkipFreqRank: 7000,
    minSkipCollins: 3,
  },
  {
    id: 'advanced',
    label: '高阶（仅保留低频学术/难词）',
    shortLabel: '高阶',
    desc: '过滤考研及前 11000 词，只看真正生僻词',
    skipTagMask:
      TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.cet4 | TAG_BITS.cet6 | TAG_BITS.ky | TAG_BITS.oxford,
    maxSkipFreqRank: 11000,
    minSkipCollins: 2,
  },
  {
    id: 'custom',
    label: '自定义词频阈值',
    shortLabel: '自定义',
    desc: '手动滑动调节过滤前 N 高频词',
    skipTagMask: 0,
    maxSkipFreqRank: 5000,
    minSkipCollins: 99,
  },
];

export const WORDLIST_EXCLUDE_OPTIONS: {
  id: WordlistExcludeLevel;
  label: string;
  shortLabel: string;
  desc: string;
  skipTagMask: number;
  maxSkipFreqRank: number;
  minSkipCollins: number;
}[] = [
  {
    id: 'none',
    label: '不排除（保留考纲全部词汇）',
    shortLabel: '不排除',
    desc: '显示所选目标词书里的所有词汇，含基础重叠词',
    skipTagMask: 0,
    maxSkipFreqRank: 0,
    minSkipCollins: 99,
  },
  {
    id: 'zk',
    label: '排除中考基础词',
    shortLabel: '排中考',
    desc: '排除中考词汇及语料前 1200 高频基础词',
    skipTagMask: TAG_BITS.zk,
    maxSkipFreqRank: 1200,
    minSkipCollins: 5,
  },
  {
    id: 'gk',
    label: '排除中高考基础词（推荐）',
    shortLabel: '排中高考',
    desc: '排除中高考重叠词及语料前 2200 高频基础词',
    skipTagMask: TAG_BITS.zk | TAG_BITS.gk,
    maxSkipFreqRank: 2200,
    minSkipCollins: 5,
  },
  {
    id: 'cet4',
    label: '排除四级及以下基础词',
    shortLabel: '排四级',
    desc: '适合冲六级/考研/雅思/托福：排除四级、牛津3000及前 4000 词',
    skipTagMask: TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.cet4 | TAG_BITS.oxford,
    maxSkipFreqRank: 4000,
    minSkipCollins: 4,
  },
  {
    id: 'cet6',
    label: '排除六级及以下词汇',
    shortLabel: '排六级',
    desc: '适合冲雅思/托福/GRE：仅保留六级以上高阶增量词',
    skipTagMask: TAG_BITS.zk | TAG_BITS.gk | TAG_BITS.cet4 | TAG_BITS.cet6 | TAG_BITS.oxford,
    maxSkipFreqRank: 6500,
    minSkipCollins: 3,
  },
  {
    id: 'custom',
    label: '自定义排除高频词',
    shortLabel: '自定义',
    desc: '手动滑动排除语料库前 N 个高频基础词',
    skipTagMask: 0,
    maxSkipFreqRank: 2500,
    minSkipCollins: 99,
  },
];

export const DEFAULT_OVERLAY_APPEARANCE: OverlayAppearanceSettings = {
  inlineBar: {
    scale: 1,
    glossScale: 1,
    bgColor: '#0b0c10',
    bgOpacity: 80,
    textColor: '#f8fafc',
    glossColor: '#fcd34d',
    aiGlossColor: '#ddd6fe',
    blur: true,
    blurPx: 12,
    borderRadius: 12,
  },
  inlinePopover: {
    followTheme: true,
    scale: 1,
    bgColor: '#14141a',
    bgOpacity: 95,
    textColor: '#f8fafc',
    meaningColor: '#e4e4e7',
    accentColor: '#8b5cf6',
    blur: true,
    blurPx: 12,
    borderRadius: 12,
  },
  floatingCard: {
    followTheme: true,
    scale: 1,
    bgColor: '#111115',
    bgOpacity: 90,
    textColor: '#ffffff',
    meaningColor: '#e4e4e7',
    accentColor: '#f43f5e',
    blur: true,
    blurPx: 12,
    borderRadius: 12,
  },
  sentenceHighlight: {
    followTheme: true,
    scale: 1,
    bgColor: '#0f172a',
    bgOpacity: 10,
    textColor: '#0f172a',
    borderRadius: 4,
  },
};

export const DEFAULT_SETTINGS: UserSettings = {
  theme: 'auto',
  filterMode: 'level',
  levelPreset: 'cet4',
  customFreqRank: 4500,
  targetWordlists: ['cet6', 'ielts', 'toefl'],
  wordlistExcludeLevel: 'gk',
  wordlistExcludeFreqRank: 2500,
  accent: 'us',
  sortMode: 'order',
  sidebarCollapsed: false,
  playerOverlayMode: 'floating',
  inlineStyle: 'ruby',
  inlineHideNativeCaptions: true,
  floatingEnabled: true,
  floatingLingerMs: 4200,
  floatingMaxCards: 3,
  leadMs: 400,
  cooldownSec: 30,
  dailyNewLimit: 10,
  cet6Only: false,
  autoPauseOnHover: true,
  hoverPauseDelayMs: 400,
  floatingPosition: {
    xPct: 50,
    yPct: 14,
  },
  floatingPositionLocked: false,
  appearance: structuredClone(DEFAULT_OVERLAY_APPEARANCE),
  ai: {
    enabled: false,
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-4o-mini',
  },
  logLevel: 'warn',
};

export const STORAGE_KEYS = {
  SETTINGS: 'tubelex_settings_v1',
  KNOWN_WORDS: 'tubelex_known_words_v1',
  SAVED_WORDS: 'tubelex_saved_words_v1',
  AI_CACHE: 'tubelex_ai_cache_v1',
  DIAG_LOGS: 'tubelex_diag_logs_v1',
} as const;

export function decodeTagMask(tagMask: number): ExamTag[] {
  const result: ExamTag[] = [];
  (Object.keys(TAG_BITS) as ExamTag[]).forEach((tag) => {
    if ((tagMask & TAG_BITS[tag]) !== 0) {
      result.push(tag);
    }
  });
  return result;
}

/**
 * Returns true if the selected exclusion tier completely shadows every selected target wordlist
 * (e.g., targeting only CET-4 while excluding CET-4 & below).
 */
export function isExcludeShadowingTargets(
  targetWordlists: ExamTag[],
  excludeLevel: WordlistExcludeLevel,
): boolean {
  if (targetWordlists.length === 0) return false;
  const ex = WORDLIST_EXCLUDE_OPTIONS.find((o) => o.id === excludeLevel);
  if (!ex || ex.skipTagMask === 0) return false;
  return targetWordlists.every((tag) => (TAG_BITS[tag] & ex.skipTagMask) !== 0);
}
