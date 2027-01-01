import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createLogger,
  formatDiagnosticReport,
  getGlobalLogLevel,
  normalizeLogLevel,
  registerLogSink,
  sanitizeLogString,
  sanitizeLogValue,
  setGlobalLogLevel,
  setLogContext,
} from '../logger';
import type { DiagnosticLogEntry } from '../types';

afterEach(() => {
  setGlobalLogLevel('warn');
  vi.restoreAllMocks();
});

describe('Leveled logger core (loglevel)', () => {
  it('normalizes valid and invalid log levels safely', () => {
    expect(normalizeLogLevel('DEBUG')).toBe('debug');
    expect(normalizeLogLevel(' silent ')).toBe('silent');
    expect(normalizeLogLevel('trace')).toBe('trace');
    expect(normalizeLogLevel('invalid', 'warn')).toBe('warn');
    expect(normalizeLogLevel(undefined, 'error')).toBe('error');
  });

  it('redacts sensitive secrets, tokens, and circular references safely', () => {
    expect(sanitizeLogString('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc')).toBe(
      'Authorization: Bearer [REDACTED]',
    );
    expect(sanitizeLogString('Using key sk-proj-1234567890abcdef')).toBe(
      'Using key [REDACTED_KEY]',
    );
    expect(sanitizeLogString('apiKey="super-secret-value"')).toBe('apiKey="[REDACTED]"');

    const obj: Record<string, unknown> = {
      host: 'api.openai.com',
      apiKey: 'sk-test-secret-12345',
      authorization: 'Bearer tok_abc',
      nested: { cookie: 'session=xyz', ok: true },
    };
    obj.self = obj;

    const sanitized = sanitizeLogValue(obj) as Record<string, any>;
    expect(sanitized.host).toBe('api.openai.com');
    expect(sanitized.apiKey).toBe('[REDACTED]');
    expect(sanitized.authorization).toBe('[REDACTED]');
    expect(sanitized.nested.cookie).toBe('[REDACTED]');
    expect(sanitized.nested.ok).toBe(true);
    expect(sanitized.self).toBe('[Circular]');

    const errSanitized = sanitizeLogValue(new Error('Failed with sk-1234567890')) as Record<
      string,
      string
    >;
    expect(errSanitized.name).toBe('Error');
    expect(errSanitized.message).toBe('Failed with [REDACTED_KEY]');
  });

  it('enforces log levels dynamically across created module loggers and notifies sinks', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, 'debug').mockImplementation(() => {});
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    const captured: DiagnosticLogEntry[] = [];
    const unsub = registerLogSink((entry) => captured.push(entry));
    setLogContext('test-ctx');

    const logger = createLogger('unit-test');
    setGlobalLogLevel('warn');
    expect(getGlobalLogLevel()).toBe('warn');

    logger.debug('hidden debug');
    logger.info('hidden info');
    logger.warn('visible warn', { apiKey: 'sk-secret-99999999', videoId: 'abc123' });

    expect(debugSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(captured).toHaveLength(1);
    expect(captured[0]?.level).toBe('warn');
    expect(captured[0]?.context).toBe('test-ctx');
    expect(captured[0]?.module).toBe('unit-test');
    expect(captured[0]?.message).toContain('visible warn');
    expect(captured[0]?.message).toContain('[REDACTED]');
    expect(captured[0]?.message).not.toContain('sk-secret-99999999');

    // Raising verbosity dynamically enables info/debug on existing logger
    setGlobalLogLevel('debug');
    logger.info('now visible info');
    expect(captured).toHaveLength(2);
    expect(captured[1]?.level).toBe('info');

    // Silent suppresses all logs
    setGlobalLogLevel('silent');
    logger.error('suppressed error');
    expect(captured).toHaveLength(2);

    unsub();
  });

  it('formats a clean diagnostic log report', () => {
    const report = formatDiagnosticReport(
      [
        {
          ts: Date.UTC(2027, 0, 1, 12, 0, 0),
          level: 'warn',
          context: 'yt-bridge',
          module: 'yt-bridge',
          message: 'Layer 2 returned empty body',
        },
      ],
      { version: '0.1.0', logLevel: 'debug', userAgent: 'TestUA/1.0' },
    );
    expect(report).toContain('=== TubeLex Diagnostic Logs ===');
    expect(report).toContain('Version: 0.1.0');
    expect(report).toContain('LogLevel: debug');
    expect(report).toContain('2027-01-01T12:00:00.000Z [WARN ] [yt-bridge:yt-bridge] Layer 2 returned empty body');
  });
});
