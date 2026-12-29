import React from 'react';
import * as Slider from '@radix-ui/react-slider';
import { hexToRgba } from '../../lib/appearance';

interface RangeSliderFieldProps {
  label: string;
  value: number;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  variant?: 'default' | 'opacity';
  opacityPreviewColor?: string;
  onChange: (val: number) => void;
  onCommit?: (val: number) => void;
}

export const RangeSliderField: React.FC<RangeSliderFieldProps> = ({
  label,
  value,
  valueLabel,
  min,
  max,
  step,
  variant = 'default',
  opacityPreviewColor,
  onChange,
  onCommit,
}) => {
  const customGradientStyle =
    variant === 'opacity' && opacityPreviewColor
      ? {
          background: `linear-gradient(to right, ${hexToRgba(opacityPreviewColor, 0)}, ${hexToRgba(opacityPreviewColor, 100)})`,
        }
      : undefined;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="font-medium text-slate-700 dark:text-zinc-200">{label}</span>
        <span className="font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
          {valueLabel}
        </span>
      </div>

      <Slider.Root
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={(vals) => {
          const next = vals[0];
          if (typeof next === 'number') onChange(next);
        }}
        onValueCommit={(vals) => {
          const next = vals[0];
          if (typeof next === 'number') onCommit?.(next);
        }}
        aria-label={label}
        className="relative flex h-5 w-full touch-none select-none items-center cursor-pointer"
      >
        <Slider.Track className="tl-checkerboard relative h-2.5 w-full grow overflow-hidden rounded-full border border-slate-300/70 dark:border-white/15">
          <div
            className={`pointer-events-none absolute inset-0 rounded-full ${
              customGradientStyle
                ? ''
                : 'bg-gradient-to-r from-transparent to-[#0b0c10] dark:to-zinc-100'
            }`}
            style={customGradientStyle}
          />
          <Slider.Range className="absolute h-full bg-transparent" />
        </Slider.Track>

        <Slider.Thumb className="block h-4 w-4 rounded-full border-2 border-slate-900 bg-white shadow-md transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/35 dark:border-zinc-200 dark:bg-zinc-950 dark:focus-visible:ring-white/40" />
      </Slider.Root>
    </div>
  );
};
