import type { RawPlatformItem, ScrapedInstagramPost, SourceType } from './platform';

export interface TikTokBatchPayload {
  itemList?: RawPlatformItem[];
  hasMore?: boolean;
}

export interface TikTokApiBatchWindowMessage {
  source: 'social-extractor-page';
  type: 'TIKTOK_API_BATCH';
  sourceType: SourceType;
  payload: unknown;
}

export type ExtensionMessage =
  | { type: 'STOP_TAB_SYNC' }
  | { type: 'CHECK_AUTH' }
  | { type: 'ANTI_BOT_CHECK' }
  | { type: 'SCROLL_TAB'; sourceType: SourceType; maxScrolls?: number }
  | { type: 'SCRAPE_INSTAGRAM_SAVED'; maxScrolls?: number }
  | { type: 'TIKTOK_API_BATCH'; sourceType: SourceType; payload?: TikTokBatchPayload }
  | { type: 'INSTAGRAM_SAVED_BATCH'; sourceType: 'saved'; itemList?: ScrapedInstagramPost[] }
  | { type: 'SYNC_NOW'; username?: string }
  | { type: 'SYNC_INSTAGRAM_SAVED'; username?: string }
  | { type: 'SET_AUTO_SYNC'; enabled: boolean };

export interface AuthCheckResponse {
  loggedIn?: boolean;
}

export interface AntiBotCheckResponse {
  botCheck?: boolean;
}
