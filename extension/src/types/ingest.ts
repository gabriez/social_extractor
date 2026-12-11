import type { Platform, RawPlatformItem, SourceType } from './platform';

export interface IngestSyncSummary {
  status: string;
  platform?: Platform;
  pendingCount?: number;
  itemsFound?: number;
  itemsDownloaded?: number;
  message?: string;
}

export interface ProcessBatchParams {
  platform: Platform;
  sourceType: SourceType;
  itemList: RawPlatformItem[];
  hasMore?: boolean;
  tabId?: number;
}

export interface BatchProcessResult {
  stop: boolean;
}

export interface SyncResult {
  status: string;
  message: string;
}

export interface CheckKnownResponse {
  allKnown?: boolean;
}
