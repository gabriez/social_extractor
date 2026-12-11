import type { PlasmoCSConfig } from 'plasmo';
import type { BatchProcessResult } from '../types';
import { sleep } from '../utils/async';
import { collectVisibleSavedPosts, isInstagramLoggedOut } from '../utils/instagram';

export const config: PlasmoCSConfig = {
  matches: ['https://www.instagram.com/*'],
  run_at: 'document_idle',
};

let stopRequested = false;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'STOP_TAB_SYNC') {
    stopRequested = true;
    sendResponse({ ok: true });
    return;
  }

  if (message?.type === 'CHECK_AUTH') {
    sendResponse({ loggedIn: !isInstagramLoggedOut() });
    return;
  }

  if (message?.type === 'SCRAPE_INSTAGRAM_SAVED') {
    stopRequested = false;
    const maxScrolls = Number(message.maxScrolls ?? 15);

    (async () => {
      if (isInstagramLoggedOut()) {
        sendResponse({ status: 'auth_required' });
        return;
      }

      const seenIds = new Set<string>();
      let emptyScrolls = 0;

      for (let i = 0; i <= maxScrolls && !stopRequested; i += 1) {
        const visible = collectVisibleSavedPosts();
        const newItems = visible.filter((item) => {
          if (seenIds.has(item.itemId)) return false;
          seenIds.add(item.itemId);
          return true;
        });

        if (newItems.length > 0) {
          emptyScrolls = 0;
          const batchResponse = (await chrome.runtime
            .sendMessage({
              type: 'INSTAGRAM_SAVED_BATCH',
              sourceType: 'saved',
              itemList: newItems,
            })
            .catch(() => null)) as BatchProcessResult | null;

          if (batchResponse?.stop) {
            stopRequested = true;
            break;
          }
        } else {
          emptyScrolls += 1;
          if (emptyScrolls >= 3) {
            break;
          }
        }

        if (i < maxScrolls && !stopRequested) {
          window.scrollBy(0, window.innerHeight * 2);
          await sleep(2000);
        }
      }

      sendResponse({ status: 'done', stoppedEarly: stopRequested });
    })();

    return true;
  }
});
