import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { textAt200 } from '../e2e/helpers/text';

// Spec 661 §7 shots (a9 gate checklist; b2 15 Nov): the Pause card's open stage with "Reply to someone" ticked on an app
// with an inbox link ("Open messages for 20 min", the longest label) and on one without, and the owner's inbox check.
// 360x800, light and dark, 100% and 200%. N2: the card shows a generic app ("the app"), never a real brand.
// Pictures go to SHOTS_DIR (default D:/nandi-gate-logs/shots-661).
const OUT = process.env.SHOTS_DIR ?? 'D:/nandi-gate-logs/shots-661';
mkdirSync(OUT, { recursive: true });
const NOON = new Date('2026-11-18T12:00:00');
const MAPPED = 'com.example.video', UNMAPPED = 'com.example.reels';
const settle = (page: Page) => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
const snap = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${name}.png` });

async function phone(browser: Browser, theme: 'light' | 'dark'): Promise<Page> {
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: theme, reducedMotion: 'reduce', baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  await page.clock.setFixedTime(NOON);
  await page.goto('/?e2e#courtyard');
  await page.evaluate(async ({ theme, apps }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('settings', 'readwrite');
      for (const [key, value] of [['theme', theme], ['pause.card.on', true], ['pause.act', 'do 10 squats'], ['night.pause.apps', apps], ['night.pause.dayMode', 'open']] as const) transaction.objectStore('settings').put({ key, value, updatedAt: 1, deleted: 0, deviceId: 's661' });
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, { theme, apps: [MAPPED, UNMAPPED] });
  // The checked map ships empty until the phone check: the stand-in seeds one link, for the generic app.
  await page.evaluate(mapped => sessionStorage.setItem('nandi.e2ePause', JSON.stringify({ inboxLinks: { [mapped]: { uri: 'example://inbox' } } })), MAPPED);
  await page.reload();
  await expect(page.locator('.courtyard-b')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
  return page;
}
async function cardFor(page: Page, packageName: string) {
  await page.evaluate(name => {
    const raw = sessionStorage.getItem('nandi.e2ePause');
    sessionStorage.setItem('nandi.e2ePause', JSON.stringify({ ...(raw ? JSON.parse(raw) : {}), pendingPackage: name, pendingReason: 'open' }));
    window.dispatchEvent(new Event('nandi:night-pause'));
  }, packageName);
  const card = page.getByRole('dialog', { name: 'Pause card' });
  await expect(card).toBeVisible();
  return card;
}
/** b2: the open button fits the slip, and no word in it breaks across lines (each word is one line box). */
async function fitsWhole(page: Page, label: string) {
  const at = await page.locator('.pause-anyway .pause-do').evaluate(button => {
    const slip = button.closest('.pause-slip')!.getBoundingClientRect(), box = button.getBoundingClientRect();
    const words: { word: string; lines: number }[] = [];
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const match of (node.textContent ?? '').matchAll(/[^\s\u00a0]+/g)) {
        const range = document.createRange(); range.setStart(node, match.index); range.setEnd(node, match.index + match[0].length);
        words.push({ word: match[0], lines: new Set([...range.getClientRects()].map(rect => Math.round(rect.top))).size });
      }
    }
    return { text: button.textContent, inside: box.left >= slip.left - 0.5 && box.right <= slip.right + 0.5, overflow: button.scrollWidth - button.clientWidth, words, pageOverflow: document.documentElement.scrollWidth - innerWidth };
  });
  console.log(`661 ${label}: ${JSON.stringify(at)}`);
  expect(at.inside).toBe(true);
  expect(at.overflow).toBeLessThanOrEqual(0);
  expect(at.pageOverflow).toBeLessThanOrEqual(0);
  for (const word of at.words) expect(word.lines, `"${word.word}" on one line`).toBe(1);
}

for (const theme of ['light', 'dark'] as const) for (const size of [100, 200] as const) {
  const t = theme === 'light' ? 'l' : 'd';
  test(`661 the open stage with Reply ticked, ${theme}, ${size}%`, async ({ browser }) => {
    const page = await phone(browser, theme);
    if (size === 200) await textAt200(page);
    let card = await cardFor(page, MAPPED);
    await card.getByRole('button', { name: 'Open the app anyway' }).click();
    await card.getByRole('group', { name: 'How long?' }).getByRole('button', { name: '20 min' }).click();
    await card.getByRole('group', { name: /^Why\?/ }).getByRole('button', { name: 'Reply to someone' }).click();
    await expect(card.getByRole('button', { name: 'Open messages for 20 min' })).toBeVisible();
    await card.getByRole('button', { name: 'Open messages for 20 min' }).scrollIntoViewIfNeeded();
    await settle(page);
    await fitsWhole(page, `${t} ${size}% mapped`);
    await snap(page, `661-${t}-${size}-reply-mapped`);
    await card.getByRole('button', { name: 'Back' }).click();
    await card.getByRole('button', { name: 'Not now' }).click();
    await expect(card).toHaveCount(0);
    card = await cardFor(page, UNMAPPED);
    await card.getByRole('button', { name: 'Open the app anyway' }).click();
    await card.getByRole('group', { name: 'How long?' }).getByRole('button', { name: '20 min' }).click();
    await card.getByRole('group', { name: /^Why\?/ }).getByRole('button', { name: 'Reply to someone' }).click();
    await expect(card.getByRole('button', { name: 'Open for 20 min' })).toBeVisible();
    await card.getByRole('button', { name: 'Open for 20 min' }).scrollIntoViewIfNeeded();
    await settle(page);
    await fitsWhole(page, `${t} ${size}% unmapped`);
    await snap(page, `661-${t}-${size}-reply-unmapped`);
    await page.context().close();
  });

  test(`661 the owner's inbox links check, ${theme}, ${size}%`, async ({ browser }) => {
    const page = await phone(browser, theme);
    await page.evaluate(() => sessionStorage.setItem('nandi.e2ePause', JSON.stringify({ appVersions: {
      'com.instagram.android': { installed: true, versionName: '312.0.0.33.111' }, 'com.facebook.katana': { installed: true, versionName: '450.0' }, 'com.facebook.orca': { installed: true, versionName: '440.1' },
    } })));
    await page.goto('/?e2e#you/owner');
    await page.getByLabel('PIN').fill('2468');
    await page.getByRole('button', { name: 'Save PIN' }).click();
    await page.getByRole('button', { name: 'Inbox links check' }).click();
    const check = page.getByRole('region', { name: 'Inbox links check' });
    await expect(check.getByRole('region', { name: 'Instagram' })).toContainText('Installed, version 312.0.0.33.111');
    if (size === 200) await textAt200(page);
    await check.getByRole('region', { name: 'Instagram' }).getByRole('button', { name: 'Try link 1' }).click();
    await page.getByRole('group', { name: 'Instagram, link 1: where did it land?' }).getByRole('button', { name: 'Opens the inbox' }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await page.evaluate(() => scrollTo(0, 0));
    await settle(page);
    await snap(page, `661-${t}-${size}-check-top`);
    await check.getByLabel('Results to copy').scrollIntoViewIfNeeded();
    await settle(page);
    await snap(page, `661-${t}-${size}-check-record`);
    await page.context().close();
  });
}
