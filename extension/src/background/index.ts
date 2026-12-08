import { Storage } from '@plasmohq/storage';

const INGEST_BASE = 'http://127.0.0.1:3847';
const ALARM_NAME = 'social-extractor-periodic-sync';
const BATCH_SIZE = 6;
const MAX_BATCHES_PER_SOURCE = 3;

type Platform = 'tiktok' | 'instagram';
type SourceType = 'liked' | 'saved';

const storage = new Storage();
const batchCounts: Record<string, number> = {};
const runHeadItemId: Record<string, string | null> = {};

export interface IngestSyncSummary {
  status: string;
  platform?: Platform;
  pendingCount?: number;
  itemsFound?: number;
  itemsDownloaded?: number;
  message?: string;
}

function sourceKey(platform: Platform, sourceType: SourceType): string {
  return `${platform}:${sourceType}`;
}

function latestItemCacheKey(platform: Platform, sourceType: SourceType): string {
  return `latestItemId:${platform}:${sourceType}`;
}

function extractItemId(item: { id?: string | number; itemId?: string }): string {
  if (typeof item.itemId === 'string' && item.itemId.trim()) {
    return item.itemId.trim();
  }
  if (item.id !== undefined) {
    return String(item.id).trim();
  }
  return '';
}

async function getCookieHeaderForDomain(domain: string): Promise<string> {
  const cookies = await chrome.cookies.getAll({ domain });
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${INGEST_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

async function stopTabSync(tabId?: number): Promise<void> {
  if (tabId !== undefined) {
    await chrome.tabs.sendMessage(tabId, { type: 'STOP_TAB_SYNC' }).catch(() => {});
  }
}

async function processPlatformBatch(params: {
  platform: Platform;
  sourceType: SourceType;
  itemList: Array<{ id?: string | number; itemId?: string }>;
  hasMore?: boolean;
  tabId?: number;
}): Promise<{ stop: boolean }> {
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
      const check = await postJson<{ allKnown?: boolean }>(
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

async function openOrReuseTab(urlPattern: string, targetUrl: string): Promise<number | null> {
  const existingTabs = await chrome.tabs.query({ url: urlPattern });
  if (existingTabs[0]?.id !== undefined) {
    await chrome.tabs.update(existingTabs[0].id, { url: targetUrl });
    return existingTabs[0].id;
  }

  const created = await chrome.tabs.create({ url: targetUrl, active: false });
  return created.id ?? null;
}

async function waitForTabLoad(tabId: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 6500));
  await chrome.tabs.sendMessage(tabId, { type: 'CHECK_AUTH' }).catch(() => null);
}

async function runTikTokSync(
  usernameOverride?: string,
): Promise<{ status: string; message: string }> {
  batchCounts[sourceKey('tiktok', 'liked')] = 0;
  batchCounts[sourceKey('tiktok', 'saved')] = 0;
  runHeadItemId[sourceKey('tiktok', 'liked')] = null;
  runHeadItemId[sourceKey('tiktok', 'saved')] = null;

  const storedUsername = (await storage.get<string>('tiktokUsername')) ?? '';
  const username = (usernameOverride ?? storedUsername).replace(/^@/, '').trim();
  if (!username) {
    return { status: 'error', message: 'Set your TikTok username first.' };
  }

  const profileUrl = `https://www.tiktok.com/@${username}`;
  const tabId = await openOrReuseTab('https://www.tiktok.com/*', profileUrl);
  if (tabId === null) {
    return { status: 'error', message: 'Could not open TikTok tab.' };
  }

  await waitForTabLoad(tabId);
  const authCheck = (await chrome.tabs
    .sendMessage(tabId, { type: 'CHECK_AUTH' })
    .catch(() => null)) as { loggedIn?: boolean } | null;

  if (authCheck && authCheck.loggedIn === false) {
    await postJson('/api/v1/platforms/tiktok/auth-required', {
      reason: 'TikTok session is logged out in Chrome.',
    }).catch(() => {});
    return { status: 'auth_required', message: 'Please log into TikTok in Chrome first.' };
  }

  const antiBot = (await chrome.tabs
    .sendMessage(tabId, { type: 'ANTI_BOT_CHECK' })
    .catch(() => null)) as { closedAntiBot?: boolean } | null;

  console.log('TikTok anti-bot check result:', antiBot);

  if (!antiBot?.closedAntiBot) {
    return { status: 'error', message: 'TikTok anti-bot could not was closed. Please try again.' };
  }

  await chrome.tabs.sendMessage(tabId, {
    type: 'SCROLL_TAB',
    sourceType: 'liked',
    maxScrolls: 15,
  });
  await chrome.tabs.sendMessage(tabId, {
    type: 'SCROLL_TAB',
    sourceType: 'saved',
    maxScrolls: 15,
  });

  return { status: 'ok', message: 'TikTok sync completed.' };
}

async function runInstagramSavedSync(
  usernameOverride?: string,
): Promise<{ status: string; message: string }> {
  batchCounts[sourceKey('instagram', 'saved')] = 0;
  runHeadItemId[sourceKey('instagram', 'saved')] = null;

  const storedUsername = (await storage.get<string>('instagramUsername')) ?? '';
  const username = (usernameOverride ?? storedUsername).replace(/^@/, '').trim();
  if (!username) {
    return { status: 'error', message: 'Set your Instagram username first.' };
  }

  const savedUrl = `https://www.instagram.com/${username}/saved/all-posts/`;
  const tabId = await openOrReuseTab('https://www.instagram.com/*', savedUrl);
  if (tabId === null) {
    return { status: 'error', message: 'Could not open Instagram tab.' };
  }

  await waitForTabLoad(tabId);
  const authCheck = (await chrome.tabs
    .sendMessage(tabId, { type: 'CHECK_AUTH' })
    .catch(() => null)) as { loggedIn?: boolean } | null;

  if (authCheck && authCheck.loggedIn === false) {
    await postJson('/api/v1/platforms/instagram/auth-required', {
      reason: 'Instagram session is logged out in Chrome.',
    }).catch(() => {});
    return { status: 'auth_required', message: 'Please log into Instagram in Chrome first.' };
  }

  await chrome.tabs.sendMessage(tabId, {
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
