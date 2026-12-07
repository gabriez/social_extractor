import type { PlasmoCSConfig } from 'plasmo';

export const config: PlasmoCSConfig = {
  matches: ['https://www.instagram.com/*'],
  run_at: 'document_idle',
};

const SAVED_POSTS_XPATH =
  '/html/body/div[1]/div/div/div[2]/div/div/div[1]/div[1]/div[2]/section/main/div/div/div[3]/article/div[1]/div//a[@href]';
const IG_POST_HREF_REGEX = /\/(p|reel|tv)\/([A-Za-z0-9_-]+)/;

export interface ScrapedInstagramPost {
  itemId: string;
  postUrl: string;
  href: string;
  description: string;
}

let stopRequested = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLoggedOut(): boolean {
  if (window.location.pathname.startsWith('/accounts/login')) {
    return true;
  }
  return Boolean(
    document.querySelector('input[name="username"]') ||
      document.querySelector('a[href^="/accounts/login"]'),
  );
}

function queryAnchorsByXPath(xpath: string): HTMLAnchorElement[] {
  const anchors: HTMLAnchorElement[] = [];
  try {
    const snapshot = document.evaluate(
      xpath,
      document,
      null,
      XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
      null,
    );
    for (let i = 0; i < snapshot.snapshotLength; i += 1) {
      const node = snapshot.snapshotItem(i);
      if (node instanceof HTMLAnchorElement) {
        anchors.push(node);
      } else if (node instanceof Element) {
        const closest = node.closest('a[href]');
        if (closest instanceof HTMLAnchorElement) {
          anchors.push(closest);
        }
      }
    }
  } catch {
    // Fall back to CSS selector below
  }
  return anchors;
}

function collectVisibleSavedPosts(): ScrapedInstagramPost[] {
  let anchors = queryAnchorsByXPath(SAVED_POSTS_XPATH);

  if (anchors.length === 0) {
    anchors = Array.from(
      document.querySelectorAll<HTMLAnchorElement>(
        'section main article a[href*="/p/"], section main article a[href*="/reel/"], section main article a[href*="/tv/"], section main a[href*="/p/"], section main a[href*="/reel/"], section main a[href*="/tv/"]',
      ),
    );
  }

  const results: ScrapedInstagramPost[] = [];
  const localSeen = new Set<string>();

  for (const anchor of anchors) {
    const href = anchor.getAttribute('href')?.trim() ?? '';
    if (!href) continue;

    const match = IG_POST_HREF_REGEX.exec(href);
    if (!match) continue;

    const shortcode = match[2];
    if (localSeen.has(shortcode)) continue;
    localSeen.add(shortcode);

    const postUrl = href.startsWith('http://') || href.startsWith('https://')
      ? href
      : `https://www.instagram.com${href.startsWith('/') ? '' : '/'}${href}`;

    const description = anchor.querySelector('img')?.getAttribute('alt')?.trim() ?? '';

    results.push({
      itemId: shortcode,
      postUrl,
      href,
      description,
    });
  }

  return results;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'STOP_TAB_SYNC') {
    stopRequested = true;
    sendResponse({ ok: true });
    return;
  }

  if (message?.type === 'CHECK_AUTH') {
    sendResponse({ loggedIn: !isLoggedOut() });
    return;
  }

  if (message?.type === 'SCRAPE_INSTAGRAM_SAVED') {
    stopRequested = false;
    const maxScrolls = Number(message.maxScrolls ?? 15);

    (async () => {
      if (isLoggedOut()) {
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
            .catch(() => null)) as { stop?: boolean } | null;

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
