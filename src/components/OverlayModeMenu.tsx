import React, { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff, Subtitles } from 'lucide-react';
import type { InlineAnnotationStyle, PlayerOverlayMode, UserSettings } from '../lib/types';

interface OverlayModeMenuProps {
  mode: PlayerOverlayMode;
  inlineStyle: InlineAnnotationStyle;
  hideNativeCaptions: boolean;
  positioningMode: boolean;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onTogglePositioningMode: () => void;
  onOpenOptions: (tab?: string) => void;
}

const MODE_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  hint?: string;
  mode: PlayerOverlayMode;
  inlineStyle?: InlineAnnotationStyle;
}> = [
  { id: 'inline-ruby', label: '词顶注音', hint: '行内', mode: 'inline', inlineStyle: 'ruby' },
  { id: 'inline-bracket', label: '行内夹注', hint: '行内', mode: 'inline', inlineStyle: 'bracket' },
  { id: 'floating', label: '悬浮生词条', mode: 'floating' },
  { id: 'off', label: '关闭显示', mode: 'off' },
];

function getModeSummaryTitle(mode: PlayerOverlayMode, inlineStyle: InlineAnnotationStyle): string {
  if (mode === 'inline') {
    return inlineStyle === 'bracket'
      ? '播放器显示：行内夹注（点击切换模式）'
      : '播放器显示：词顶注音（点击切换模式）';
  }
  if (mode === 'floating') return '播放器显示：悬浮生词条（点击切换模式）';
  return '播放器显示：已关闭（点击切换模式）';
}

function getFocusableMenuItems(group: HTMLElement): HTMLButtonElement[] {
  return Array.from(group.querySelectorAll<HTMLButtonElement>('button')).filter(
    (btn) => !btn.disabled && btn.getAttribute('aria-disabled') !== 'true',
  );
}

function positionPopoverFallback(trigger: HTMLElement, popover: HTMLElement) {
  const triggerRect = trigger.getBoundingClientRect();
  const popRect = popover.getBoundingClientRect();
  const gap = 6;
  const pad = 8;

  // Right-align to the trigger so the menu stays inside right-hand video sidebars
  let left = triggerRect.right - popRect.width;
  if (left < pad) left = triggerRect.left;
  left = Math.max(pad, Math.min(window.innerWidth - popRect.width - pad, left));

  let top = triggerRect.bottom + gap;
  if (top + popRect.height > window.innerHeight - pad) {
    const above = triggerRect.top - popRect.height - gap;
    if (above >= pad) {
      top = above;
    } else {
      top = Math.max(pad, window.innerHeight - popRect.height - pad);
    }
  }

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

export const OverlayModeMenu: React.FC<OverlayModeMenuProps> = ({
  mode,
  inlineStyle,
  hideNativeCaptions,
  positioningMode,
  onUpdateSettings,
  onTogglePositioningMode,
  onOpenOptions,
}) => {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const triggerId = `tl-overlay-trigger-${safeId}`;
  const menuId = `tl-overlay-menu-${safeId}`;

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<HTMLDivElement | null>(null);
  const enterOnOpenRef = useRef(false);
  const pointerDownTriggerRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);

  const [isOpen, setIsOpen] = useState(false);

  const supportsInvokers =
    typeof HTMLButtonElement !== 'undefined' && 'commandForElement' in HTMLButtonElement.prototype;
  const supportsFocusgroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

  const cancelScheduledClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const closeMenu = (restoreFocus = false) => {
    cancelScheduledClose();
    const popover = popoverRef.current;
    if (popover && popover.matches?.(':popover-open')) {
      popover.hidePopover?.();
    }
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true });
    }
  };

  const scheduleCloseMenu = (delayMs = 150) => {
    cancelScheduledClose();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      closeMenu(false);
    }, delayMs);
  };

  // Sync open state, keyboard entry focus, and non-anchor-positioning coordinate fallback
  useEffect(() => {
    const popover = popoverRef.current;
    if (!popover) return;

    const handleToggle = (event: Event) => {
      const toggleEv = event as ToggleEvent;
      const opening = toggleEv.newState === 'open';
      setIsOpen(opening);

      if (!opening) {
        cancelScheduledClose();
        enterOnOpenRef.current = false;
        pointerDownTriggerRef.current = false;
        return;
      }

      const trigger = triggerRef.current;
      const supportsAnchorArea =
        typeof CSS !== 'undefined' &&
        typeof CSS.supports === 'function' &&
        CSS.supports('position-area', 'block-end');
      if (trigger && !supportsAnchorArea) {
        positionPopoverFallback(trigger, popover);
      }

      const shouldEnter = enterOnOpenRef.current || !pointerDownTriggerRef.current;
      enterOnOpenRef.current = false;
      pointerDownTriggerRef.current = false;

      if (shouldEnter && groupRef.current) {
        const items = getFocusableMenuItems(groupRef.current);
        const checked = items.find((el) => el.getAttribute('aria-checked') === 'true');
        (checked ?? items[0])?.focus({ preventScroll: true });
      }
    };

    popover.addEventListener('toggle', handleToggle);
    return () => {
      popover.removeEventListener('toggle', handleToggle);
      cancelScheduledClose();
    };
  }, []);

  // Close when focus moves outside both trigger and popover (Shadow DOM-safe via composedPath)
  useEffect(() => {
    if (!isOpen) return;
    const handleFocusIn = (event: FocusEvent) => {
      const path = event.composedPath();
      if (
        (triggerRef.current && path.includes(triggerRef.current)) ||
        (popoverRef.current && path.includes(popoverRef.current))
      ) {
        return;
      }
      closeMenu(false);
    };
    document.addEventListener('focusin', handleFocusIn);
    return () => document.removeEventListener('focusin', handleFocusIn);
  }, [isOpen]);

  // Fallback ARIA roles & arrow/Home/End keyboard navigation when native focusgroup is unsupported
  useEffect(() => {
    const group = groupRef.current;
    if (!group || supportsFocusgroup) return;

    group.setAttribute('role', 'menu');
    const syncRoles = () => {
      group.querySelectorAll('button:not([role])').forEach((btn) => {
        btn.setAttribute('role', 'menuitem');
      });
    };
    syncRoles();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = getFocusableMenuItems(group);
      if (items.length === 0) return;

      const root = group.getRootNode() as Document | ShadowRoot;
      const active = root.activeElement as HTMLElement | null;
      const current = active ? items.indexOf(active as HTMLButtonElement) : -1;

      let nextIndex = 0;
      if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = items.length - 1;
      } else if (current < 0) {
        nextIndex = event.key === 'ArrowUp' ? items.length - 1 : 0;
      } else {
        const delta = event.key === 'ArrowUp' ? -1 : 1;
        nextIndex = (current + delta + items.length) % items.length;
      }

      event.preventDefault();
      event.stopImmediatePropagation();
      items[nextIndex]?.focus({ preventScroll: true });
    };

    group.addEventListener('keydown', handleKeyDown, true);
    return () => group.removeEventListener('keydown', handleKeyDown, true);
  }, [supportsFocusgroup, mode, positioningMode]);

  const handleTriggerKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      const popover = popoverRef.current;
      if (popover?.matches?.(':popover-open')) {
        if (groupRef.current) {
          getFocusableMenuItems(groupRef.current)[0]?.focus({ preventScroll: true });
        }
      } else {
        enterOnOpenRef.current = true;
        pointerDownTriggerRef.current = false;
        triggerRef.current?.click();
      }
    } else if (event.key === 'Enter' || event.key === ' ') {
      enterOnOpenRef.current = true;
      pointerDownTriggerRef.current = false;
    }
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Tab') {
      closeMenu(false);
    } else if (event.key === 'Home' || event.key === 'End') {
      // Native focusgroup does not bind Home/End; handle consistently in both engines
      const group = groupRef.current;
      if (!group) return;
      const items = getFocusableMenuItems(group);
      if (items.length === 0) return;
      event.preventDefault();
      (event.key === 'Home' ? items[0] : items[items.length - 1])?.focus({ preventScroll: true });
    }
  };

  const handleItemPointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const btn = event.currentTarget;
    const root = btn.getRootNode() as Document | ShadowRoot;
    if (root.activeElement !== btn) {
      btn.focus({ preventScroll: true });
    }
  };

  const selectModeOption = (
    nextMode: PlayerOverlayMode,
    nextStyle?: InlineAnnotationStyle,
  ) => {
    const patch: Partial<UserSettings> = { playerOverlayMode: nextMode };
    if (nextStyle) patch.inlineStyle = nextStyle;
    onUpdateSettings(patch);
    scheduleCloseMenu(140);
  };

  const triggerTitle = getModeSummaryTitle(mode, inlineStyle);
  const invokerProps = supportsInvokers
    ? ({ commandfor: menuId, command: 'toggle-popover' } as Record<string, string>)
    : ({ popovertarget: menuId } as Record<string, string>);

  return (
    <>
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={triggerTitle}
        title={triggerTitle}
        onPointerDown={() => {
          pointerDownTriggerRef.current = true;
        }}
        onKeyDown={handleTriggerKeyDown}
        {...invokerProps}
        className="inline-flex items-center justify-center p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-black/[0.06] aria-expanded:bg-black/[0.07] aria-expanded:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/50 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-white/[0.08] dark:aria-expanded:bg-white/[0.1] dark:aria-expanded:text-zinc-100 transition-colors"
      >
        {mode === 'inline' ? (
          <Subtitles className="w-3.5 h-3.5" />
        ) : mode === 'floating' ? (
          <Eye className="w-3.5 h-3.5" />
        ) : (
          <EyeOff className="w-3.5 h-3.5" />
        )}
      </button>

      <div
        ref={popoverRef}
        id={menuId}
        {...({ popover: 'auto' } as Record<string, string>)}
        onKeyDown={handleMenuKeyDown}
        className="tl-overlay-menu min-w-[172px] rounded-xl border border-slate-200/90 bg-white/95 p-1 text-slate-700 shadow-lg shadow-slate-900/10 backdrop-blur-md dark:border-white/[0.12] dark:bg-[#1c1c1c]/95 dark:text-zinc-200 dark:shadow-black/40"
      >
        <div
          ref={groupRef}
          {...({ focusgroup: 'menu nomemory' } as Record<string, string>)}
          aria-labelledby={triggerId}
          className="tl-menu-list flex flex-col gap-0.5"
        >
          <div role="group" aria-label="播放器显示方式" className="flex flex-col gap-0.5">
            {MODE_OPTIONS.map((opt) => {
              const checked =
                opt.mode === 'inline'
                  ? mode === 'inline' && inlineStyle === opt.inlineStyle
                  : mode === opt.mode;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={checked}
                  onPointerMove={handleItemPointerMove}
                  onClick={() => selectModeOption(opt.mode, opt.inlineStyle)}
                  className="tl-menu-item w-full rounded-lg px-2 py-1.5 text-left text-[12px] font-medium text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:text-zinc-200 dark:hover:bg-white/[0.08] dark:focus:bg-white/[0.08] transition-colors"
                >
                  <span>{opt.label}</span>
                  {opt.hint && (
                    <span
                      aria-hidden="true"
                      className="tl-menu-hint text-[10.5px] font-normal text-slate-400 dark:text-zinc-500"
                    >
                      {opt.hint}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {mode !== 'off' && (
            <>
              <hr
                aria-hidden="true"
                className="my-1 border-0 border-t border-slate-200/80 dark:border-white/[0.08]"
              />

              {mode === 'inline' && (
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={hideNativeCaptions}
                  onPointerMove={handleItemPointerMove}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onUpdateSettings({ inlineHideNativeCaptions: !hideNativeCaptions });
                      closeMenu(true);
                    } else if (e.key === ' ') {
                      e.preventDefault();
                      onUpdateSettings({ inlineHideNativeCaptions: !hideNativeCaptions });
                    }
                  }}
                  onClick={() =>
                    onUpdateSettings({ inlineHideNativeCaptions: !hideNativeCaptions })
                  }
                  className="tl-menu-item w-full rounded-lg px-2 py-1.5 text-left text-[12px] font-medium text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:text-zinc-200 dark:hover:bg-white/[0.08] dark:focus:bg-white/[0.08] transition-colors"
                >
                  <span>隐藏原生字幕</span>
                </button>
              )}

              {mode === 'floating' && (
                <button
                  type="button"
                  onPointerMove={handleItemPointerMove}
                  onClick={() => {
                    onTogglePositioningMode();
                    closeMenu(false);
                  }}
                  className="tl-menu-item w-full rounded-lg px-2 py-1.5 text-left text-[12px] font-medium text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:text-zinc-200 dark:hover:bg-white/[0.08] dark:focus:bg-white/[0.08] transition-colors"
                >
                  <span>{positioningMode ? '完成位置调整' : '调整悬浮窗位置'}</span>
                </button>
              )}

              <button
                type="button"
                onPointerMove={handleItemPointerMove}
                onClick={() => {
                  onOpenOptions('appearance');
                  closeMenu(false);
                }}
                className="tl-menu-item w-full rounded-lg px-2 py-1.5 text-left text-[12px] font-medium text-slate-700 hover:bg-slate-100 focus:bg-slate-100 focus:outline-none dark:text-zinc-200 dark:hover:bg-white/[0.08] dark:focus:bg-white/[0.08] transition-colors"
              >
                <span>自定义外观样式</span>
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
};
