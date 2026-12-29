import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { HexColorInput, HexColorPicker } from 'react-colorful';
import {
  AlertTriangle,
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
  getContrastRatio,
  INLINE_BAR_PRESETS,
  resolveEffectiveFloatingColors,
  resolveEffectivePopoverColors,
  resolveFloatingCardVisuals,
  resolveInlineBarVisuals,
  resolveInlinePopoverVisuals,
} from '../lib/appearance';
import { DEFAULT_OVERLAY_APPEARANCE } from '../lib/constants';
import type {
  FloatingCardAppearance,
  InlineAnnotationStyle,
  InlineBarAppearance,
  InlinePopoverAppearance,
  OverlayAppearanceSettings,
  PlayerOverlayMode,
  UserSettings,
} from '../lib/types';
import { ExamTagBadges } from './Badge';
import { RangeSliderField } from './ui/RangeSliderField';
import { SelectField, type SelectOption } from './ui/SelectField';
import { ToggleSwitch } from './ui/ToggleSwitch';

type AppearanceTarget = 'inlineBar' | 'inlinePopover' | 'floatingCard';
type PreviewBackdrop = 'cinema' | 'bright' | 'code' | 'vivid';
type ColorFieldKey =
  | 'bgColor'
  | 'textColor'
  | 'glossColor'
  | 'aiGlossColor'
  | 'meaningColor'
  | 'accentColor';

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
];

const INLINE_STYLE_OPTIONS: SelectOption[] = [
  { value: 'ruby', label: '词顶注音' },
  { value: 'bracket', label: '行内夹注' },
];

const PAGE_THEME_OPTIONS: SelectOption[] = [
  { value: 'light', label: '浅色页' },
  { value: 'dark', label: '深色页' },
];

const PREVIEW_BACKDROPS: {
  id: PreviewBackdrop;
  label: string;
  bgStyle: React.CSSProperties;
}[] = [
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
        'radial-gradient(circle at 75% 22%, rgba(254,240,138,0.85), transparent 42%), linear-gradient(180deg, #7dd3fc 0%, #bae6fd 44%, #e2e8f0 68%, #94a3b8 100%)',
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

const BACKDROP_OPTIONS: SelectOption[] = PREVIEW_BACKDROPS.map((b) => ({
  value: b.id,
  label: b.label,
}));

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
  const [selectedColorKey, setSelectedColorKey] = useState<ColorFieldKey>('bgColor');
  const [backdrop, setBackdrop] = useState<PreviewBackdrop>('cinema');
  const [previewDarkTheme, setPreviewDarkTheme] = useState<boolean>(isDark);
  const [draft, setDraft] = useState<OverlayAppearanceSettings>(appearance);

  const commitTimerRef = useRef<number | null>(null);
  const latestDraftRef = useRef<OverlayAppearanceSettings>(appearance);

  useEffect(() => {
    setDraft(appearance);
    latestDraftRef.current = appearance;
  }, [appearance]);

  useEffect(() => {
    setPreviewDarkTheme(isDark);
  }, [isDark]);

  // Keep selected color key valid when switching target
  useEffect(() => {
    if (
      target === 'inlineBar' &&
      !['bgColor', 'textColor', 'glossColor', 'aiGlossColor'].includes(selectedColorKey)
    ) {
      setSelectedColorKey('bgColor');
    } else if (
      target === 'inlinePopover' &&
      !['bgColor', 'textColor', 'meaningColor'].includes(selectedColorKey)
    ) {
      setSelectedColorKey('bgColor');
    } else if (
      target === 'floatingCard' &&
      !['bgColor', 'textColor', 'meaningColor', 'accentColor'].includes(selectedColorKey)
    ) {
      setSelectedColorKey('bgColor');
    }
  }, [target, selectedColorKey]);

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
    } else {
      const next = { ...latestDraftRef.current, floatingCard: { ...def.floatingCard } };
      setDraft(next);
      persistNow(next, '已恢复悬浮生词条默认样式');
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

  const effectivePopoverColors = useMemo(
    () => resolveEffectivePopoverColors(draft.inlinePopover, previewDarkTheme),
    [draft.inlinePopover, previewDarkTheme],
  );
  const effectiveFloatingColors = useMemo(
    () => resolveEffectiveFloatingColors(draft.floatingCard, previewDarkTheme),
    [draft.floatingCard, previewDarkTheme],
  );

  // Preset dropdown value & options for the active target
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
              blur: found.blur,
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
          },
          true,
        );
      },
    };
  }, [target, draft, effectivePopoverColors, effectiveFloatingColors]);

  // Color item selector options & active hex getter/setter
  const { colorItemOptions, activeColorValue, handleActiveColorChange } = useMemo(() => {
    if (target === 'inlineBar') {
      const items: { key: ColorFieldKey; label: string; value: string }[] = [
        { key: 'bgColor', label: '字幕底色', value: draft.inlineBar.bgColor },
        { key: 'textColor', label: '英文主字', value: draft.inlineBar.textColor },
        { key: 'glossColor', label: '中文注释', value: draft.inlineBar.glossColor },
        { key: 'aiGlossColor', label: 'AI 语境注释', value: draft.inlineBar.aiGlossColor },
      ];
      const active = items.find((i) => i.key === selectedColorKey) ?? items[0]!;
      return {
        colorItemOptions: items.map((i) => ({
          value: i.key,
          label: i.label,
          swatches: [i.value],
          meta: i.value,
        })),
        activeColorValue: active.value,
        handleActiveColorChange: (hex: string) => {
          updateInlineBar({ [active.key]: hex } as Partial<InlineBarAppearance>);
        },
      };
    }

    if (target === 'inlinePopover') {
      const items: { key: ColorFieldKey; label: string; value: string }[] = [
        { key: 'bgColor', label: '卡片底色', value: effectivePopoverColors.bgColor },
        { key: 'textColor', label: '英文词头', value: effectivePopoverColors.textColor },
        { key: 'meaningColor', label: '中文释义', value: effectivePopoverColors.meaningColor },
      ];
      const active = items.find((i) => i.key === selectedColorKey) ?? items[0]!;
      return {
        colorItemOptions: items.map((i) => ({
          value: i.key,
          label: i.label,
          swatches: [i.value],
          meta: i.value,
        })),
        activeColorValue: active.value,
        handleActiveColorChange: (hex: string) => {
          updateInlinePopover({
            followTheme: false,
            bgColor: effectivePopoverColors.bgColor,
            textColor: effectivePopoverColors.textColor,
            meaningColor: effectivePopoverColors.meaningColor,
            [active.key]: hex,
          } as Partial<InlinePopoverAppearance>);
        },
      };
    }

    const items: { key: ColorFieldKey; label: string; value: string }[] = [
      { key: 'bgColor', label: '卡片底色', value: effectiveFloatingColors.bgColor },
      { key: 'textColor', label: '英文词头', value: effectiveFloatingColors.textColor },
      { key: 'meaningColor', label: '中文释义', value: effectiveFloatingColors.meaningColor },
      { key: 'accentColor', label: '进度强调色', value: effectiveFloatingColors.accentColor },
    ];
    const active = items.find((i) => i.key === selectedColorKey) ?? items[0]!;
    return {
      colorItemOptions: items.map((i) => ({
        value: i.key,
        label: i.label,
        swatches: [i.value],
        meta: i.value,
      })),
      activeColorValue: active.value,
      handleActiveColorChange: (hex: string) => {
        if (active.key === 'accentColor') {
          updateFloatingCard({ accentColor: hex });
          return;
        }
        updateFloatingCard({
          followTheme: false,
          bgColor: effectiveFloatingColors.bgColor,
          textColor: effectiveFloatingColors.textColor,
          meaningColor: effectiveFloatingColors.meaningColor,
          [active.key]: hex,
        } as Partial<FloatingCardAppearance>);
      },
    };
  }, [target, selectedColorKey, draft, effectivePopoverColors, effectiveFloatingColors]);

  const lowContrastWarning = useMemo(() => {
    if (target === 'inlineBar') {
      if (draft.inlineBar.bgOpacity < 45) return null;
      const minRatio = Math.min(
        getContrastRatio(draft.inlineBar.textColor, draft.inlineBar.bgColor),
        getContrastRatio(draft.inlineBar.glossColor, draft.inlineBar.bgColor),
      );
      return minRatio < 4.5 ? `对比度偏低 (${minRatio.toFixed(1)}:1)` : null;
    }
    if (target === 'inlinePopover') {
      if (draft.inlinePopover.bgOpacity < 45) return null;
      const minRatio = Math.min(
        getContrastRatio(effectivePopoverColors.textColor, effectivePopoverColors.bgColor),
        getContrastRatio(effectivePopoverColors.meaningColor, effectivePopoverColors.bgColor),
      );
      return minRatio < 4.5 ? `对比度偏低 (${minRatio.toFixed(1)}:1)` : null;
    }
    if (draft.floatingCard.bgOpacity < 45) return null;
    const minRatio = Math.min(
      getContrastRatio(effectiveFloatingColors.textColor, effectiveFloatingColors.bgColor),
      getContrastRatio(effectiveFloatingColors.meaningColor, effectiveFloatingColors.bgColor),
    );
    return minRatio < 4.5 ? `对比度偏低 (${minRatio.toFixed(1)}:1)` : null;
  }, [target, draft, effectivePopoverColors, effectiveFloatingColors]);

  const activeBackdrop =
    PREVIEW_BACKDROPS.find((b) => b.id === backdrop) ?? PREVIEW_BACKDROPS[0]!;
  const isRuby = inlineStyle !== 'bracket';

  return (
    <section className="rounded-2xl bg-white dark:bg-[#17171c] border border-slate-200/85 dark:border-white/[0.08] p-5 space-y-5">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-white/[0.07]">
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

      {/* Split Layout: Left Controls (fixed crisp width) | Right Live Preview (fills remaining width) */}
      <div className="flex flex-col xl:flex-row gap-6 items-start">
        {/* LEFT: Compact Controls */}
        <div className="w-full xl:w-[340px] 2xl:w-[370px] shrink-0 space-y-4">
          {/* Preset Select */}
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

          {/* Size, Opacity & Switches */}
          <div className="rounded-xl border border-slate-200/75 dark:border-white/[0.07] bg-slate-50/60 dark:bg-black/20 p-3.5 space-y-3.5">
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
                <div className="pt-1 border-t border-slate-200/60 dark:border-white/[0.06]">
                  <ToggleSwitch
                    label="背景毛玻璃模糊"
                    checked={draft.inlineBar.blur}
                    onCheckedChange={(checked) => updateInlineBar({ blur: checked }, true)}
                  />
                </div>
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
                <div className="pt-1 border-t border-slate-200/60 dark:border-white/[0.06] space-y-2.5">
                  <ToggleSwitch
                    label="背景毛玻璃模糊"
                    checked={draft.inlinePopover.blur}
                    onCheckedChange={(checked) => updateInlinePopover({ blur: checked }, true)}
                  />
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
                <div className="pt-1 border-t border-slate-200/60 dark:border-white/[0.06] space-y-2.5">
                  <ToggleSwitch
                    label="背景毛玻璃模糊"
                    checked={draft.floatingCard.blur}
                    onCheckedChange={(checked) => updateFloatingCard({ blur: checked }, true)}
                  />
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
          </div>

          {/* Custom Color: Single compact row — dropdown to pick field + click swatch to open Popover color picker */}
          <div className="flex items-center gap-2">
            <SelectField
              value={selectedColorKey}
              options={colorItemOptions}
              onValueChange={(v) => setSelectedColorKey(v as ColorFieldKey)}
              ariaLabel="选择自定义颜色项"
              className="flex-1 min-w-0"
            />

            <Popover.Root
              onOpenChange={(open) => {
                if (!open) persistNow(latestDraftRef.current);
              }}
            >
              <Popover.Trigger asChild>
                <button
                  type="button"
                  aria-label="打开取色盘"
                  className="inline-flex items-center gap-2 h-9 px-2.5 rounded-xl border border-slate-200/90 bg-slate-50/80 hover:bg-white hover:border-slate-300 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:hover:border-white/20 transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60"
                >
                  <span
                    style={{ backgroundColor: activeColorValue }}
                    className="tl-color-swatch w-4 h-4 rounded-[4px] border border-slate-900/20 dark:border-white/25 shrink-0"
                    aria-hidden="true"
                  />
                  <span className="font-mono text-[12px] uppercase text-slate-700 dark:text-zinc-200">
                    {activeColorValue}
                  </span>
                </button>
              </Popover.Trigger>

              <Popover.Portal>
                <Popover.Content
                  side="bottom"
                  align="end"
                  sideOffset={8}
                  collisionPadding={12}
                  className="z-50 w-[236px] rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xl dark:border-white/15 dark:bg-[#1c1c24] animate-fade-in focus:outline-none space-y-2.5"
                >
                  <div
                    className="tl-colorful"
                    onPointerUp={() => persistNow(latestDraftRef.current)}
                  >
                    <HexColorPicker color={activeColorValue} onChange={handleActiveColorChange} />
                  </div>

                  <div className="flex items-center gap-2">
                    <span
                      style={{ backgroundColor: activeColorValue }}
                      className="tl-color-swatch w-7 h-7 rounded-lg border border-slate-900/15 dark:border-white/20 shrink-0"
                      aria-hidden="true"
                    />
                    <div className="relative flex-1">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[12px] text-slate-400">
                        #
                      </span>
                      <HexColorInput
                        color={activeColorValue}
                        onChange={handleActiveColorChange}
                        onBlur={() => persistNow(latestDraftRef.current)}
                        aria-label="十六进制色值"
                        className="w-full h-8 pl-6 pr-2 rounded-lg bg-slate-50 dark:bg-black/35 border border-slate-200 dark:border-white/10 font-mono text-[12px] uppercase text-slate-800 dark:text-zinc-100 focus:outline-none focus:border-violet-500"
                      />
                    </div>
                  </div>

                  <Popover.Arrow className="fill-white dark:fill-[#1c1c24]" />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>

          {lowContrastWarning && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-amber-300/80 bg-amber-50 px-3 py-2 text-[12px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{lowContrastWarning}</span>
            </div>
          )}
        </div>

        {/* RIGHT: Sticky Live Preview Canvas */}
        <div className="w-full xl:flex-1 min-w-0 xl:sticky xl:top-20 space-y-2.5">
          {/* Preview Toolbar — all choices as compact Radix Select dropdowns */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-slate-700 dark:text-zinc-200">
              <span className="w-2 h-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>实时预览</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(target === 'inlineBar' || target === 'inlinePopover') && (
                <SelectField
                  value={inlineStyle}
                  options={INLINE_STYLE_OPTIONS}
                  onValueChange={(v) =>
                    void onPatchSettings({ inlineStyle: v as InlineAnnotationStyle })
                  }
                  ariaLabel="行内注释样式"
                  size="sm"
                />
              )}

              {((target === 'inlinePopover' && draft.inlinePopover.followTheme) ||
                (target === 'floatingCard' && draft.floatingCard.followTheme)) && (
                <SelectField
                  value={previewDarkTheme ? 'dark' : 'light'}
                  options={PAGE_THEME_OPTIONS}
                  onValueChange={(v) => setPreviewDarkTheme(v === 'dark')}
                  ariaLabel="预览网页主题"
                  size="sm"
                />
              )}

              <SelectField
                value={backdrop}
                options={BACKDROP_OPTIONS}
                onValueChange={(v) => setBackdrop(v as PreviewBackdrop)}
                ariaLabel="预览画面背景"
                size="sm"
              />
            </div>
          </div>

          {/* 16:9 Simulated Video Player Stage */}
          <div
            style={{ ...activeBackdrop.bgStyle, containerType: 'inline-size' }}
            className="relative aspect-video w-full rounded-2xl overflow-hidden border border-slate-300/70 dark:border-white/15 shadow-lg select-none"
          >
            {backdrop === 'code' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-5 font-mono text-[11px] leading-relaxed text-slate-300/35 space-y-1 overflow-hidden"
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

            {backdrop === 'cinema' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
              >
                <div className="w-40 h-40 rounded-full bg-white/[0.04] blur-2xl" />
              </div>
            )}

            {backdrop === 'bright' && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] bg-gradient-to-t from-slate-700/35 via-slate-500/15 to-transparent"
              />
            )}

            <div className="pointer-events-none absolute top-3 left-3.5 right-3.5 flex items-center justify-between text-[11px] text-white/80 drop-shadow">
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
                    className="rounded-xl border shadow-2xl transition-all duration-150"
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
                        <Sparkles className="w-3 h-3 shrink-0" />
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
                  className={`rounded-xl border text-center max-w-[96%] transition-all duration-150 ${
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
                            fontSize: 'max(11px, 0.56em)',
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
                            fontSize: 'max(11px, 0.64em)',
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
                            fontSize: 'max(11px, 0.56em)',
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
                            fontSize: 'max(11px, 0.64em)',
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
                    className="self-stretch flex flex-col items-center justify-center gap-1 px-1.5 rounded-xl border shadow-lg"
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
                      className="relative overflow-hidden rounded-xl border shadow-xl transition-all duration-150"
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

            <div className="pointer-events-none absolute inset-x-0 bottom-0 px-3.5 pb-2 pt-4 bg-gradient-to-t from-black/75 via-black/35 to-transparent">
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
        </div>
      </div>
    </section>
  );
};
