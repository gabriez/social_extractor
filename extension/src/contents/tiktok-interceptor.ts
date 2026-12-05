import type { PlasmoCSConfig } from 'plasmo';

export const config: PlasmoCSConfig = {
  matches: ['https://www.tiktok.com/*'],
  world: 'MAIN',
  run_at: 'document_start',
};

const FAVORITE_PATH = '/api/favorite/item_list/';
const COLLECT_PATH = '/api/user/collect/item_list/';

function detectSourceType(url: string): 'liked' | 'saved' | null {
  if (url.includes(FAVORITE_PATH)) return 'liked';
  if (url.includes(COLLECT_PATH)) return 'saved';
  return null;
}

function emitBatch(sourceType: 'liked' | 'saved', payload: unknown): void {
  window.postMessage(
    {
      source: 'social-extractor-page',
      type: 'TIKTOK_API_BATCH',
      sourceType,
      payload,
    },
    '*',
  );
}

const originalFetch = window.fetch.bind(window);
window.fetch = async (...args: Parameters<typeof fetch>): Promise<Response> => {
  const response = await originalFetch(...args);
  try {
    const requestUrl =
      typeof args[0] === 'string'
        ? args[0]
        : args[0] instanceof Request
          ? args[0].url
          : String(args[0]);
    const sourceType = detectSourceType(requestUrl);
    if (sourceType && response.ok) {
      response
        .clone()
        .json()
        .then((data) => emitBatch(sourceType, data))
        .catch(() => {});
    }
  } catch {
    // Keep TikTok page runtime intact
  }
  return response;
};

const OriginalXHR = window.XMLHttpRequest;
const originalOpen = OriginalXHR.prototype.open;
const originalSend = OriginalXHR.prototype.send;

OriginalXHR.prototype.open = function (
  method: string,
  url: string | URL,
  ...rest: unknown[]
): void {
  (this as XMLHttpRequest & { __seUrl?: string }).__seUrl = String(url);
  return originalOpen.apply(this, [method, url, ...rest] as Parameters<typeof originalOpen>);
};

OriginalXHR.prototype.send = function (
  body?: Document | XMLHttpRequestBodyInit | null,
): void {
  this.addEventListener('load', () => {
    try {
      const url = (this as XMLHttpRequest & { __seUrl?: string }).__seUrl ?? '';
      const sourceType = detectSourceType(url);
      if (sourceType && this.status === 200 && this.responseText) {
        const data: unknown = JSON.parse(this.responseText);
        emitBatch(sourceType, data);
      }
    } catch {
      // Ignore non-JSON responses
    }
  });
  return originalSend.call(this, body);
};
