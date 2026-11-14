import { writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { textAt200 } from '../e2e/helpers/text';

// P26 (b2 14 Nov): one shared "more below" fade. The three screens that use it, at 360x800, 100% and 200% text, with
// each screen's control count logged (it must not go up). Pictures go to SHOTS_DIR; never run with it empty.
const OUT = process.env.SHOTS_DIR;
test.use({ viewport: { width: 360, height: 800 }, reducedMotion: 'reduce', colorScheme: 'light', serviceWorkers: 'block', deviceScaleFactor: 2 });
const counts: Record<string, number> = {};
const settle = (page: Page) => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
async function snap(page: Page, name: string, scope: string) {
  if (!OUT) throw new Error('SHOTS_DIR must be set');
  await settle(page);
  counts[name] = await page.locator(`${scope} button:visible, ${scope} input:visible, ${scope} select:visible`).count();
  const fade = await page.locator('.fade-below, .more-below, [data-more]').count();
  console.log(`fade-below ${name}: controls ${counts[name]}, faded nodes ${fade}`);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
test.afterAll(() => { if (OUT) writeFileSync(`${OUT}/controls-${test.info().project.name}.json`, JSON.stringify(counts, null, 1)); });

for (const size of [100, 200] as const) {
  test(`the Pause card's 2 minutes, ${size}%`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-10T12:00:00'));
    await page.goto('/?e2e#courtyard');
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); });
      await new Promise<void>(resolve => {
        const transaction = database.transaction('settings', 'readwrite');
        for (const [key, value] of [['pause.card.on', true], ['pause.act', 'drink a glass of water'], ['night.pause.apps', ['com.instagram.android']], ['night.pause.dayMode', 'open']] as const) transaction.objectStore('settings').put({ key, value, updatedAt: 1, deleted: 0, deviceId: 'p26' });
        transaction.oncomplete = () => resolve();
      });
      database.close();
      sessionStorage.setItem('nandi.e2ePause', '{}');
    });
    await page.reload();
    await expect(page.locator('.courtyard-b')).toBeVisible({ timeout: 15_000 });
    if (size === 200) await textAt200(page);
    await page.evaluate(() => { sessionStorage.setItem('nandi.e2ePause', JSON.stringify({ pendingPackage: 'com.instagram.android', pendingReason: 'open' })); window.dispatchEvent(new Event('nandi:night-pause')); });
    const card = page.getByRole('dialog', { name: 'Pause card' });
    await expect(card).toBeVisible();
    await snap(page, `pause-card-${size}`, '.pause-overlay');
    await card.getByRole('button', { name: /^Start the 2/ }).click();
    await snap(page, `pause-act-${size}`, '.pause-overlay');
  });

  // a9 14 Nov: an older setup's picks sit in the scrolling middle; the last one, focused, is clear of the fade.
  test(`the Pause card's picks (an older setup), last pick focused, ${size}%`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-10T12:00:00'));
    await page.goto('/?e2e#courtyard');
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); });
      await new Promise<void>(resolve => {
        const transaction = database.transaction('settings', 'readwrite');
        for (const [key, value] of [['night.pause.enabled', true], ['night.pause.apps', ['com.instagram.android']], ['night.pause.dayMode', 'open']] as const) transaction.objectStore('settings').put({ key, value, updatedAt: 1, deleted: 0, deviceId: 'p26' });
        transaction.oncomplete = () => resolve();
      });
      database.close();
      sessionStorage.setItem('nandi.e2ePause', '{}');
    });
    await page.reload();
    await expect(page.locator('.courtyard-b')).toBeVisible({ timeout: 15_000 });
    if (size === 200) await textAt200(page);
    await page.evaluate(() => { sessionStorage.setItem('nandi.e2ePause', JSON.stringify({ pendingPackage: 'com.instagram.android', pendingReason: 'open' })); window.dispatchEvent(new Event('nandi:night-pause')); });
    const card = page.getByRole('dialog', { name: 'Pause card' });
    await card.getByRole('button', { name: /^Start the 2/ }).click();
    const picks = card.getByRole('group', { name: 'Pick a 2-minute thing' }).getByRole('button');
    await expect(picks).toHaveCount(4);
    // Keyboard focus moving through the picks (Tab from the first): the first, a middle and the last one, each ring whole.
    await picks.first().focus();
    for (const index of [0, 2, 3]) {
      while (!(await picks.nth(index).evaluate(node => node === document.activeElement))) await page.keyboard.press('Tab');
      await expect(picks.nth(index)).toBeFocused();
      await settle(page);
      const at = await page.locator('.pause-pick .pause-middle').evaluate(node => {
        const ring = 5; // the focus outline: 3 px, 2 px off the button (redesign.css)
        const focused = document.activeElement!.getBoundingClientRect(), box = node.getBoundingClientRect();
        return { left: Math.round(focused.left - ring - box.left), right: Math.round(box.right - focused.right - ring), bottom: Math.round(box.bottom - focused.bottom - ring), faded: node.classList.contains('fade-below') };
      });
      console.log(`fade-below picks ${size}% #${index}: ${JSON.stringify(at)}`);
      // The ring fits inside the scroll area on the sides, and at the bottom when it is the last row in view.
      expect(at.left).toBeGreaterThanOrEqual(0);
      expect(at.right).toBeGreaterThanOrEqual(0);
      if (index === 3) expect(at.bottom).toBeGreaterThanOrEqual(0);
      // a9 14 Nov: while the fade is on, a focused pick sits above the faded edge (scroll-padding-bottom on .fade-below).
      if (index === 2 && size === 200) {
        expect(at.faded, 'the middle pick at 200% has more below').toBe(true);
        expect(at.bottom + 5, 'the focused pick above the 48 px fade').toBeGreaterThanOrEqual(48 - 1);
      }
      await snap(page, `pause-picks-focused-${index}-${size}`, '.pause-overlay');
    }
  });

  test(`a Learn question with the longest scenario stem, ${size}%`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-20T12:00:00'));
    await page.goto(`/?e2e&item=anchoring-9#grow/read/item-demo`);
    await page.reload();
    await expect(page.locator('.learn-fit .learn-stem')).toBeVisible({ timeout: 15_000 });
    if (size === 200) await textAt200(page);
    await page.waitForTimeout(300);
    await snap(page, `learn-anchoring-9-${size}`, '.learn-drop');
  });

  test(`the book game's February charges, ${size}%`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-12T12:00:00'));
    await page.goto('/?e2e#courtyard');
    await page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise<void>(resolve => { const tx = database.transaction('ledger', 'readwrite'); tx.objectStore('ledger').put({ id: 'chapter:richest-man-in-babylon:babylon-1', mode: 'read', kind: 'chapter', refId: 'richest-man-in-babylon:babylon-1', dayKey: '2026-11-11', inputs: { newSteps: 3, firstRight: 0, readDrops: [] }, updatedAt: 1, deleted: 0, deviceId: 'p26' }); tx.oncomplete = () => resolve(); });
      database.close();
    });
    await page.goto('/?e2e#grow/read/game/richest-man-in-babylon');
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('#grow/read/game/richest-man-in-babylon');
    await page.reload();
    await expect(page.locator('.book-game').first()).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Start January' }).click();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByRole('button', { name: 'Start Feb' }).click();
    await expect(page.locator('.book-game-play[data-month="feb"]')).toBeVisible();
    if (size === 200) await textAt200(page);
    await page.waitForTimeout(300);
    await snap(page, `bookgame-feb-${size}`, '.book-game');
  });
}
