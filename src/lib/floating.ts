/** Keep the familiar first translation. Full entries remain available on hover. */
export function shortMeaning(text: string) {
  const clean = text.trim()
    .replace(/^(?:(?:[a-z]{1,7}\.)+\s*)+/i, '')
    .replace(/^(?:\[[^\]]{1,16}\]|【[^】]{1,16}】)\s*/, '');
  const first = clean.split(/[,，;；、\n]/)[0]?.trim();
  return first || clean || text;
}

/** Share the same background between live cards, positioning samples and the settings preview. */
export function floatingCardStyle(transparency: number, scalePercent: number) {
  const alpha = (100 - transparency) / 100;
  const blur = Math.round(8 * alpha);
  return {
    '--tl-scale': scalePercent / 100,
    backgroundColor: `rgb(18 18 24 / ${alpha})`,
    borderColor: `var(--tl-pill-border, rgb(255 255 255 / ${0.24 * alpha}))`,
    boxShadow: alpha ? `0 2px 6px rgb(0 0 0 / ${0.18 * alpha})` : 'none',
    backdropFilter: blur ? `blur(${blur}px)` : 'none',
    textShadow: `0 1px 2px rgb(0 0 0 / ${1 - alpha}), 0 0 3px rgb(0 0 0 / ${1 - alpha})`,
  };
}

export function floatingLayout(width: number, maxCards: number, wordsOnly: boolean, scalePercent: number) {
  const scale = scalePercent / 100;
  const available = Math.max(1, Math.min(760 * scale, width - 16, width * .86));
  const minWidth = (wordsOnly ? 96 : 150) * scale;
  const gap = 6 * scale;
  const fit = Math.max(1, Math.floor((available + gap) / (minWidth + gap)));
  return { available, gap, cardMaxWidth: 242 * scale, count: Math.min(maxCards, fit) };
}

export function clampCenter(center: number, width: number, container: number) {
  const margin = Math.min(container / 2, width / 2 + 8);
  return Math.max(margin, Math.min(container - margin, center));
}
