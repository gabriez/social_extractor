import { Router } from 'express';
import type { DataSource } from 'typeorm';

export function createHealthRouter(dataSource: DataSource): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      dbReady: dataSource.isInitialized,
      platforms: ['tiktok'],
    });
  });

  return router;
}
