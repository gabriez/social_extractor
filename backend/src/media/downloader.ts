import axios from 'axios';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { APIRequestContext } from 'playwright';
import type { ExtractedItem } from '../domain/types.js';
import { buildTempFilename, resolveSafeTempPath } from '../shared/guardrails.js';

const execFileAsync = promisify(execFile);

export interface DownloadResult {
  tempFilename: string;
  filePath: string;
  bytes: number;
  method?: 'yt-dlp' | 'axios' | 'playwright';
}

export type ExecFileFn = (
  file: string,
  args: string[],
  options: { timeout: number },
) => Promise<{ stdout: string; stderr: string }>;

export type AxiosGetFn = (
  url: string,
  config: {
    responseType: 'arraybuffer';
    timeout: number;
    headers: Record<string, string>;
  },
) => Promise<{ status: number; data: ArrayBuffer }>;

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
    method: 'playwright',
  };
}

export async function downloadMediaWithYtDlp(params: {
  tempRootDir: string;
  item: ExtractedItem;
  cookieHeader?: string;
  ytDlpPath?: string;
  execFileFn?: ExecFileFn;
}): Promise<DownloadResult> {
  const tempFilename = buildTempFilename(
    params.item.platform,
    params.item.itemId,
    params.item.description || params.item.authorUsername,
    'mp4',
  );

  const { platformDir, filePath } = resolveSafeTempPath(params.tempRootDir, tempFilename);
  fs.mkdirSync(platformDir, { recursive: true });

  const partPath = `${filePath}.part`;
  const tmpOutputPath = filePath.replace(/\.mp4$/, '.tmp.mp4');
  const binary = params.ytDlpPath || process.env.YT_DLP_PATH || 'yt-dlp';
  const runner: ExecFileFn =
    params.execFileFn ??
    ((file, args, options) => execFileAsync(file, args, options));

  const referer =
    params.item.platform === 'instagram'
      ? 'https://www.instagram.com/'
      : 'https://www.tiktok.com/';

  const args = [
    '--no-playlist',
    '--no-part',
    '--format',
    'mp4/best',
    '--merge-output-format',
    'mp4',
    '--output',
    tmpOutputPath,
    '--add-header',
    `Referer:${referer}`,
  ];

  // if (params.cookieHeader) {
  //   args.push('--add-header', `Cookie:${params.cookieHeader}`);
  // }

  args.push(params.item.videoUrl);

  try {
    await runner(binary, args, { timeout: 60_000 });
    const producedPath = fs.existsSync(tmpOutputPath)
      ? tmpOutputPath
      : fs.existsSync(partPath)
        ? partPath
        : fs.existsSync(filePath)
          ? filePath
          : null;

    if (!producedPath) {
      throw new Error(`yt-dlp completed without producing "${tmpOutputPath}"`);
    }
    const stat = fs.statSync(producedPath);
    if (stat.size === 0) {
      throw new Error(`yt-dlp produced an empty file for ${params.item.itemId}`);
    }
    if (producedPath !== filePath) {
      fs.renameSync(producedPath, filePath);
    }
    return {
      tempFilename,
      filePath: path.resolve(filePath),
      bytes: stat.size,
      method: 'yt-dlp',
    };
  } catch (err) {
    if (fs.existsSync(tmpOutputPath)) {
      fs.rmSync(tmpOutputPath, { force: true });
    }
    if (fs.existsSync(partPath)) {
      fs.rmSync(partPath, { force: true });
    }
    throw err;
  }
}

export async function downloadMediaWithAxios(params: {
  tempRootDir: string;
  item: ExtractedItem;
  cookieHeader?: string;
  axiosGetFn?: AxiosGetFn;
}): Promise<DownloadResult> {
  const tempFilename = buildTempFilename(
    params.item.platform,
    params.item.itemId,
    params.item.description || params.item.authorUsername,
    'mp4',
  );

  const { platformDir, filePath } = resolveSafeTempPath(params.tempRootDir, tempFilename);
  fs.mkdirSync(platformDir, { recursive: true });

  const headers: Record<string, string> = {
    referer: 'https://www.tiktok.com/',
    'user-agent':
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };
  if (params.cookieHeader) {
    headers.cookie = params.cookieHeader;
  }

  const getFn: AxiosGetFn =
    params.axiosGetFn ?? ((url, config) => axios.get<ArrayBuffer>(url, config));

  const response = await getFn(params.item.downloadUrl, {
    responseType: 'arraybuffer',
    timeout: 30_000,
    headers,
  });

  if (response.status < 200 || response.status >= 300) {
    throw new Error(
      `Failed to download media ${params.item.itemId}: HTTP ${response.status}`,
    );
  }

  const buffer = Buffer.from(response.data);
  const partPath = `${filePath}.part`;
  fs.writeFileSync(partPath, buffer);
  fs.renameSync(partPath, filePath);

  return {
    tempFilename,
    filePath: path.resolve(filePath),
    bytes: buffer.byteLength,
    method: 'axios',
  };
}

export async function downloadMedia(params: {
  tempRootDir: string;
  item: ExtractedItem;
  cookieHeader?: string;
  ytDlpPath?: string;
  execFileFn?: ExecFileFn;
  axiosGetFn?: AxiosGetFn;
}): Promise<DownloadResult> {
  try {
    return await downloadMediaWithYtDlp({
      tempRootDir: params.tempRootDir,
      item: params.item,
      cookieHeader: params.cookieHeader,
      ytDlpPath: params.ytDlpPath,
      execFileFn: params.execFileFn,
    });
  } catch (err) {
    if (params.item.platform === 'instagram' || !params.item.downloadUrl) {
      throw err;
    }
    return downloadMediaWithAxios({
      tempRootDir: params.tempRootDir,
      item: params.item,
      cookieHeader: params.cookieHeader,
      axiosGetFn: params.axiosGetFn,
    });
  }
}
