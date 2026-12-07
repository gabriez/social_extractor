import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { ExtractedItem } from '../src/domain/types.js';
import {
  downloadMedia,
  downloadMediaWithAxios,
  downloadMediaWithYtDlp,
} from '../src/media/downloader.js';

function makeSampleItem(id = '7348291042'): ExtractedItem {
  return {
    platform: 'tiktok',
    sourceType: 'saved',
    itemId: id,
    authorUsername: 'dev_creator',
    description: 'Clean Architecture',
    videoUrl: `https://www.tiktok.com/@dev_creator/video/${id}`,
    downloadUrl: `https://cdn.example.com/${id}.mp4`,
    rawJson: '{}',
    extractedAt: new Date(),
  };
}

describe('Media downloader (yt-dlp primary + axios fallback)', () => {
  let tmpRoot: string;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'downloader-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('downloads via yt-dlp atomically (.part -> .mp4)', async () => {
    let capturedArgs: string[] = [];
    const result = await downloadMediaWithYtDlp({
      tempRootDir: tmpRoot,
      item: makeSampleItem(),
      cookieHeader: 'sessionid=abc',
      execFileFn: async (_file, args) => {
        capturedArgs = args;
        const outputIdx = args.indexOf('--output');
        const partPath = args[outputIdx + 1];
        fs.writeFileSync(partPath, 'yt-dlp-video-bytes');
        return { stdout: '', stderr: '' };
      },
    });

    assert.equal(result.method, 'yt-dlp');
    assert.deepEqual(result.tempFilenames, ['TIKTOK-7348291042-clean-architecture.mp4']);
    assert.equal(fs.existsSync(result.filePaths[0]), true);
    assert.equal(fs.existsSync(`${result.filePaths[0]}.part`), false);
    assert.ok(capturedArgs.includes('https://www.tiktok.com/@dev_creator/video/7348291042'));
    assert.ok(capturedArgs.includes('Cookie:sessionid=abc'));
  });

  it('downloads via axios atomically (.part -> .mp4)', async () => {
    const payload = new TextEncoder().encode('axios-video-bytes').buffer;
    const result = await downloadMediaWithAxios({
      tempRootDir: tmpRoot,
      item: makeSampleItem('7348291043'),
      cookieHeader: 'sessionid=xyz',
      axiosGetFn: async (_url, config) => {
        assert.equal(config.headers.cookie, 'sessionid=xyz');
        assert.equal(config.responseType, 'arraybuffer');
        return { status: 200, data: payload };
      },
    });

    assert.equal(result.method, 'axios');
    assert.equal(result.bytes, payload.byteLength);
    assert.equal(fs.existsSync(result.filePaths[0]), true);
  });

  it('falls back to axios when yt-dlp fails', async () => {
    const payload = new TextEncoder().encode('fallback-bytes').buffer;
    const result = await downloadMedia({
      tempRootDir: tmpRoot,
      item: makeSampleItem('7348291044'),
      execFileFn: async () => {
        throw new Error('yt-dlp failed');
      },
      axiosGetFn: async () => ({ status: 200, data: payload }),
    });

    assert.equal(result.method, 'axios');
    assert.equal(fs.existsSync(result.filePaths[0]), true);
  });

  it('uses Instagram Referer and falls back to gallery-dl (never axios) for instagram items', async () => {
    let axiosCalled = false;
    let capturedYtDlpArgs: string[] = [];

    const igItem: ExtractedItem = {
      platform: 'instagram',
      sourceType: 'saved',
      itemId: 'REEL_999',
      authorUsername: 'unknown',
      description: 'IG Reel',
      videoUrl: 'https://www.instagram.com/reel/REEL_999/',
      downloadUrl: '',
      rawJson: '{}',
      extractedAt: new Date(),
    };

    const okResult = await downloadMedia({
      tempRootDir: tmpRoot,
      item: igItem,
      cookieHeader: 'sessionid=ig_cookie',
      execFileFn: async (_file, args) => {
        capturedYtDlpArgs = args;
        const outputIdx = args.indexOf('--output');
        fs.writeFileSync(args[outputIdx + 1], 'ig-video-bytes');
        return { stdout: '', stderr: '' };
      },
      axiosGetFn: async () => {
        axiosCalled = true;
        throw new Error('Should not be called');
      },
    });

    assert.equal(okResult.method, 'yt-dlp');
    assert.deepEqual(okResult.tempFilenames, ['INSTAGRAM-REEL_999-ig-reel.mp4']);
    assert.ok(capturedYtDlpArgs.includes('Referer:https://www.instagram.com/'));
    assert.equal(axiosCalled, false);

    const carouselResult = await downloadMedia({
      tempRootDir: tmpRoot,
      item: {
        ...igItem,
        itemId: 'POST_CAR',
        description: 'IG Carousel',
        videoUrl: 'https://www.instagram.com/p/POST_CAR/',
      },
      cookieHeader: 'sessionid=ig_cookie',
      execFileFn: async (file, args) => {
        if (file === 'yt-dlp') {
          throw new Error('No video formats found!');
        }
        const dirIdx = args.indexOf('--directory');
        const stagingDir = args[dirIdx + 1];
        fs.writeFileSync(path.join(stagingDir, '01.jpg'), 'img-1');
        fs.writeFileSync(path.join(stagingDir, '02.png'), 'img-2');
        return { stdout: '', stderr: '' };
      },
      axiosGetFn: async () => {
        axiosCalled = true;
        return { status: 200, data: new ArrayBuffer(4) };
      },
    });

    assert.equal(carouselResult.method, 'gallery-dl');
    assert.deepEqual(carouselResult.tempFilenames, [
      'INSTAGRAM-POST_CAR-ig-carousel-1.jpg',
      'INSTAGRAM-POST_CAR-ig-carousel-2.png',
    ]);
    assert.equal(fs.existsSync(carouselResult.filePaths[0]), true);
    assert.equal(fs.existsSync(carouselResult.filePaths[1]), true);
    assert.equal(axiosCalled, false);
  });
});
