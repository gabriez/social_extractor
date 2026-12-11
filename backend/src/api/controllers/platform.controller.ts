import type { Request, Response } from "express";
import type { DataSource } from "typeorm";
import { buildManifestItemsFromEntities } from "../../cli/extract.js";
import type {
  ExtractedItem,
  ItemStatus,
  Platform,
  SourceType,
} from "../../domain/types.js";
import {
  type DownloadResult,
  downloadMedia,
} from "../../media/downloader.js";
import { readManifest, writeManifestAtomic } from "../../media/manifest.js";
import {
  type InstagramRawSavedItem,
  parseInstagramSavedResponse,
} from "../../platforms/instagram/parser.js";
import {
  parseTikTokResponse,
  type TikTokApiRawItem,
} from "../../platforms/tiktok/parser.js";
import type { AuditLogger } from "../../shared/audit-logger.js";
import { sendWebhookAlert } from "../../shared/notifier.js";
import { ItemRepository } from "../../storage/repositories/item.repository.js";
import { RunRepository } from "../../storage/repositories/run.repository.js";
import { HttpError } from "../middlewares/error-handler.js";

export interface PlatformControllerDeps {
  dataSource: DataSource;
  tempRootDir: string;
  logger: AuditLogger;
  alertWebhookUrl?: string;
  downloadFn?: (params: {
    tempRootDir: string;
    item: ExtractedItem;
    cookieHeader?: string;
  }) => Promise<DownloadResult>;
}

export class PlatformController {
  private readonly itemRepo: ItemRepository;
  private readonly runRepo: RunRepository;
  private readonly deps: PlatformControllerDeps;
  private readonly downloader: NonNullable<
    PlatformControllerDeps["downloadFn"]
  >;

  constructor(deps: PlatformControllerDeps) {
    this.deps = deps;
    this.itemRepo = new ItemRepository(deps.dataSource);
    this.runRepo = new RunRepository(deps.dataSource);
    this.downloader = deps.downloadFn ?? downloadMedia;
  }

  checkKnown = async (_req: Request, res: Response): Promise<void> => {
    const { platform } = res.locals.params as { platform: Platform };
    const { itemIds } = res.locals.body as { itemIds: string[] };

    const allKnown = await this.itemRepo.hasAllItemIds(platform, itemIds);
    res.json({ allKnown });
  };

  ingest = async (_req: Request, res: Response): Promise<void> => {
    const { platform } = res.locals.params as { platform: Platform };
    const body = res.locals.body as {
      runId?: string;
      sourceType: SourceType;
      cookieHeader?: string;
      itemList: Record<string, unknown>[];
    };

    if (platform === "instagram" && body.sourceType !== "saved") {
      throw new HttpError(
        501,
        'Only "saved" sourceType is supported for Instagram',
      );
    }

    const runId = body.runId ?? `${new Date().toISOString()}-${platform}-ext`;
    await this.runRepo.startRun(runId, platform);

    const parsedItems: ExtractedItem[] =
      platform === "tiktok"
        ? parseTikTokResponse(
            {
              statusCode: 0,
              hasMore: true,
              itemList: body.itemList as TikTokApiRawItem[],
            },
            body.sourceType,
          ).items
        : parseInstagramSavedResponse(
            {
              itemList: body.itemList as InstagramRawSavedItem[],
            },
            body.sourceType,
          ).items;

    let itemsFound = 0;
    let itemsDownloaded = 0;

    for (const item of parsedItems) {
      const { created } = await this.itemRepo.upsertExtractedItem(item);
      if (!created) continue;

      itemsFound += 1;
      try {
        const downloaded = await this.downloader({
          tempRootDir: this.deps.tempRootDir,
          item,
          cookieHeader: body.cookieHeader,
        });
        await this.itemRepo.markDownloaded(
          platform,
          item.itemId,
          downloaded.tempFilenames,
        );
        itemsDownloaded += 1;
        this.deps.logger.info("api.media.downloaded", {
          platform,
          itemId: item.itemId,
          tempFilenames: downloaded.tempFilenames,
          bytes: downloaded.bytes,
        });
      } catch (err: unknown) {
        this.deps.logger.warn("api.media.download_failed", {
          platform,
          itemId: item.itemId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    const pendingEntities = await this.itemRepo.getPendingDownloaded(platform);
    const manifestItems = buildManifestItemsFromEntities(
      pendingEntities,
      this.deps.tempRootDir,
    );
    const manifestPath = writeManifestAtomic(this.deps.tempRootDir, {
      runId,
      platform,
      generatedAt: new Date().toISOString(),
      items: manifestItems,
    });

    await this.runRepo.completeRun(runId, { itemsFound, itemsDownloaded });
    this.deps.logger.info("api.ingest.completed", {
      platform,
      sourceType: body.sourceType,
      itemsFound,
      itemsDownloaded,
      pendingCount: manifestItems.length,
    });

    res.json({
      status: "ok",
      runId,
      platform,
      itemsFound,
      itemsDownloaded,
      pendingCount: manifestItems.length,
      manifestPath,
    });
  };

  authRequired = async (_req: Request, res: Response): Promise<void> => {
    const { platform } = res.locals.params as { platform: Platform };
    const { reason } = res.locals.body as { reason: string };

    const runId = `${new Date().toISOString()}-${platform}-ext`;
    await this.runRepo.startRun(runId, platform);
    await this.runRepo.markAuthRequired(runId, reason);
    this.deps.logger.error("api.auth_required", { platform, reason });

    await sendWebhookAlert(this.deps.alertWebhookUrl ?? "", {
      title: `Social Extractor (${platform}): AUTH_REQUIRED`,
      message: reason,
      runId,
      severity: "error",
    });

    res.json({ status: "recorded", runId, platform });
  };

  getManifest = async (_req: Request, res: Response): Promise<void> => {
    const { platform } = res.locals.params as { platform: Platform };
    const manifest = readManifest(this.deps.tempRootDir, platform);

    if (!manifest) {
      res.json({
        runId: null,
        platform,
        generatedAt: null,
        items: [],
      });
      return;
    }

    res.json(manifest);
  };

  listRuns = async (_req: Request, res: Response): Promise<void> => {
    const { platform } = res.locals.params as { platform: Platform };
    const { limit } = res.locals.query as { limit: number };

    const runs = await this.runRepo.getRecentRuns(platform, limit);
    res.json({ platform, runs });
  };

  listItems = async (_req: Request, res: Response): Promise<void> => {
    const { platform } = res.locals.params as { platform: Platform };
    const { status, limit } = res.locals.query as {
      status?: ItemStatus;
      limit: number;
    };

    const items = await this.itemRepo.listByPlatform(platform, {
      status,
      limit,
    });
    res.json({ platform, items });
  };
}
