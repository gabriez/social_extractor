import assert from 'node:assert/strict';
import fs from 'node:fs';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { DataSource } from 'typeorm';
import { readManifest } from '../src/media/manifest.js';
import { createIngestServer } from '../src/server/ingest-server.js';
import { AuditLogger } from '../src/shared/audit-logger.js';
import { initializeDataSource } from '../src/storage/data-source.js';
import { RunRepository } from '../src/storage/repositories/run.repository.js';

describe('Local TypeScript Ingest Server (Chrome Extension backend)', () => {
  let tmpRoot: string;
  let ds: DataSource;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ingest-server-test-'));
    ds = await initializeDataSource(':memory:');
    const logger = new AuditLogger(path.join(tmpRoot, 'audit.jsonl'), 'ingest-test');

    server = createIngestServer({
      dataSource: ds,
      tempRootDir: path.join(tmpRoot, 'temp'),
      logger,
      downloadFn: async ({ tempRootDir, item }) => {
        const filename = `TIKTOK-${item.itemId}-sample-video.mp4`;
        const dir = path.join(tempRootDir, 'tiktok');
        fs.mkdirSync(dir, { recursive: true });
        const filePath = path.join(dir, filename);
        fs.writeFileSync(filePath, 'mock-mp4-bytes');
        return { tempFilename: filename, filePath, bytes: 14 };
      },
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (ds?.isInitialized) {
      await ds.destroy();
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('responds to /health', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; platform: string };
    assert.equal(body.status, 'ok');
    assert.equal(body.platform, 'tiktok');
  });

  it('ingests TikTok batches, writes manifest.json, and enables early-stop check-known', async () => {
    const ingestRes = await fetch(`${baseUrl}/api/tiktok/ingest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sourceType: 'saved',
        itemList: [
          {
            id: '888111',
            desc: 'Sample Video',
            author: { uniqueId: 'creator_one' },
            video: { downloadAddr: 'https://cdn.example.com/888111.mp4' },
          },
        ],
      }),
    });

    assert.equal(ingestRes.status, 200);
    const ingestBody = (await ingestRes.json()) as {
      itemsFound: number;
      itemsDownloaded: number;
      pendingCount: number;
    };
    assert.equal(ingestBody.itemsFound, 1);
    assert.equal(ingestBody.itemsDownloaded, 1);
    assert.equal(ingestBody.pendingCount, 1);

    const manifest = readManifest(path.join(tmpRoot, 'temp'), 'tiktok');
    assert.equal(manifest?.items.length, 1);
    assert.equal(manifest?.items[0].itemId, '888111');
    assert.equal(manifest?.items[0].tempFilename, 'TIKTOK-888111-sample-video.mp4');

    const knownRes = await fetch(`${baseUrl}/api/tiktok/check-known`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemIds: ['888111'] }),
    });
    const knownBody = (await knownRes.json()) as { allKnown: boolean };
    assert.equal(knownBody.allKnown, true);

    const mixedRes = await fetch(`${baseUrl}/api/tiktok/check-known`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ itemIds: ['888111', '999222'] }),
    });
    const mixedBody = (await mixedRes.json()) as { allKnown: boolean };
    assert.equal(mixedBody.allKnown, false);
  });

  it('records auth_required runs from the Chrome extension', async () => {
    const res = await fetch(`${baseUrl}/api/tiktok/auth-required`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'User logged out in Chrome' }),
    });

    assert.equal(res.status, 200);
    const runs = await new RunRepository(ds).getRecentRuns('tiktok', 5);
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, 'auth_required');
  });
});
