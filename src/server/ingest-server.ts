import http from 'node:http';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { buildManifestItemsFromEntities } from '../cli/extract.js';
import { downloadMediaWithFetch, type DownloadResult } from '../media/downloader.js';
import { writeManifestAtomic } from '../media/manifest.js';
import { parseTikTokResponse, type TikTokApiRawItem } from '../platforms/tiktok/parser.js';
import type { AuditLogger } from '../shared/audit-logger.js';
import { sendWebhookAlert } from '../shared/notifier.js';
import { ItemRepository } from '../storage/repositories/item.repository.js';
import { RunRepository } from '../storage/repositories/run.repository.js';

const checkKnownSchema = z.object({
  itemIds: z.array(z.string().min(1)),
});

const ingestSchema = z.object({
  runId: z.string().min(1).optional(),
  sourceType: z.enum(['liked', 'saved']),
  cookieHeader: z.string().optional(),
  itemList: z.array(z.record(z.string(), z.unknown())),
});

const authRequiredSchema = z.object({
  reason: z.string().min(1).default('TikTok session expired in Chrome'),
});

export interface IngestServerDeps {
  dataSource: DataSource;
  tempRootDir: string;
  logger: AuditLogger;
  alertWebhookUrl?: string;
  downloadFn?: (params: {
    tempRootDir: string;
    item: ReturnType<typeof parseTikTokResponse>['items'][number];
    cookieHeader?: string;
  }) => Promise<DownloadResult>;
}

function sendJson(res: http.ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
  });
  res.end(payload);
}

async function readJsonBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function createIngestServer(deps: IngestServerDeps): http.Server {
  const itemRepo = new ItemRepository(deps.dataSource);
  const runRepo = new RunRepository(deps.dataSource);
  const downloader = deps.downloadFn ?? downloadMediaWithFetch;

  return http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      sendJson(res, 204, {});
      return;
    }

    const url = req.url ?? '/';

    try {
      if (req.method === 'GET' && url === '/health') {
        sendJson(res, 200, { status: 'ok', platform: 'tiktok' });
        return;
      }

      if (req.method === 'POST' && url === '/api/tiktok/check-known') {
        const body = checkKnownSchema.parse(await readJsonBody(req));
        const allKnown = await itemRepo.hasAllItemIds('tiktok', body.itemIds);
        sendJson(res, 200, { allKnown });
        return;
      }

      if (req.method === 'POST' && url === '/api/tiktok/auth-required') {
        const body = authRequiredSchema.parse(await readJsonBody(req));
        const runId = `${new Date().toISOString()}-tiktok-ext`;
        await runRepo.startRun(runId, 'tiktok');
        await runRepo.markAuthRequired(runId, body.reason);
        deps.logger.error('extension.auth_required', { reason: body.reason });
        await sendWebhookAlert(deps.alertWebhookUrl ?? '', {
          title: 'TikTok Extension: AUTH_REQUIRED',
          message: body.reason,
          runId,
          severity: 'error',
        });
        sendJson(res, 200, { status: 'recorded', runId });
        return;
      }

      if (req.method === 'POST' && url === '/api/tiktok/ingest') {
        const body = ingestSchema.parse(await readJsonBody(req));
        const runId = body.runId ?? `${new Date().toISOString()}-tiktok-ext`;

        await runRepo.startRun(runId, 'tiktok');
        const parsed = parseTikTokResponse(
          { statusCode: 0, hasMore: true, itemList: body.itemList as TikTokApiRawItem[] },
          body.sourceType,
        );

        let itemsFound = 0;
        let itemsDownloaded = 0;

        for (const item of parsed.items) {
          const { created } = await itemRepo.upsertExtractedItem(item);
          if (!created) {
            continue;
          }

          itemsFound += 1;
          try {
            const downloaded = await downloader({
              tempRootDir: deps.tempRootDir,
              item,
              cookieHeader: body.cookieHeader,
            });
            await itemRepo.markDownloaded('tiktok', item.itemId, downloaded.tempFilename);
            itemsDownloaded += 1;
            deps.logger.info('extension.media.downloaded', {
              itemId: item.itemId,
              tempFilename: downloaded.tempFilename,
              bytes: downloaded.bytes,
            });
          } catch (err: unknown) {
            deps.logger.warn('extension.media.download_failed', {
              itemId: item.itemId,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }

        const pendingEntities = await itemRepo.getPendingDownloaded('tiktok');
        const manifestItems = buildManifestItemsFromEntities(pendingEntities, deps.tempRootDir);
        const manifestPath = writeManifestAtomic(deps.tempRootDir, {
          runId,
          platform: 'tiktok',
          generatedAt: new Date().toISOString(),
          items: manifestItems,
        });

        await runRepo.completeRun(runId, { itemsFound, itemsDownloaded });
        deps.logger.info('extension.ingest.completed', {
          sourceType: body.sourceType,
          itemsFound,
          itemsDownloaded,
          pendingCount: manifestItems.length,
        });

        sendJson(res, 200, {
          status: 'ok',
          runId,
          itemsFound,
          itemsDownloaded,
          pendingCount: manifestItems.length,
          manifestPath,
        });
        return;
      }

      sendJson(res, 404, { error: 'Not Found' });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      deps.logger.error('ingest.server.error', { url, error: message });
      sendJson(res, 400, { error: message });
    }
  });
}
