import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { toSlug } from '../domain/taxonomy.js';
import type { ManifestItem, Platform } from '../domain/types.js';
import { downloadMediaItem } from '../media/downloader.js';
import { writeManifestAtomic } from '../media/manifest.js';
import { TikTokExtractor } from '../platforms/tiktok/extractor.js';
import { launchPersistentTikTokContext } from '../platforms/tiktok/session.js';
import { AuditLogger } from '../shared/audit-logger.js';
import { loadConfig } from '../shared/config.js';
import { resolveSafeTempPath } from '../shared/guardrails.js';
import { sendWebhookAlert } from '../shared/notifier.js';
import { initializeDataSource } from '../storage/data-source.js';
import type { MediaItemEntity } from '../storage/entities/media-item.entity.js';
import { ItemRepository } from '../storage/repositories/item.repository.js';
import { RunRepository } from '../storage/repositories/run.repository.js';

export function buildManifestItemsFromEntities(
  entities: MediaItemEntity[],
  tempRootDir: string,
): ManifestItem[] {
  const result: ManifestItem[] = [];

  for (const entity of entities) {
    const filenames = entity.tempFilenames ?? [];
    if (filenames.length === 0) {
      continue;
    }

    const existingFilenames = filenames.filter((filename) => {
      const { filePath } = resolveSafeTempPath(tempRootDir, filename);
      return fs.existsSync(filePath);
    });

    if (existingFilenames.length === 0) {
      continue;
    }

    result.push({
      itemId: entity.itemId,
      sourceType: entity.sourceType,
      authorUsername: entity.authorUsername,
      description: entity.description,
      videoUrl: entity.videoUrl,
      tempFilenames: existingFilenames,
      suggestedSlug: toSlug(entity.description || entity.authorUsername, 48),
      extractedAt: entity.extractedAt.toISOString(),
    });
  }

  return result;
}

export async function runExtraction(platform: Platform): Promise<void> {
  if (platform !== 'tiktok') {
    throw new Error(`Platform "${platform}" is not implemented yet`);
  }

  const config = loadConfig();
  const runId = `${new Date().toISOString()}-${platform}`;
  const logger = new AuditLogger(config.AUDIT_LOG_PATH, runId);
  const ds = await initializeDataSource(config.DB_PATH);
  const itemRepo = new ItemRepository(ds);
  const runRepo = new RunRepository(ds);

  await runRepo.startRun(runId, platform);
  logger.info('extract.run.started', { platform });

  const headless = process.env.HEADLESS === 'true';
  const context = await launchPersistentTikTokContext(config.BROWSER_PROFILE_DIR, headless);

  try {
    const extractor = new TikTokExtractor(context, {
      username: config.TIKTOK_USERNAME,
      email: config.TIKTOK_EMAIL,
      password: config.TIKTOK_PASSWORD,
      otpTimeoutMs: config.OTP_TIMEOUT_MS,
      logger,
    });

    const result = await extractor.extract({
      runId,
      hasAllItemIds: (p, ids) => itemRepo.hasAllItemIds(p, ids),
    });

    if (result.status === 'auth_required') {
      const reason = result.reason ?? 'Authentication required';
      await runRepo.markAuthRequired(runId, reason);
      logger.error('extract.auth_required', { reason });
      await sendWebhookAlert(config.ALERT_WEBHOOK_URL, {
        title: 'TikTok Extractor: AUTH_REQUIRED',
        message: reason,
        runId,
        severity: 'error',
      });
      process.stdout.write(`${JSON.stringify({ status: 'auth_required', runId, reason })}\n`);
      process.exitCode = 2;
      return;
    }

    let itemsFound = 0;
    let itemsDownloaded = 0;

    for (const item of result.items) {
      const { created } = await itemRepo.upsertExtractedItem(item);
      if (!created) {
        continue;
      }

      itemsFound += 1;

      try {
        const downloaded = await downloadMediaItem({
          request: context.request,
          tempRootDir: config.TEMP_DIR,
          item,
        });
        await itemRepo.markDownloaded(item.platform, item.itemId, downloaded.tempFilenames);
        itemsDownloaded += 1;
        logger.info('media.downloaded', {
          itemId: item.itemId,
          tempFilenames: downloaded.tempFilenames,
          bytes: downloaded.bytes,
        });
      } catch (downloadError: unknown) {
        logger.warn('media.download_failed', {
          itemId: item.itemId,
          error: downloadError instanceof Error ? downloadError.message : String(downloadError),
        });
      }
    }

    const pendingEntities = await itemRepo.getPendingDownloaded(platform);
    const manifestItems = buildManifestItemsFromEntities(pendingEntities, config.TEMP_DIR);
    const manifestPath = writeManifestAtomic(config.TEMP_DIR, {
      runId,
      platform,
      generatedAt: new Date().toISOString(),
      items: manifestItems,
    });

    await runRepo.completeRun(runId, { itemsFound, itemsDownloaded });
    logger.info('extract.run.completed', {
      itemsFound,
      itemsDownloaded,
      pendingInManifest: manifestItems.length,
      manifestPath,
    });

    process.stdout.write(
      `${JSON.stringify({
        status: 'ok',
        runId,
        platform,
        manifestPath,
        itemsFound,
        itemsDownloaded,
        pendingCount: manifestItems.length,
      })}\n`,
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    await runRepo.failRun(runId, message);
    logger.error('extract.run.failed', { error: message });
    await sendWebhookAlert(config.ALERT_WEBHOOK_URL, {
      title: 'TikTok Extractor: Run Failed',
      message,
      runId,
      severity: 'error',
    });
    throw error;
  } finally {
    await context.close();
    await ds.destroy();
  }
}

async function main(): Promise<void> {
  const platformFlagIndex = process.argv.indexOf('--platform');
  const platform = (
    platformFlagIndex !== -1 && process.argv[platformFlagIndex + 1]
      ? process.argv[platformFlagIndex + 1]
      : 'tiktok'
  ) as Platform;

  await runExtraction(platform);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`extract failed: ${message}\n`);
    process.exit(1);
  });
}
