import type { NextFunction, Request, Response } from 'express';
import type { ZodType } from 'zod';

export interface ValidationSchemas {
  params?: ZodType;
  query?: ZodType;
  body?: ZodType;
}

export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (schemas.params) {
      res.locals.params = schemas.params.parse(req.params);
    }
    if (schemas.query) {
      res.locals.query = schemas.query.parse(req.query);
    }
    if (schemas.body) {
      res.locals.body = schemas.body.parse(req.body);
    }
    next();
  };
}
