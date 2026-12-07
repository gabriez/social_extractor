import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { AuditLogger } from '../../shared/audit-logger.js';

export class HttpError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function createErrorHandler(logger: AuditLogger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: 'ValidationError',
        issues: err.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
      return;
    }

    if (err instanceof HttpError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }

    const message = err instanceof Error ? err.message : String(err);
    logger.error('api.unhandled_error', {
      method: req.method,
      path: req.originalUrl,
      error: message,
    });
    res.status(500).json({ error: message });
  };
}
