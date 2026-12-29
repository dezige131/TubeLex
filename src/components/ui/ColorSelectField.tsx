import React from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { HexColorInput, HexColorPicker } from 'react-colorful';

export interface ColorFieldOption {
  value: string;
  label: string;
  color: string;
}

interface ColorSelectFieldProps {
  selectedKey: string;
  options: ColorFieldOption[];
  onSelectKey: (key: string) => void;
  onColorChange: (hex: string) => void;
  onColorCommit: () => void;
}

export const ColorSelectField: React.FC<ColorSelectFieldProps> = ({
  selectedKey,
  options,
  onSelectKey,
  onColorChange,
  onColorCommit,
}) => {
  const active = options.find((o) => o.value === selectedKey) ?? options[0]!;

  return (
    <div className="flex items-stretch h-9 w-full rounded-xl border border-slate-200/90 bg-slate-50/80 hover:bg-white hover:border-slate-300 dark:border-white/[0.1] dark:bg-white/[0.04] dark:hover:bg-white/[0.08] dark:hover:border-white/20 transition-colors focus-within:ring-2 focus-within:ring-slate-900/20 dark:focus-within:ring-white/25 overflow-hidden">
      {/* Left swatch button: click to open react-colorful Popover */}
      <Popover.Root
        onOpenChange={(open) => {
          if (!open) onColorCommit();
        }}
      >
        <Popover.Trigger asChild>
          <button
            type="button"
            title={`点击调色：${active.label}`}
            aria-label={`打开${active.label}调色盘`}
            className="group inline-flex items-center justify-center pl-2.5 pr-2 border-r border-slate-200/80 dark:border-white/[0.08] hover:bg-slate-100/90 dark:hover:bg-white/[0.08] transition-colors shrink-0 focus:outline-none cursor-pointer"
          >
            <span
              style={{ backgroundColor: active.color }}
              className="tl-color-swatch w-4 h-4 rounded-[4px] border border-slate-900/20 dark:border-white/25 shadow-sm transition-transform group-hover:scale-110"
              aria-hidden="true"
            />
          </button>
        </Popover.Trigger>

        <Popover.Portal>
          <Popover.Content
            side="bottom"
            align="start"
            sideOffset={8}
            collisionPadding={12}
            className="z-50 w-[236px] rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xl dark:border-white/15 dark:bg-[#1c1c24] animate-fade-in focus:outline-none space-y-2.5"
          >
            <div className="tl-colorful" onPointerUp={onColorCommit}>
              <HexColorPicker color={active.color} onChange={onColorChange} />
            </div>

            <div className="flex items-center gap-2">
              <span
                style={{ backgroundColor: active.color }}
                className="tl-color-swatch w-7 h-7 rounded-lg border border-slate-900/15 dark:border-white/20 shrink-0"
                aria-hidden="true"
              />
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[12px] text-slate-400">
                  #
                </span>
                <HexColorInput
                  color={active.color}
                  onChange={onColorChange}
                  onBlur={onColorCommit}
                  aria-label={`${active.label}十六进制色值`}
                  className="w-full h-8 pl-6 pr-2 rounded-lg bg-slate-50 dark:bg-black/35 border border-slate-200 dark:border-white/10 font-mono text-[12px] uppercase text-slate-800 dark:text-zinc-100 focus:outline-none focus:border-slate-500"
                />
              </div>
            </div>

            <Popover.Arrow className="fill-white dark:fill-[#1c1c24]" />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>

      {/* Right non-color area: click to open Radix Select dropdown to switch which color field */}
      <Select.Root value={active.value} onValueChange={onSelectKey}>
        <Select.Trigger
          aria-label="选择自定义颜色项"
          className="flex-1 min-w-0 inline-flex items-center justify-between gap-2 pl-2.5 pr-3 text-[12.5px] font-medium text-slate-800 dark:text-zinc-100 bg-transparent focus:outline-none cursor-pointer"
        >
          <span className="truncate">
            <Select.Value />
          </span>
          <span className="inline-flex items-center gap-1.5 shrink-0">
            <span className="font-mono text-[11px] uppercase text-slate-400 dark:text-zinc-400">
              {active.color}
            </span>
            <Select.Icon asChild>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-400" />
            </Select.Icon>
          </span>
        </Select.Trigger>

        <Select.Portal>
          <Select.Content
            position="popper"
            sideOffset={6}
            align="end"
            className="z-50 min-w-[210px] overflow-hidden rounded-xl border border-slate-200/90 bg-white p-1 shadow-xl dark:border-white/15 dark:bg-[#1c1c24] animate-fade-in"
          >
            <Select.Viewport className="space-y-0.5">
              {options.map((opt) => (
                <Select.Item
                  key={opt.value}
                  value={opt.value}
                  className="relative flex items-center justify-between gap-2.5 rounded-lg py-1.5 pl-2.5 pr-7 text-[12.5px] font-medium text-slate-700 dark:text-zinc-200 select-none cursor-pointer outline-none data-[highlighted]:bg-slate-100 data-[highlighted]:text-slate-950 dark:data-[highlighted]:bg-white/10 dark:data-[highlighted]:text-white"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      style={{ backgroundColor: opt.color }}
                      className="tl-color-swatch w-3.5 h-3.5 rounded-[4px] border border-slate-900/20 dark:border-white/25 shrink-0"
                      aria-hidden="true"
                    />
                    <Select.ItemText>{opt.label}</Select.ItemText>
                  </span>
                  <span className="font-mono text-[10.5px] uppercase text-slate-400 dark:text-zinc-500 ml-auto">
                    {opt.color}
                  </span>
                  <Select.ItemIndicator className="absolute right-2 inline-flex items-center text-slate-900 dark:text-zinc-100">
                    <Check className="w-3.5 h-3.5" />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
};
