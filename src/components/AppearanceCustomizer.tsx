import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import {
  AlertCircle,
  Check,
  GripVertical,
  Palette,
  Play,
  RotateCcw,
  Sparkles,
  Star,
  Unlock,
  Volume2,
  X,
} from 'lucide-react';
import {
  CARD_COLOR_PRESETS,
  compositeHexOverBackdrop,
  getContrastRatio,
  INLINE_BAR_PRESETS,
  resolveEffectiveFloatingColors,
  resolveEffectivePopoverColors,
  resolveEffectiveSentenceHighlightColors,
  resolveFloatingCardVisuals,
  resolveInlineBarVisuals,
  resolveInlinePopoverVisuals,
  resolveSentenceHighlightVisuals,
  SENTENCE_HIGHLIGHT_PRESETS,
  type ResolvedCardVisuals,
  type ResolvedInlineBarVisuals,
} from '../lib/appearance';
import { DEFAULT_OVERLAY_APPEARANCE } from '../lib/constants';
import type {
  FloatingCardAppearance,
  InlineAnnotationStyle,
  InlineBarAppearance,
  InlinePopoverAppearance,
  OverlayAppearanceSettings,
  PlayerOverlayMode,
  SentenceHighlightAppearance,
  UserSettings,
} from '../lib/types';
import { ExamTagBadges } from './Badge';
import { ColorSelectField, type ColorFieldOption } from './ui/ColorSelectField';
import { RangeSliderField } from './ui/RangeSliderField';
import { SelectField, type SelectOption } from './ui/SelectField';
import { ToggleSwitch } from './ui/ToggleSwitch';

type AppearanceTarget = 'inlineBar' | 'inlinePopover' | 'floatingCard' | 'sentenceHighlight';
type PreviewBackdrop = 'cinema' | 'bright' | 'code' | 'vivid';

interface AppearanceCustomizerProps {
  appearance: OverlayAppearanceSettings;
  inlineStyle: InlineAnnotationStyle;
  playerOverlayMode: PlayerOverlayMode;
  isDark: boolean;
  onPatchSettings: (patch: Partial<UserSettings>, notice?: string) => void | Promise<void>;
}

const TARGET_OPTIONS: SelectOption[] = [
  { value: 'inlineBar', label: '行内注释字幕' },
  { value: 'inlinePopover', label: '行内悬停微词卡' },
  { value: 'floatingCard', label: '悬浮生词条卡片' },
  { value: 'sentenceHighlight', label: '例句生词高亮' },
];

const INLINE_STYLE_OPTIONS: SelectOption[] = [
  { value: 'ruby', label: '词顶注音' },
  { value: 'bracket', label: '行内夹注' },
];

const PAGE_THEME_OPTIONS: SelectOption[] = [
  { value: 'light', label: '浅色网页' },
  { value: 'dark', label: '深色网页' },
];

interface BackdropScene {
  id: PreviewBackdrop;
  label: string;
  bgStyle: React.CSSProperties;
}

const PREVIEW_SCENES: BackdropScene[] = [
  {
    id: 'cinema',
    label: '暗夜画面',
    bgStyle: {
      background:
        'radial-gradient(circle at 22% 25%, rgba(56,189,248,0.22), transparent 46%), radial-gradient(circle at 80% 35%, rgba(244,63,94,0.2), transparent 50%), linear-gradient(155deg, #0b1020 0%, #15192b 48%, #090b10 100%)',
    },
  },
  {
    id: 'bright',
    label: '明亮风景',
    bgStyle: {
      background:
        'radial-gradient(circle at 72% 24%, rgba(254,240,138,0.88), transparent 44%), linear-gradient(180deg, #38bdf8 0%, #7dd3fc 42%, #cbd5e1 72%, #64748b 100%)',
    },
  },
  {
    id: 'code',
    label: '代码演示',
    bgStyle: {
      background: 'linear-gradient(180deg, #1e1e2e 0%, #181825 55%, #11111b 100%)',
    },
  },
  {
    id: 'vivid',
    label: '高对比彩屏',
    bgStyle: {
      background:
        'linear-gradient(130deg, #f97316 0%, #ec4899 36%, #6366f1 70%, #06b6d4 100%)',
    },
  },
];

// 4 distinct video scenes arranged in a continuous circular ring (left, center, right, tucked-behind)
type CarouselSlot = 'center' | 'left' | 'right' | 'hidden';

function getCarouselSlot(index: number, activeIndex: number, total: number): CarouselSlot {
  const diff = (index - activeIndex + total) % total;
  if (diff === 0) return 'center';
  if (diff === 1) return 'right';
  if (diff === total - 1) return 'left';
  return 'hidden';
}

interface PreviewStageCardProps {
  scene: BackdropScene;
  target: AppearanceTarget;
  isRuby: boolean;
  isActiveSlide: boolean;
  contrastIssue: string | null;
  inlineBarVisuals: ResolvedInlineBarVisuals;
  popoverVisuals: ResolvedCardVisuals;
  floatingVisuals: ResolvedCardVisuals;
}

const PreviewStageCard: React.FC<PreviewStageCardProps> = ({
  scene,
  target,
  isRuby,
  isActiveSlide,
  contrastIssue,
  inlineBarVisuals,
  popoverVisuals,
  floatingVisuals,
}) => {
  return (
    <div
      style={{ ...scene.bgStyle, containerType: 'inline-size' }}
      className="relative aspect-video w-full rounded-2xl overflow-hidden border border-slate-300/70 dark:border-white/15 shadow-xl select-none pointer-events-none"
    >
      {/* Corner Contrast Warning Exclamation Icon with Radix Tooltip (only on active screen) */}
      {isActiveSlide && contrastIssue && (
        <div
          className="pointer-events-auto absolute top-2.5 left-3 z-20"
          onClick={(e) => e.stopPropagation()}
        >
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                aria-label="对比度提醒"
                className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-400/95 text-slate-950 shadow-md ring-2 ring-black/25 hover:scale-105 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <AlertCircle className="w-4 h-4 stroke-[2.3]" />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="right"
                align="start"
                sideOffset={8}
                collisionPadding={12}
                className="z-50 max-w-[260px] rounded-xl border border-amber-300/60 bg-slate-950/95 px-3 py-2 text-[12px] leading-snug text-amber-100 shadow-2xl backdrop-blur-md animate-fade-in"
              >
                {contrastIssue}
                <Tooltip.Arrow className="fill-slate-950/95" />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </div>
      )}

      {scene.id === 'code' && (
        <div
          aria-hidden="true"
          className="absolute top-11 inset-x-5 bottom-14 font-mono text-[11px] leading-relaxed text-slate-300/35 space-y-1 overflow-hidden"
        >
          <div>
            <span className="text-violet-400/50">async function</span>{' '}
            <span className="text-sky-300/55">mitigateLatency</span>(stream: AudioChunk[]) {'{'}
          </div>
          <div className="pl-4">
            <span className="text-emerald-300/45">const</span> budget ={' '}
            <span className="text-amber-300/50">16.67</span>; // 60fps frame window
          </div>
          <div className="pl-4">
            <span className="text-violet-400/50">return</span> adaptiveQueue.flush(stream, budget);
          </div>
          <div>{'}'}</div>
        </div>
      )}

      {scene.id === 'cinema' && (
        <div aria-hidden="true" className="absolute inset-0 flex items-center justify-center">
          <div className="w-40 h-40 rounded-full bg-white/[0.04] blur-2xl" />
        </div>
      )}

      {scene.id === 'bright' && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-slate-700/35 via-slate-500/15 to-transparent"
        />
      )}

      <div
        className={`absolute top-3 right-3.5 flex items-center justify-between text-[11px] text-white/80 drop-shadow transition-all ${
          isActiveSlide && contrastIssue ? 'left-11' : 'left-3.5'
        }`}
      >
        <span className="font-medium truncate">
          Building Resilient Distributed Systems · 04:18
        </span>
        <span className="px-1.5 py-0.5 rounded bg-black/35 text-[10px] font-mono backdrop-blur-sm">
          1080p HD
        </span>
      </div>

      {(target === 'inlineBar' || target === 'inlinePopover') && (
        <div className="absolute inset-x-4 bottom-11 flex flex-col items-center gap-2.5">
          {target === 'inlinePopover' && (
            <div
              style={{
                ...popoverVisuals.cardStyle,
                width: `${Math.round(282 * popoverVisuals.scale)}px`,
                maxWidth: '94%',
                padding: `${Math.round(10 * popoverVisuals.scale)}px ${Math.round(12 * popoverVisuals.scale)}px`,
              }}
              className="border shadow-2xl transition-all duration-150"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span
                      style={{
                        color: popoverVisuals.textColor,
                        fontSize: `${(15 * popoverVisuals.scale).toFixed(1)}px`,
                      }}
                      className="font-bold tracking-tight leading-tight"
                    >
                      mitigate
                    </span>
                    <span
                      style={{
                        backgroundColor: popoverVisuals.mutedChipBg,
                        color: popoverVisuals.secondaryTextColor,
                        fontSize: `${(10.5 * popoverVisuals.scale).toFixed(1)}px`,
                      }}
                      className="px-1.5 py-0.5 rounded leading-none"
                    >
                      mitigated
                    </span>
                  </div>
                  <div
                    style={{
                      color: popoverVisuals.secondaryTextColor,
                      fontSize: `${(11 * popoverVisuals.scale).toFixed(1)}px`,
                    }}
                    className="mt-0.5 font-mono"
                  >
                    /ˈmɪtɪɡeɪt/
                  </div>
                </div>

                <div
                  style={{ color: popoverVisuals.secondaryTextColor }}
                  className="flex items-center gap-1 shrink-0"
                >
                  <span className="p-1 rounded-md">
                    <Volume2 className="w-3.5 h-3.5" />
                  </span>
                  <span className="p-1 rounded-md text-amber-500">
                    <Star className="w-3.5 h-3.5 fill-current" />
                  </span>
                  <span className="p-1 rounded-md">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>

              <div
                style={popoverVisuals.aiBoxStyle}
                className="mt-1.5 rounded-lg px-2 py-1 border"
              >
                <div
                  style={{ fontSize: `${(11.5 * popoverVisuals.scale).toFixed(1)}px` }}
                  className="flex items-center gap-1 font-semibold leading-snug"
                >
                  <Sparkles
                    style={{ color: popoverVisuals.accentColor }}
                    className="w-3 h-3 shrink-0"
                  />
                  <span>v. 缓解（系统延迟峰值）</span>
                </div>
              </div>

              <div
                style={{
                  color: popoverVisuals.meaningColor,
                  fontSize: `${(12 * popoverVisuals.scale).toFixed(1)}px`,
                }}
                className="mt-1.5 leading-snug"
              >
                vt. 温和, 缓和, 减轻
              </div>

              <div className="mt-1.5">
                <ExamTagBadges tags={['ielts', 'toefl', 'gre']} max={3} />
              </div>
            </div>
          )}

          <div
            style={inlineBarVisuals.containerStyle}
            className={`border text-center max-w-[96%] transition-all duration-150 ${
              isRuby ? 'px-4 pt-2.5 pb-2' : 'px-4 py-2'
            }`}
          >
            <p
              style={{
                color: inlineBarVisuals.textColor,
                fontSize: `calc(clamp(15px, 2.15cqw, 28px) * ${inlineBarVisuals.scale})`,
                lineHeight: isRuby ? 2.05 : 1.5,
                textShadow: inlineBarVisuals.captionTextShadow,
              }}
              className="font-medium tracking-[0.005em]"
            >
              Engineers{' '}
              {isRuby ? (
                <ruby style={{ rubyPosition: 'over', rubyAlign: 'center' }}>
                  <span
                    style={{
                      borderBottom: `1.5px dotted ${inlineBarVisuals.glossUnderlineColor}`,
                      backgroundColor:
                        target === 'inlinePopover'
                          ? inlineBarVisuals.glossHighlightActiveBg
                          : undefined,
                    }}
                    className="rounded-[3px] px-[2px]"
                  >
                    mitigated
                  </span>
                  <rt
                    style={{
                      color: inlineBarVisuals.glossColor,
                      fontSize: `calc(max(11px, 0.56em) * ${inlineBarVisuals.glossScale})`,
                      lineHeight: 1.25,
                      fontWeight: 500,
                      textShadow: inlineBarVisuals.glossTextShadow,
                    }}
                  >
                    温和·缓和
                  </rt>
                </ruby>
              ) : (
                <span className="inline-flex items-baseline whitespace-nowrap">
                  <span
                    style={{
                      borderBottom: `1.5px dotted ${inlineBarVisuals.glossUnderlineColor}`,
                      backgroundColor:
                        target === 'inlinePopover'
                          ? inlineBarVisuals.glossHighlightActiveBg
                          : undefined,
                    }}
                    className="rounded-[3px] px-[2px]"
                  >
                    mitigated
                  </span>
                  <span
                    style={{
                      color: inlineBarVisuals.glossColor,
                      fontSize: `calc(max(11px, 0.64em) * ${inlineBarVisuals.glossScale})`,
                      marginLeft: '0.18em',
                      textShadow: inlineBarVisuals.glossTextShadow,
                    }}
                  >
                    (温和·缓和)
                  </span>
                </span>
              )}{' '}
              {isRuby ? (
                <ruby style={{ rubyPosition: 'over', rubyAlign: 'center' }}>
                  <span
                    style={{
                      borderBottom: `1.5px dotted ${inlineBarVisuals.aiUnderlineColor}`,
                    }}
                    className="rounded-[3px] px-[2px]"
                  >
                    ubiquitous
                  </span>
                  <rt
                    style={{
                      color: inlineBarVisuals.aiGlossColor,
                      fontSize: `calc(max(11px, 0.56em) * ${inlineBarVisuals.glossScale})`,
                      lineHeight: 1.25,
                      fontWeight: 500,
                      textShadow: inlineBarVisuals.glossTextShadow,
                    }}
                  >
                    无处不在
                  </rt>
                </ruby>
              ) : (
                <span className="inline-flex items-baseline whitespace-nowrap">
                  <span
                    style={{
                      borderBottom: `1.5px dotted ${inlineBarVisuals.aiUnderlineColor}`,
                    }}
                    className="rounded-[3px] px-[2px]"
                  >
                    ubiquitous
                  </span>
                  <span
                    style={{
                      color: inlineBarVisuals.aiGlossColor,
                      fontSize: `calc(max(11px, 0.64em) * ${inlineBarVisuals.glossScale})`,
                      marginLeft: '0.18em',
                      textShadow: inlineBarVisuals.glossTextShadow,
                    }}
                  >
                    (无处不在)
                  </span>
                </span>
              )}{' '}
              latency spikes.
            </p>
          </div>
        </div>
      )}

      {target === 'floatingCard' && (
        <div className="absolute inset-x-3 bottom-12 flex flex-col items-center gap-2.5">
          <div className="flex items-stretch justify-center gap-2 max-w-full">
            <div
              style={{
                ...floatingVisuals.cardStyle,
                color: floatingVisuals.secondaryTextColor,
              }}
              className="self-stretch flex flex-col items-center justify-center gap-1 px-1.5 border shadow-lg"
            >
              <GripVertical className="w-3 h-3" />
              <Unlock className="w-2.5 h-2.5" />
              <X className="w-2.5 h-2.5" />
            </div>

            {[
              {
                lemma: 'ubiquitous',
                phonetic: 'juːˈbɪkwɪtəs',
                meaning: 'a. 无所不在的，普遍存在的',
                ai: false,
                progressPct: 72,
              },
              {
                lemma: 'mitigate',
                phonetic: 'ˈmɪtɪɡeɪt',
                meaning: 'v. 缓解（系统延迟与抖动）',
                ai: true,
                progressPct: 45,
              },
            ].map((sample) => (
              <div
                key={sample.lemma}
                style={{
                  ...floatingVisuals.cardStyle,
                  minWidth: `${Math.round(156 * floatingVisuals.scale)}px`,
                  maxWidth: `${Math.round(238 * floatingVisuals.scale)}px`,
                  padding: `${Math.round(8 * floatingVisuals.scale)}px ${Math.round(11 * floatingVisuals.scale)}px`,
                }}
                className="relative overflow-hidden border shadow-xl transition-all duration-150"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span
                      style={{
                        color: floatingVisuals.textColor,
                        fontSize: `${(14 * floatingVisuals.scale).toFixed(1)}px`,
                      }}
                      className="font-bold tracking-tight truncate"
                    >
                      {sample.lemma}
                    </span>
                    <span
                      style={{
                        color: floatingVisuals.secondaryTextColor,
                        fontSize: `${(10.5 * floatingVisuals.scale).toFixed(1)}px`,
                      }}
                      className="font-mono truncate"
                    >
                      /{sample.phonetic}/
                    </span>
                  </div>
                  <div
                    style={{ color: floatingVisuals.secondaryTextColor }}
                    className="flex items-center gap-0.5 shrink-0"
                  >
                    <Volume2 className="w-3 h-3" />
                    <Star className="w-3 h-3" />
                    <Check className="w-3 h-3" />
                  </div>
                </div>

                <div
                  style={{
                    color: floatingVisuals.meaningColor,
                    fontSize: `${(12 * floatingVisuals.scale).toFixed(1)}px`,
                  }}
                  className="mt-0.5 flex items-center gap-1 leading-snug truncate"
                >
                  {sample.ai && (
                    <Sparkles
                      style={{ color: floatingVisuals.accentColor }}
                      className="w-3 h-3 shrink-0"
                    />
                  )}
                  <span className="truncate">{sample.meaning}</span>
                </div>

                <div
                  style={{ backgroundColor: floatingVisuals.progressTrackColor }}
                  className="absolute bottom-0 left-0 right-0 h-[2.5px]"
                >
                  <div
                    style={{
                      width: `${sample.progressPct}%`,
                      backgroundColor: floatingVisuals.accentColor,
                    }}
                    className="h-full rounded-r-full"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="px-2.5 py-0.5 rounded bg-black/55 text-[11.5px] text-white/80">
            Engineers mitigated ubiquitous latency spikes.
          </div>
        </div>
      )}

      <div className="absolute inset-x-0 bottom-0 px-3.5 pb-2 pt-4 bg-gradient-to-t from-black/75 via-black/35 to-transparent">
        <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden mb-1.5">
          <div className="h-full w-[38%] bg-rose-500 rounded-full" />
        </div>
        <div className="flex items-center justify-between text-[10.5px] text-white/80 font-mono">
          <div className="flex items-center gap-2">
            <Play className="w-3 h-3 fill-current" />
            <span>04:18 / 11:24</span>
          </div>
          <div className="flex items-center gap-2 text-[10px]">
            <span className="px-1 rounded bg-white/15">CC</span>
            <span>HD</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AppearanceCustomizer: React.FC<AppearanceCustomizerProps> = ({
  appearance,
  inlineStyle,
  playerOverlayMode,
  isDark,
  onPatchSettings,
}) => {
  const [target, setTarget] = useState<AppearanceTarget>(
    playerOverlayMode === 'floating' ? 'floatingCard' : 'inlineBar',
  );
  const [selectedColorKey, setSelectedColorKey] = useState<string>('bgColor');
  const [previewDarkTheme, setPreviewDarkTheme] = useState<boolean>(isDark);
  const [activeSceneIdx, setActiveSceneIdx] = useState<number>(0);
  const [prevSceneIdx, setPrevSceneIdx] = useState<number>(0);
  const [carouselPaused, setCarouselPaused] = useState<boolean>(false);
  const [draft, setDraft] = useState<OverlayAppearanceSettings>(appearance);

  const dragStartXRef = useRef<number | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<OverlayAppearanceSettings>(appearance);

  const goToScene = useCallback((nextIdx: number) => {
    const total = PREVIEW_SCENES.length;
    const normalized = ((nextIdx % total) + total) % total;
    setActiveSceneIdx((curr) => {
      if (curr === normalized) return curr;
      setPrevSceneIdx(curr);
      return normalized;
    });
  }, []);

  const stepScene = useCallback((delta: number) => {
    const total = PREVIEW_SCENES.length;
    setActiveSceneIdx((curr) => {
      setPrevSceneIdx(curr);
      return ((curr + delta) % total + total) % total;
    });
  }, []);

  // Auto-rotate preview scenes cleanly (pauses on hover or non-video sentence preview)
  useEffect(() => {
    if (carouselPaused || target === 'sentenceHighlight') return;
    const timer = window.setInterval(() => {
      stepScene(1);
    }, 4200);
    return () => window.clearInterval(timer);
  }, [carouselPaused, target, stepScene]);

  useEffect(() => {
    setDraft(appearance);
    latestDraftRef.current = appearance;
  }, [appearance]);

  useEffect(() => {
    setPreviewDarkTheme(isDark);
  }, [isDark]);

  useEffect(() => {
    setSelectedColorKey('bgColor');
  }, [target]);

  useEffect(() => {
    return () => {
      if (commitTimerRef.current) {
        window.clearTimeout(commitTimerRef.current);
      }
    };
  }, []);

  const persistNow = (next: OverlayAppearanceSettings, notice?: string) => {
    if (commitTimerRef.current) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    latestDraftRef.current = next;
    void onPatchSettings({ appearance: next }, notice);
  };

  const schedulePersist = (next: OverlayAppearanceSettings) => {
    latestDraftRef.current = next;
    if (commitTimerRef.current) {
      window.clearTimeout(commitTimerRef.current);
    }
    commitTimerRef.current = window.setTimeout(() => {
      commitTimerRef.current = null;
      void onPatchSettings({ appearance: latestDraftRef.current });
    }, 90);
  };

  const updateInlineBar = (patch: Partial<InlineBarAppearance>, immediate = false) => {
    const next: OverlayAppearanceSettings = {
      ...latestDraftRef.current,
      inlineBar: { ...latestDraftRef.current.inlineBar, ...patch },
    };
    setDraft(next);
    if (immediate) persistNow(next);
    else schedulePersist(next);
  };

  const updateInlinePopover = (patch: Partial<InlinePopoverAppearance>, immediate = false) => {
    const next: OverlayAppearanceSettings = {
      ...latestDraftRef.current,
      inlinePopover: { ...latestDraftRef.current.inlinePopover, ...patch },
    };
    setDraft(next);
    if (immediate) persistNow(next);
    else schedulePersist(next);
  };

  const updateFloatingCard = (patch: Partial<FloatingCardAppearance>, immediate = false) => {
    const next: OverlayAppearanceSettings = {
      ...latestDraftRef.current,
      floatingCard: { ...latestDraftRef.current.floatingCard, ...patch },
    };
    setDraft(next);
    if (immediate) persistNow(next);
    else schedulePersist(next);
  };

  const updateSentenceHighlight = (
    patch: Partial<SentenceHighlightAppearance>,
    immediate = false,
  ) => {
    const next: OverlayAppearanceSettings = {
      ...latestDraftRef.current,
      sentenceHighlight: { ...latestDraftRef.current.sentenceHighlight, ...patch },
    };
    setDraft(next);
    if (immediate) persistNow(next);
    else schedulePersist(next);
  };

  const resetActiveTarget = () => {
    const def = DEFAULT_OVERLAY_APPEARANCE;
    if (target === 'inlineBar') {
      const next = { ...latestDraftRef.current, inlineBar: { ...def.inlineBar } };
      setDraft(next);
      persistNow(next, '已恢复行内字幕默认样式');
    } else if (target === 'inlinePopover') {
      const next = { ...latestDraftRef.current, inlinePopover: { ...def.inlinePopover } };
      setDraft(next);
      persistNow(next, '已恢复悬停微词卡默认样式');
    } else if (target === 'floatingCard') {
      const next = { ...latestDraftRef.current, floatingCard: { ...def.floatingCard } };
      setDraft(next);
      persistNow(next, '已恢复悬浮生词条默认样式');
    } else {
      const next = {
        ...latestDraftRef.current,
        sentenceHighlight: { ...def.sentenceHighlight },
      };
      setDraft(next);
      persistNow(next, '已恢复例句生词默认样式');
    }
  };

  const resetAllAppearance = () => {
    const next = structuredClone(DEFAULT_OVERLAY_APPEARANCE);
    setDraft(next);
    persistNow(next, '已恢复全部默认样式');
  };

  const inlineBarVisuals = useMemo(() => resolveInlineBarVisuals(draft.inlineBar), [draft.inlineBar]);
  const popoverVisuals = useMemo(
    () => resolveInlinePopoverVisuals(draft.inlinePopover, previewDarkTheme),
    [draft.inlinePopover, previewDarkTheme],
  );
  const floatingVisuals = useMemo(
    () => resolveFloatingCardVisuals(draft.floatingCard, previewDarkTheme),
    [draft.floatingCard, previewDarkTheme],
  );
  const sentenceHighlightVisuals = useMemo(
    () => resolveSentenceHighlightVisuals(draft.sentenceHighlight, previewDarkTheme),
    [draft.sentenceHighlight, previewDarkTheme],
  );

  const effectivePopoverColors = useMemo(
    () => resolveEffectivePopoverColors(draft.inlinePopover, previewDarkTheme),
    [draft.inlinePopover, previewDarkTheme],
  );
  const effectiveFloatingColors = useMemo(
    () => resolveEffectiveFloatingColors(draft.floatingCard, previewDarkTheme),
    [draft.floatingCard, previewDarkTheme],
  );
  const effectiveHighlightColors = useMemo(
    () => resolveEffectiveSentenceHighlightColors(draft.sentenceHighlight, previewDarkTheme),
    [draft.sentenceHighlight, previewDarkTheme],
  );

  const { presetValue, presetOptions, handlePresetChange } = useMemo(() => {
    if (target === 'inlineBar') {
      const matched = INLINE_BAR_PRESETS.find(
        (p) =>
          draft.inlineBar.bgColor.toLowerCase() === p.patch.bgColor &&
          draft.inlineBar.bgOpacity === p.patch.bgOpacity &&
          draft.inlineBar.textColor.toLowerCase() === p.patch.textColor &&
          draft.inlineBar.glossColor.toLowerCase() === p.patch.glossColor,
      );
      const options: SelectOption[] = [
        ...INLINE_BAR_PRESETS.map((p) => ({
          value: p.id,
          label: p.label,
          swatches: p.swatch,
        })),
        {
          value: 'custom',
          label: '自定义',
          swatches: [
            draft.inlineBar.bgColor,
            draft.inlineBar.textColor,
            draft.inlineBar.glossColor,
          ],
        },
      ];
      return {
        presetValue: matched?.id ?? 'custom',
        presetOptions: options,
        handlePresetChange: (id: string) => {
          const found = INLINE_BAR_PRESETS.find((p) => p.id === id);
          if (found) updateInlineBar(found.patch, true);
        },
      };
    }

    if (target === 'inlinePopover') {
      const matched = CARD_COLOR_PRESETS.find((p) =>
        p.followTheme
          ? draft.inlinePopover.followTheme
          : !draft.inlinePopover.followTheme &&
            draft.inlinePopover.bgColor.toLowerCase() === p.bgColor &&
            draft.inlinePopover.textColor.toLowerCase() === p.textColor &&
            draft.inlinePopover.bgOpacity === p.bgOpacity,
      );
      const options: SelectOption[] = [
        ...CARD_COLOR_PRESETS.map((p) => ({
          value: p.id,
          label: p.label,
          swatches: p.swatch,
        })),
        {
          value: 'custom',
          label: '自定义',
          swatches: [
            effectivePopoverColors.bgColor,
            effectivePopoverColors.textColor,
            effectivePopoverColors.meaningColor,
          ],
        },
      ];
      return {
        presetValue: matched?.id ?? 'custom',
        presetOptions: options,
        handlePresetChange: (id: string) => {
          const found = CARD_COLOR_PRESETS.find((p) => p.id === id);
          if (!found) return;
          updateInlinePopover(
            {
              followTheme: Boolean(found.followTheme),
              bgColor: found.bgColor,
              bgOpacity: found.bgOpacity,
              textColor: found.textColor,
              meaningColor: found.meaningColor,
              accentColor: found.accentColor,
              blur: found.blur,
              blurPx: found.blur ? 12 : 0,
            },
            true,
          );
        },
      };
    }

    if (target === 'sentenceHighlight') {
      const matched = SENTENCE_HIGHLIGHT_PRESETS.find((p) =>
        p.followTheme
          ? draft.sentenceHighlight.followTheme
          : !draft.sentenceHighlight.followTheme &&
            draft.sentenceHighlight.bgColor.toLowerCase() === p.bgColor &&
            draft.sentenceHighlight.textColor.toLowerCase() === p.textColor &&
            draft.sentenceHighlight.bgOpacity === p.bgOpacity,
      );
      const options: SelectOption[] = [
        ...SENTENCE_HIGHLIGHT_PRESETS.map((p) => ({
          value: p.id,
          label: p.label,
          swatches: p.swatch,
        })),
        {
          value: 'custom',
          label: '自定义',
          swatches: [effectiveHighlightColors.bgColor, effectiveHighlightColors.textColor],
        },
      ];
      return {
        presetValue: matched?.id ?? 'custom',
        presetOptions: options,
        handlePresetChange: (id: string) => {
          const found = SENTENCE_HIGHLIGHT_PRESETS.find((p) => p.id === id);
          if (!found) return;
          updateSentenceHighlight(
            {
              followTheme: Boolean(found.followTheme),
              bgColor: found.bgColor,
              bgOpacity: found.bgOpacity,
              textColor: found.textColor,
              borderRadius: found.borderRadius,
            },
            true,
          );
        },
      };
    }

    const matched = CARD_COLOR_PRESETS.find((p) =>
      p.followTheme
        ? draft.floatingCard.followTheme
        : !draft.floatingCard.followTheme &&
          draft.floatingCard.bgColor.toLowerCase() === p.bgColor &&
          draft.floatingCard.textColor.toLowerCase() === p.textColor &&
          draft.floatingCard.bgOpacity === p.bgOpacity,
    );
    const options: SelectOption[] = [
      ...CARD_COLOR_PRESETS.map((p) => ({
        value: p.id,
        label: p.label,
        swatches: p.swatch,
      })),
      {
        value: 'custom',
        label: '自定义',
        swatches: [
          effectiveFloatingColors.bgColor,
          effectiveFloatingColors.textColor,
          effectiveFloatingColors.accentColor,
        ],
      },
    ];
    return {
      presetValue: matched?.id ?? 'custom',
      presetOptions: options,
      handlePresetChange: (id: string) => {
        const found = CARD_COLOR_PRESETS.find((p) => p.id === id);
        if (!found) return;
        updateFloatingCard(
          {
            followTheme: Boolean(found.followTheme),
            bgColor: found.bgColor,
            bgOpacity: found.bgOpacity,
            textColor: found.textColor,
            meaningColor: found.meaningColor,
            accentColor: found.accentColor,
            blur: found.blur,
            blurPx: found.blur ? 12 : 0,
          },
          true,
        );
      },
    };
  }, [target, draft, effectivePopoverColors, effectiveFloatingColors, effectiveHighlightColors]);

  // Detailed contrast diagnostic shown on hover of the top-left exclamation icon on the preview screen
  const contrastIssue = useMemo(() => {
    const checkPairs = (
      bgHex: string,
      opacity: number,
      pairs: Array<{ label: string; fgHex: string }>,
    ): string | null => {
      if (opacity < 45) return null;
      let worst: { label: string; ratio: number } | null = null;
      for (const pair of pairs) {
        const ratio = getContrastRatio(pair.fgHex, bgHex);
        if (ratio < 4.5 && (!worst || ratio < worst.ratio)) {
          worst = { label: pair.label, ratio };
        }
      }
      if (!worst) return null;
      return `${worst.label}与底色对比度偏低（${worst.ratio.toFixed(1)}:1，建议 ≥ 4.5:1），实看时可能不够清晰。`;
    };

    if (target === 'inlineBar') {
      return checkPairs(draft.inlineBar.bgColor, draft.inlineBar.bgOpacity, [
        { label: '英文主字', fgHex: draft.inlineBar.textColor },
        { label: '中文翻译', fgHex: draft.inlineBar.glossColor },
        { label: 'AI 翻译', fgHex: draft.inlineBar.aiGlossColor },
      ]);
    }
    if (target === 'inlinePopover') {
      return checkPairs(effectivePopoverColors.bgColor, draft.inlinePopover.bgOpacity, [
        { label: '英文词头', fgHex: effectivePopoverColors.textColor },
        { label: '中文翻译', fgHex: effectivePopoverColors.meaningColor },
      ]);
    }
    if (target === 'sentenceHighlight') {
      const sentenceSurface = previewDarkTheme ? '#262626' : '#f4f5f7';
      const effectiveBg = compositeHexOverBackdrop(
        effectiveHighlightColors.bgColor,
        draft.sentenceHighlight.bgOpacity,
        sentenceSurface,
      );
      const ratio = getContrastRatio(effectiveHighlightColors.textColor, effectiveBg);
      if (ratio < 4.5) {
        return `生词字体与当前底色对比度偏低（${ratio.toFixed(1)}:1，建议 ≥ 4.5:1），阅读时可能不够清晰。`;
      }
      return null;
    }
    return checkPairs(effectiveFloatingColors.bgColor, draft.floatingCard.bgOpacity, [
      { label: '英文词头', fgHex: effectiveFloatingColors.textColor },
      { label: '中文翻译', fgHex: effectiveFloatingColors.meaningColor },
    ]);
  }, [
    target,
    draft,
    previewDarkTheme,
    effectivePopoverColors,
    effectiveFloatingColors,
    effectiveHighlightColors,
  ]);

  // Compound color select options + active color mutator
  const { colorOptions, handleActiveColorChange } = useMemo(() => {
    if (target === 'inlineBar') {
      const options: ColorFieldOption[] = [
        { value: 'bgColor', label: '字幕底色', color: draft.inlineBar.bgColor },
        { value: 'textColor', label: '英文主字', color: draft.inlineBar.textColor },
        { value: 'glossColor', label: '中文翻译', color: draft.inlineBar.glossColor },
        { value: 'aiGlossColor', label: 'AI 语境翻译', color: draft.inlineBar.aiGlossColor },
      ];
      const active = options.find((o) => o.value === selectedColorKey) ?? options[0]!;
      return {
        colorOptions: options,
        handleActiveColorChange: (hex: string) => {
          updateInlineBar({ [active.value]: hex } as Partial<InlineBarAppearance>);
        },
      };
    }

    if (target === 'inlinePopover') {
      const options: ColorFieldOption[] = [
        { value: 'bgColor', label: '卡片底色', color: effectivePopoverColors.bgColor },
        { value: 'textColor', label: '英文词头', color: effectivePopoverColors.textColor },
        { value: 'meaningColor', label: '中文翻译', color: effectivePopoverColors.meaningColor },
        { value: 'accentColor', label: 'AI 强调色', color: effectivePopoverColors.accentColor },
      ];
      const active = options.find((o) => o.value === selectedColorKey) ?? options[0]!;
      return {
        colorOptions: options,
        handleActiveColorChange: (hex: string) => {
          if (active.value === 'accentColor') {
            updateInlinePopover({ accentColor: hex });
            return;
          }
          updateInlinePopover({
            followTheme: false,
            bgColor: effectivePopoverColors.bgColor,
            textColor: effectivePopoverColors.textColor,
            meaningColor: effectivePopoverColors.meaningColor,
            [active.value]: hex,
          } as Partial<InlinePopoverAppearance>);
        },
      };
    }

    if (target === 'sentenceHighlight') {
      const options: ColorFieldOption[] = [
        { value: 'bgColor', label: '生词底色', color: effectiveHighlightColors.bgColor },
        { value: 'textColor', label: '生词字体', color: effectiveHighlightColors.textColor },
      ];
      const active = options.find((o) => o.value === selectedColorKey) ?? options[0]!;
      return {
        colorOptions: options,
        handleActiveColorChange: (hex: string) => {
          updateSentenceHighlight({
            followTheme: false,
            bgColor: effectiveHighlightColors.bgColor,
            textColor: effectiveHighlightColors.textColor,
            [active.value]: hex,
          } as Partial<SentenceHighlightAppearance>);
        },
      };
    }

    const options: ColorFieldOption[] = [
      { value: 'bgColor', label: '卡片底色', color: effectiveFloatingColors.bgColor },
      { value: 'textColor', label: '英文词头', color: effectiveFloatingColors.textColor },
      { value: 'meaningColor', label: '中文翻译', color: effectiveFloatingColors.meaningColor },
      { value: 'accentColor', label: '进度强调色', color: effectiveFloatingColors.accentColor },
    ];
    const active = options.find((o) => o.value === selectedColorKey) ?? options[0]!;
    return {
      colorOptions: options,
      handleActiveColorChange: (hex: string) => {
        if (active.value === 'accentColor') {
          updateFloatingCard({ accentColor: hex });
          return;
        }
        updateFloatingCard({
          followTheme: false,
          bgColor: effectiveFloatingColors.bgColor,
          textColor: effectiveFloatingColors.textColor,
          meaningColor: effectiveFloatingColors.meaningColor,
          [active.value]: hex,
        } as Partial<FloatingCardAppearance>);
      },
    };
  }, [
    target,
    selectedColorKey,
    draft,
    effectivePopoverColors,
    effectiveFloatingColors,
    effectiveHighlightColors,
  ]);

  const isRuby = inlineStyle !== 'bracket';
  const showPageThemePicker =
    target === 'sentenceHighlight' ||
    (target === 'inlinePopover' && draft.inlinePopover.followTheme) ||
    (target === 'floatingCard' && draft.floatingCard.followTheme);

  const commitDraft = () => persistNow(latestDraftRef.current);

  return (
    <Tooltip.Provider delayDuration={120}>
      <section className="flex-1 flex flex-col rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 gap-5">
        {/* Compact Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.07] shrink-0">
          <div className="flex items-center gap-3">
            <div className="inline-flex items-center gap-2">
              <Palette className="w-4 h-4 text-violet-500" />
              <h2 className="text-[16px] font-bold tracking-tight">外观样式</h2>
            </div>
            <SelectField
              value={target}
              options={TARGET_OPTIONS}
              onValueChange={(v) => setTarget(v as AppearanceTarget)}
              ariaLabel="选择定制对象"
              className="min-w-[148px]"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={resetActiveTarget}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-slate-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-white/[0.07] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              重置当前
            </button>
            <button
              type="button"
              onClick={resetAllAppearance}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/15 transition-colors"
            >
              全部默认
            </button>
          </div>
        </div>

        {/* Split Layout: Left Controls | Right Coverflow Auto-Rotating Preview */}
        <div className="flex-1 flex flex-col xl:flex-row gap-6 items-stretch">
          {/* LEFT: Rich, Clean Controls */}
          <div className="w-full xl:w-[320px] 2xl:w-[350px] shrink-0 space-y-3.5 xl:pr-6 xl:border-r xl:border-slate-100 dark:xl:border-white/[0.07]">
            {/* Dropdown Selects */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[12.5px] font-semibold text-slate-700 dark:text-zinc-200 shrink-0">
                  配色预设
                </span>
                <SelectField
                  value={presetValue}
                  options={presetOptions}
                  onValueChange={handlePresetChange}
                  ariaLabel="选择配色预设"
                  className="flex-1"
                />
              </div>

              {(target === 'inlineBar' || target === 'inlinePopover') && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12.5px] font-semibold text-slate-700 dark:text-zinc-200 shrink-0">
                    注释排版
                  </span>
                  <SelectField
                    value={inlineStyle}
                    options={INLINE_STYLE_OPTIONS}
                    onValueChange={(v) =>
                      void onPatchSettings({ inlineStyle: v as InlineAnnotationStyle })
                    }
                    ariaLabel="行内注释样式"
                    className="flex-1"
                  />
                </div>
              )}

              {showPageThemePicker && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[12.5px] font-semibold text-slate-700 dark:text-zinc-200 shrink-0">
                    网页明暗
                  </span>
                  <SelectField
                    value={previewDarkTheme ? 'dark' : 'light'}
                    options={PAGE_THEME_OPTIONS}
                    onValueChange={(v) => setPreviewDarkTheme(v === 'dark')}
                    ariaLabel="预览网页明暗"
                    className="flex-1"
                  />
                </div>
              )}
            </div>

            {/* Sliders: Size, Gloss Size, Opacity, Blur Strength, Corner Radius */}
            <div className="rounded-xl border border-slate-200/75 dark:border-white/[0.07] bg-slate-50/60 dark:bg-black/20 p-3.5 space-y-3">
              {target === 'inlineBar' && (
                <>
                  <RangeSliderField
                    label="字幕大小"
                    value={Math.round(draft.inlineBar.scale * 100)}
                    valueLabel={`${Math.round(draft.inlineBar.scale * 100)}%`}
                    min={75}
                    max={145}
                    step={5}
                    onChange={(pct) => updateInlineBar({ scale: pct / 100 })}
                    onCommit={(pct) => updateInlineBar({ scale: pct / 100 }, true)}
                  />
                  <RangeSliderField
                    label="翻译字号"
                    value={Math.round(draft.inlineBar.glossScale * 100)}
                    valueLabel={`${Math.round(draft.inlineBar.glossScale * 100)}%`}
                    min={70}
                    max={140}
                    step={5}
                    onChange={(pct) => updateInlineBar({ glossScale: pct / 100 })}
                    onCommit={(pct) => updateInlineBar({ glossScale: pct / 100 }, true)}
                  />
                  <RangeSliderField
                    label="背景不透明度"
                    value={draft.inlineBar.bgOpacity}
                    valueLabel={`${draft.inlineBar.bgOpacity}%`}
                    min={0}
                    max={100}
                    step={2}
                    variant="opacity"
                    opacityPreviewColor={draft.inlineBar.bgColor}
                    onChange={(val) => updateInlineBar({ bgOpacity: val })}
                    onCommit={(val) => updateInlineBar({ bgOpacity: val }, true)}
                  />
                  <RangeSliderField
                    label="毛玻璃模糊"
                    value={draft.inlineBar.blurPx}
                    valueLabel={`${draft.inlineBar.blurPx}px`}
                    min={0}
                    max={24}
                    step={2}
                    onChange={(val) => updateInlineBar({ blurPx: val, blur: val > 0 })}
                    onCommit={(val) => updateInlineBar({ blurPx: val, blur: val > 0 }, true)}
                  />
                  <RangeSliderField
                    label="边框圆角"
                    value={draft.inlineBar.borderRadius}
                    valueLabel={`${draft.inlineBar.borderRadius}px`}
                    min={0}
                    max={24}
                    step={2}
                    onChange={(val) => updateInlineBar({ borderRadius: val })}
                    onCommit={(val) => updateInlineBar({ borderRadius: val }, true)}
                  />
                </>
              )}

              {target === 'inlinePopover' && (
                <>
                  <RangeSliderField
                    label="微词卡大小"
                    value={Math.round(draft.inlinePopover.scale * 100)}
                    valueLabel={`${Math.round(draft.inlinePopover.scale * 100)}%`}
                    min={80}
                    max={135}
                    step={5}
                    onChange={(pct) => updateInlinePopover({ scale: pct / 100 })}
                    onCommit={(pct) => updateInlinePopover({ scale: pct / 100 }, true)}
                  />
                  <RangeSliderField
                    label="背景不透明度"
                    value={draft.inlinePopover.bgOpacity}
                    valueLabel={`${draft.inlinePopover.bgOpacity}%`}
                    min={15}
                    max={100}
                    step={2}
                    variant="opacity"
                    opacityPreviewColor={effectivePopoverColors.bgColor}
                    onChange={(val) => updateInlinePopover({ bgOpacity: val })}
                    onCommit={(val) => updateInlinePopover({ bgOpacity: val }, true)}
                  />
                  <RangeSliderField
                    label="毛玻璃模糊"
                    value={draft.inlinePopover.blurPx}
                    valueLabel={`${draft.inlinePopover.blurPx}px`}
                    min={0}
                    max={24}
                    step={2}
                    onChange={(val) => updateInlinePopover({ blurPx: val, blur: val > 0 })}
                    onCommit={(val) => updateInlinePopover({ blurPx: val, blur: val > 0 }, true)}
                  />
                  <RangeSliderField
                    label="边框圆角"
                    value={draft.inlinePopover.borderRadius}
                    valueLabel={`${draft.inlinePopover.borderRadius}px`}
                    min={0}
                    max={24}
                    step={2}
                    onChange={(val) => updateInlinePopover({ borderRadius: val })}
                    onCommit={(val) => updateInlinePopover({ borderRadius: val }, true)}
                  />
                  <div className="pt-1 border-t border-slate-200/60 dark:border-white/[0.06]">
                    <ToggleSwitch
                      label="颜色跟随网页主题"
                      checked={draft.inlinePopover.followTheme}
                      onCheckedChange={(checked) =>
                        updateInlinePopover(
                          checked
                            ? { followTheme: true }
                            : {
                                followTheme: false,
                                bgColor: effectivePopoverColors.bgColor,
                                textColor: effectivePopoverColors.textColor,
                                meaningColor: effectivePopoverColors.meaningColor,
                              },
                          true,
                        )
                      }
                    />
                  </div>
                </>
              )}

              {target === 'floatingCard' && (
                <>
                  <RangeSliderField
                    label="悬浮词卡大小"
                    value={Math.round(draft.floatingCard.scale * 100)}
                    valueLabel={`${Math.round(draft.floatingCard.scale * 100)}%`}
                    min={80}
                    max={135}
                    step={5}
                    onChange={(pct) => updateFloatingCard({ scale: pct / 100 })}
                    onCommit={(pct) => updateFloatingCard({ scale: pct / 100 }, true)}
                  />
                  <RangeSliderField
                    label="背景不透明度"
                    value={draft.floatingCard.bgOpacity}
                    valueLabel={`${draft.floatingCard.bgOpacity}%`}
                    min={15}
                    max={100}
                    step={2}
                    variant="opacity"
                    opacityPreviewColor={effectiveFloatingColors.bgColor}
                    onChange={(val) => updateFloatingCard({ bgOpacity: val })}
                    onCommit={(val) => updateFloatingCard({ bgOpacity: val }, true)}
                  />
                  <RangeSliderField
                    label="毛玻璃模糊"
                    value={draft.floatingCard.blurPx}
                    valueLabel={`${draft.floatingCard.blurPx}px`}
                    min={0}
                    max={24}
                    step={2}
                    onChange={(val) => updateFloatingCard({ blurPx: val, blur: val > 0 })}
                    onCommit={(val) => updateFloatingCard({ blurPx: val, blur: val > 0 }, true)}
                  />
                  <RangeSliderField
                    label="边框圆角"
                    value={draft.floatingCard.borderRadius}
                    valueLabel={`${draft.floatingCard.borderRadius}px`}
                    min={0}
                    max={24}
                    step={2}
                    onChange={(val) => updateFloatingCard({ borderRadius: val })}
                    onCommit={(val) => updateFloatingCard({ borderRadius: val }, true)}
                  />
                  <div className="pt-1 border-t border-slate-200/60 dark:border-white/[0.06]">
                    <ToggleSwitch
                      label="颜色跟随网页主题"
                      checked={draft.floatingCard.followTheme}
                      onCheckedChange={(checked) =>
                        updateFloatingCard(
                          checked
                            ? { followTheme: true }
                            : {
                                followTheme: false,
                                bgColor: effectiveFloatingColors.bgColor,
                                textColor: effectiveFloatingColors.textColor,
                                meaningColor: effectiveFloatingColors.meaningColor,
                              },
                          true,
                        )
                      }
                    />
                  </div>
                </>
              )}

              {target === 'sentenceHighlight' && (
                <>
                  <RangeSliderField
                    label="生词字号"
                    value={Math.round(draft.sentenceHighlight.scale * 100)}
                    valueLabel={`${Math.round(draft.sentenceHighlight.scale * 100)}%`}
                    min={85}
                    max={115}
                    step={5}
                    onChange={(pct) => updateSentenceHighlight({ scale: pct / 100 })}
                    onCommit={(pct) => updateSentenceHighlight({ scale: pct / 100 }, true)}
                  />
                  <RangeSliderField
                    label="背景不透明度"
                    value={draft.sentenceHighlight.bgOpacity}
                    valueLabel={`${draft.sentenceHighlight.bgOpacity}%`}
                    min={0}
                    max={100}
                    step={2}
                    variant="opacity"
                    opacityPreviewColor={effectiveHighlightColors.bgColor}
                    onChange={(val) => updateSentenceHighlight({ bgOpacity: val })}
                    onCommit={(val) => updateSentenceHighlight({ bgOpacity: val }, true)}
                  />
                  <RangeSliderField
                    label="边框圆角"
                    value={draft.sentenceHighlight.borderRadius}
                    valueLabel={`${draft.sentenceHighlight.borderRadius}px`}
                    min={0}
                    max={10}
                    step={1}
                    onChange={(val) => updateSentenceHighlight({ borderRadius: val })}
                    onCommit={(val) => updateSentenceHighlight({ borderRadius: val }, true)}
                  />
                  <div className="pt-1 border-t border-slate-200/60 dark:border-white/[0.06]">
                    <ToggleSwitch
                      label="颜色跟随网页主题"
                      checked={draft.sentenceHighlight.followTheme}
                      onCheckedChange={(checked) =>
                        updateSentenceHighlight(
                          checked
                            ? { followTheme: true }
                            : {
                                followTheme: false,
                                bgColor: effectiveHighlightColors.bgColor,
                                textColor: effectiveHighlightColors.textColor,
                              },
                          true,
                        )
                      }
                    />
                  </div>
                </>
              )}
            </div>

            {/* Unified Color Dropdown: click left swatch for color picker, click rest to choose target field */}
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12.5px] font-semibold text-slate-700 dark:text-zinc-200 shrink-0">
                颜色微调
              </span>
              <div className="flex-1 min-w-0">
                <ColorSelectField
                  selectedKey={selectedColorKey}
                  options={colorOptions}
                  onSelectKey={setSelectedColorKey}
                  onColorChange={handleActiveColorChange}
                  onColorCommit={commitDraft}
                />
              </div>
            </div>
          </div>

          {/* RIGHT: Live Preview (Sentence Card Stage or 4-Slot Video Ring Carousel) */}
          {target === 'sentenceHighlight' ? (
            <div className="w-full xl:flex-1 min-w-0 flex flex-col justify-center">
              <div
                className={`relative w-full max-w-[680px] mx-auto rounded-2xl border p-6 sm:p-8 transition-colors ${
                  previewDarkTheme
                    ? 'bg-[#0f0f0f] border-white/[0.1] text-zinc-100'
                    : 'bg-white border-slate-200/85 text-slate-900'
                }`}
              >
                {contrastIssue && (
                  <div className="absolute top-3 left-3 z-20">
                    <Tooltip.Root>
                      <Tooltip.Trigger asChild>
                        <button
                          type="button"
                          aria-label="对比度提醒"
                          className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-400/95 text-slate-950 shadow-md ring-2 ring-black/20 hover:scale-105 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                        >
                          <AlertCircle className="w-4 h-4 stroke-[2.3]" />
                        </button>
                      </Tooltip.Trigger>
                      <Tooltip.Portal>
                        <Tooltip.Content
                          side="right"
                          align="start"
                          sideOffset={8}
                          collisionPadding={12}
                          className="z-50 max-w-[260px] rounded-xl border border-amber-300/60 bg-slate-950/95 px-3 py-2 text-[12px] leading-snug text-amber-100 shadow-2xl backdrop-blur-md animate-fade-in"
                        >
                          {contrastIssue}
                          <Tooltip.Arrow className="fill-slate-950/95" />
                        </Tooltip.Content>
                      </Tooltip.Portal>
                    </Tooltip.Root>
                  </div>
                )}

                <div
                  className={`mx-auto max-w-[460px] rounded-2xl border p-4 space-y-3 transition-colors ${
                    previewDarkTheme
                      ? 'bg-[#161616] border-white/[0.08]'
                      : 'bg-[#f8f9fa] border-black/[0.06]'
                  }`}
                >
                  {/* Simulated Sidebar WordCard Sentence */}
                  <div
                    className={`rounded-xl p-3.5 transition-colors ${
                      previewDarkTheme ? 'bg-[#212121]' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span
                          className={`text-[15px] font-bold tracking-tight ${
                            previewDarkTheme ? 'text-zinc-50' : 'text-slate-900'
                          }`}
                        >
                          universities
                        </span>
                        <span
                          className={`font-mono text-[11.5px] ${
                            previewDarkTheme ? 'text-zinc-400' : 'text-slate-500'
                          }`}
                        >
                          /ˌjuːnɪˈvɜːrsətiz/
                        </span>
                      </div>
                      <div
                        className={`flex items-center gap-1 ${
                          previewDarkTheme ? 'text-zinc-400' : 'text-slate-400'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5" />
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    </div>

                    <p
                      className={`mt-1 text-[13px] leading-snug ${
                        previewDarkTheme ? 'text-zinc-200' : 'text-slate-700'
                      }`}
                    >
                      n. 大学（university 的名词复数）
                    </p>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium leading-none rounded border ${
                          previewDarkTheme
                            ? 'bg-white/[0.06] text-zinc-300 border-white/[0.1]'
                            : 'bg-slate-100/90 text-slate-600 border-slate-200/80'
                        }`}
                      >
                        雅思
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-mono font-medium px-1.5 py-0.5 rounded-md ${
                          previewDarkTheme
                            ? 'bg-white/[0.08] text-zinc-300'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Play className="w-2.5 h-2.5 fill-current" />
                        0:36
                      </span>
                    </div>

                    <div
                      className={`mt-2.5 rounded-lg px-2.5 py-2 text-[12px] leading-relaxed transition-colors ${
                        previewDarkTheme
                          ? 'bg-white/[0.04] text-zinc-400'
                          : 'bg-[#f4f5f7] text-slate-600'
                      }`}
                    >
                      Actually, compared with Western countries, the best{' '}
                      <span
                        style={sentenceHighlightVisuals.highlightStyle}
                        className="font-semibold"
                      >
                        universities
                      </span>{' '}
                      in China are almost all public.
                    </div>
                  </div>

                  {/* Simulated Flashcard Centered Sentence */}
                  <div
                    className={`px-3 py-2 text-center text-balance text-[12.5px] leading-relaxed ${
                      previewDarkTheme ? 'text-zinc-300' : 'text-slate-600'
                    }`}
                  >
                    Engineers{' '}
                    <span
                      style={sentenceHighlightVisuals.highlightStyle}
                      className={`font-semibold${
                        sentenceHighlightVisuals.isTransparent
                          ? ' underline decoration-current underline-offset-2'
                          : ''
                      }`}
                    >
                      mitigated
                    </span>{' '}
                    <span
                      style={sentenceHighlightVisuals.highlightStyle}
                      className={`font-semibold${
                        sentenceHighlightVisuals.isTransparent
                          ? ' underline decoration-current underline-offset-2'
                          : ''
                      }`}
                    >
                      ubiquitous
                    </span>{' '}
                    latency spikes before launch.
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div
              tabIndex={0}
              aria-label="多画面实时预览轮播"
            onMouseEnter={() => setCarouselPaused(true)}
            onMouseLeave={() => {
              setCarouselPaused(false);
              dragStartXRef.current = null;
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                stepScene(-1);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                stepScene(1);
              }
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              dragStartXRef.current = e.clientX;
            }}
            onPointerUp={(e) => {
              if (dragStartXRef.current === null) return;
              const dx = e.clientX - dragStartXRef.current;
              dragStartXRef.current = null;
              if (dx <= -42) stepScene(1);
              else if (dx >= 42) stepScene(-1);
            }}
            className="w-full xl:flex-1 min-w-0 flex flex-col justify-center focus:outline-none select-none"
          >
            <div className="relative w-full py-3 overflow-hidden">
              {/* Height-defining invisible spacer matching center 76% 16:9 card */}
              <div className="w-[76%] mx-auto aspect-video invisible pointer-events-none" />

              {PREVIEW_SCENES.map((scene, idx) => {
                const slot = getCarouselSlot(idx, activeSceneIdx, PREVIEW_SCENES.length);
                const isCenter = slot === 'center';
                const isFlank = slot === 'left' || slot === 'right';
                const isExiting = idx === prevSceneIdx && !isCenter;

                const slotStyle: React.CSSProperties =
                  slot === 'center'
                    ? {
                        transform: 'translate3d(0%, 0, 0) scale(1)',
                        opacity: 1,
                        zIndex: 30,
                        filter: 'brightness(1)',
                      }
                    : slot === 'left'
                      ? {
                          transform: 'translate3d(-31.5%, 0, 0) scale(0.66)',
                          opacity: 1,
                          zIndex: isExiting ? 20 : 12,
                          filter: 'brightness(0.84)',
                        }
                      : slot === 'right'
                        ? {
                            transform: 'translate3d(31.5%, 0, 0) scale(0.66)',
                            opacity: 1,
                            zIndex: isExiting ? 20 : 12,
                            filter: 'brightness(0.84)',
                          }
                        : {
                            transform: 'translate3d(0%, 0, 0) scale(0.52)',
                            opacity: 0,
                            zIndex: 5,
                            filter: 'brightness(0.75)',
                            pointerEvents: 'none',
                          };

                return (
                  <div
                    key={scene.id}
                    data-carousel-slot={slot}
                    data-scene-id={scene.id}
                    style={slotStyle}
                    onClick={() => {
                      if (slot === 'left') stepScene(-1);
                      else if (slot === 'right') stepScene(1);
                    }}
                    className={`tl-carousel-slot absolute inset-y-3 left-1/2 -ml-[38%] w-[76%] ${
                      isFlank ? 'tl-carousel-flank cursor-pointer' : isCenter ? 'cursor-grab active:cursor-grabbing' : ''
                    }`}
                  >
                    <PreviewStageCard
                      scene={scene}
                      target={target}
                      isRuby={isRuby}
                      isActiveSlide={isCenter}
                      contrastIssue={contrastIssue}
                      inlineBarVisuals={inlineBarVisuals}
                      popoverVisuals={popoverVisuals}
                      floatingVisuals={floatingVisuals}
                    />
                  </div>
                );
              })}
            </div>

            {/* Subtle minimal scene indicator dots */}
            <div className="flex items-center justify-center gap-1.5 pt-2">
              {PREVIEW_SCENES.map((scene, idx) => {
                const active = idx === activeSceneIdx;
                return (
                  <button
                    key={scene.id}
                    type="button"
                    aria-label={scene.label}
                    title={scene.label}
                    onClick={() => goToScene(idx)}
                    className={`h-1.5 rounded-full transition-all ${
                      active
                        ? 'w-5 bg-slate-900 dark:bg-zinc-100'
                        : 'w-1.5 bg-slate-300 hover:bg-slate-400 dark:bg-white/20 dark:hover:bg-white/40'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          )}
        </div>
      </section>
    </Tooltip.Provider>
  );
};
