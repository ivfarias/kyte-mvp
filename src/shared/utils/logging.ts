import chalk from 'chalk';
import { config } from '../config/config.js';

export const KYTE_COLORS = {
  divider: '#1F8F75',
  accent: '#2DD1AC',
  text: '#363f4d',
  warn: '#F49C0B',
  error: '#FB565B',
} as const;

export function maskId(id: string): string {
  if (!id) return '';
  return id.length <= 4 ? id : `${'*'.repeat(id.length - 4)}${id.slice(-4)}`;
}

export function maskEmail(email: string): string {
  if (!email || typeof email !== 'string') return '';
  const trimmed = email.trim();
  if (!trimmed) return '';
  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || atIndex === trimmed.length - 1) {
    return maskId(trimmed);
  }

  const localPart = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);
  if (!domain) {
    return maskId(trimmed);
  }

  if (localPart.length <= 2) {
    return `***@${domain}`;
  }

  return `${localPart.slice(0, 2)}***@${domain}`;
}

enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3
}

interface LogContext {
  service?: string;
  userId?: string;
  operation?: string;
  sessionId?: string;
  requestId?: string;
  [key: string]: unknown;
}

interface SerializedError {
  name: string;
  message: string;
  stack?: string;
}

interface LogEntry {
  timestamp: string;
  level: string;
  service: string;
  message: string;
  context?: LogContext;
  error?: SerializedError;
}

type LogLevelLabel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

const LEVEL_SYMBOLS: Record<LogLevelLabel, string> = {
  DEBUG: '🪲',
  INFO: 'ℹ️ ',
  WARN: '⚠️ ',
  ERROR: '❌'
};

const LEVEL_STYLERS: Record<LogLevelLabel, (text: string) => string> = {
  DEBUG: (text: string) => chalk.hex(KYTE_COLORS.text).bold(text),
  INFO: (text: string) => chalk.hex(KYTE_COLORS.accent).bold(text),
  WARN: (text: string) => chalk.hex(KYTE_COLORS.warn).bold(text),
  ERROR: (text: string) => chalk.hex(KYTE_COLORS.error).bold(text)
};

const MESSAGE_STYLERS: Record<LogLevelLabel, (text: string) => string> = {
  DEBUG: (text: string) => chalk.hex(KYTE_COLORS.text)(text),
  INFO: (text: string) => chalk.hex(KYTE_COLORS.text)(text),
  WARN: (text: string) => chalk.hex(KYTE_COLORS.warn)(text),
  ERROR: (text: string) => chalk.hex(KYTE_COLORS.error)(text)
};

interface LoggerOptions {
  logLevel?: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  suppressInTest?: boolean;
  outputFn?: (entry: LogEntry) => void;
}

class StructuredLogger {
  private minLevel: LogLevel;
  private serviceName: string;
  private suppressInTest: boolean;
  private outputFn: ((entry: LogEntry) => void) | null;

  constructor(serviceName: string = 'Unknown', minLevel: LogLevel = LogLevel.INFO, options?: LoggerOptions) {
    this.serviceName = serviceName;
    this.minLevel = minLevel;
    this.suppressInTest = options?.suppressInTest ?? false;
    this.outputFn = options?.outputFn ?? null;
  }

  private shouldLog(level: LogLevel): boolean {
    if (this.suppressInTest && process.env.NODE_ENV === 'test') {
      return false;
    }
    return level >= this.minLevel;
  }

  private formatLog(level: string, message: string, context?: LogContext, error?: Error): LogEntry {
    let formattedContext: LogContext | undefined;
    if (context) {
      formattedContext = { ...context };
      if ('service' in formattedContext) {
        delete formattedContext.service;
      }
    }

    return {
      timestamp: new Date().toISOString(),
      level,
      service: context?.service || this.serviceName,
      message,
      context: formattedContext,
      error: error ? {
        name: error.name,
        message: error.message,
        stack: error.stack
      } : undefined
    };
  }

  private output(logEntry: LogEntry): void {
    if (this.outputFn) {
      this.outputFn(logEntry);
      return;
    }
    const { level, message, context, error } = logEntry;
    const prefix = this.formatPrefix(logEntry);
    const styledMessage = this.styleMessage(level, message);
    const extras: unknown[] = [];

    const contextBlock = this.formatContext(context);
    if (contextBlock) extras.push(contextBlock);
    if (error) extras.push(error);

    const line = `${prefix} ${styledMessage}`;

    switch (level) {
      case 'ERROR':
        console.error(line, ...extras);
        break;
      case 'WARN':
        console.warn(line, ...extras);
        break;
      case 'DEBUG':
        console.debug(line, ...extras);
        break;
      default:
        console.log(line, ...extras);
        break;
    }
  }

  private asLevelLabel(level: string): LogLevelLabel {
    return level.toUpperCase() as LogLevelLabel;
  }

  private formatPrefix(logEntry: LogEntry): string {
    const timestampLabel = chalk.hex(KYTE_COLORS.text)(`[${logEntry.timestamp}]`);
    const label = this.asLevelLabel(logEntry.level);
    const levelLabel = LEVEL_STYLERS[label]?.(`[${label}]`) ?? `[${logEntry.level}]`;
    const symbol = LEVEL_SYMBOLS[label] ?? '•';
    const serviceLabel = chalk.bold.hex(KYTE_COLORS.accent)(`[${logEntry.service}]`);
    return `${timestampLabel} ${symbol} ${levelLabel} ${serviceLabel}`;
  }

  private styleMessage(level: string, message: string): string {
    const label = this.asLevelLabel(level);
    return MESSAGE_STYLERS[label]?.(message) ?? message;
  }

  private formatContext(context?: LogContext): string | undefined {
    if (!context || Object.keys(context).length === 0) return undefined;
    try {
      const entries = Object.entries(context)
        .map(([key, value]) => `${chalk.hex(KYTE_COLORS.divider)('  └─')} ${chalk.bold.hex(KYTE_COLORS.accent)(key)}: ${this.formatContextValue(value)}`)
        .join('\n');
      return `\n${entries}`;
    } catch {
      return `\n${chalk.hex(KYTE_COLORS.divider)('  └─')} ${chalk.bold.hex(KYTE_COLORS.accent)('context')}: ${String(context)}`;
    }
  }

  private formatContextValue(value: unknown): string {
    if (value === null || value === undefined) return chalk.hex(KYTE_COLORS.text)('null');
    if (typeof value === 'string') return chalk.hex(KYTE_COLORS.text)(value);
    if (typeof value === 'number') return chalk.hex(KYTE_COLORS.accent)(String(value));
    if (typeof value === 'boolean') return value
      ? chalk.hex(KYTE_COLORS.accent)('true')
      : chalk.hex(KYTE_COLORS.error)('false');
    try {
      return chalk.hex(KYTE_COLORS.text)(JSON.stringify(value));
    } catch {
      return chalk.hex(KYTE_COLORS.text)(String(value));
    }
  }

  debug(message: string, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.DEBUG)) return;
    this.output(this.formatLog('DEBUG', message, context));
  }

  info(message: string, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.INFO)) return;
    this.output(this.formatLog('INFO', message, context));
  }

  warn(message: string, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.WARN)) return;
    this.output(this.formatLog('WARN', message, context));
  }

  error(message: string, error?: Error, context?: LogContext): void {
    if (!this.shouldLog(LogLevel.ERROR)) return;
    this.output(this.formatLog('ERROR', message, context, error));
  }

  userOperation(operation: string, userId: string, message: string, context?: LogContext): void {
    this.info(message, {
      ...context,
      operation,
      userId: maskId(userId)
    });
  }

  userError(operation: string, userId: string, message: string, error: Error, context?: LogContext): void {
    this.error(message, error, {
      ...context,
      operation,
      userId: maskId(userId)
    });
  }

  connection(status: 'connected' | 'disconnected' | 'failed', service: string, details?: string): void {
    const message = `${service} connection ${status}${details ? `: ${details}` : ''}`;
    const context = { service, connectionStatus: status };

    if (status === 'failed') {
      this.error(message, undefined, context);
    } else {
      this.info(message, context);
    }
  }

  initialization(serviceName: string, details?: string): void {
    this.info(`${serviceName} initialized${details ? `: ${details}` : ''}`, {
      service: serviceName,
      operation: 'initialization'
    });
  }

  systemHealth(message: string, context?: LogContext): void {
    this.output(this.formatLog('INFO', `[SYSTEM] ${message}`, context));
  }
}

export function createLogger(serviceName: string, options?: LoggerOptions): StructuredLogger {
  const minLevel = options?.logLevel
    ? resolveEnvLogLevel(options.logLevel) ?? LogLevel.WARN
    : getLogLevel();
  return new StructuredLogger(serviceName, minLevel, options);
}

function resolveEnvLogLevel(envLevel: string): LogLevel | undefined {
  switch (envLevel) {
    case 'DEBUG': return LogLevel.DEBUG;
    case 'INFO': return LogLevel.INFO;
    case 'WARN': return LogLevel.WARN;
    case 'ERROR': return LogLevel.ERROR;
    default:
      return undefined;
  }
}

function getLogLevel(): LogLevel {
  const envLevel = resolveEnvLogLevel(config.logLevel);

  if (config.devTerminalStream) {
    // Allow explicit log level overrides (e.g. LOG_LEVEL=ERROR) while keeping
    // backwards-compatible DEBUG behaviour when no level is provided.
    return envLevel ?? LogLevel.DEBUG;
  }

  if (envLevel !== undefined) {
    return envLevel;
  }

  // Default conservatively to WARN outside explicit settings
  return LogLevel.WARN;
}

export const serverLogger = createLogger('Server');
export const whatsappControllerLogger = createLogger('WhatsAppController');
export const whatsappServiceLogger = createLogger('WhatsAppService');
export const profileLogger = createLogger('UserProfileService');
export const conversationLogger = createLogger('ConversationThreadManager');
 
export const localeLogger = createLogger('LocaleManager');
export const cacheLogger = createLogger('CacheService');

export type { LogContext, LogEntry };
export { LogLevel, StructuredLogger };
