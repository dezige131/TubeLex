import { useLayoutEffect, useRef, useState } from 'react';
import { clampCenter } from '../lib/floating';
import type { FloatingPosition } from '../lib/types';

/** Keep the chosen anchor while the player or the cards resize, including in the settings preview. */
export function useFloatingPosition(pos: FloatingPosition, visible = true) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0, stripWidth: 0, stripHeight: 0 });

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const row = stripRef.current;
    if (!wrapper || !row) return;
    const measure = () => {
      const width = wrapper.clientWidth, height = wrapper.clientHeight;
      const stripWidth = row.offsetWidth, stripHeight = row.offsetHeight;
      setSize(old => old.width === width && old.height === height &&
        old.stripWidth === stripWidth && old.stripHeight === stripHeight
        ? old : { width, height, stripWidth, stripHeight });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(wrapper);
    observer.observe(row);
    return () => observer.disconnect();
  }, [visible]);

  const center = clampCenter(size.width * pos.xPct / 100, size.stripWidth, size.width);
  const bottom = Math.max(6, Math.min(size.height - size.stripHeight - 6, size.height * pos.yPct / 100));
  return { wrapperRef, stripRef, size, left: size.width ? center : '50%', bottom };
}
