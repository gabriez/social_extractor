import type { PlasmoCSConfig } from "plasmo";
import { random_delay } from "~utils/delay";
import type { SourceType } from "../types";
import { clickFirstVisible, clickTabByText } from "../utils/dom";
import { isTikTokLoggedOut } from "../utils/tiktok";

export const config: PlasmoCSConfig = {
  matches: ["https://www.tiktok.com/*"],
  run_at: "document_idle",
};

let stopRequested = false;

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
    sendResponse({ loggedIn: !isTikTokLoggedOut() });
    return;
  }

  if (message?.type === "ANTI_BOT_CHECK") {
    (async () => {
      const isBotCheck = Boolean(
        document.getElementById("captcha-verify-container-main-page"),
      );

      sendResponse({ botCheck: isBotCheck });
      return;
    })();
  }

  if (message?.type === "SCROLL_TAB") {
    stopRequested = false;
    const sourceType = message.sourceType as SourceType;
    const maxScrolls = Number(message.maxScrolls ?? 10);

    (async () => {
      if (isTikTokLoggedOut()) {
        sendResponse({ status: "auth_required" });
        return;
      }
      await random_delay();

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

      await random_delay(2500);

      for (let i = 0; i < maxScrolls && !stopRequested; i += 1) {
        window.scrollBy(0, window.innerHeight * 2);
        await random_delay(2000);
      }

      sendResponse({ status: "done", stoppedEarly: stopRequested });
    })();

    return true;
  }
});
