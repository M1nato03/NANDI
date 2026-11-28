import { expect, test } from '@playwright/test';
import { openMore } from './helpers/plan';
import { getRows } from './helpers/db';

test('finishing a repeating task plans the next one at the same time', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-10-23T08:00:00') });
  await page.goto('/#plan');
  await openMore(page);
  await page.getByPlaceholder('Add a task, e.g. call bank 15m').click();
  await page.getByPlaceholder('Add a task, e.g. call bank 15m').fill('Morning walk');
  await page.getByLabel('Minutes').fill('20');
  await page.getByLabel('Repeat').selectOption('weekdays');
  await page.getByLabel('Start time').fill('2026-10-23T09:00');
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const today = page.getByRole('region', { name: 'Today', exact: true });
  await expect(today).toContainText('Morning walk');
  await today.getByRole('button', { name: 'Done: Morning walk' }).click();
  await expect(page.locator('.mor-done .done-mark')).toHaveCount(1);
  // helpers/db waits for the app's own database instead of opening a bare one (which creates an empty v1 and can
  // block Dexie); this site also never closed its connection, which is the shape that hangs the next boot.
  const rows = await getRows<{ title: string; dayKey: string; status: string; scheduledStart?: number; repeatOf?: string }>(page, 'tasks');
  const next = rows.filter(row => row.repeatOf).map(row => ({ title: row.title, dayKey: row.dayKey, status: row.status, time: new Date(row.scheduledStart!).toTimeString().slice(0, 5) }));
  // Friday's walk is done, so the next one waits for Monday at 09:00.
  expect(next).toEqual([{ title: 'Morning walk', dayKey: '2026-10-26', status: 'planned', time: '09:00' }]);
});
