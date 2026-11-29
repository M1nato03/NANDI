import { expect, test, type Page } from '@playwright/test';
import { waitForDb } from './helpers/db';

// P30 (a9/b2 14 Nov): at a phone's 2.625 px ratio, ridge-meadow's far tile edge fell mid-pixel and its light wall showed
// through as a 1-px line (sandakphu leg 5). The ridge over the wall now runs past the tile's edges. This measures the
// far band's columns at each ridge-meadow tile edge in view against their neighbours, as seam_scan_dpr.py does.
test.use({ deviceScaleFactor: 2.625 });

const START = '2026-10-01';
const dayOf = (n: number) => new Date(Date.parse(`${START}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const row = (kind: 'train' | 'mind', n: number, dayKey: string) => ({ id: `seam-${kind}-${n}-${dayKey}`, dayKey, mode: kind, kind: kind === 'train' ? 'session' : 'board', refId: `r${n}`, inputs: kind === 'train' ? { xp: 60, workingSets: 6 } : {}, updatedAt: new Date(`${dayKey}T09:00:00`).getTime() + n * 60_000, deleted: 0, deviceId: 'seam' });
/** The legacy walk: three sessions reach one place a day; `legs` whole days, then one session today. */
const walk = (legs: number) => [...Array.from({ length: legs * 3 }, (_, i) => row(i % 3 === 0 ? 'mind' : 'train', i, dayOf(Math.floor(i / 3)))), row('train', 999, dayOf(legs))];
async function seed(page: Page, facts: ReturnType<typeof row>[]) {
  await waitForDb(page, ['ledger', 'settings']);
  await page.evaluate(async ({ facts, start }) => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(['ledger', 'settings'], 'readwrite');
      for (const fact of facts) transaction.objectStore('ledger').put(fact);
      transaction.objectStore('settings').put({ key: 'yatra.startDay', value: start, updatedAt: 1, deleted: 0, deviceId: 'seam' });
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, { facts, start: START });
}

test('at a 2.625 px ratio no light line shows at a far ridge-meadow tile edge (sandakphu leg 5)', async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${dayOf(15)}T12:00:00`));
  await page.goto('/?e2e#plan');
  await seed(page, walk(15));
  await page.goto('/?e2e#yatra');
  await page.reload();
  const scene = page.locator('.trek-strip .trek-scene');
  await expect(scene).toBeVisible({ timeout: 15_000 });
  const close = page.getByRole('button', { name: 'Keep in the journal' });
  if (await close.isVisible({ timeout: 1500 }).catch(() => false)) await close.click();
  // The ridge layers take their parallax from the scroll handler; run it once so the far layer stands where a person
  // sees it (in headless runs the first scroll event can lag). Normal motion, so the move applies at once.
  await page.locator('.trek-strip .trek-scroll').dispatchEvent('scroll');
  await expect(page.locator('.trek-strip .trek-layer').first()).toHaveAttribute('style', /translateX\(/);
  await page.waitForTimeout(400);
  const box = (await scene.boundingBox())!;
  // The far ridge-meadow tile edges in view, in the scene's own CSS px.
  const edges = await page.evaluate(left => [...document.querySelectorAll('.trek-strip .trek-ridge-far .trek-zone[data-zone="ridge-meadow"] svg')]
    .map(svg => svg.getBoundingClientRect().left - left).filter(x => x > 8 && x < 352), box.x);
  expect(edges.length).toBeGreaterThan(0);
  const png = (await page.screenshot({ clip: box })).toString('base64');
  const lines = await page.evaluate(async ({ png, edges, dpr }) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d')!;
    context.drawImage(bitmap, 0, 0);
    const { data, width } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const at = (x: number, y: number) => { const i = (y * width + x) * 4; return [data[i]!, data[i + 1]!, data[i + 2]!]; };
    const sum = (a: number[], b: number[]) => Math.abs(a[0]! - b[0]!) + Math.abs(a[1]! - b[1]!) + Math.abs(a[2]! - b[2]!);
    // Above Home's bottom band (the ground and the front hills), rows where the columns 4 px either side agree.
    return edges.map(edge => {
      const x = edge * dpr, from = Math.floor(x) - 1, to = Math.ceil(x) + 1;
      let rows = 0;
      for (let y = 0; y < Math.floor(276 * dpr); y++) {
        const left = at(from - 3, y), right = at(to + 3, y);
        if (sum(left, right) > 6) continue;
        const ref = left.map((value, i) => (value + right[i]!) / 2);
        let worst = 0;
        for (let c = from; c <= to; c++) worst = Math.max(worst, sum(at(c, y), ref));
        if (worst >= 12) rows++;
      }
      return { edge: Math.round(edge * 10) / 10, rows };
    });
  }, { png, edges, dpr: 2.625 });
  // Before the fix this junction had about 100 such rows; a ridge outline crossing it gives a handful.
  for (const line of lines) expect(line.rows, `far ridge-meadow tile edge at ${line.edge} css`).toBeLessThan(20);
});
