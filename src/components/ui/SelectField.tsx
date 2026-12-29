import React from 'react';
import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  swatches?: string[];
  meta?: string;
}

interface SelectFieldProps {
  value: string;
  options: SelectOption[];
  onValueChange: (value: string) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}

function SwatchDots({ swatches }: { swatches: string[] }) {
  if (swatches.length === 1) {
    return (
      <span
        style={{ backgroundColor: swatches[0] }}
        className="tl-color-swatch w-3.5 h-3.5 rounded-[4px] border border-slate-900/20 dark:border-white/25 shrink-0"
        aria-hidden="true"
      />
    );
  }
  return (
    <span className="inline-flex -space-x-1 shrink-0" aria-hidden="true">
      {swatches.map((hex, i) => (
        <span
          key={i}
          style={{ backgroundColor: hex }}
          className="tl-color-swatch w-3 h-3 rounded-full border border-slate-900/20 dark:border-white/25"
        />
      ))}
    </span>
  );
}

export const SelectField: React.FC<SelectFieldProps> = ({
  value,
  options,
  onValueChange,
  ariaLabel,
  size = 'md',
  className = '',
}) => {
  const current = options.find((o) => o.value === value);

  const triggerSizeClass =
    size === 'sm'
      ? 'h-7 px-2.5 text-[11.5px] rounded-lg gap-1.5'
      : 'h-9 px-3 text-[12.5px] rounded-xl gap-2';

  return (
    <Select.Root value={value} onValueChange={onValueChange}>
      <Select.Trigger
        aria-label={ariaLabel}
        className={`inline-flex items-center justify-between border border-slate-200/90 bg-slate-50/80 hover:bg-white hover:border-slate-300 text-slate-800 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:hover:border-white/20 dark:text-zinc-100 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500/60 cursor-pointer ${triggerSizeClass} ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0 truncate">
          {current?.swatches && current.swatches.length > 0 && (
            <SwatchDots swatches={current.swatches} />
          )}
          <Select.Value />
        </span>
        <Select.Icon asChild>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400 shrink-0" />
        </Select.Icon>
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={6}
          align="start"
          className="z-50 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1 shadow-xl dark:border-white/15 dark:bg-[#1c1c24] animate-fade-in"
        >
          <Select.Viewport className="space-y-0.5">
            {options.map((opt) => (
              <Select.Item
                key={opt.value}
                value={opt.value}
                className="relative flex items-center justify-between gap-2.5 rounded-lg py-1.5 pl-2.5 pr-7 text-[12.5px] font-medium text-slate-700 dark:text-zinc-200 select-none cursor-pointer outline-none data-[highlighted]:bg-violet-50 data-[highlighted]:text-violet-900 dark:data-[highlighted]:bg-violet-500/20 dark:data-[highlighted]:text-violet-100"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {opt.swatches && opt.swatches.length > 0 && (
                    <SwatchDots swatches={opt.swatches} />
                  )}
                  <Select.ItemText>{opt.label}</Select.ItemText>
                </span>
                {opt.meta && (
                  <span className="font-mono text-[10.5px] uppercase text-slate-400 dark:text-zinc-500 ml-auto">
                    {opt.meta}
                  </span>
                )}
                <Select.ItemIndicator className="absolute right-2 inline-flex items-center text-violet-600 dark:text-violet-300">
                  <Check className="w-3.5 h-3.5" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
};
