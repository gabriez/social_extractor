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
    assert.equal(result.tempFilename, 'TIKTOK-7348291042-clean-architecture.mp4');
    assert.equal(fs.existsSync(result.filePath), true);
    assert.equal(fs.existsSync(`${result.filePath}.part`), false);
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
    assert.equal(fs.existsSync(result.filePath), true);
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
    assert.equal(fs.existsSync(result.filePath), true);
  });
});
