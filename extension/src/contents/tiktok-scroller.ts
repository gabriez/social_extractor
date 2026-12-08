import type { PlasmoCSConfig } from "plasmo";

export const config: PlasmoCSConfig = {
  matches: ["https://www.tiktok.com/*"],
  run_at: "document_idle",
};

let stopRequested = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isLoggedOut(): boolean {
  return Boolean(document.querySelector('[data-e2e="top-login-button"]'));
}

function clickFirstVisible(selectors: string[]): boolean {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && el.offsetParent !== null) {
      el.click();
      return true;
    }
  }
  return false;
}

function clickTabByText(patterns: RegExp[]): boolean {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('p, span, div[role="tab"]'),
  );
  for (const el of candidates) {
    const text = (el.textContent ?? "").trim();
    if (patterns.some((re) => re.test(text)) && el.offsetParent !== null) {
      el.click();
      return true;
    }
  }
  return false;
}

window.addEventListener("message", (event: MessageEvent) => {
  if (event.source !== window || !event.data) return;
  if (
    event.data.source === "social-extractor-page" &&
    event.data.type === "TIKTOK_API_BATCH"
  ) {
    chrome.runtime
      .sendMessage({
        type: "TIKTOK_API_BATCH",
        sourceType: event.data.sourceType,
        payload: event.data.payload,
      })
      .catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "STOP_TAB_SYNC") {
    stopRequested = true;
    sendResponse({ ok: true });
    return;
  }

  if (message?.type === "CHECK_AUTH") {
    sendResponse({ loggedIn: !isLoggedOut() });
    return;
  }

  if (message?.type === "ANTI_BOT_CHECK") {
    (async () => {
      sleep(6000);
      const isBotCheck = Boolean(
        document.getElementById("captcha-verify-container-main-page"),
      );

      if (isBotCheck) {
        document.getElementById("captcha_close_button")?.click();
        sleep(1200);

        const isBotCheckTwice = Boolean(
          document.getElementById("captcha-verify-container-main-page"),
        );

        if (isBotCheckTwice) {
          sendResponse({ closedAntiBot: false });
          return;
        }

        sendResponse({ closedAntiBot: true });
        return;
      }

      sendResponse({ closedAntiBot: true });
      return;
    })();
  }

  if (message?.type === "SCROLL_TAB") {
    stopRequested = false;
    const sourceType = message.sourceType as "liked" | "saved";
    const maxScrolls = Number(message.maxScrolls ?? 10);

    (async () => {
      if (isLoggedOut()) {
        sendResponse({ status: "auth_required" });
        return;
      }
      sleep(6000);

      const clicked =
        sourceType === "liked"
          ? clickFirstVisible([
              '[data-e2e="liked-tab"]',
              'p[data-e2e="liked-tab"]',
            ]) || clickTabByText([/^(Liked|Me gusta)$/i])
          : clickFirstVisible([
              '[data-e2e="favorites-tab"]',
              'p[data-e2e="favorites-tab"]',
            ]) || clickTabByText([/^(Favorites|Favoritos)$/i]);

      if (!clicked) {
        sendResponse({ status: "tab_not_found" });
        return;
      }

      await sleep(2500);

      for (let i = 0; i < maxScrolls && !stopRequested; i += 1) {
        window.scrollBy(0, window.innerHeight * 2);
        await sleep(2000);
      }

      sendResponse({ status: "done", stoppedEarly: stopRequested });
    })();

    return true;
  }
});
