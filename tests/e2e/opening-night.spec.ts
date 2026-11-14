import { expect, test, type Page } from '@playwright/test';

// P18 (post-16, a9): opened after shutdown, the night deck is the first screen put on the page. Before, Home painted
// first and the deck took over once the night settings were read (the late jump the receipt tests had to leave).
async function firstScreens(page: Page, path: string) {
  await page.clock.install({ time: new Date('2026-10-17T23:30:00') });
  await page.addInitScript(() => {
    const order: string[] = [];
    (window as unknown as { nandiOrder: string[] }).nandiOrder = order;
    const note = (name: string, selector: string) => { if (!order.includes(name) && document.querySelector(`#main ${selector}`)) order.push(name); };
    new MutationObserver(() => { note('deck', '.deck-night'); note('home', '.courtyard-b, .courtyard-card, .trek-strip'); })
      .observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Leave night deck' })).toBeVisible({ timeout: 15_000 });
  return page.evaluate(() => (window as unknown as { nandiOrder: string[] }).nandiOrder);
}

for (const [name, path] of [['Yatra', '/?e2e'], ['Courtyard', '/?e2e#courtyard']] as const) {
  test(`P18: after shutdown, ${name} never shows before the night deck`, async ({ page }) => {
    expect(await firstScreens(page, path)).toEqual(['deck']);
  });
}
