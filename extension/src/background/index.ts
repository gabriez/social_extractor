import { Storage } from '@plasmohq/storage';
import type {
  AntiBotCheckResponse,
  AuthCheckResponse,
  BatchProcessResult,
  CheckKnownResponse,
  IngestSyncSummary,
  Platform,
  ProcessBatchParams,
  SyncResult,
} from '../types';
import { postJson } from '../utils/api';
import {
  getCookieHeaderForDomain,
  openOrReuseTab,
  stopTabSync,
  waitForTabLoad,
} from '../utils/chrome';
import {
  extractItemId,
  latestItemCacheKey,
  normalizeUsername,
  sourceKey,
} from '../utils/sync';

const ALARM_NAME = 'social-extractor-periodic-sync';
const BATCH_SIZE = 6;
const MAX_BATCHES_PER_SOURCE = 3;

const storage = new Storage();
const batchCounts: Record<string, number> = {};
const runHeadItemId: Record<string, string | null> = {};

async function processPlatformBatch(params: ProcessBatchParams): Promise<BatchProcessResult> {
  const { platform, sourceType, hasMore, tabId } = params;
  const key = sourceKey(platform, sourceType);
  const currentCount = batchCounts[key] ?? 0;

  if (currentCount >= MAX_BATCHES_PER_SOURCE) {
    await stopTabSync(tabId);
    return { stop: true };
  }

  const rawList = Array.isArray(params.itemList) ? params.itemList : [];
  if (rawList.length === 0) {
    return { stop: false };
  }

  const firstId = extractItemId(rawList[0]);
  if (!runHeadItemId[key] && firstId) {
    runHeadItemId[key] = firstId;
  }

  const cachedLatestId = (await storage.get<string>(latestItemCacheKey(platform, sourceType)))?.trim();
  let hitCachedLatest = false;
  let itemsToProcess = rawList;

  console.log(`Cached latest item ID for ${key}: ${cachedLatestId}`);
  if (cachedLatestId) {
    const cachedIndex = rawList.findIndex((item) => extractItemId(item) === cachedLatestId);
    if (cachedIndex !== -1) {
      hitCachedLatest = true;
      itemsToProcess = rawList.slice(0, cachedIndex);
    }
  }

  if (itemsToProcess.length === 0) {
    if (runHeadItemId[key]) {
      await storage.set(latestItemCacheKey(platform, sourceType), runHeadItemId[key]);
    }
    await stopTabSync(tabId);
    return { stop: true };
  }

  const domain = platform === 'instagram' ? '.instagram.com' : '.tiktok.com';
  const cookieHeader = await getCookieHeaderForDomain(domain);

  for (let i = 0; i < itemsToProcess.length; i += BATCH_SIZE) {
    if ((batchCounts[key] ?? 0) >= MAX_BATCHES_PER_SOURCE) {
      break;
    }

    const chunk = itemsToProcess.slice(i, i + BATCH_SIZE);
    batchCounts[key] = (batchCounts[key] ?? 0) + 1;

    const itemIds = chunk.map(extractItemId).filter(Boolean);

    if (itemIds.length > 0) {
      const check = await postJson<CheckKnownResponse>(
        `/api/v1/platforms/${platform}/check-known`,
        { itemIds },
      );
      if (check?.allKnown) {
        if (runHeadItemId[key]) {
          await storage.set(latestItemCacheKey(platform, sourceType), runHeadItemId[key]);
        }
        await stopTabSync(tabId);
        return { stop: true };
      }
    }

    const ingestResult = await postJson<IngestSyncSummary>(
      `/api/v1/platforms/${platform}/ingest`,
      {
        sourceType,
        cookieHeader,
        itemList: chunk,
      },
    );

    if (runHeadItemId[key]) {
      await storage.set(latestItemCacheKey(platform, sourceType), runHeadItemId[key]);
    }

    await storage.set('lastSyncAt', new Date().toISOString());
    await storage.set('lastSyncResult', ingestResult);
  }

  const shouldStop =
    hitCachedLatest ||
    (batchCounts[key] ?? 0) >= MAX_BATCHES_PER_SOURCE ||
    hasMore === false;

  if (shouldStop) {
    await stopTabSync(tabId);
    return { stop: true };
  }

  return { stop: false };
}

async function prepareAuthenticatedTab(options: {
  platform: Platform;
  platformLabel: string;
  storageKey: string;
  urlPattern: string;
  buildUrl: (username: string) => string;
  usernameOverride?: string;
}): Promise<{ tabId: number } | { error: SyncResult }> {
  const { platform, platformLabel, storageKey, urlPattern, buildUrl, usernameOverride } = options;
  const storedUsername = (await storage.get<string>(storageKey)) ?? '';
  const username = normalizeUsername(usernameOverride ?? storedUsername);

  if (!username) {
    return { error: { status: 'error', message: `Set your ${platformLabel} username first.` } };
  }

  const tabId = await openOrReuseTab(urlPattern, buildUrl(username));
  if (tabId === null) {
    return { error: { status: 'error', message: `Could not open ${platformLabel} tab.` } };
  }

  await waitForTabLoad(tabId);
  const authCheck = (await chrome.tabs
    .sendMessage(tabId, { type: 'CHECK_AUTH' })
    .catch(() => null)) as AuthCheckResponse | null;

  if (authCheck && authCheck.loggedIn === false) {
    await postJson(`/api/v1/platforms/${platform}/auth-required`, {
      reason: `${platformLabel} session is logged out in Chrome.`,
    }).catch(() => {});
    return {
      error: { status: 'auth_required', message: `Please log into ${platformLabel} in Chrome first.` },
    };
  }

  return { tabId };
}

async function runTikTokSync(usernameOverride?: string): Promise<SyncResult> {
  batchCounts[sourceKey('tiktok', 'liked')] = 0;
  batchCounts[sourceKey('tiktok', 'saved')] = 0;
  runHeadItemId[sourceKey('tiktok', 'liked')] = null;
  runHeadItemId[sourceKey('tiktok', 'saved')] = null;

  const prep = await prepareAuthenticatedTab({
    platform: 'tiktok',
    platformLabel: 'TikTok',
    storageKey: 'tiktokUsername',
    urlPattern: 'https://www.tiktok.com/*',
    buildUrl: (username) => `https://www.tiktok.com/@${username}`,
    usernameOverride,
  });
  if ('error' in prep) {
    return prep.error;
  }

  const { tabId } = prep;
  const antiBot = (await chrome.tabs
    .sendMessage(tabId, { type: 'ANTI_BOT_CHECK' })
    .catch(() => null)) as AntiBotCheckResponse | null;
  console.log('TikTok anti-bot check result:', antiBot);

  if (antiBot?.botCheck) {
    return { status: 'error', message: 'TikTok anti-bot. Please try again.' };
  }

  await chrome.tabs.sendMessage(tabId, {
    type: 'SCROLL_TAB',
    sourceType: 'liked',
    maxScrolls: 3,
  });
  await chrome.tabs.sendMessage(tabId, {
    type: 'SCROLL_TAB',
    sourceType: 'saved',
    maxScrolls: 3,
  });

  return { status: 'ok', message: 'TikTok sync completed.' };
}

async function runInstagramSavedSync(usernameOverride?: string): Promise<SyncResult> {
  batchCounts[sourceKey('instagram', 'saved')] = 0;
  runHeadItemId[sourceKey('instagram', 'saved')] = null;

  const prep = await prepareAuthenticatedTab({
    platform: 'instagram',
    platformLabel: 'Instagram',
    storageKey: 'instagramUsername',
    urlPattern: 'https://www.instagram.com/*',
    buildUrl: (username) => `https://www.instagram.com/${username}/saved/all-posts/`,
    usernameOverride,
  });
  if ('error' in prep) {
    return prep.error;
  }

  await chrome.tabs.sendMessage(prep.tabId, {
    type: 'SCRAPE_INSTAGRAM_SAVED',
    maxScrolls: 15,
  });

  return { status: 'ok', message: 'Instagram saved sync completed.' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'TIKTOK_API_BATCH') {
    processPlatformBatch({
      platform: 'tiktok',
      sourceType: message.sourceType,
      itemList: message.payload?.itemList ?? [],
      hasMore: message.payload?.hasMore,
      tabId: sender.tab?.id,
    }).catch((err) => {
      console.error('Failed to process TikTok batch:', err);
    });
    return;
  }

  if (message?.type === 'INSTAGRAM_SAVED_BATCH') {
    processPlatformBatch({
      platform: 'instagram',
      sourceType: 'saved',
      itemList: message.itemList ?? [],
      tabId: sender.tab?.id,
    })
      .then((res) => sendResponse(res))
      .catch((err) => {
        console.error('Failed to process Instagram batch:', err);
        sendResponse({ stop: false });
      });
    return true;
  }

  if (message?.type === 'SYNC_NOW') {
    runTikTokSync(message.username)
      .then((res) => sendResponse(res))
      .catch((err: unknown) =>
        sendResponse({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message?.type === 'SYNC_INSTAGRAM_SAVED') {
    runInstagramSavedSync(message.username)
      .then((res) => sendResponse(res))
      .catch((err: unknown) =>
        sendResponse({
          status: 'error',
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    return true;
  }

  if (message?.type === 'SET_AUTO_SYNC') {
    (async () => {
      if (message.enabled) {
        chrome.alarms.create(ALARM_NAME, { periodInMinutes: 120 });
      } else {
        await chrome.alarms.clear(ALARM_NAME);
      }
      await storage.set('autoSyncEnabled', Boolean(message.enabled));
      sendResponse({ ok: true });
    })();
    return true;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    (async () => {
      const tiktokUser = (await storage.get<string>('tiktokUsername')) ?? '';
      if (tiktokUser.trim()) {
        await runTikTokSync().catch((err) => console.error('Scheduled TikTok sync failed:', err));
      }
      const igUser = (await storage.get<string>('instagramUsername')) ?? '';
      if (igUser.trim()) {
        await runInstagramSavedSync().catch((err) =>
          console.error('Scheduled Instagram sync failed:', err),
        );
      }
    })();
  }
});
