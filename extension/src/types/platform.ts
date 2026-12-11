export type Platform = 'tiktok' | 'instagram';

export type SourceType = 'liked' | 'saved';

export interface RawPlatformItem {
  id?: string | number;
  itemId?: string;
}

export interface ScrapedInstagramPost {
  itemId: string;
  postUrl: string;
  href: string;
  description: string;
}
