import { type DataSource, In, type Repository } from "typeorm";
import type {
  ExtractedItem,
  ItemStatus,
  Platform,
} from "../../domain/types.js";
import { MediaItemEntity } from "../entities/media-item.entity.js";

export class ItemRepository {
  private readonly repo: Repository<MediaItemEntity>;

  constructor(dataSource: DataSource) {
    this.repo = dataSource.getRepository(MediaItemEntity);
  }

  async hasAllItemIds(platform: Platform, itemIds: string[]): Promise<boolean> {
    if (itemIds.length === 0) {
      return false;
    }

    const uniqueIds = [...new Set(itemIds)];
    const existingCount = await this.repo.count({
      where: { platform, itemId: In(uniqueIds) },
    });

    return existingCount === uniqueIds.length;
  }

  async upsertExtractedItem(
    item: ExtractedItem,
  ): Promise<{ entity: MediaItemEntity; created: boolean }> {
    const existing = await this.repo.findOne({
      where: { platform: item.platform, itemId: item.itemId },
    });

    if (existing) {
      return { entity: existing, created: false };
    }

    const entity = this.repo.create({
      platform: item.platform,
      sourceType: item.sourceType,
      itemId: item.itemId,
      authorUsername: item.authorUsername,
      description: item.description,
      videoUrl: item.videoUrl,
      tempFilename: null,
      status: "extracted",
      errorMessage: null,
      rawJson: item.rawJson,
      extractedAt: item.extractedAt,
      processedAt: null,
    });

    const saved = await this.repo.save(entity);
    return { entity: saved, created: true };
  }

  async markDownloaded(
    platform: Platform,
    itemId: string,
    tempFilename: string,
  ): Promise<MediaItemEntity> {
    const existing = await this.repo.findOneOrFail({
      where: { platform, itemId },
    });

    existing.tempFilename = tempFilename;
    existing.status = "downloaded";
    existing.errorMessage = null;
    return this.repo.save(existing);
  }

  async findByTempFilename(
    tempFilename: string,
  ): Promise<MediaItemEntity | null> {
    return this.repo.findOne({ where: { tempFilename } });
  }

  async markProcessedByFilename(
    tempFilename: string,
  ): Promise<MediaItemEntity> {
    const existing = await this.repo.findOne({ where: { tempFilename } });
    if (!existing) {
      throw new Error(
        `No media item found in SQLite for temp filename "${tempFilename}"`,
      );
    }

    existing.status = "processed";
    existing.processedAt = new Date();
    existing.errorMessage = null;
    return this.repo.save(existing);
  }

  async markFailedByFilename(
    tempFilename: string,
    reason: string,
  ): Promise<MediaItemEntity> {
    const existing = await this.repo.findOne({ where: { tempFilename } });
    if (!existing) {
      throw new Error(
        `No media item found in SQLite for temp filename "${tempFilename}"`,
      );
    }

    existing.status = "failed";
    existing.errorMessage = reason;
    return this.repo.save(existing);
  }

  async getPendingDownloaded(platform: Platform): Promise<MediaItemEntity[]> {
    return this.repo.find({
      where: { platform, status: "downloaded" },
      order: { extractedAt: "ASC" },
    });
  }

  async listByPlatform(
    platform: Platform,
    options: { status?: ItemStatus; limit?: number } = {},
  ): Promise<MediaItemEntity[]> {
    return this.repo.find({
      where: {
        platform,
        ...(options.status ? { status: options.status } : {}),
      },
      order: { extractedAt: "DESC" },
      take: options.limit ?? 20,
    });
  }
}
