import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { DataSource } from 'typeorm';
import { cleanupTempItem } from '../src/cli/cleanup.js';
import { failTempItem } from '../src/cli/fail.js';
import { createNoteFromPayload } from '../src/cli/write-note.js';
import { readManifest, writeManifestAtomic } from '../src/media/manifest.js';
import {
  buildTempFilename,
  parseTempFilename,
  resolveSafeTempPath,
} from '../src/shared/guardrails.js';
import { initializeDataSource } from '../src/storage/data-source.js';
import { ItemRepository } from '../src/storage/repositories/item.repository.js';

describe('guardrails, manifest, and CLI operations', () => {
  let tmpRoot: string;
  let ds: DataSource;
  let itemRepo: ItemRepository;

  beforeEach(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'social-extracter-guardrails-'));
    ds = await initializeDataSource(':memory:');
    itemRepo = new ItemRepository(ds);
  });

  afterEach(async () => {
    if (ds?.isInitialized) {
      await ds.destroy();
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('validates temp filenames and blocks path traversal or symlink escapes', () => {
    const valid = buildTempFilename('tiktok', '73849201', 'Optimizar SQLite en Node');
    assert.equal(valid, 'TIKTOK-73849201-optimizar-sqlite-en-node.mp4');
    assert.equal(parseTempFilename(valid).itemId, '73849201');

    assert.throws(() => parseTempFilename('../TIKTOK-123-hack.mp4'));
    assert.throws(() => parseTempFilename('YOUTUBE-123-nope.mp4'));
    assert.throws(() => parseTempFilename('TIKTOK-123-bad.txt'));

    const outsideFile = path.join(tmpRoot, 'secret.mp4');
    fs.writeFileSync(outsideFile, 'do-not-delete');
    const tiktokDir = path.join(tmpRoot, 'temp', 'tiktok');
    fs.mkdirSync(tiktokDir, { recursive: true });
    fs.symlinkSync(outsideFile, path.join(tiktokDir, valid));

    assert.throws(() => resolveSafeTempPath(path.join(tmpRoot, 'temp'), valid), /Symlink escape/);
  });

  it('writes notes as <name>-<id>.md exclusively and rejects overwrites', () => {
    const vaultDir = path.join(tmpRoot, 'vault');
    const payload = {
      platform: 'tiktok',
      category: 'programacion',
      itemId: '73849201',
      title: 'Optimizar SQLite',
      creator: 'dev_creator',
      videoUrl: 'https://www.tiktok.com/@dev_creator/video/73849201',
      synopsis: 'Tips para mejorar el rendimiento de SQLite en modo WAL.',
      contentType: 'Tutorial',
      focusLevel: 'Técnico',
      format: 'Demostración en pantalla',
      keyPoints: ['Activar modo WAL', 'Crear índices compuestos'],
      tags: ['sqlite', 'bases-de-datos', 'typeorm'],
      analysisDate: '2026-12-05',
    };

    const created = createNoteFromPayload(vaultDir, payload);
    assert.equal(created.noteFilename, 'optimizar-sqlite-73849201.md');
    assert.equal(
      created.notePath,
      path.join(vaultDir, 'tiktok', 'programacion', 'optimizar-sqlite-73849201.md'),
    );

    const content = fs.readFileSync(created.notePath, 'utf8');
    assert.match(content, /video_id: "73849201"/);
    assert.match(content, /creador: "@dev_creator"/);

    // Second write to same file must fail with EEXIST (append-only guardrail)
    assert.throws(() => createNoteFromPayload(vaultDir, payload), /EEXIST/);
  });

  it('cleans up valid temp video, updates SQLite to processed, and prunes manifest.json', async () => {
    const tempDir = path.join(tmpRoot, 'temp');
    const filename = 'TIKTOK-9001-clean-arch.mp4';
    const tiktokDir = path.join(tempDir, 'tiktok');
    fs.mkdirSync(tiktokDir, { recursive: true });
    fs.writeFileSync(path.join(tiktokDir, filename), 'video-bytes');

    await itemRepo.upsertExtractedItem({
      platform: 'tiktok',
      sourceType: 'saved',
      itemId: '9001',
      authorUsername: 'arch_dev',
      description: 'Clean arch',
      videoUrl: 'https://www.tiktok.com/@arch_dev/video/9001',
      downloadUrl: 'https://cdn.example.com/9001.mp4',
      rawJson: '{}',
      extractedAt: new Date(),
    });
    await itemRepo.markDownloaded('tiktok', '9001', [filename]);

    writeManifestAtomic(tempDir, {
      runId: 'run-test',
      platform: 'tiktok',
      generatedAt: new Date().toISOString(),
      items: [
        {
          itemId: '9001',
          sourceType: 'saved',
          authorUsername: 'arch_dev',
          description: 'Clean arch',
          videoUrl: 'https://www.tiktok.com/@arch_dev/video/9001',
          tempFilenames: [filename],
          suggestedSlug: 'clean-arch',
          extractedAt: new Date().toISOString(),
        },
      ],
    });

    const result = await cleanupTempItem({ tempRootDir: tempDir, filename, itemRepo });
    assert.equal(result.manifestUpdated, true);
    assert.equal(fs.existsSync(path.join(tiktokDir, filename)), false);

    const dbItem = await itemRepo.findByTempFilename(filename);
    assert.equal(dbItem?.status, 'processed');

    const manifest = readManifest(tempDir, 'tiktok');
    assert.equal(manifest?.items.length, 0);
  });

  it('marks unreadable video as failed without deleting temp file and prunes manifest.json', async () => {
    const tempDir = path.join(tmpRoot, 'temp');
    const filename = 'TIKTOK-9002-corrupt.mp4';
    const tiktokDir = path.join(tempDir, 'tiktok');
    fs.mkdirSync(tiktokDir, { recursive: true });
    fs.writeFileSync(path.join(tiktokDir, filename), 'broken');

    await itemRepo.upsertExtractedItem({
      platform: 'tiktok',
      sourceType: 'liked',
      itemId: '9002',
      authorUsername: 'arch_dev',
      description: 'Corrupt',
      videoUrl: 'https://www.tiktok.com/@arch_dev/video/9002',
      downloadUrl: 'https://cdn.example.com/9002.mp4',
      rawJson: '{}',
      extractedAt: new Date(),
    });
    await itemRepo.markDownloaded('tiktok', '9002', [filename]);

    writeManifestAtomic(tempDir, {
      runId: 'run-test',
      platform: 'tiktok',
      generatedAt: new Date().toISOString(),
      items: [
        {
          itemId: '9002',
          sourceType: 'liked',
          authorUsername: 'arch_dev',
          description: 'Corrupt',
          videoUrl: 'https://www.tiktok.com/@arch_dev/video/9002',
          tempFilenames: [filename],
          suggestedSlug: 'corrupt',
          extractedAt: new Date().toISOString(),
        },
      ],
    });

    await failTempItem({
      tempRootDir: tempDir,
      filename,
      reason: 'No audio track',
      itemRepo,
    });

    assert.equal(fs.existsSync(path.join(tiktokDir, filename)), true);
    const dbItem = await itemRepo.findByTempFilename(filename);
    assert.equal(dbItem?.status, 'failed');
    assert.equal(dbItem?.errorMessage, 'No audio track');
    assert.equal(readManifest(tempDir, 'tiktok')?.items.length, 0);
  });

  it('cleans up multi-image Instagram carousel files as a unit', async () => {
    const tempDir = path.join(tmpRoot, 'temp');
    const files = [
      'INSTAGRAM-IG_CAR_1-carousel-1.jpg',
      'INSTAGRAM-IG_CAR_1-carousel-2.webp',
    ];
    const igDir = path.join(tempDir, 'instagram');
    fs.mkdirSync(igDir, { recursive: true });
    for (const f of files) {
      fs.writeFileSync(path.join(igDir, f), 'img-bytes');
    }

    await itemRepo.upsertExtractedItem({
      platform: 'instagram',
      sourceType: 'saved',
      itemId: 'IG_CAR_1',
      authorUsername: 'unknown',
      description: 'Carousel',
      videoUrl: 'https://www.instagram.com/p/IG_CAR_1/',
      downloadUrl: '',
      rawJson: '{}',
      extractedAt: new Date(),
    });
    await itemRepo.markDownloaded('instagram', 'IG_CAR_1', files);

    writeManifestAtomic(tempDir, {
      runId: 'run-ig',
      platform: 'instagram',
      generatedAt: new Date().toISOString(),
      items: [
        {
          itemId: 'IG_CAR_1',
          sourceType: 'saved',
          authorUsername: 'unknown',
          description: 'Carousel',
          videoUrl: 'https://www.instagram.com/p/IG_CAR_1/',
          tempFilenames: files,
          suggestedSlug: 'carousel',
          extractedAt: new Date().toISOString(),
        },
      ],
    });

    const result = await cleanupTempItem({ tempRootDir: tempDir, filename: files[0], itemRepo });
    assert.equal(result.deletedFiles.length, 2);
    for (const f of files) {
      assert.equal(fs.existsSync(path.join(igDir, f)), false);
    }
    const manifest = readManifest(tempDir, 'instagram');
    assert.equal(manifest?.items.length, 0);
  });
});
