export function queryAnchorsByXPath(xpath: string): HTMLAnchorElement[] {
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
    // Fall back to CSS selector
  }
  return anchors;
}

export function clickFirstVisible(selectors: string[]): boolean {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el && el.offsetParent !== null) {
      el.click();
      return true;
    }
  }
  return false;
}

export function clickTabByText(patterns: RegExp[]): boolean {
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>('p, span, div[role="tab"]'),
  );
  for (const el of candidates) {
    const text = (el.textContent ?? '').trim();
    if (patterns.some((re) => re.test(text)) && el.offsetParent !== null) {
      el.click();
      return true;
    }
  }
  return false;
}
