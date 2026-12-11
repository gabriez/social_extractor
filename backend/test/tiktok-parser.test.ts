import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { buildManifestItemsFromEntities } from '../src/cli/extract.js';
import { parseTikTokResponse } from '../src/platforms/tiktok/parser.js';
import type { MediaItemEntity } from '../src/storage/entities/media-item.entity.js';

describe('TikTok payload parser and manifest builder', () => {
  it('parses valid TikTok itemList entries into normalized ExtractedItems', () => {
    const batch = parseTikTokResponse(
      {
        statusCode: 0,
        hasMore: true,
        itemList: [
          {
            id: '7348291042',
            desc: 'Clean Architecture in TypeScript',
            author: { uniqueId: 'arch_creator' },
            video: {
              downloadAddr: 'https://cdn.tiktok.example/video1.mp4',
              playAddr: 'https://cdn.tiktok.example/play1.mp4',
            },
          },
          {
            // Missing author -> skipped safely
            id: '9999',
            desc: 'Incomplete entry',
          },
        ],
      },
      'saved',
      new Date('2026-12-05T14:00:00.000Z'),
    );

    assert.equal(batch.privacyBlocked, false);
    assert.equal(batch.hasMore, true);
    assert.equal(batch.items.length, 1);
    assert.equal(batch.items[0].itemId, '7348291042');
    assert.equal(batch.items[0].authorUsername, 'arch_creator');
    assert.equal(
      batch.items[0].videoUrl,
      'https://www.tiktok.com/@arch_creator/video/7348291042',
    );
    assert.equal(batch.items[0].downloadUrl, 'https://cdn.tiktok.example/video1.mp4');
  });

  it('detects privacy-blocked responses (statusCode 10222)', () => {
    const batch = parseTikTokResponse({ statusCode: 10222 }, 'liked');
    assert.equal(batch.privacyBlocked, true);
    assert.equal(batch.hasMore, false);
    assert.equal(batch.items.length, 0);
  });

  it('builds manifest items only for downloaded files that exist on disk', () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'manifest-builder-'));
    const tiktokDir = path.join(tmpRoot, 'tiktok');
    fs.mkdirSync(tiktokDir, { recursive: true });
    fs.writeFileSync(path.join(tiktokDir, 'TIKTOK-7348291042-clean-arch.mp4'), 'bytes');

    const entities = [
      {
        id: 1,
        platform: 'tiktok',
        sourceType: 'saved',
        itemId: '7348291042',
        authorUsername: 'arch_creator',
        description: 'Clean Arch',
        videoUrl: 'https://www.tiktok.com/@arch_creator/video/7348291042',
        tempFilenames: ['TIKTOK-7348291042-clean-arch.mp4'],
        status: 'downloaded',
        errorMessage: null,
        rawJson: '{}',
        extractedAt: new Date('2026-12-05T14:00:00.000Z'),
        processedAt: null,
      },
      {
        id: 2,
        platform: 'tiktok',
        sourceType: 'liked',
        itemId: '7348291043',
        authorUsername: 'missing_file',
        description: 'Missing on disk',
        videoUrl: 'https://www.tiktok.com/@missing_file/video/7348291043',
        tempFilenames: ['TIKTOK-7348291043-missing.mp4'],
        status: 'downloaded',
        errorMessage: null,
        rawJson: '{}',
        extractedAt: new Date('2026-12-05T14:01:00.000Z'),
        processedAt: null,
      },
    ] as MediaItemEntity[];

    const manifestItems = buildManifestItemsFromEntities(entities, tmpRoot);
    assert.equal(manifestItems.length, 1);
    assert.equal(manifestItems[0].itemId, '7348291042');
    assert.equal(manifestItems[0].suggestedSlug, 'clean-arch');

    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });
});
