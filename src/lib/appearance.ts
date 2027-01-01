import { DEFAULT_OVERLAY_APPEARANCE } from './constants';
import type {
  FloatingCardAppearance,
  InlineBarAppearance,
  InlinePopoverAppearance,
  OverlayAppearanceSettings,
  SentenceHighlightAppearance,
} from './types';

const SHORT_HEX_RE = /^#?([0-9a-f]{3})$/i;
const FULL_HEX_RE = /^#?([0-9a-f]{6})$/i;

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

export function normalizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  const full = FULL_HEX_RE.exec(trimmed);
  if (full) {
    return `#${full[1]!.toLowerCase()}`;
  }
  const short = SHORT_HEX_RE.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1]!.toLowerCase().split('');
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

export function hexToRgb(hex: string): [number, number, number] {
  const safe = normalizeHexColor(hex, '#000000').slice(1);
  return [
    parseInt(safe.slice(0, 2), 16),
    parseInt(safe.slice(2, 4), 16),
    parseInt(safe.slice(4, 6), 16),
  ];
}

export function hexToRgba(hex: string, opacityPct: number): string {
  const [r, g, b] = hexToRgb(hex);
  const alpha = Math.round(clampNumber(opacityPct, 0, 100, 100)) / 100;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Alpha-composite an RGBA hex color over an opaque backdrop hex for accurate WCAG contrast checks.
 */
export function compositeHexOverBackdrop(
  fgHex: string,
  opacityPct: number,
  backdropHex: string,
): string {
  const [fr, fg, fb] = hexToRgb(fgHex);
  const [br, bg, bb] = hexToRgb(backdropHex);
  const alpha = clampNumber(opacityPct, 0, 100, 100) / 100;
  const r = Math.round(fr * alpha + br * (1 - alpha));
  const g = Math.round(fg * alpha + bg * (1 - alpha));
  const b = Math.round(fb * alpha + bb * (1 - alpha));
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Compute WCAG 2.x relative luminance in [0, 1].
 */
export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Compute WCAG contrast ratio between two opaque hex colors (range 1..21).
 */
export function getContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = getRelativeLuminance(fgHex);
  const l2 = getRelativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function isLightColor(hex: string): boolean {
  return getRelativeLuminance(hex) > 0.38;
}

function normalizeBlurPx(
  blurPx: unknown,
  legacyBlur: unknown,
  fallbackPx: number,
): number {
  if (typeof blurPx === 'number' && Number.isFinite(blurPx)) {
    return Math.round(clampNumber(blurPx, 0, 24, fallbackPx));
  }
  if (typeof legacyBlur === 'boolean') {
    return legacyBlur ? fallbackPx : 0;
  }
  return fallbackPx;
}

export function normalizeOverlayAppearance(
  raw?: Partial<{
    inlineBar: Partial<InlineBarAppearance>;
    inlinePopover: Partial<InlinePopoverAppearance>;
    floatingCard: Partial<FloatingCardAppearance>;
    sentenceHighlight: Partial<SentenceHighlightAppearance>;
  }>,
): OverlayAppearanceSettings {
  const def = DEFAULT_OVERLAY_APPEARANCE;
  const ib = raw?.inlineBar;
  const ip = raw?.inlinePopover;
  const fc = raw?.floatingCard;
  const sh = raw?.sentenceHighlight;

  const ibBlurPx = normalizeBlurPx(ib?.blurPx, ib?.blur, def.inlineBar.blurPx);
  const ipBlurPx = normalizeBlurPx(ip?.blurPx, ip?.blur, def.inlinePopover.blurPx);
  const fcBlurPx = normalizeBlurPx(fc?.blurPx, fc?.blur, def.floatingCard.blurPx);

  return {
    inlineBar: {
      scale: Math.round(clampNumber(ib?.scale, 0.75, 1.45, def.inlineBar.scale) * 100) / 100,
      glossScale:
        Math.round(clampNumber(ib?.glossScale, 0.7, 1.4, def.inlineBar.glossScale) * 100) / 100,
      bgColor: normalizeHexColor(ib?.bgColor, def.inlineBar.bgColor),
      bgOpacity: Math.round(clampNumber(ib?.bgOpacity, 0, 100, def.inlineBar.bgOpacity)),
      textColor: normalizeHexColor(ib?.textColor, def.inlineBar.textColor),
      glossColor: normalizeHexColor(ib?.glossColor, def.inlineBar.glossColor),
      aiGlossColor: normalizeHexColor(ib?.aiGlossColor, def.inlineBar.aiGlossColor),
      blur: ibBlurPx > 0,
      blurPx: ibBlurPx,
      borderRadius: Math.round(clampNumber(ib?.borderRadius, 0, 24, def.inlineBar.borderRadius)),
    },
    inlinePopover: {
      followTheme:
        typeof ip?.followTheme === 'boolean' ? ip.followTheme : def.inlinePopover.followTheme,
      scale: Math.round(clampNumber(ip?.scale, 0.8, 1.35, def.inlinePopover.scale) * 100) / 100,
      bgColor: normalizeHexColor(ip?.bgColor, def.inlinePopover.bgColor),
      bgOpacity: Math.round(clampNumber(ip?.bgOpacity, 15, 100, def.inlinePopover.bgOpacity)),
      textColor: normalizeHexColor(ip?.textColor, def.inlinePopover.textColor),
      meaningColor: normalizeHexColor(ip?.meaningColor, def.inlinePopover.meaningColor),
      accentColor: normalizeHexColor(ip?.accentColor, def.inlinePopover.accentColor),
      blur: ipBlurPx > 0,
      blurPx: ipBlurPx,
      borderRadius: Math.round(
        clampNumber(ip?.borderRadius, 0, 24, def.inlinePopover.borderRadius),
      ),
    },
    floatingCard: {
      followTheme:
        typeof fc?.followTheme === 'boolean' ? fc.followTheme : def.floatingCard.followTheme,
      scale: Math.round(clampNumber(fc?.scale, 0.8, 1.35, def.floatingCard.scale) * 100) / 100,
      bgColor: normalizeHexColor(fc?.bgColor, def.floatingCard.bgColor),
      bgOpacity: Math.round(clampNumber(fc?.bgOpacity, 15, 100, def.floatingCard.bgOpacity)),
      textColor: normalizeHexColor(fc?.textColor, def.floatingCard.textColor),
      meaningColor: normalizeHexColor(fc?.meaningColor, def.floatingCard.meaningColor),
      accentColor: normalizeHexColor(fc?.accentColor, def.floatingCard.accentColor),
      blur: fcBlurPx > 0,
      blurPx: fcBlurPx,
      borderRadius: Math.round(
        clampNumber(fc?.borderRadius, 0, 24, def.floatingCard.borderRadius),
      ),
    },
    sentenceHighlight: {
      followTheme:
        typeof sh?.followTheme === 'boolean' ? sh.followTheme : def.sentenceHighlight.followTheme,
      scale:
        Math.round(clampNumber(sh?.scale, 0.85, 1.15, def.sentenceHighlight.scale) * 100) / 100,
      bgColor: normalizeHexColor(sh?.bgColor, def.sentenceHighlight.bgColor),
      bgOpacity: Math.round(clampNumber(sh?.bgOpacity, 0, 100, def.sentenceHighlight.bgOpacity)),
      textColor: normalizeHexColor(sh?.textColor, def.sentenceHighlight.textColor),
      borderRadius: Math.round(
        clampNumber(sh?.borderRadius, 0, 10, def.sentenceHighlight.borderRadius),
      ),
    },
  };
}

export interface ResolvedInlineBarVisuals {
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  glossColor: string;
  aiGlossColor: string;
  scale: number;
  glossScale: number;
  borderRadius: number;
  isLightSurface: boolean;
  isTransparent: boolean;
  containerStyle: {
    backgroundColor: string;
    borderColor: string;
    borderRadius: string;
    boxShadow: string;
    backdropFilter?: string;
    WebkitBackdropFilter?: string;
  };
  captionTextShadow: string;
  glossTextShadow: string;
  glossHighlightBg: string;
  glossHighlightActiveBg: string;
  glossUnderlineColor: string;
  aiHighlightBg: string;
  aiHighlightActiveBg: string;
  aiUnderlineColor: string;
}

export function resolveInlineBarVisuals(
  appearance: InlineBarAppearance,
): ResolvedInlineBarVisuals {
  const bgColor = normalizeHexColor(appearance.bgColor, DEFAULT_OVERLAY_APPEARANCE.inlineBar.bgColor);
  const bgOpacity = Math.round(clampNumber(appearance.bgOpacity, 0, 100, 80));
  const textColor = normalizeHexColor(appearance.textColor, DEFAULT_OVERLAY_APPEARANCE.inlineBar.textColor);
  const glossColor = normalizeHexColor(appearance.glossColor, DEFAULT_OVERLAY_APPEARANCE.inlineBar.glossColor);
  const aiGlossColor = normalizeHexColor(
    appearance.aiGlossColor,
    DEFAULT_OVERLAY_APPEARANCE.inlineBar.aiGlossColor,
  );
  const scale = clampNumber(appearance.scale, 0.75, 1.45, 1);
  const glossScale = clampNumber(appearance.glossScale, 0.7, 1.4, 1);
  const blurPx = normalizeBlurPx(appearance.blurPx, appearance.blur, 12);
  const borderRadius = Math.round(clampNumber(appearance.borderRadius, 0, 24, 12));
  const isTransparent = bgOpacity <= 4;
  const lightSurface = !isTransparent && bgOpacity >= 38 && isLightColor(bgColor);

  const blurVal = !isTransparent && blurPx > 0 ? `blur(${blurPx}px)` : 'none';
  const borderColor = isTransparent
    ? 'transparent'
    : lightSurface
      ? 'rgba(15, 23, 42, 0.14)'
      : 'rgba(255, 255, 255, 0.14)';
  const boxShadow = isTransparent
    ? 'none'
    : lightSurface
      ? '0 8px 24px rgba(15, 23, 42, 0.18)'
      : '0 8px 28px rgba(0, 0, 0, 0.45)';

  // Preserve crisp readability over bright or busy video frames when background is translucent/transparent
  const captionTextShadow = isTransparent
    ? '0 2px 6px rgba(0, 0, 0, 0.96), 0 0 2px rgba(0, 0, 0, 0.96)'
    : lightSurface
      ? 'none'
      : '0 1px 2px rgba(0, 0, 0, 0.78)';

  const glossTextShadow = isTransparent
    ? '0 2px 5px rgba(0, 0, 0, 0.96), 0 0 2px rgba(0, 0, 0, 0.96)'
    : lightSurface
      ? 'none'
      : '0 1px 3px rgba(0, 0, 0, 0.92)';

  return {
    bgColor,
    bgOpacity,
    textColor,
    glossColor,
    aiGlossColor,
    scale,
    glossScale,
    borderRadius,
    isLightSurface: lightSurface,
    isTransparent,
    containerStyle: {
      backgroundColor: isTransparent ? 'transparent' : hexToRgba(bgColor, bgOpacity),
      borderColor,
      borderRadius: `${borderRadius}px`,
      boxShadow,
      backdropFilter: blurVal,
      WebkitBackdropFilter: blurVal,
    },
    captionTextShadow,
    glossTextShadow,
    glossHighlightBg: hexToRgba(glossColor, lightSurface ? 18 : 20),
    glossHighlightActiveBg: hexToRgba(glossColor, lightSurface ? 28 : 30),
    glossUnderlineColor: hexToRgba(glossColor, lightSurface ? 85 : 80),
    aiHighlightBg: hexToRgba(aiGlossColor, lightSurface ? 20 : 22),
    aiHighlightActiveBg: hexToRgba(aiGlossColor, lightSurface ? 32 : 32),
    aiUnderlineColor: hexToRgba(aiGlossColor, lightSurface ? 85 : 80),
  };
}

export interface ResolvedCardVisuals {
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  meaningColor: string;
  secondaryTextColor: string;
  mutedChipBg: string;
  borderColor: string;
  accentColor: string;
  scale: number;
  borderRadius: number;
  isLightSurface: boolean;
  cardStyle: {
    backgroundColor: string;
    borderColor: string;
    borderRadius: string;
    color: string;
    backdropFilter?: string;
    WebkitBackdropFilter?: string;
  };
  aiBoxStyle: {
    backgroundColor: string;
    borderColor: string;
    color: string;
  };
  aiNoteColor: string;
  progressTrackColor: string;
}

export function resolveEffectivePopoverColors(
  appearance: InlinePopoverAppearance,
  isDark: boolean,
): { bgColor: string; textColor: string; meaningColor: string; accentColor: string } {
  const accentColor = normalizeHexColor(
    appearance.accentColor,
    DEFAULT_OVERLAY_APPEARANCE.inlinePopover.accentColor,
  );
  if (appearance.followTheme) {
    return isDark
      ? { bgColor: '#14141a', textColor: '#fafafa', meaningColor: '#e4e4e7', accentColor }
      : { bgColor: '#ffffff', textColor: '#020617', meaningColor: '#334155', accentColor };
  }
  return {
    bgColor: normalizeHexColor(appearance.bgColor, DEFAULT_OVERLAY_APPEARANCE.inlinePopover.bgColor),
    textColor: normalizeHexColor(
      appearance.textColor,
      DEFAULT_OVERLAY_APPEARANCE.inlinePopover.textColor,
    ),
    meaningColor: normalizeHexColor(
      appearance.meaningColor,
      DEFAULT_OVERLAY_APPEARANCE.inlinePopover.meaningColor,
    ),
    accentColor,
  };
}

export function resolveInlinePopoverVisuals(
  appearance: InlinePopoverAppearance,
  isDark: boolean,
): ResolvedCardVisuals {
  const { bgColor, textColor, meaningColor, accentColor } = resolveEffectivePopoverColors(
    appearance,
    isDark,
  );
  const bgOpacity = Math.round(clampNumber(appearance.bgOpacity, 15, 100, 95));
  const scale = clampNumber(appearance.scale, 0.8, 1.35, 1);
  const blurPx = normalizeBlurPx(appearance.blurPx, appearance.blur, 12);
  const borderRadius = Math.round(clampNumber(appearance.borderRadius, 0, 24, 12));
  return buildCardVisuals({
    bgColor,
    bgOpacity,
    textColor,
    meaningColor,
    accentColor,
    scale,
    blurPx,
    borderRadius,
  });
}

export function resolveEffectiveFloatingColors(
  appearance: FloatingCardAppearance,
  isDark: boolean,
): { bgColor: string; textColor: string; meaningColor: string; accentColor: string } {
  const accentColor = normalizeHexColor(
    appearance.accentColor,
    DEFAULT_OVERLAY_APPEARANCE.floatingCard.accentColor,
  );
  if (appearance.followTheme) {
    return isDark
      ? { bgColor: '#111115', textColor: '#ffffff', meaningColor: '#e4e4e7', accentColor }
      : { bgColor: '#ffffff', textColor: '#020617', meaningColor: '#334155', accentColor };
  }
  return {
    bgColor: normalizeHexColor(appearance.bgColor, DEFAULT_OVERLAY_APPEARANCE.floatingCard.bgColor),
    textColor: normalizeHexColor(
      appearance.textColor,
      DEFAULT_OVERLAY_APPEARANCE.floatingCard.textColor,
    ),
    meaningColor: normalizeHexColor(
      appearance.meaningColor,
      DEFAULT_OVERLAY_APPEARANCE.floatingCard.meaningColor,
    ),
    accentColor,
  };
}

export function resolveFloatingCardVisuals(
  appearance: FloatingCardAppearance,
  isDark: boolean,
): ResolvedCardVisuals {
  const { bgColor, textColor, meaningColor, accentColor } = resolveEffectiveFloatingColors(
    appearance,
    isDark,
  );
  const bgOpacity = Math.round(clampNumber(appearance.bgOpacity, 15, 100, 90));
  const scale = clampNumber(appearance.scale, 0.8, 1.35, 1);
  const blurPx = normalizeBlurPx(appearance.blurPx, appearance.blur, 12);
  const borderRadius = Math.round(clampNumber(appearance.borderRadius, 0, 24, 12));
  return buildCardVisuals({
    bgColor,
    bgOpacity,
    textColor,
    meaningColor,
    accentColor,
    scale,
    blurPx,
    borderRadius,
  });
}

function buildCardVisuals(opts: {
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  meaningColor: string;
  accentColor: string;
  scale: number;
  blurPx: number;
  borderRadius: number;
}): ResolvedCardVisuals {
  const lightSurface = isLightColor(opts.bgColor);
  const blurVal = opts.blurPx > 0 ? `blur(${opts.blurPx}px)` : 'none';
  const borderColor = lightSurface
    ? 'rgba(15, 23, 42, 0.14)'
    : 'rgba(255, 255, 255, 0.16)';

  return {
    bgColor: opts.bgColor,
    bgOpacity: opts.bgOpacity,
    textColor: opts.textColor,
    meaningColor: opts.meaningColor,
    secondaryTextColor: hexToRgba(opts.textColor, lightSurface ? 56 : 64),
    mutedChipBg: lightSurface ? 'rgba(15, 23, 42, 0.06)' : 'rgba(255, 255, 255, 0.09)',
    borderColor,
    accentColor: opts.accentColor,
    scale: opts.scale,
    borderRadius: opts.borderRadius,
    isLightSurface: lightSurface,
    cardStyle: {
      backgroundColor: hexToRgba(opts.bgColor, opts.bgOpacity),
      borderColor,
      borderRadius: `${opts.borderRadius}px`,
      color: opts.textColor,
      backdropFilter: blurVal,
      WebkitBackdropFilter: blurVal,
    },
    aiBoxStyle: {
      backgroundColor: hexToRgba(opts.accentColor, lightSurface ? 10 : 18),
      borderColor: hexToRgba(opts.accentColor, lightSurface ? 28 : 34),
      color: lightSurface ? opts.textColor : '#f5f3ff',
    },
    aiNoteColor: hexToRgba(opts.textColor, lightSurface ? 72 : 80),
    progressTrackColor: lightSurface ? 'rgba(15, 23, 42, 0.1)' : 'rgba(255, 255, 255, 0.1)',
  };
}

export interface ResolvedSentenceHighlightVisuals {
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  scale: number;
  borderRadius: number;
  isTransparent: boolean;
  highlightStyle: {
    backgroundColor: string;
    color: string;
    fontSize: string;
    lineHeight: number;
    borderRadius: string;
    padding: string;
  };
}

export function resolveEffectiveSentenceHighlightColors(
  appearance: SentenceHighlightAppearance,
  isDark: boolean,
): { bgColor: string; textColor: string } {
  if (appearance.followTheme) {
    return isDark
      ? { bgColor: '#ffffff', textColor: '#f4f4f5' }
      : { bgColor: '#0f172a', textColor: '#0f172a' };
  }
  return {
    bgColor: normalizeHexColor(
      appearance.bgColor,
      DEFAULT_OVERLAY_APPEARANCE.sentenceHighlight.bgColor,
    ),
    textColor: normalizeHexColor(
      appearance.textColor,
      DEFAULT_OVERLAY_APPEARANCE.sentenceHighlight.textColor,
    ),
  };
}

export function resolveSentenceHighlightVisuals(
  appearance: SentenceHighlightAppearance,
  isDark: boolean,
): ResolvedSentenceHighlightVisuals {
  const { bgColor, textColor } = resolveEffectiveSentenceHighlightColors(appearance, isDark);
  const bgOpacity = Math.round(
    clampNumber(appearance.bgOpacity, 0, 100, DEFAULT_OVERLAY_APPEARANCE.sentenceHighlight.bgOpacity),
  );
  const scale = clampNumber(
    appearance.scale,
    0.85,
    1.15,
    DEFAULT_OVERLAY_APPEARANCE.sentenceHighlight.scale,
  );
  const borderRadius = Math.round(
    clampNumber(
      appearance.borderRadius,
      0,
      10,
      DEFAULT_OVERLAY_APPEARANCE.sentenceHighlight.borderRadius,
    ),
  );
  const isTransparent = bgOpacity <= 0;

  return {
    bgColor,
    bgOpacity,
    textColor,
    scale,
    borderRadius,
    isTransparent,
    highlightStyle: {
      backgroundColor: isTransparent ? 'transparent' : hexToRgba(bgColor, bgOpacity),
      color: textColor,
      fontSize: `${scale}em`,
      lineHeight: 1.15,
      borderRadius: `${borderRadius}px`,
      padding: isTransparent ? '0 1px' : '0.06em 0.3em',
    },
  };
}

export interface SentenceHighlightPreset {
  id: string;
  label: string;
  swatch: [string, string]; // [bg, text]
  followTheme?: boolean;
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  borderRadius: number;
}

export const SENTENCE_HIGHLIGHT_PRESETS: SentenceHighlightPreset[] = [
  {
    id: 'follow-theme',
    label: '跟随主题',
    swatch: ['#e2e8f0', '#0f172a'],
    followTheme: true,
    bgColor: '#0f172a',
    bgOpacity: 10,
    textColor: '#0f172a',
    borderRadius: 4,
  },
  {
    id: 'soft-ink',
    label: '素雅墨灰',
    swatch: ['#cbd5e1', '#0f172a'],
    followTheme: false,
    bgColor: '#0f172a',
    bgOpacity: 12,
    textColor: '#0f172a',
    borderRadius: 4,
  },
  {
    id: 'warm-amber',
    label: '暖琥珀标',
    swatch: ['#fef3c7', '#b45309'],
    followTheme: false,
    bgColor: '#f59e0b',
    bgOpacity: 20,
    textColor: '#b45309',
    borderRadius: 4,
  },
  {
    id: 'rose-marker',
    label: '柔莓荧光',
    swatch: ['#ffe4e6', '#be123c'],
    followTheme: false,
    bgColor: '#f43f5e',
    bgOpacity: 16,
    textColor: '#be123c',
    borderRadius: 4,
  },
  {
    id: 'sky-marker',
    label: '晴空浅蓝',
    swatch: ['#e0f2fe', '#0369a1'],
    followTheme: false,
    bgColor: '#0ea5e9',
    bgOpacity: 16,
    textColor: '#0369a1',
    borderRadius: 4,
  },
  {
    id: 'mint-marker',
    label: '森系薄荷',
    swatch: ['#d1fae5', '#047857'],
    followTheme: false,
    bgColor: '#10b981',
    bgOpacity: 16,
    textColor: '#047857',
    borderRadius: 4,
  },
];

export interface InlineBarPreset {
  id: string;
  label: string;
  swatch: [string, string, string]; // [bg, text, gloss]
  patch: Partial<InlineBarAppearance>;
}

export const INLINE_BAR_PRESETS: InlineBarPreset[] = [
  {
    id: 'obsidian-amber',
    label: '暗夜琥珀',
    swatch: ['#0b0c10', '#f8fafc', '#fcd34d'],
    patch: {
      bgColor: '#0b0c10',
      bgOpacity: 80,
      textColor: '#f8fafc',
      glossColor: '#fcd34d',
      aiGlossColor: '#ddd6fe',
      blur: true,
      blurPx: 12,
      borderRadius: 12,
    },
  },
  {
    id: 'cinema-clear',
    label: '无底电影',
    swatch: ['#0b0c10', '#ffffff', '#fde047'],
    patch: {
      bgColor: '#0b0c10',
      bgOpacity: 0,
      textColor: '#ffffff',
      glossColor: '#fde047',
      aiGlossColor: '#c4b5fd',
      blur: false,
      blurPx: 0,
      borderRadius: 12,
    },
  },
  {
    id: 'frosted-paper',
    label: '柔雾白纸',
    swatch: ['#ffffff', '#0f172a', '#b45309'],
    patch: {
      bgColor: '#ffffff',
      bgOpacity: 88,
      textColor: '#0f172a',
      glossColor: '#b45309',
      aiGlossColor: '#6d28d9',
      blur: true,
      blurPx: 12,
      borderRadius: 12,
    },
  },
  {
    id: 'deep-ocean',
    label: '深海青霓',
    swatch: ['#0c192c', '#f1f5f9', '#38bdf8'],
    patch: {
      bgColor: '#0c192c',
      bgOpacity: 78,
      textColor: '#f1f5f9',
      glossColor: '#38bdf8',
      aiGlossColor: '#a78bfa',
      blur: true,
      blurPx: 12,
      borderRadius: 12,
    },
  },
  {
    id: 'forest-sage',
    label: '森系护眼',
    swatch: ['#10211a', '#ecfdf5', '#6ee7b7'],
    patch: {
      bgColor: '#10211a',
      bgOpacity: 80,
      textColor: '#ecfdf5',
      glossColor: '#6ee7b7',
      aiGlossColor: '#c4b5fd',
      blur: true,
      blurPx: 12,
      borderRadius: 12,
    },
  },
];

export interface CardColorPreset {
  id: string;
  label: string;
  swatch: [string, string, string]; // [bg, text, meaning/accent]
  followTheme?: boolean;
  bgColor: string;
  bgOpacity: number;
  textColor: string;
  meaningColor: string;
  accentColor: string;
  blur: boolean;
}

export const CARD_COLOR_PRESETS: CardColorPreset[] = [
  {
    id: 'follow-theme',
    label: '跟随主题',
    swatch: ['#ffffff', '#14141a', '#f43f5e'],
    followTheme: true,
    bgColor: '#14141a',
    bgOpacity: 92,
    textColor: '#f8fafc',
    meaningColor: '#e4e4e7',
    accentColor: '#f43f5e',
    blur: true,
  },
  {
    id: 'midnight-glass',
    label: '暗夜毛玻璃',
    swatch: ['#111118', '#ffffff', '#fb7185'],
    followTheme: false,
    bgColor: '#111118',
    bgOpacity: 82,
    textColor: '#ffffff',
    meaningColor: '#e4e4e7',
    accentColor: '#fb7185',
    blur: true,
  },
  {
    id: 'ivory-card',
    label: '暖白纸卡',
    swatch: ['#fffdf7', '#1e293b', '#d97706'],
    followTheme: false,
    bgColor: '#fffdf7',
    bgOpacity: 92,
    textColor: '#1e293b',
    meaningColor: '#475569',
    accentColor: '#d97706',
    blur: true,
  },
  {
    id: 'slate-trans',
    label: '轻透极简',
    swatch: ['#0f172a', '#f8fafc', '#38bdf8'],
    followTheme: false,
    bgColor: '#0f172a',
    bgOpacity: 58,
    textColor: '#f8fafc',
    meaningColor: '#e2e8f0',
    accentColor: '#38bdf8',
    blur: true,
  },
  {
    id: 'matcha-eye',
    label: '抹茶护眼',
    swatch: ['#ecfdf5', '#064e3b', '#059669'],
    followTheme: false,
    bgColor: '#ecfdf5',
    bgOpacity: 90,
    textColor: '#064e3b',
    meaningColor: '#065f46',
    accentColor: '#059669',
    blur: true,
  },
];
