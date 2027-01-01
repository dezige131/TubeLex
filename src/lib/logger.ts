import log from 'loglevel';
import type { DiagnosticLogEntry, LogLevel } from './types';

export const LOG_BRIDGE_EVENT = 'TUBELEX_BRIDGE_LOG';
export const LOG_LEVEL_SYNC_EVENT = 'TUBELEX_SET_LOG_LEVEL';
export const LOG_LEVEL_DATA_ATTR = 'tubelexLogLevel';

const VALID_LOG_LEVELS: ReadonlySet<string> = new Set<LogLevel>([
  'silent',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
]);

const SENSITIVE_KEY_RE = /api[-_]?key|authorization|token|secret|password|cookie/i;
const BEARER_RE = /Bearer\s+[A-Za-z0-9._\-+/=]+/gi;
const SK_KEY_RE = /\bsk-[A-Za-z0-9_-]{8,}\b/g;
const INLINE_KEY_RE = /(api[-_]?key["']?\s*[:=]\s*["']?)([^\s"',}]+)/gi;

type LogSink = (entry: DiagnosticLogEntry) => void;

const managedLoggers = new Map<string, log.Logger>();
const sinks = new Set<LogSink>();
const originalFactory = log.methodFactory;

let activeContext = 'app';
let currentGlobalLevel: LogLevel = 'warn';

export function normalizeLogLevel(raw: unknown, fallback: LogLevel = 'warn'): LogLevel {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (VALID_LOG_LEVELS.has(lower)) {
      return lower as LogLevel;
    }
  }
  return fallback;
}

export function sanitizeLogString(input: string, maxLen = 400): string {
  const redacted = input
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(SK_KEY_RE, '[REDACTED_KEY]')
    .replace(INLINE_KEY_RE, '$1[REDACTED]');
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen)}…` : redacted;
}

export function sanitizeLogValue(value: unknown, depth = 0, seen?: WeakSet<object>): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeLogString(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeLogString(value.message),
    };
  }
  if (typeof value !== 'object') {
    return sanitizeLogString(String(value));
  }
  if (depth >= 4) return '[Object]';

  const tracker = seen ?? new WeakSet<object>();
  if (tracker.has(value)) return '[Circular]';
  tracker.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLogValue(item, depth + 1, tracker));
  }

  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 25);
  for (const [key, val] of entries) {
    if (SENSITIVE_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
    } else {
      out[key] = sanitizeLogValue(val, depth + 1, tracker);
    }
  }
  return out;
}

export function formatLogArgsForReport(args: unknown[]): string {
  return args
    .map((arg) => {
      const safe = sanitizeLogValue(arg);
      if (typeof safe === 'string') return safe;
      try {
        return JSON.stringify(safe);
      } catch {
        return String(safe);
      }
    })
    .join(' ');
}

function installMethodFactory(target: log.Logger, moduleName: string) {
  target.methodFactory = (methodName, logLevel, loggerName) => {
    const rawMethod = originalFactory(methodName, logLevel, loggerName);
    const prefix = `[TubeLex:${moduleName}]`;

    return (...args: unknown[]) => {
      const sanitized = args.map((a) => sanitizeLogValue(a));
      rawMethod(prefix, ...sanitized);

      if (sinks.size > 0) {
        const entry: DiagnosticLogEntry = {
          ts: Date.now(),
          level: methodName,
          context: activeContext,
          module: moduleName,
          message: formatLogArgsForReport(sanitized),
        };
        sinks.forEach((sink) => {
          try {
            sink(entry);
          } catch {
            // Never let a sink failure break normal execution
          }
        });
      }
    };
  };
}

export function setLogContext(context: string): void {
  activeContext = context;
}

export function registerLogSink(sink: LogSink): () => void {
  sinks.add(sink);
  return () => {
    sinks.delete(sink);
  };
}

export function getGlobalLogLevel(): LogLevel {
  return currentGlobalLevel;
}

/**
 * Update log level for the root logger and all created module loggers.
 * Always passes persist=false so host pages' localStorage/cookies are never touched.
 */
export function setGlobalLogLevel(level: LogLevel): void {
  const safe = normalizeLogLevel(level, 'warn');
  currentGlobalLevel = safe;
  log.setLevel(safe, false);
  managedLoggers.forEach((logger) => {
    logger.setLevel(safe, false);
  });
}

export function createLogger(moduleName: string): log.Logger {
  const existing = managedLoggers.get(moduleName);
  if (existing) return existing;

  const logger = log.getLogger(`tubelex:${moduleName}`);
  installMethodFactory(logger, moduleName);
  logger.setLevel(currentGlobalLevel, false);
  managedLoggers.set(moduleName, logger);
  return logger;
}

export function formatDiagnosticReport(
  entries: DiagnosticLogEntry[],
  meta: {
    version?: string;
    logLevel: LogLevel;
    userAgent?: string;
  },
): string {
  const header = [
    '=== TubeLex Diagnostic Logs ===',
    `Generated: ${new Date().toISOString()}`,
    `Version: ${meta.version ?? 'unknown'}`,
    `LogLevel: ${meta.logLevel}`,
    `UserAgent: ${meta.userAgent ?? 'unknown'}`,
    `Entries: ${entries.length}`,
    '===============================',
  ];

  if (entries.length === 0) {
    return [...header, '(暂无日志记录)'].join('\n');
  }

  const lines = entries.map((e) => {
    const iso = new Date(e.ts).toISOString();
    const lvl = e.level.toUpperCase().padEnd(5, ' ');
    return `${iso} [${lvl}] [${e.context}:${e.module}] ${e.message}`;
  });

  return [...header, ...lines].join('\n');
}
