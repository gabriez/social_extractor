import { Column, Entity, Index, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { ItemStatus, Platform, SourceType } from '../../domain/types.js';

@Entity('media_items')
@Unique(['platform', 'itemId'])
export class MediaItemEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Index()
  @Column({ type: 'text' })
  platform!: Platform;

  @Column({ name: 'source_type', type: 'text' })
  sourceType!: SourceType;

  @Column({ name: 'item_id', type: 'text' })
  itemId!: string;

  @Column({ name: 'author_username', type: 'text' })
  authorUsername!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ name: 'video_url', type: 'text' })
  videoUrl!: string;

  @Column({ name: 'temp_filenames', type: 'simple-json', nullable: true })
  tempFilenames!: string[] | null;

  @Index()
  @Column({ type: 'text', default: 'extracted' })
  status!: ItemStatus;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @Column({ name: 'raw_json', type: 'text' })
  rawJson!: string;

  @Column({ name: 'extracted_at', type: 'datetime' })
  extractedAt!: Date;

  @Column({ name: 'processed_at', type: 'datetime', nullable: true })
  processedAt!: Date | null;
}
