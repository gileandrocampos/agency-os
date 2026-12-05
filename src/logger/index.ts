import * as fs from 'fs';
import * as path from 'path';
import * as asyncHooks from 'async_hooks';

export interface LoggerScope {
  logFilePath: string | null;
  silent: boolean;
}

const state: LoggerScope = {
  logFilePath: null,
  silent: false,
};

const loggerScopeStorage = new asyncHooks.AsyncLocalStorage<LoggerScope>();

export function createLoggerScope(
  logsDir?: string,
  silent = false,
  logFileName = 'execution.log',
): LoggerScope {
  return {
    logFilePath: logsDir ? path.join(logsDir, logFileName) : null,
    silent,
  };
}

export async function withLoggerScope<T>(scope: LoggerScope, task: () => Promise<T>): Promise<T> {
  return loggerScopeStorage.run(scope, task);
}

function activeScope(): LoggerScope {
  return loggerScopeStorage.getStore() ?? state;
}

function currentTimestamp(): string {
  return new Date().toISOString();
}

function formatLine(message: string): string {
  return `[${currentTimestamp()}] ${message}`;
}

function writeToFile(line: string): void {
  const logFilePath = activeScope().logFilePath;
  if (!logFilePath) return;
  fs.appendFileSync(logFilePath, line + '\n', 'utf-8');
}

export function setSilent(value: boolean): void {
  activeScope().silent = value;
}

function print(message: string): void {
  const line = formatLine(message);
  if (!activeScope().silent) console.log(line);
  writeToFile(line);
}

export function initLogger(logsDir: string, logFileName = 'execution.log'): void {
  activeScope().logFilePath = path.join(logsDir, logFileName);
}

export function logStart(message: string): void { print(`🚀 ${message}`); }
export function logUrl(message: string): void { print(`🌐 ${message}`); }
export function logDir(message: string): void { print(`📁 ${message}`); }
export function logBrowser(message: string): void { print(`🕷️  ${message}`); }
export function logPage(message: string): void { print(`🌐 ${message}`); }
export function logScreenshot(message: string): void { print(`📷 ${message}`); }
export function logSave(message: string): void { print(`💾 ${message}`); }
export function logSuccess(message: string): void { print(`✔ ${message}`); }
export function logPrepare(message: string): void { print(`⚙️  ${message}`); }
export function logRetry(message: string): void { print(`🔄 ${message}`); }

export function logQueue(message: string): void {
  const line = formatLine(message);
  console.log(line);
  writeToFile(line);
}

export function logError(message: string, error?: unknown): void {
  const line = formatLine(`❌ ${message}`);
  if (!activeScope().silent) console.error(line);
  writeToFile(line);

  if (error instanceof Error && error.stack) {
    writeToFile(`STACK TRACE:\n${error.stack}`);
  }
}
