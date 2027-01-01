import { browser } from 'wxt/browser';
import { STORAGE_KEYS } from './constants';
import {
  getGlobalLogLevel,
  normalizeLogLevel,
  registerLogSink,
  setGlobalLogLevel,
  setLogContext,
} from './logger';
import { getSettings, onStorageChanges } from './storage';
import type { DiagnosticLogEntry, LogLevel } from './types';

const MAX_DIAG_LOGS = 200;
const FLUSH_DEBOUNCE_MS = 650;

let pendingQueue: DiagnosticLogEntry[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let initialized = false;
const levelListeners = new Set<(level: LogLevel) => void>();

async function flushPendingLogs(): Promise<void> {
  if (flushing || pendingQueue.length === 0) return;
  flushing = true;
  const batch = pendingQueue;
  pendingQueue = [];

  try {
    const res = await browser.storage.local.get(STORAGE_KEYS.DIAG_LOGS);
    const existing = Array.isArray(res[STORAGE_KEYS.DIAG_LOGS])
      ? (res[STORAGE_KEYS.DIAG_LOGS] as DiagnosticLogEntry[])
      : [];
    const merged = [...existing, ...batch].slice(-MAX_DIAG_LOGS);
    await browser.storage.local.set({ [STORAGE_KEYS.DIAG_LOGS]: merged });
  } catch {
    // Drop gracefully if storage quota/context is unavailable
  } finally {
    flushing = false;
    if (pendingQueue.length > 0) {
      scheduleFlush();
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushPendingLogs();
  }, FLUSH_DEBOUNCE_MS);
}

export function ingestDiagnosticLogEntry(entry: DiagnosticLogEntry): void {
  if (getGlobalLogLevel() === 'silent') return;
  pendingQueue.push(entry);
  if (pendingQueue.length > MAX_DIAG_LOGS) {
    pendingQueue = pendingQueue.slice(-MAX_DIAG_LOGS);
  }
  scheduleFlush();
}

export async function getDiagnosticLogs(): Promise<DiagnosticLogEntry[]> {
  await flushPendingLogs();
  try {
    const res = await browser.storage.local.get(STORAGE_KEYS.DIAG_LOGS);
    return Array.isArray(res[STORAGE_KEYS.DIAG_LOGS])
      ? (res[STORAGE_KEYS.DIAG_LOGS] as DiagnosticLogEntry[])
      : [];
  } catch {
    return [];
  }
}

export async function clearDiagnosticLogs(): Promise<void> {
  pendingQueue = [];
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  try {
    await browser.storage.local.remove(STORAGE_KEYS.DIAG_LOGS);
  } catch {
    // ignore
  }
}

/**
 * Initialize leveled logging for an extension context (content, background, options, popup).
 * Uses browser.storage.local (accessible in all MV3/MV2 contexts) with a strict 200-entry ring cap.
 */
export async function initExtensionLogging(
  contextName: string,
  onLevelChange?: (level: LogLevel) => void,
): Promise<LogLevel> {
  setLogContext(contextName);
  if (onLevelChange) levelListeners.add(onLevelChange);

  if (!initialized) {
    initialized = true;
    registerLogSink((entry) => {
      ingestDiagnosticLogEntry(entry);
    });
    onStorageChanges({
      onSettings: (nextSettings) => {
        const nextLevel = normalizeLogLevel(nextSettings.logLevel, 'warn');
        if (nextLevel !== getGlobalLogLevel()) {
          setGlobalLogLevel(nextLevel);
          levelListeners.forEach((fn) => fn(nextLevel));
        }
      },
    });
  }

  try {
    const settings = await getSettings();
    const level = normalizeLogLevel(settings.logLevel, 'warn');
    setGlobalLogLevel(level);
    levelListeners.forEach((fn) => fn(level));
    return level;
  } catch {
    return getGlobalLogLevel();
  }
}
