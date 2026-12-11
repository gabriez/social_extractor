import fs from 'node:fs';
import path from 'node:path';
import { isValidCategory, toSlug, type Category } from '../domain/taxonomy.js';
import type { Platform } from '../domain/types.js';

export type TempMediaExtension = 'mp4' | 'webm' | 'mov' | 'jpg' | 'jpeg' | 'png' | 'webp';

export const TEMP_FILENAME_REGEX =
  /^(TIKTOK|INSTAGRAM)-([a-zA-Z0-9_]+)-([a-zA-Z0-9_-]+)\.(mp4|webm|mov|jpg|jpeg|png|webp)$/;

export interface ParsedTempFilename {
  platform: Platform;
  itemId: string;
  titleSlug: string;
  extension: TempMediaExtension;
}

export function parseTempFilename(filename: string): ParsedTempFilename {
  if (path.basename(filename) !== filename) {
    throw new Error(`Filename must not contain path separators: "${filename}"`);
  }

  const match = TEMP_FILENAME_REGEX.exec(filename);
  if (!match) {
    throw new Error(
      `Invalid temp filename "${filename}". Expected <SOCIALMEDIA>-<id>-<title>.<ext>`,
    );
  }

  const [, rawPlatform, itemId, titleSlug, extension] = match;
  return {
    platform: rawPlatform.toLowerCase() as Platform,
    itemId,
    titleSlug,
    extension: extension as TempMediaExtension,
  };
}

export function buildTempFilename(
  platform: Platform,
  itemId: string,
  description: string,
  extension: TempMediaExtension = 'mp4',
  carouselIndex?: number,
): string {
  const safeId = itemId.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeId) {
    throw new Error(`Invalid itemId for temp filename: "${itemId}"`);
  }

  const baseSlug = toSlug(description, carouselIndex !== undefined ? 42 : 48);
  const slug = carouselIndex !== undefined ? `${baseSlug}-${carouselIndex}` : baseSlug;
  const candidate = `${platform.toUpperCase()}-${safeId}-${slug}.${extension}`;
  parseTempFilename(candidate);
  return candidate;
}

export function resolveSafeTempPath(tempRootDir: string, filename: string): {
  parsed: ParsedTempFilename;
  platformDir: string;
  filePath: string;
} {
  const parsed = parseTempFilename(filename);
  const platformDir = path.resolve(tempRootDir, parsed.platform);
  const candidatePath = path.resolve(platformDir, filename);

  const relative = path.relative(platformDir, candidatePath);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative !== filename) {
    throw new Error(`Path traversal detected for filename "${filename}"`);
  }

  if (fs.existsSync(candidatePath)) {
    const realPlatformDir = fs.realpathSync(platformDir);
    const realFilePath = fs.realpathSync(candidatePath);
    const realRelative = path.relative(realPlatformDir, realFilePath);
    if (realRelative.startsWith('..') || path.isAbsolute(realRelative)) {
      throw new Error(`Symlink escape detected for filename "${filename}"`);
    }
  }

  return { parsed, platformDir, filePath: candidatePath };
}

export function buildNotePath(
  vaultRootDir: string,
  platform: Platform,
  category: string,
  name: string,
  itemId: string,
): { category: Category; noteFilename: string; notePath: string } {
  if (!isValidCategory(category)) {
    throw new Error(`Invalid category "${category}"`);
  }

  const safeId = itemId.replace(/[^a-zA-Z0-9_]/g, '');
  if (!safeId) {
    throw new Error(`Invalid itemId "${itemId}"`);
  }

  const slug = toSlug(name, 64);
  const noteFilename = `${slug}-${safeId}.md`;
  const categoryDir = path.resolve(vaultRootDir, platform, category);
  const notePath = path.resolve(categoryDir, noteFilename);

  const relative = path.relative(categoryDir, notePath);
  if (relative.startsWith('..') || path.isAbsolute(relative) || relative !== noteFilename) {
    throw new Error(`Invalid resolved note path for "${noteFilename}"`);
  }

  return { category, noteFilename, notePath };
}

export function writeNoteExclusive(notePath: string, content: string): void {
  fs.mkdirSync(path.dirname(notePath), { recursive: true });
  fs.writeFileSync(notePath, content, { encoding: 'utf8', flag: 'wx' });
}
