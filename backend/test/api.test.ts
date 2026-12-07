import assert from 'node:assert/strict';
import type { Express } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { createApiApp } from '../src/api/app.js';
import { AuditLogger } from '../src/shared/audit-logger.js';
import { initializeDataSource } from '../src/storage/data-source.js';

describe('Express v1 API (Supertest)', () => {
  let tmpRoot: string;
  let ds: DataSource;
  let app: Express;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'express-api-test-'));
    ds = await initializeDataSource(':memory:');
    const logger = new AuditLogger(path.join(tmpRoot, 'audit.jsonl'), 'api-test');

    app = createApiApp({
      dataSource: ds,
      tempRootDir: path.join(tmpRoot, 'temp'),
      logger,
      downloadFn: async ({ tempRootDir, item }) => {
        const filename = `${item.platform.toUpperCase()}-${item.itemId}-sample-video.mp4`;
        const dir = path.join(tempRootDir, item.platform);
        fs.mkdirSync(dir, { recursive: true });
        const filePath = path.join(dir, filename);
        fs.writeFileSync(filePath, 'mock-mp4-bytes');
        return { tempFilenames: [filename], filePaths: [filePath], bytes: 14 };
      },
    });
  });

  afterEach(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('GET /api/v1/health returns readiness status', async () => {
    const res = await request(app).get('/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.dbReady, true);
    assert.deepEqual(res.body.platforms, ['tiktok']);
  });

  it('POST /api/v1/platforms/tiktok/ingest, check-known, manifest, runs, and items work end-to-end', async () => {
    const ingestRes = await request(app)
      .post('/api/v1/platforms/tiktok/ingest')
      .send({
        sourceType: 'saved',
        itemList: [
          {
            id: '888111',
            desc: 'Sample Video',
            author: { uniqueId: 'creator_one' },
            video: { downloadAddr: 'https://cdn.example.com/888111.mp4' },
          },
        ],
      });

    assert.equal(ingestRes.status, 200);
    assert.equal(ingestRes.body.itemsFound, 1);
    assert.equal(ingestRes.body.itemsDownloaded, 1);
    assert.equal(ingestRes.body.pendingCount, 1);

    const knownRes = await request(app)
      .post('/api/v1/platforms/tiktok/check-known')
      .send({ itemIds: ['888111'] });
    assert.equal(knownRes.status, 200);
    assert.equal(knownRes.body.allKnown, true);

    const manifestRes = await request(app).get('/api/v1/platforms/tiktok/manifest');
    assert.equal(manifestRes.status, 200);
    assert.equal(manifestRes.body.items.length, 1);
    assert.deepEqual(manifestRes.body.items[0].tempFilenames, ['TIKTOK-888111-sample-video.mp4']);

    const runsRes = await request(app).get('/api/v1/platforms/tiktok/runs?limit=5');
    assert.equal(runsRes.status, 200);
    assert.equal(runsRes.body.runs.length, 1);
    assert.equal(runsRes.body.runs[0].status, 'completed');

    const itemsRes = await request(app).get(
      '/api/v1/platforms/tiktok/items?status=downloaded&limit=10',
    );
    assert.equal(itemsRes.status, 200);
    assert.equal(itemsRes.body.items.length, 1);
    assert.equal(itemsRes.body.items[0].itemId, '888111');
  });

  it('POST /api/v1/platforms/tiktok/auth-required records auth_required run', async () => {
    const res = await request(app)
      .post('/api/v1/platforms/tiktok/auth-required')
      .send({ reason: 'User logged out in Chrome' });

    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'recorded');

    const runsRes = await request(app).get('/api/v1/platforms/tiktok/runs');
    assert.equal(runsRes.status, 200);
    assert.equal(runsRes.body.runs[0].status, 'auth_required');
  });

  it('returns 400 ValidationError on invalid payload and 404 on unknown route', async () => {
    const badRes = await request(app)
      .post('/api/v1/platforms/tiktok/check-known')
      .send({ itemIds: [] });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.error, 'ValidationError');

    const notFoundRes = await request(app).get('/api/v1/nonexistent');
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.body.error, 'Not Found');
  });

  it('POST /api/v1/platforms/instagram/ingest processes saved posts and rejects liked posts with 501', async () => {
    const ingestRes = await request(app)
      .post('/api/v1/platforms/instagram/ingest')
      .send({
        sourceType: 'saved',
        cookieHeader: 'sessionid=ig123',
        itemList: [
          {
            href: '/reel/C9xYz123/',
            description: 'IG Saved Reel',
          },
        ],
      });

    assert.equal(ingestRes.status, 200);
    assert.equal(ingestRes.body.itemsFound, 1);
    assert.equal(ingestRes.body.itemsDownloaded, 1);

    const manifestRes = await request(app).get('/api/v1/platforms/instagram/manifest');
    assert.equal(manifestRes.status, 200);
    assert.equal(manifestRes.body.items.length, 1);
    assert.deepEqual(manifestRes.body.items[0].tempFilenames, ['INSTAGRAM-C9xYz123-sample-video.mp4']);

    const likedRes = await request(app)
      .post('/api/v1/platforms/instagram/ingest')
      .send({
        sourceType: 'liked',
        itemList: [{ href: '/reel/C9xYz123/' }],
      });

    assert.equal(likedRes.status, 501);
  });
});
