import { expect, test, type Page } from '@playwright/test';
import { textAt200 } from './helpers/text';

// Spec 661 §5: the owner's inbox links check, behind the owner PIN inside the owner panel. Each Try opens one candidate
// link as the Pause card would (the e2e stand-in in platform/nightPause.ts logs it); the owner marks where it landed;
// the view and the marks survive the trip to the app and back (a reload here) and go into a block to copy by hand.
// Nothing is written to the ledger.
const did = (page: Page) => page.evaluate(() => (JSON.parse(sessionStorage.getItem('nandi.e2ePause') ?? '{}') as { did?: string[] }).did ?? []);
const ledgerCount = (page: Page) => page.evaluate(async () => {
  const database = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); });
  const count = await new Promise<number>(resolve => { const request = database.transaction('ledger').objectStore('ledger').count(); request.onsuccess = () => resolve(request.result); });
  database.close();
  return count;
});
async function openCheck(page: Page) {
  await page.goto('/?e2e#you/owner');
  const entry = page.getByRole('button', { name: 'Inbox links check' });
  await expect(page.getByLabel('PIN').or(entry)).toBeVisible();
  if (await page.getByLabel('PIN').isVisible()) {
    await page.getByLabel('PIN').fill('2468');
    await page.getByRole('button', { name: /Save PIN|Open/ }).click();
  }
  await entry.click();
  return page.getByRole('region', { name: 'Inbox links check' });
}
const PHONE = { appVersions: {
  'com.instagram.android': { installed: true, versionName: '312.0.0.33.111' },
  'com.facebook.katana': { installed: true, versionName: '450.0' },
  'com.facebook.orca': { installed: true, versionName: '440.1' },
} };

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-18T12:00:00'));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/?e2e#you');
  await page.evaluate(phone => sessionStorage.setItem('nandi.e2ePause', JSON.stringify(phone)), PHONE);
});

test('spec 661: Try opens each link as the card would, the marks survive the trip back, and the record names them; nothing is saved', async ({ page }) => {
  const before = await ledgerCount(page);
  const check = await openCheck(page);
  const instagram = check.getByRole('region', { name: 'Instagram' });
  await expect(instagram).toContainText('Installed, version 312.0.0.33.111');
  // An app that isn't installed can't be tried.
  await expect(check.getByRole('region', { name: 'X' })).toContainText('Not installed');
  await expect(check.getByRole('region', { name: 'X' }).getByRole('button', { name: 'Try link 1' })).toBeDisabled();
  await instagram.getByRole('button', { name: 'Try link 1' }).click();
  expect((await did(page)).at(-1)).toBe('try:com.instagram.android:instagram://direct-inbox');
  await expect(instagram).toContainText('The phone opened the link.');
  const landed = (page: Page) => page.getByRole('group', { name: 'Instagram, link 1: where did it land?' }).getByRole('button', { name: 'Opens the inbox' });
  await landed(page).click();
  await expect(landed(page)).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(landed(page)).toHaveAttribute('aria-pressed', 'true');
  const facebook = check.getByRole('region', { name: 'Facebook (Messenger)' });
  await expect(facebook).toContainText('Opens in com.facebook.orca: installed, version 440.1');
  await facebook.getByRole('button', { name: 'Try link 1' }).click();
  expect((await did(page)).at(-1)).toBe('try:com.facebook.katana:fb-messenger://>com.facebook.orca');
  const block = check.getByLabel('Results to copy');
  await expect(block).toHaveValue(/^NANDI inbox links check, 2026-11-18\n/);
  await expect(block).toHaveValue(/\nInstagram: com\.instagram\.android 312\.0\.0\.33\.111\n- instagram:\/\/direct-inbox: Opens the inbox \(the phone opened the link\)\n/);
  await expect(block).toHaveValue(/\n- fb-messenger:\/\/ in com\.facebook\.orca: not marked \(the phone opened the link\)\n/);
  expect(await ledgerCount(page)).toBe(before);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await check.getByRole('button', { name: 'Back to owner numbers' }).click();
  await expect(page.getByRole('heading', { name: 'How NANDI is doing' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'How NANDI is doing' })).toBeVisible();
});

test('spec 661: the inbox check fits at 200% text, with every mark in reach', async ({ page }) => {
  const check = await openCheck(page);
  await check.getByRole('region', { name: 'Instagram' }).getByRole('button', { name: 'Try link 2' }).click();
  await textAt200(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const marks = page.getByRole('group', { name: 'Instagram, link 2: where did it land?' }).getByRole('button');
  await expect(marks).toHaveCount(3);
  for (const mark of await marks.all()) {
    await mark.scrollIntoViewIfNeeded();
    await expect(mark).toBeInViewport();
    const box = (await mark.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
});
