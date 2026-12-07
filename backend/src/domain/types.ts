export type Platform = 'tiktok' | 'instagram';

export type SourceType = 'liked' | 'saved';

export type ItemStatus = 'extracted' | 'downloaded' | 'processed' | 'failed';

export type RunStatus = 'running' | 'completed' | 'auth_required' | 'failed';

export interface ExtractedItem {
  platform: Platform;
  sourceType: SourceType;
  itemId: string;
  authorUsername: string;
  description: string;
  videoUrl: string;
  downloadUrl: string;
  rawJson: string;
  extractedAt: Date;
}

export interface ManifestItem {
  itemId: string;
  sourceType: SourceType;
  authorUsername: string;
  description: string;
  videoUrl: string;
  tempFilenames: string[];
  suggestedSlug: string;
  extractedAt: string;
}

export interface TempManifest {
  runId: string;
  platform: Platform;
  generatedAt: string;
  items: ManifestItem[];
}
