import fs from 'node:fs';
import path from 'node:path';

export type AuditLevel = 'info' | 'warn' | 'error';

export interface AuditEntry {
  timestamp: string;
  runId: string;
  level: AuditLevel;
  event: string;
  details?: Record<string, unknown>;
}

export class AuditLogger {
  private readonly logPath: string;
  private readonly runId: string;

  constructor(logPath: string, runId: string) {
    this.logPath = logPath;
    this.runId = runId;
  }

  log(level: AuditLevel, event: string, details?: Record<string, unknown>): void {
    const entry: AuditEntry = {
      timestamp: new Date().toISOString(),
      runId: this.runId,
      level,
      event,
      ...(details ? { details } : {}),
    };

    const dir = path.dirname(this.logPath);
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(this.logPath, `${JSON.stringify(entry)}\n`, 'utf8');

    const suffix = details ? ` ${JSON.stringify(details)}` : '';
    process.stderr.write(`[${entry.timestamp}] [${level.toUpperCase()}] ${event}${suffix}\n`);
  }

  info(event: string, details?: Record<string, unknown>): void {
    this.log('info', event, details);
  }

  warn(event: string, details?: Record<string, unknown>): void {
    this.log('warn', event, details);
  }

  error(event: string, details?: Record<string, unknown>): void {
    this.log('error', event, details);
  }
}
