const INGEST_BASE = 'http://127.0.0.1:3847';
const ALARM_NAME = 'tiktok-periodic-sync';

async function getTikTokCookieHeader(): Promise<string> {
  const cookies = await chrome.cookies.getAll({ domain: '.tiktok.com' });
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

async function postJson(path: string, body: unknown): Promise<any> {
  const res = await fetch(`${INGEST_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function handleApiBatch(
  sourceType: 'liked' | 'saved',
  payload: { statusCode?: number; hasMore?: boolean; itemList?: Array<{ id?: string | number }> },
  tabId?: number,
): Promise<void> {
  const itemList = Array.isArray(payload?.itemList) ? payload.itemList : [];
  if (itemList.length === 0) return;

  const itemIds = itemList
    .map((item) => (item.id !== undefined ? String(item.id).trim() : ''))
    .filter(Boolean);

  if (itemIds.length > 0) {
    const check = await postJson('/api/tiktok/check-known', { itemIds });
    if (check?.allKnown && tabId !== undefined) {
      await chrome.tabs.sendMessage(tabId, { type: 'STOP_TAB_SYNC' }).catch(() => {});
    }
  }

  const cookieHeader = await getTikTokCookieHeader();
  const ingestResult = await postJson('/api/tiktok/ingest', {
    sourceType,
    cookieHeader,
    itemList,
  });

  await chrome.storage.local.set({
    lastSyncAt: new Date().toISOString(),
    lastSyncResult: ingestResult,
  });

  if (payload.hasMore === false && tabId !== undefined) {
    await chrome.tabs.sendMessage(tabId, { type: 'STOP_TAB_SYNC' }).catch(() => {});
  }
}

async function waitForTabLoad(tabId: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 3500));
  await chrome.tabs.sendMessage(tabId, { type: 'CHECK_AUTH' }).catch(() => null);
}

async function runFullSync(usernameOverride?: string): Promise<{ status: string; message: string }> {
  const stored = await chrome.storage.local.get(['tiktokUsername']);
  const username = (usernameOverride ?? stored.tiktokUsername ?? '').replace(/^@/, '').trim();
  if (!username) {
    return { status: 'error', message: 'Set your TikTok username first.' };
  }

  const profileUrl = `https://www.tiktok.com/@${username}`;
  const existingTabs = await chrome.tabs.query({ url: 'https://www.tiktok.com/*' });
  let tabId: number;

  if (existingTabs[0]?.id !== undefined) {
    tabId = existingTabs[0].id;
    await chrome.tabs.update(tabId, { url: profileUrl });
  } else {
    const created = await chrome.tabs.create({ url: profileUrl, active: false });
    if (created.id === undefined) {
      return { status: 'error', message: 'Could not open TikTok tab.' };
    }
    tabId = created.id;
  }

  await waitForTabLoad(tabId);
  const authCheck = await chrome.tabs.sendMessage(tabId, { type: 'CHECK_AUTH' }).catch(() => null);
  if (authCheck && authCheck.loggedIn === false) {
    await postJson('/api/tiktok/auth-required', {
      reason: 'TikTok session is logged out in Chrome.',
    }).catch(() => {});
    return { status: 'auth_required', message: 'Please log into TikTok in Chrome first.' };
  }

  await chrome.tabs.sendMessage(tabId, { type: 'SCROLL_TAB', sourceType: 'liked', maxScrolls: 15 });
  await chrome.tabs.sendMessage(tabId, { type: 'SCROLL_TAB', sourceType: 'saved', maxScrolls: 15 });

  return { status: 'ok', message: 'Sync completed.' };
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'TIKTOK_API_BATCH') {
    handleApiBatch(message.sourceType, message.payload, sender.tab?.id).catch((err) => {
      console.error('Failed to process TikTok batch:', err);
    });
    return;
  }

  if (message?.type === 'SYNC_NOW') {
    runFullSync(message.username)
      .then((res) => sendResponse(res))
      .catch((err: unknown) =>
        sendResponse({ status: 'error', message: err instanceof Error ? err.message : String(err) }),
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
      await chrome.storage.local.set({ autoSyncEnabled: Boolean(message.enabled) });
      sendResponse({ ok: true });
    })();
    return true;
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    runFullSync().catch((err) => console.error('Scheduled sync failed:', err));
  }
});
