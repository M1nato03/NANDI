import { expect, test, type Page } from '@playwright/test';
import { openMore } from './helpers/plan';

// The notice's own 4 s timer runs on the page clock, and page.clock.install lets that clock flow in real time. The old
// test looked for the notice after the sheet closed, so a runner that stalled for more than 4 s (gate-p19-ee0986d) saw
// it come and go before the first look. A recorder in the page now notes, on the page clock, when the sheet closed and
// when the notice came and went; nothing here depends on how quickly the test looks.
type Seen = { closedAt?: number; shows: number; shownAt?: number; hiddenAt?: number; fits?: boolean };
const seen = (page: Page) => page.evaluate(() => (window as unknown as { offlineSeen: Seen }).offlineSeen);

for (const wait of [10_000, 60_001]) {
  test(`offline-ready notice waits for a task sheet (${wait} ms)`, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-05T12:00:00') });
    await page.goto('/?e2e#plan');
    await openMore(page);
    const input = page.getByPlaceholder('Add a task, e.g. call bank 15m');
    await input.click();
    await input.fill('Read a page');
    await page.getByRole('button', { name: 'Add task', exact: true }).click();
    await page.getByRole('region', { name: 'Today', exact: true }).locator('.task-title-button').filter({ hasText: 'Read a page' }).click();
    const sheet = page.getByRole('dialog', { name: 'Task detail Read a page' });
    await expect(sheet).toBeVisible();
    // Clear the first-install marker, start the recorder (it watches what the notice itself watches), then use the
    // guarded hook to run the real once-only path.
    await page.evaluate(async () => {
      const record: Seen = { shows: 0 };
      (window as unknown as { offlineSeen: Seen }).offlineSeen = record;
      let showing = false;
      new MutationObserver(() => {
        if (record.closedAt === undefined && !document.querySelector('[aria-modal="true"], .sheet-backdrop')) record.closedAt = Date.now();
        const notice = document.querySelector('.offline-ready-toast');
        if (notice && !showing) {
          record.shows += 1;
          record.shownAt ??= Date.now();
          const tabs = document.querySelector('.tabbar');
          record.fits = !!tabs && notice.getBoundingClientRect().bottom <= tabs.getBoundingClientRect().top;
        }
        if (!notice && showing) record.hiddenAt = Date.now();
        showing = !!notice;
      }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-modal', 'class'] });
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('nandi');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise<void>((resolve, reject) => {
        const transaction = database.transaction('settings', 'readwrite');
        transaction.objectStore('settings').delete('offlineReadyShown');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
      database.close();
      window.dispatchEvent(new Event('nandi:e2e-offline-ready'));
    });
    // The marker proves the hook fired before advancing its deadline.
    await expect.poll(() => page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>(resolve => {
        const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result);
      });
      const saved = await new Promise<boolean>(resolve => {
        const request = database.transaction('settings').objectStore('settings').get('offlineReadyShown');
        request.onsuccess = () => resolve(request.result?.value === true);
      });
      database.close();
      return saved;
    })).toBe(true);
    const toast = page.getByRole('status', { name: 'Offline ready' });
    await page.clock.runFor(wait);
    // Never while the sheet is open, not even for a moment.
    expect((await seen(page)).shows).toBe(0);
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(sheet).toBeHidden();
    if (wait > 60_000) {
      await expect(toast).not.toBeVisible();
      expect((await seen(page)).shows).toBe(0);
      return;
    }
    // It shows once the sheet has gone, above the tab bar (spec 571 E10: it keeps its place at the top of the page
    // flow; shell.spec: it never covers a button), for its 4 s on the page clock, and then it is gone.
    await expect.poll(async () => (await seen(page)).shows).toBe(1);
    const shown = await seen(page);
    expect(shown.shownAt! >= shown.closedAt!).toBe(true);
    expect(shown.fits).toBe(true);
    await page.clock.runFor(4000);
    await expect(toast).not.toBeVisible();
    const gone = await seen(page);
    expect(gone.hiddenAt! - gone.closedAt!).toBeGreaterThanOrEqual(4000);
    await page.evaluate(() => window.dispatchEvent(new Event('nandi:e2e-offline-ready')));
    await expect(toast).not.toBeVisible();
    expect((await seen(page)).shows).toBe(1);
  });
}
