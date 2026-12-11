import type { SourceType, TikTokApiBatchWindowMessage } from '../types';

const FAVORITE_PATH = '/api/favorite/item_list/';
const COLLECT_PATH = '/api/user/collect/item_list/';

export function isTikTokLoggedOut(): boolean {
  return Boolean(document.querySelector('[data-e2e="top-login-button"]'));
}

export function detectTikTokSourceType(url: string): SourceType | null {
  if (url.includes(FAVORITE_PATH)) return 'liked';
  if (url.includes(COLLECT_PATH)) return 'saved';
  return null;
}

export function emitTikTokBatch(sourceType: SourceType, payload: unknown): void {
  const message: TikTokApiBatchWindowMessage = {
    source: 'social-extractor-page',
    type: 'TIKTOK_API_BATCH',
    sourceType,
    payload,
  };
  window.postMessage(message, '*');
}
