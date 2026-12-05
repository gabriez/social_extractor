import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { Platform, RunStatus } from '../../domain/types.js';

@Entity('extraction_runs')
export class ExtractionRunEntity {
  @PrimaryColumn({ type: 'text' })
  id!: string;

  @Column({ type: 'text' })
  platform!: Platform;

  @Column({ name: 'started_at', type: 'datetime' })
  startedAt!: Date;

  @Column({ name: 'finished_at', type: 'datetime', nullable: true })
  finishedAt!: Date | null;

  @Column({ type: 'text' })
  status!: RunStatus;

  @Column({ name: 'items_found', type: 'integer', default: 0 })
  itemsFound!: number;

  @Column({ name: 'items_downloaded', type: 'integer', default: 0 })
  itemsDownloaded!: number;

  @Column({ name: 'error_summary', type: 'text', nullable: true })
  errorSummary!: string | null;
}
