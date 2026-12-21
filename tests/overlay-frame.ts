import { expect, type Page } from "@playwright/test";

// Capture the first layout after unmount inside the browser. Waiting for the
// Playwright process to request a screenshot can miss a one-frame change.
export async function watchOverlayFrame(page: Page, selector = '[data-slot="drawer-backdrop"]') {
  const frames = await page.evaluateHandle(selector => {
    function sample() {
      const header = document.querySelector("[data-gb-constructor] header, #catalog-title, [data-page-surface=cabinet] header");
      const row = header?.id === "catalog-title" ? header.parentElement : header;
      return {
        root: getComputedStyle(document.documentElement).backgroundColor,
        body: getComputedStyle(document.body).backgroundColor,
        position: getComputedStyle(document.body).position,
        scrollY,
        header: row && [row.getBoundingClientRect().top, getComputedStyle(row).backgroundColor],
      };
    }

    const before = sample();
    const first = new Promise<typeof before>(resolve => {
      let opened = false;
      const observer = new MutationObserver(() => {
        if (document.querySelector(selector)) opened = true;
        else if (opened) {
          observer.disconnect();
          requestAnimationFrame(() => resolve(sample()));
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
    return { before, first };
  }, selector);

  return async () => {
    try {
      const { before, after } = await frames.evaluate(async f => ({ before: f.before, after: await f.first }));
      expect(after).toEqual(before);
    } finally {
      await frames.dispose();
    }
  };
}
