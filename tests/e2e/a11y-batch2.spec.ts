import { expect, test, type Page } from '@playwright/test';
import { walkIdea } from './learn-helpers';
import { waitForDb } from './helpers/db';

// a11y batch 2 (audit D:\nandi-gate-logs\idea-engine\a11y\audit.md §C #5, #7, #9, #10).
const NOON = new Date('2026-10-28T12:00:00');

/** 200% text for the parts the audit named (the browser cannot scale text alone, so these get double size). */
const doubleText = (page: Page) => page.addStyleTag({ content: '.trek-place b { font-size: 20px !important; } .trek-caption b { font-size: 20px !important; } .trek-caption span { font-size: 32px !important; } .next-move-go { font-size: 32px !important; } .next-move-text strong { font-size: 38px !important; } .next-move-text span { font-size: 28px !important; } .notebook-home h1 { font-size: 48px !important; } .deck-context { font-size: 28px !important; }' });
/** No word cut off: nothing hides overflow, nothing ends in an ellipsis or is held to one line, and no line is wider than its box. */
const fits = (page: Page, selector: string) => page.locator(selector).evaluateAll(nodes => nodes.every(node => {
  const style = getComputedStyle(node);
  return style.overflow !== 'hidden' && style.textOverflow !== 'ellipsis' && style.whiteSpace !== 'nowrap' && node.scrollWidth <= node.clientWidth + 1;
}));

async function seedTimedTask(page: Page, title: string) {
  await waitForDb(page, ['tasks']);
  await page.evaluate(async ({ title, at }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise<void>(resolve => {
      const transaction = database.transaction('tasks', 'readwrite');
      transaction.objectStore('tasks').put({ id: 'e2e-timed', title, status: 'planned', dayKey: '2026-10-28', size: 'S', estimateMin: 15, mustOrCould: 'must', scheduledStart: at, updatedAt: at, deleted: 0, deviceId: 'e2e' });
      transaction.oncomplete = () => resolve();
    });
    database.close();
  }, { title, at: NOON.getTime() + 3_600_000 });
}

test('C7: every "spot the part" choice is at least 44 by 44 px', async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await page.goto('/?e2e#grow/read/chapter/how-things-work/how-things-work-ch1');
  await walkIdea(page, 'how-things-work');
  await page.getByRole('button', { name: 'One more idea' }).click();
  // The second idea tries spot-the-part; walk to it.
  for (let screen = 0; screen < 6 && !(await page.locator('.step-example').count()); screen++) {
    if (await page.locator('.learn-options').count()) await page.locator('.learn-options button').first().click();
    await page.locator('.idea-sitting').getByRole('button', { name: /^(Continue|Finish the idea)$/ }).first().click();
  }
  const sizes = await page.locator('.step-example .step-part').evaluateAll(nodes => nodes.map(node => { const box = node.getBoundingClientRect(); return [box.width, box.height]; }));
  expect(sizes.length).toBeGreaterThan(1);
  for (const [width, height] of sizes) { expect(width).toBeGreaterThanOrEqual(43.5); expect(height).toBeGreaterThanOrEqual(43.5); }
});

test('C9: at 200% text the trek captions, place signs and focus strip show every word', async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  // Spec 660 (b2 ruling a): nothing is due yet, so the card's row is today's quest, and it shows every word at 200% too.
  await page.goto('/?e2e#courtyard');
  const questRow = page.locator('.courtyard-card-next .courtyard-card-row[data-kind="quest"]');
  await expect(questRow).toContainText(/has a quest/);
  await expect(page.locator('.courtyard-card-next .next-move-go')).toHaveCount(0);
  await page.addStyleTag({ content: '.courtyard-card-text strong { font-size: 32px !important; } .courtyard-card-meta { font-size: 28px !important; }' });
  expect(await fits(page, '.courtyard-card-text strong')).toBe(true);
  expect(await fits(page, '.courtyard-card-meta')).toBe(true);
  await page.goto('/?e2e#plan/focus');
  await page.getByLabel('Add a task').fill('Write the long quarterly report for the regional office');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Start focus' }).click();
  // Spec 571 stage 2: the focus is the one next move on the Courtyard's card; the camp and its signs are on the Yatra tab.
  // Spec 660: a running focus is due now, so the move has the row, not the quest.
  await page.goto('/?e2e#courtyard');
  await expect(page.locator('.courtyard-card-next .next-move')).toContainText('Working on');
  await expect(questRow).toHaveCount(0);
  await doubleText(page);
  expect(await fits(page, '.next-move-text strong')).toBe(true);
  await page.goto('/?e2e#yatra');
  await expect(page.locator('.trek-strip .home-title h2')).toBeVisible();
  await doubleText(page);
  expect(await fits(page, '.trek-strip .home-title h2')).toBe(true);
  expect(await fits(page, '.trek-place b')).toBe(true);
  // The current camp's sign is fully inside the trail's view (jenil-87), not half off its edge.
  await expect.poll(() => page.evaluate(() => {
    const sign = document.querySelector('.trek-place.current b'), view = document.querySelector('.trek-scroll');
    if (!sign || !view) return true;
    const box = sign.getBoundingClientRect(), frame = view.getBoundingClientRect();
    return box.left >= frame.left && box.right <= frame.right;
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('C10: with notifications off, a timed task today shows how to turn them on; with none, nothing shows', async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await page.goto('/?e2e#plan');
  await page.evaluate(() => sessionStorage.setItem('nandi.e2eNotify', 'denied'));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Plan', level: 1 })).toBeVisible();
  await expect(page.locator('.reminders-off')).toHaveCount(0);
  await seedTimedTask(page, 'Call the bank');
  await page.reload(); // the seed went straight to the database, past the app's live queries
  await expect(page.locator('.reminders-off')).toContainText('your timed tasks won’t ring');
  await expect(page.locator('.reminders-off')).toContainText("browser’s site settings");
});

test('C5: a full phone says so and leads to a backup; asking to keep data says what the browser answered', async ({ page }) => {
  await page.clock.setFixedTime(NOON);
  await page.goto('/?e2e#plan');
  await expect(page.getByRole('heading', { name: 'Plan', level: 1 })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('nandi:storage-full')));
  await page.getByRole('button', { name: /out of room for NANDI’s data/ }).click();
  await expect(page).toHaveURL(/#you\/backup$/);
  await page.getByRole('button', { name: 'Ask to keep data on this device' }).click();
  await expect(page.getByRole('status').filter({ hasText: /keep NANDI’s data|didn’t agree|Couldn’t ask/ })).toBeVisible();
});
