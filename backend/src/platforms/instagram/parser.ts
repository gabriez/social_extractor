import type { ExtractedItem, SourceType } from '../../domain/types.js';

export interface InstagramRawSavedItem {
  itemId?: string;
  postUrl?: string;
  href?: string;
  authorUsername?: string;
  description?: string;
}

export interface InstagramSavedPayload {
  itemList?: InstagramRawSavedItem[];
}

export interface ParsedInstagramBatch {
  items: ExtractedItem[];
}

const IG_POST_PATH_REGEX = /\/(p|reel|tv)\/([A-Za-z0-9_-]+)/;

export function normalizeInstagramPostUrl(rawUrlOrHref: string): {
  shortcode: string;
  canonicalUrl: string;
} | null {
  const trimmed = rawUrlOrHref.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    const hostMatch = /^https?:\/\/([^/?#]+)/i.exec(trimmed);
    const hostname = hostMatch?.[1]?.toLowerCase() ?? '';
    if (hostname !== 'instagram.com' && !hostname.endsWith('.instagram.com')) {
      return null;
    }
  }

  const match = IG_POST_PATH_REGEX.exec(trimmed);
  if (!match) return null;

  const [, postKind, shortcode] = match;
  return {
    shortcode,
    canonicalUrl: `https://www.instagram.com/${postKind}/${shortcode}/`,
  };
}

export function parseInstagramSavedResponse(
  payload: InstagramSavedPayload,
  sourceType: SourceType = 'saved',
  now: Date = new Date(),
): ParsedInstagramBatch {
  const rawList = Array.isArray(payload.itemList) ? payload.itemList : [];
  const items: ExtractedItem[] = [];
  const seenIds = new Set<string>();

  for (const raw of rawList) {
    const candidateUrl = raw.postUrl ?? raw.href ?? '';
    const normalized = normalizeInstagramPostUrl(candidateUrl);
    const itemId = normalized?.shortcode ?? raw.itemId?.trim() ?? '';

    if (!itemId || !normalized || seenIds.has(itemId)) {
      continue;
    }

    seenIds.add(itemId);

    items.push({
      platform: 'instagram',
      sourceType,
      itemId,
      authorUsername: raw.authorUsername?.trim() || 'unknown',
      description: (raw.description ?? '').trim(),
      videoUrl: normalized.canonicalUrl,
      downloadUrl: '',
      rawJson: JSON.stringify(raw),
      extractedAt: now,
    });
  }

  return { items };
}
