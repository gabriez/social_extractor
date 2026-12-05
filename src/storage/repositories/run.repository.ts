import type { DataSource, Repository } from 'typeorm';
import type { Platform } from '../../domain/types.js';
import { ExtractionRunEntity } from '../entities/extraction-run.entity.js';

export class RunRepository {
  private readonly repo: Repository<ExtractionRunEntity>;

  constructor(dataSource: DataSource) {
    this.repo = dataSource.getRepository(ExtractionRunEntity);
  }

  async startRun(id: string, platform: Platform): Promise<ExtractionRunEntity> {
    const entity = this.repo.create({
      id,
      platform,
      startedAt: new Date(),
      finishedAt: null,
      status: 'running',
      itemsFound: 0,
      itemsDownloaded: 0,
      errorSummary: null,
    });
    return this.repo.save(entity);
  }

  async completeRun(
    id: string,
    counts: { itemsFound: number; itemsDownloaded: number },
  ): Promise<ExtractionRunEntity> {
    const entity = await this.repo.findOneOrFail({ where: { id } });
    entity.status = 'completed';
    entity.itemsFound = counts.itemsFound;
    entity.itemsDownloaded = counts.itemsDownloaded;
    entity.finishedAt = new Date();
    return this.repo.save(entity);
  }

  async markAuthRequired(id: string, reason: string): Promise<ExtractionRunEntity> {
    const entity = await this.repo.findOneOrFail({ where: { id } });
    entity.status = 'auth_required';
    entity.errorSummary = reason;
    entity.finishedAt = new Date();
    return this.repo.save(entity);
  }

  async failRun(id: string, errorSummary: string): Promise<ExtractionRunEntity> {
    const entity = await this.repo.findOneOrFail({ where: { id } });
    entity.status = 'failed';
    entity.errorSummary = errorSummary;
    entity.finishedAt = new Date();
    return this.repo.save(entity);
  }

  async getRecentRuns(platform: Platform, limit = 5): Promise<ExtractionRunEntity[]> {
    return this.repo.find({
      where: { platform },
      order: { startedAt: 'DESC' },
      take: limit,
    });
  }
}
