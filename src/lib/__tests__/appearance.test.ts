import { describe, expect, it } from 'vitest';
import {
  getContrastRatio,
  hexToRgba,
  normalizeHexColor,
  normalizeOverlayAppearance,
  resolveFloatingCardVisuals,
  resolveInlineBarVisuals,
  resolveInlinePopoverVisuals,
} from '../appearance';
import { DEFAULT_OVERLAY_APPEARANCE } from '../constants';
import { mergeSettings } from '../storage';

describe('Overlay appearance color & contrast helpers', () => {
  it('normalizes 3-digit and 6-digit hex colors and safely falls back on invalid input', () => {
    expect(normalizeHexColor('#FFF', '#000000')).toBe('#ffffff');
    expect(normalizeHexColor('0b0c10', '#ffffff')).toBe('#0b0c10');
    expect(normalizeHexColor('  #AbC  ', '#000000')).toBe('#aabbcc');
    expect(normalizeHexColor('not-a-color', '#123456')).toBe('#123456');
    expect(normalizeHexColor(null, '#123456')).toBe('#123456');
  });

  it('converts hex + percentage opacity into valid rgba strings', () => {
    expect(hexToRgba('#ffffff', 50)).toBe('rgba(255, 255, 255, 0.5)');
    expect(hexToRgba('#0b0c10', 80)).toBe('rgba(11, 12, 16, 0.8)');
    expect(hexToRgba('#000000', 150)).toBe('rgba(0, 0, 0, 1)');
    expect(hexToRgba('#000000', -20)).toBe('rgba(0, 0, 0, 0)');
  });

  it('computes accurate WCAG contrast ratios', () => {
    expect(getContrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(getContrastRatio('#123456', '#123456')).toBeCloseTo(1, 2);
    expect(getContrastRatio('#f8fafc', '#0b0c10')).toBeGreaterThan(15);
    expect(getContrastRatio('#e2e8f0', '#ffffff')).toBeLessThan(2);
  });
});

describe('Overlay appearance normalization and resolution', () => {
  it('clamps out-of-range scales/opacities and falls back missing fields cleanly', () => {
    const normalized = normalizeOverlayAppearance({
      inlineBar: {
        scale: 9,
        glossScale: 0.2,
        bgOpacity: -10,
        bgColor: 'invalid-color',
        blurPx: 40,
        borderRadius: -4,
      },
      inlinePopover: { scale: 0.1, bgOpacity: 5, blur: false },
      floatingCard: { scale: 2, bgOpacity: 200, accentColor: '#0f0', borderRadius: 99 },
    });

    expect(normalized.inlineBar.scale).toBe(1.45);
    expect(normalized.inlineBar.glossScale).toBe(0.7);
    expect(normalized.inlineBar.bgOpacity).toBe(0);
    expect(normalized.inlineBar.bgColor).toBe(DEFAULT_OVERLAY_APPEARANCE.inlineBar.bgColor);
    expect(normalized.inlineBar.blurPx).toBe(24);
    expect(normalized.inlineBar.blur).toBe(true);
    expect(normalized.inlineBar.borderRadius).toBe(0);
    expect(normalized.inlinePopover.scale).toBe(0.8);
    expect(normalized.inlinePopover.bgOpacity).toBe(15);
    expect(normalized.inlinePopover.blurPx).toBe(0);
    expect(normalized.floatingCard.scale).toBe(1.35);
    expect(normalized.floatingCard.bgOpacity).toBe(100);
    expect(normalized.floatingCard.accentColor).toBe('#00ff00');
    expect(normalized.floatingCard.borderRadius).toBe(24);
  });

  it('produces borderless shadowed text for 0% transparent inline subtitle bar and clean text on light surface', () => {
    const transparent = resolveInlineBarVisuals({
      ...DEFAULT_OVERLAY_APPEARANCE.inlineBar,
      bgOpacity: 0,
      blur: true,
    });
    expect(transparent.isTransparent).toBe(true);
    expect(transparent.containerStyle.backgroundColor).toBe('transparent');
    expect(transparent.containerStyle.borderColor).toBe('transparent');
    expect(transparent.containerStyle.backdropFilter).toBe('none');
    expect(transparent.captionTextShadow).toContain('rgba(0, 0, 0');

    const lightPaper = resolveInlineBarVisuals({
      ...DEFAULT_OVERLAY_APPEARANCE.inlineBar,
      bgColor: '#ffffff',
      bgOpacity: 88,
      textColor: '#0f172a',
    });
    expect(lightPaper.isLightSurface).toBe(true);
    expect(lightPaper.captionTextShadow).toBe('none');
    expect(lightPaper.containerStyle.backgroundColor).toBe('rgba(255, 255, 255, 0.88)');
  });

  it('honors followTheme while still applying custom opacity and scale for popover and floating cards', () => {
    const lightPopover = resolveInlinePopoverVisuals(
      { ...DEFAULT_OVERLAY_APPEARANCE.inlinePopover, followTheme: true, bgOpacity: 70, scale: 1.2 },
      false,
    );
    expect(lightPopover.isLightSurface).toBe(true);
    expect(lightPopover.cardStyle.backgroundColor).toBe('rgba(255, 255, 255, 0.7)');
    expect(lightPopover.scale).toBe(1.2);

    const customFloating = resolveFloatingCardVisuals(
      {
        ...DEFAULT_OVERLAY_APPEARANCE.floatingCard,
        followTheme: false,
        bgColor: '#ecfdf5',
        bgOpacity: 85,
        textColor: '#064e3b',
        meaningColor: '#065f46',
        accentColor: '#059669',
        blur: false,
        blurPx: 0,
        borderRadius: 18,
      },
      true,
    );
    expect(customFloating.isLightSurface).toBe(true);
    expect(customFloating.cardStyle.backgroundColor).toBe('rgba(236, 253, 245, 0.85)');
    expect(customFloating.cardStyle.backdropFilter).toBe('none');
    expect(customFloating.cardStyle.borderRadius).toBe('18px');
    expect(customFloating.accentColor).toBe('#059669');
  });

  it('merges legacy settings without appearance field cleanly to defaults', () => {
    const merged = mergeSettings({ floatingEnabled: true });
    expect(merged.appearance).toEqual(DEFAULT_OVERLAY_APPEARANCE);

    const partial = mergeSettings({
      appearance: {
        ...DEFAULT_OVERLAY_APPEARANCE,
        inlineBar: { ...DEFAULT_OVERLAY_APPEARANCE.inlineBar, bgOpacity: 40, scale: 1.25 },
      },
    });
    expect(partial.appearance.inlineBar.bgOpacity).toBe(40);
    expect(partial.appearance.inlineBar.scale).toBe(1.25);
    expect(partial.appearance.floatingCard).toEqual(DEFAULT_OVERLAY_APPEARANCE.floatingCard);
  });
});
