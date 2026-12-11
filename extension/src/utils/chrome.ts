import { sleep } from './async';

export async function getCookieHeaderForDomain(domain: string): Promise<string> {
  const cookies = await chrome.cookies.getAll({ domain });
  return cookies.map((c) => `${c.name}=${c.value}`).join('; ');
}

export async function stopTabSync(tabId?: number): Promise<void> {
  if (tabId !== undefined) {
    await chrome.tabs.sendMessage(tabId, { type: 'STOP_TAB_SYNC' }).catch(() => {});
  }
}

export async function openOrReuseTab(urlPattern: string, targetUrl: string): Promise<number | null> {
  const existingTabs = await chrome.tabs.query({ url: urlPattern });
  if (existingTabs[0]?.id !== undefined) {
    await chrome.tabs.update(existingTabs[0].id, { url: targetUrl });
    return existingTabs[0].id;
  }

  const created = await chrome.tabs.create({ url: targetUrl, active: false });
  return created.id ?? null;
}

export async function waitForTabLoad(tabId: number): Promise<void> {
  await sleep(6500);
  await chrome.tabs.sendMessage(tabId, { type: 'CHECK_AUTH' }).catch(() => null);
}
