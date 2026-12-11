import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { DataSource } from 'typeorm';
import type { ExtractedItem } from '../src/domain/types.js';
import { initializeDataSource } from '../src/storage/data-source.js';
import { ItemRepository } from '../src/storage/repositories/item.repository.js';
import { RunRepository } from '../src/storage/repositories/run.repository.js';

function makeSampleItem(id: string): ExtractedItem {
  return {
    platform: 'tiktok',
    sourceType: 'saved',
    itemId: id,
    authorUsername: 'dev_creator',
    description: `Sample video ${id}`,
    videoUrl: `https://www.tiktok.com/@dev_creator/video/${id}`,
    downloadUrl: `https://cdn.example.com/${id}.mp4`,
    rawJson: JSON.stringify({ id }),
    extractedAt: new Date('2026-12-05T14:00:00.000Z'),
  };
}

describe('TypeORM SQLite storage layer', () => {
  let ds: DataSource;
  let items: ItemRepository;
  let runs: RunRepository;

  beforeEach(async () => {
    ds = await initializeDataSource(':memory:');
    items = new ItemRepository(ds);
    runs = new RunRepository(ds);
  });

  afterEach(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
  });

  it('deduplicates items and evaluates early-stop batches accurately', async () => {
    const first = await items.upsertExtractedItem(makeSampleItem('1001'));
    const duplicate = await items.upsertExtractedItem(makeSampleItem('1001'));

    assert.equal(first.created, true);
    assert.equal(duplicate.created, false);

    assert.equal(await items.hasAllItemIds('tiktok', ['1001']), true);
    assert.equal(await items.hasAllItemIds('tiktok', ['1001', '1002']), false);
    assert.equal(await items.hasAllItemIds('instagram', ['1001']), false);
  });

  it('tracks full media item lifecycle (extracted -> downloaded -> processed / failed)', async () => {
    await items.upsertExtractedItem(makeSampleItem('2001'));
    await items.upsertExtractedItem(makeSampleItem('2002'));

    await items.markDownloaded('tiktok', '2001', ['TIKTOK-2001-first-video.mp4']);
    await items.markDownloaded('tiktok', '2002', ['TIKTOK-2002-corrupt-video.mp4']);

    const pending = await items.getPendingDownloaded('tiktok');
    assert.equal(pending.length, 2);

    const processed = await items.markProcessedByFilename('TIKTOK-2001-first-video.mp4');
    assert.equal(processed.status, 'processed');
    assert.ok(processed.processedAt instanceof Date);

    const failed = await items.markFailedByFilename(
      'TIKTOK-2002-corrupt-video.mp4',
      'Corrupted audio stream',
    );
    assert.equal(failed.status, 'failed');
    assert.equal(failed.errorMessage, 'Corrupted audio stream');

    const remainingPending = await items.getPendingDownloaded('tiktok');
    assert.equal(remainingPending.length, 0);
  });

  it('records extraction run audit history', async () => {
    await runs.startRun('run-1', 'tiktok');
    await runs.completeRun('run-1', { itemsFound: 5, itemsDownloaded: 4 });

    await runs.startRun('run-2', 'tiktok');
    await runs.markAuthRequired('run-2', 'Interactive verification challenge detected');

    const recent = await runs.getRecentRuns('tiktok', 5);
    assert.equal(recent.length, 2);
    const byId = new Map(recent.map((r) => [r.id, r]));
    assert.equal(byId.get('run-1')?.status, 'completed');
    assert.equal(byId.get('run-1')?.itemsDownloaded, 4);
    assert.equal(byId.get('run-2')?.status, 'auth_required');
  });
});
