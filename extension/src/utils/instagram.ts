import type { ScrapedInstagramPost } from '../types';
import { queryAnchorsByXPath } from './dom';

const SAVED_POSTS_XPATH =
  '/html/body/div[1]/div/div/div[2]/div/div/div[1]/div[1]/div[2]/section/main/div/div/div[3]/article/div[1]/div//a[@href]';
const IG_POST_HREF_REGEX = /\/(p|reel|tv)\/([A-Za-z0-9_-]+)/;

export function isInstagramLoggedOut(): boolean {
  if (window.location.pathname.startsWith('/accounts/login')) {
    return true;
  }
  return Boolean(
    document.querySelector('input[name="username"]') ||
      document.querySelector('a[href^="/accounts/login"]'),
  );
}

export function collectVisibleSavedPosts(): ScrapedInstagramPost[] {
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

    const postUrl =
      href.startsWith('http://') || href.startsWith('https://')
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
