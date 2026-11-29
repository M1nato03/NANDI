import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { seedTaughtTopics } from './learn-helpers';
import { waitForDb } from './helpers/db';

const money = JSON.parse(readFileSync('content/topics/topic.money-markets.json', 'utf8')) as { body: { modules: { concepts: { id: string }[] }[] } };
const conceptId = money.body.modules[0]!.concepts[0]!.id;

async function openNightDrop(page: Page) {
  await page.goto('/?e2e#night');
  const deck = page.getByRole('region', { name: 'Now deck' });
  await expect(deck.getByRole('button', { name: 'Next', exact: true })).toBeEnabled();
  await deck.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('article', { name: 'Night drop card' })).toBeVisible();
}

async function pickAnswer(page: Page) {
  // §0.20 (E12): Check is in place from the start, disabled; the answer is chosen once a Check control is enabled.
  const confidence = page.locator('.learn-confidence button:enabled').first();
  const option = page.locator('.learn-options button:enabled').first();
  await expect(confidence.or(option)).toBeVisible();
  for (let attempt = 0; attempt < 12; attempt++) {
    if (await confidence.isVisible()) return;
    await option.click();
    // Settled: the answer is chosen, or the next part is ready to pick.
    await expect(confidence.or(option)).toBeVisible();
  }
  await expect(confidence).toBeVisible();
}

test('after bedtime the night drop has only due reviews, then stops calmly when none are due', async ({ page }) => {
  test.setTimeout(90_000);
  const now = new Date(2026, 9, 18, 2, 0).getTime();
  await page.clock.setFixedTime(new Date(now));
  await page.goto('/?e2e#grow/read');
  await page.waitForFunction(() => !!window.__nandiTest);
  await waitForDb(page, ['learnDrops']);
  await page.evaluate(async ({ id, due }) => window.__nandiTest!.seedLearnNight(id, due), { id: conceptId, due: now - 1 });
  await seedTaughtTopics(page, ['money-markets']);
  await openNightDrop(page);
  await expect(page.locator('.learn-drop-head')).toBeVisible();
  const modes = await page.evaluate(async () => {
    const request = indexedDB.open('nandi');
    const database = await new Promise<IDBDatabase>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    const row = await new Promise<{ drop: { items: { mode: string }[] } }>((resolve, reject) => {
      const tx = database.transaction('learnDrops'); const query = tx.objectStore('learnDrops').get('drop:night:2026-10-17');
      query.onsuccess = () => resolve(query.result); query.onerror = () => reject(query.error);
    });
    database.close(); return row.drop.items.map(item => item.mode);
  });
  expect(modes.length).toBeGreaterThan(0);
  expect(modes.every(mode => mode !== 'new')).toBe(true);

  await page.evaluate(() => window.__nandiTest!.wipeData());
  await page.evaluate(async ({ id, due }) => window.__nandiTest!.seedLearnNight(id, due), { id: conceptId, due: now + 86_400_000 });
  await openNightDrop(page);
  await expect(page.locator('.learn-stop')).toContainText('Nothing to review tonight. Sleep is the best study.');
});

test('a daily question asks one thing: no "How sure?" step, and the answer is saved as fairly sure', async ({ page }) => {
  test.setTimeout(90_000);
  await page.clock.setFixedTime(new Date(2026, 9, 19, 12));
  await page.goto('/?e2e#grow/read/drop');
  await seedTaughtTopics(page, ['money-markets']);
  await page.reload();
  await page.getByRole('button', { name: /Money and markets/ }).click();
  await page.getByRole('button', { name: 'Start my first drop' }).click();
  await expect(page.locator('.learn-options')).toBeVisible();
  await expect(page.locator('.learn-ask')).not.toBeEmpty();
  await pickAnswer(page);
  await expect(page.locator('.learn-confidence-chips')).toHaveCount(0);
  await expect(page.getByText('How sure are you?')).toHaveCount(0);
  await page.getByRole('button', { name: /^Check(?: · |$)/ }).first().click();
  await expect(page.locator('.learn-feedback')).toBeVisible();
  await expect(page.locator('.learn-feedback').getByRole('button', { name: 'Next' })).toBeEnabled();
  await page.reload();
  await page.waitForFunction(() => !!window.__nandiTest);
  expect(await page.evaluate(() => window.__nandiTest!.learnConfidence())).toBe('fairly-sure');
});

test('Remember shows empty learning figures', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00')); // daytime: after shutdown the app opens the night deck
  // Spec 571: learning figures moved from You to Remember.
  await page.goto('/?e2e#grow/remember');
  const figures = page.getByRole('region', { name: 'How your learning is holding' });
  await expect(figures).toContainText('30-day recall: Builds after your first 30 days');
  await expect(figures).not.toContainText('When you feel sure');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('owner flag with a note updates the count and survives reload', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00')); // daytime: after shutdown the app opens the night deck
  test.setTimeout(90_000);
  await page.goto('/?e2e#you/settings');
  // Route-ready at each step: the settings screen, then the review screen and its count, have loaded.
  await expect(page.getByText('About this app')).toBeVisible({ timeout: 15_000 });
  await page.getByText('About this app').click();
  await page.getByRole('button', { name: 'Review content' }).click();
  await expect(page.getByRole('heading', { name: 'Review content' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('0 flagged')).toBeVisible();
  const first = page.locator('.content-review-item').first();
  await expect(first).toContainText('Correct answer:');
  await expect(first).toContainText('Source:');
  await first.getByRole('button', { name: 'Flag', exact: true }).click();
  await first.getByRole('textbox', { name: 'What needs a look?' }).fill('Check the source and feedback.');
  await first.getByRole('button', { name: 'Save flag' }).click();
  await expect(page.getByText('1 flagged')).toBeVisible({ timeout: 15_000 });
  // Dexie's live query shows the flag before its write commits; reloading in that window drops the write (5 Nov: the row
  // was gone after the reload in 2 of 40 runs at 4x CPU throttle). "Flag saved." appears only after the commit.
  await expect(page.getByText('Flag saved.')).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Review content' })).toBeVisible({ timeout: 15_000 });
  // The count reads the settings table after the reload; on a slow CI runner that took over 5 s (CI 41430170831).
  await expect(page.getByText('1 flagged')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.content-review-item').first()).toContainText('Check the source and feedback.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
