import type { BrowserContext, Page, Response } from 'playwright';
import type {
  ExtractContext,
  ExtractResult,
  PlatformExtractor,
} from '../../domain/platform-extractor.js';
import type { ExtractedItem, SourceType } from '../../domain/types.js';
import type { AuditLogger } from '../../shared/audit-logger.js';
import { parseTikTokResponse, type TikTokApiResponse } from './parser.js';
import { ensureTikTokSession } from './session.js';

export interface TikTokExtractorConfig {
  username: string;
  email: string;
  password: string;
  otpTimeoutMs: number;
  maxScrollsPerTab?: number;
  logger: AuditLogger;
}

const TAB_CONFIG: Array<{
  sourceType: SourceType;
  endpointFragment: string;
  selectors: string[];
}> = [
  {
    sourceType: 'liked',
    endpointFragment: '/api/favorite/item_list/',
    selectors: [
      '[data-e2e="liked-tab"]',
      'p[data-e2e="liked-tab"]',
      'text=/^(Liked|Me gusta)$/i',
    ],
  },
  {
    sourceType: 'saved',
    endpointFragment: '/api/user/collect/item_list/',
    selectors: [
      '[data-e2e="favorites-tab"]',
      'p[data-e2e="favorites-tab"]',
      'text=/^(Favorites|Favoritos)$/i',
    ],
  },
];

export class TikTokExtractor implements PlatformExtractor {
  readonly platform = 'tiktok' as const;
  private readonly context: BrowserContext;
  private readonly config: TikTokExtractorConfig;

  constructor(context: BrowserContext, config: TikTokExtractorConfig) {
    this.context = context;
    this.config = config;
  }

  async extract(extractContext: ExtractContext): Promise<ExtractResult> {
    const page = this.context.pages()[0] ?? (await this.context.newPage());

    const auth = await ensureTikTokSession(page, {
      email: this.config.email,
      password: this.config.password,
      otpTimeoutMs: this.config.otpTimeoutMs,
      logger: this.config.logger,
    });

    if (auth.status === 'auth_required') {
      return {
        status: 'auth_required',
        reason: auth.reason,
        items: [],
      };
    }

    const username = this.config.username || (await this.resolveLoggedInUsername(page));
    if (!username) {
      throw new Error(
        'Could not determine TIKTOK_USERNAME. Set TIKTOK_USERNAME in .env or ensure profile link is visible.',
      );
    }

    const collected = new Map<string, ExtractedItem>();
    const maxScrolls = this.config.maxScrollsPerTab ?? 25;

    await page.goto(`https://www.tiktok.com/@${username}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForTimeout(2500);

    for (const tab of TAB_CONFIG) {
      let shouldStop = false;
      let batchesReceived = 0;

      const onResponse = async (response: Response) => {
        if (!response.url().includes(tab.endpointFragment) || response.status() !== 200) {
          return;
        }

        try {
          const json = (await response.json()) as TikTokApiResponse;
          const parsed = parseTikTokResponse(json, tab.sourceType);
          batchesReceived += 1;

          if (parsed.privacyBlocked) {
            this.config.logger.warn('tiktok.tab.privacy_blocked', {
              sourceType: tab.sourceType,
            });
            shouldStop = true;
            return;
          }

          for (const item of parsed.items) {
            if (!collected.has(item.itemId)) {
              collected.set(item.itemId, item);
            }
          }

          const batchIds = parsed.items.map((item) => item.itemId);
          if (batchIds.length > 0) {
            const allKnown = await extractContext.hasAllItemIds('tiktok', batchIds);
            if (allKnown) {
              this.config.logger.info('tiktok.tab.early_stop', {
                sourceType: tab.sourceType,
                batchSize: batchIds.length,
              });
              shouldStop = true;
            }
          }

          if (!parsed.hasMore) {
            shouldStop = true;
          }
        } catch (error: unknown) {
          this.config.logger.warn('tiktok.response.parse_failed', {
            sourceType: tab.sourceType,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      };

      page.on('response', onResponse);

      try {
        const clicked = await this.clickFirstVisible(page, tab.selectors);
        if (!clicked) {
          this.config.logger.warn('tiktok.tab.not_found', { sourceType: tab.sourceType });
          continue;
        }

        await page.waitForTimeout(2500);

        for (let scroll = 0; scroll < maxScrolls && !shouldStop; scroll += 1) {
          const previousBatches = batchesReceived;
          await page.evaluate(() => {
            window.scrollBy(0, window.innerHeight * 2);
          });
          await page.waitForTimeout(2000);

          if (scroll > 2 && batchesReceived === previousBatches) {
            break;
          }
        }
      } finally {
        page.off('response', onResponse);
      }
    }

    return {
      status: 'ok',
      items: [...collected.values()],
    };
  }

  private async clickFirstVisible(page: Page, selectors: string[]): Promise<boolean> {
    for (const selector of selectors) {
      const locator = page.locator(selector).first();
      if (await locator.isVisible().catch(() => false)) {
        await locator.click();
        return true;
      }
    }
    return false;
  }

  private async resolveLoggedInUsername(page: Page): Promise<string> {
    const profileLink = page.locator('[data-e2e="nav-profile"]').first();
    const href = await profileLink.getAttribute('href').catch(() => null);
    if (!href) {
      return '';
    }
    const match = /\/@([^/?#]+)/.exec(href);
    return match ? match[1] : '';
  }
}
