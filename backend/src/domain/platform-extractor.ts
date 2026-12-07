import type { ExtractedItem, Platform } from './types.js';

export interface ExtractContext {
  runId: string;
  hasAllItemIds: (platform: Platform, itemIds: string[]) => Promise<boolean>;
}

export interface ExtractResult {
  status: 'ok' | 'auth_required';
  reason?: string;
  items: ExtractedItem[];
}

export interface PlatformExtractor {
  readonly platform: Platform;
  extract(context: ExtractContext): Promise<ExtractResult>;
}
