import 'reflect-metadata';
import fs from 'node:fs';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { ExtractionRunEntity } from './entities/extraction-run.entity.js';
import { MediaItemEntity } from './entities/media-item.entity.js';

export function createDataSource(dbPath: string): DataSource {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  return new DataSource({
    type: 'better-sqlite3',
    database: dbPath,
    entities: [MediaItemEntity, ExtractionRunEntity],
    synchronize: true,
    logging: false,
  });
}

export async function initializeDataSource(dbPath: string): Promise<DataSource> {
  const ds = createDataSource(dbPath);
  await ds.initialize();
  if (dbPath !== ':memory:') {
    await ds.query('PRAGMA journal_mode = WAL;');
  }
  return ds;
}
