import type { Platform, RawPlatformItem, SourceType } from '../types';

export function sourceKey(platform: Platform, sourceType: SourceType): string {
  return `${platform}:${sourceType}`;
}

export function latestItemCacheKey(platform: Platform, sourceType: SourceType): string {
  return `latestItemId:${platform}:${sourceType}`;
}

export function extractItemId(item: RawPlatformItem): string {
  if (typeof item.itemId === 'string' && item.itemId.trim()) {
    return item.itemId.trim();
  }
  if (item.id !== undefined) {
    return String(item.id).trim();
  }
  return '';
}

export function normalizeUsername(username: string): string {
  return username.replace(/^@/, '').trim();
}
