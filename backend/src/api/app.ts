import cors from 'cors';
import express, { type Express } from 'express';
import type { PlatformControllerDeps } from './controllers/platform.controller.js';
import { createErrorHandler } from './middlewares/error-handler.js';
import { createHealthRouter } from './routes/health.routes.js';
import { createPlatformRouter } from './routes/platform.routes.js';

export function createApiApp(deps: PlatformControllerDeps): Express {
  const app = express();

  app.use(cors({ origin: true }));
  app.use(express.json({ limit: '5mb' }));

  app.use('/api/v1', createHealthRouter(deps.dataSource));
  app.use('/api/v1', createPlatformRouter(deps));

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not Found' });
  });

  app.use(createErrorHandler(deps.logger));

  return app;
}
