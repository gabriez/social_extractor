import type { ExtractedItem, SourceType } from '../../domain/types.js';

export interface TikTokApiRawItem {
  id?: string | number;
  desc?: string;
  author?: {
    uniqueId?: string;
  };
  video?: {
    downloadAddr?: string;
    playAddr?: string;
  };
}

export interface TikTokApiResponse {
  statusCode?: number;
  hasMore?: boolean;
  itemList?: TikTokApiRawItem[];
}

export interface ParsedTikTokBatch {
  items: ExtractedItem[];
  hasMore: boolean;
  privacyBlocked: boolean;
}

export function parseTikTokResponse(
  payload: TikTokApiResponse,
  sourceType: SourceType,
  now: Date = new Date(),
): ParsedTikTokBatch {
  if (payload.statusCode === 10222) {
    return { items: [], hasMore: false, privacyBlocked: true };
  }

  const rawList = Array.isArray(payload.itemList) ? payload.itemList : [];
  const items: ExtractedItem[] = [];

  for (const raw of rawList) {
    const itemId = raw.id !== undefined ? String(raw.id).trim() : '';
    const authorUsername = raw.author?.uniqueId?.trim() ?? '';
    const downloadUrl = raw.video?.downloadAddr?.trim() || raw.video?.playAddr?.trim() || '';

    if (!itemId || !authorUsername || !downloadUrl) {
      continue;
    }

    items.push({
      platform: 'tiktok',
      sourceType,
      itemId,
      authorUsername,
      description: (raw.desc ?? '').trim(),
      videoUrl: `https://www.tiktok.com/@${authorUsername}/video/${itemId}`,
      downloadUrl,
      rawJson: JSON.stringify(raw),
      extractedAt: now,
    });
  }

  return {
    items,
    hasMore: Boolean(payload.hasMore),
    privacyBlocked: false,
  };
}
