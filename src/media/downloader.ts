import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext } from 'playwright';
import type { ExtractedItem } from '../domain/types.js';
import { buildTempFilename, resolveSafeTempPath } from '../shared/guardrails.js';

export interface DownloadResult {
  tempFilename: string;
  filePath: string;
  bytes: number;
}

export async function downloadMediaItem(params: {
  request: APIRequestContext;
  tempRootDir: string;
  item: ExtractedItem;
}): Promise<DownloadResult> {
  const tempFilename = buildTempFilename(
    params.item.platform,
    params.item.itemId,
    params.item.description || params.item.authorUsername,
    'mp4',
  );

  const { platformDir, filePath } = resolveSafeTempPath(params.tempRootDir, tempFilename);
  fs.mkdirSync(platformDir, { recursive: true });

  const response = await params.request.get(params.item.downloadUrl, {
    headers: {
      referer: 'https://www.tiktok.com/',
    },
  });

  if (!response.ok()) {
    throw new Error(
      `Failed to download media ${params.item.itemId}: HTTP ${response.status()}`,
    );
  }

  const buffer = await response.body();
  const partPath = `${filePath}.part`;
  fs.writeFileSync(partPath, buffer);
  fs.renameSync(partPath, filePath);

  return {
    tempFilename,
    filePath: path.resolve(filePath),
    bytes: buffer.byteLength,
  };
}
