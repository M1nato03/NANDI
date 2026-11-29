import { expect, test, type Page } from '@playwright/test';
import { waitForDb } from './helpers/db';

// Spec 575 §6 gate 4 (taps from the Yatra tab): a landmark names itself on tap; finishing a trail shows "Next: …" and
// the next trail's first place; walking already carried past the end shows the M1 line, once.
const NOON = new Date('2026-10-28T12:00:00');
const day = (n: number) => `2026-10-${String(20 + n).padStart(2, '0')}`;
const row = (kind: 'train' | 'mind' | 'calm', n: number, dayKey: string) => {
  const [mode, k] = kind === 'train' ? ['train', 'session'] : kind === 'mind' ? ['mind', 'board'] : ['calm', 'session'];
  return { id: `t575-${kind}-${n}-${dayKey}`, dayKey, mode, kind: k, refId: `r${n}`, inputs: kind === 'train' ? { xp: 60, workingSets: 6 } : {}, updatedAt: new Date(`${dayKey}T09:00:00`).getTime() + n * 60_000, deleted: 0, deviceId: 'e2e' };
};
const trail = (id: string, name: string, places: number) => {
  const ids = Array.from({ length: places }, (_, i) => `${id}-p${i}`);
  return {
    id, name, region: 'Test',
    places: ids.map((place, i) => ({ id: place, name: `${name} ${i}`, kind: i === 0 ? 'start' : 'camp', regionLine: 'Test', altitudeM: 2000 + i * 100, altitudeRangeM: [2000 + i * 100, 2000 + i * 100] })),
    legs: ids.slice(1).map((to, i) => ({ id: `${ids[i]}-${to}`, from: ids[i], to, landmark: { id: `${id}-mark-${i}`, name: `${name} mark ${i}`, kind: 'river' }, terrain: { zone: 'kullu-forest', features: [] }, postcard: { lines: ['One.', 'Two.'] }, sources: ['https://example.org/a'], constellation: `${name} kite ${i}` })),
  };
};
/** Legacy walk (no jarFrom): three sessions a day reach one place a day. */
const days = (count: number, extra = 0) => [...Array.from({ length: count * 3 }, (_, i) => row(i % 3 === 0 ? 'mind' : 'train', i, day(Math.floor(i / 3)))), ...Array.from({ length: extra }, (_, i) => row('calm', 100 + i, day(count)))];
async function seed(page: Page, facts: ReturnType<typeof row>[]) {
  await waitForDb(page, ['ledger', 'settings']);
  await page.evaluate(async facts => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(['ledger', 'settings'], 'readwrite');
      for (const fact of facts) transaction.objectStore('ledger').put(fact);
      transaction.objectStore('settings').put({ key: 'yatra.startDay', value: '2026-10-20', updatedAt: 1, deleted: 0, deviceId: 'e2e' });
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, facts);
  await page.reload();
}
/** The switch line is marked seen in a settings row as it shows; wait for that write before reloading. */
const seenRow = (page: Page, trailId: string) => expect.poll(() => page.evaluate(async key => {
  const database = await new Promise<IDBDatabase>((resolve, reject) => { const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  const value = await new Promise<unknown>(resolve => { const request = database.transaction('settings').objectStore('settings').get(key); request.onsuccess = () => resolve(request.result?.value); });
  database.close();
  return value;
}, `yatra.trailSwitchSeen.${trailId}`)).toBe(true);
async function openYatra(page: Page) {
  await page.evaluate(() => { location.hash = '#yatra'; });
  await expect(page.locator('.trek-strip .home-title h2')).toBeVisible({ timeout: 15_000 });
}
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: NOON });
  await page.goto('/?e2e#plan');
});

test('a landmark is a button: a tap names it in a caption outside the art', async ({ page }) => {
  await openYatra(page);
  await page.getByRole('button', { name: 'Rani Nallah' }).click();
  await expect(page.locator('.trek-landmark-caption')).toHaveText('Rani Nallah');
  await expect(page.locator('.trek-scene svg text')).toHaveCount(0);
});

// P1 (a9, 575 review 5): the far and mid ridge layers move on whole device pixels, so a ridge tile's edge never leaves
// a 1-px light line (sandakphu leg 5 had one at x=187 while the far layer sat at 602.37 px).
test('the ridge layers move on whole device pixels', async ({ page }) => {
  await openYatra(page);
  const scroller = page.locator('.trek-strip .trek-scroll');
  for (const left of [101, 257, 333]) {
    await scroller.evaluate((node, value) => { node.scrollLeft = value; }, left);
    await expect.poll(() => page.locator('.trek-strip .trek-layer').evaluateAll(nodes => nodes.map(node => {
      const moved = Number(/translateX\((-?[\d.]+)px\)/.exec((node as HTMLElement).style.transform)?.[1] ?? NaN) * devicePixelRatio;
      return Math.abs(moved - Math.round(moved)) < 1e-6;
    }))).toEqual([true, true]);
  }
});

// P3 (a9, 575 review 4): Home's scene is taller than the ground, so under the front hills the ground's colours reach the
// scene's bottom edge; a dip in the hills never shows the pale sky (the "pale wedge" in a stream's end fade).
test("on Home the ground's colours reach the scene's bottom, under the front hills", async ({ page }) => {
  await openYatra(page);
  const boxes = await page.evaluate(() => {
    const scene = document.querySelector('.trek-strip .trek-scene')!.getBoundingClientRect();
    const under = document.querySelector('.trek-strip .trek-ground-under');
    const front = document.querySelector<HTMLElement>('.trek-strip .trek-ridge-front');
    return { scene: scene.bottom, under: under?.getBoundingClientRect().bottom ?? null, z: under ? Number(getComputedStyle(under).zIndex) : null, frontZ: front ? Number(getComputedStyle(front).zIndex) : null };
  });
  expect(boxes.under).not.toBeNull();
  expect(boxes.under!).toBeGreaterThanOrEqual(boxes.scene);
  expect(boxes.z!).toBeLessThan(boxes.frontZ!);
});

// P29 (b2 14 Nov): under reduced motion a place sign marked cut hides at once. It used to run the global 0.01 ms
// transition on visibility, so a sign first styled whole showed cut until that transition ticked.
test('a place sign marked cut hides at once under reduced motion', async ({ page }) => {
  await openYatra(page);
  await expect(page.locator(".trek-strip .trek-place[data-cut='yes']").first()).toBeAttached();
  const after = await page.evaluate(() => {
    const sign = document.querySelector<HTMLElement>(".trek-strip .trek-place[data-cut='yes']")!;
    // Styled as whole first (as on a first paint), then the scene re-fits its labels (a scroll) in the same task.
    delete sign.dataset.cut;
    const before = getComputedStyle(sign).visibility;
    const nameBefore = getComputedStyle(sign.querySelector('b')!).visibility;
    document.querySelector('.trek-strip .trek-scroll')!.dispatchEvent(new Event('scroll'));
    // a9: visibility is inherited, so the name and the tick inside are checked too (a child mid-transition still paints).
    return { before, nameBefore, cut: sign.dataset.cut, visibility: getComputedStyle(sign).visibility, name: getComputedStyle(sign.querySelector('b')!).visibility, running: sign.getAnimations({ subtree: true }).map(animation => `${(animation.effect as KeyframeEffect | null)?.target?.tagName ?? '?'}:${(animation as CSSTransition).transitionProperty ?? animation.constructor.name}`) };
  });
  expect(after).toEqual({ before: 'visible', nameBefore: 'visible', cut: 'yes', visibility: 'hidden', name: 'hidden', running: [] });
});

test('finishing trail 1 shows "Next: …" once, then trail 2 from its first place', async ({ page }) => {
  await page.evaluate(trails => sessionStorage.setItem('nandi.e2eTrails', JSON.stringify(trails)), [trail('one', 'Trail One', 6), trail('two', 'Trail Two', 7)]);
  await seed(page, days(5));
  await openYatra(page);
  await expect(page.locator('.trek-switch-line')).toHaveText('Next: Trail Two');
  await expect(page.locator('.trek-journey-top strong')).toHaveText('At Trail Two 0. Next: Trail Two 1');
  // Trail One's five postcards stay in the Journal count.
  await expect(page.getByRole('button', { name: 'Journal · 5' })).toBeVisible();
  await seenRow(page, 'two');
  await page.reload();
  await openYatra(page);
  await expect(page.locator('.trek-journey-top strong')).toHaveText('At Trail Two 0. Next: Trail Two 1');
  await expect(page.locator('.trek-switch-line')).toHaveCount(0);
});

test('M1: walking already past the end shows "Your walking carried you on to …" once', async ({ page }) => {
  await page.evaluate(trails => sessionStorage.setItem('nandi.e2eTrails', JSON.stringify(trails)), [trail('one', 'Trail One', 6), trail('two', 'Trail Two', 7)]);
  await seed(page, days(6, 0));
  await openYatra(page);
  await expect(page.locator('.trek-switch-line')).toHaveText('Your walking carried you on to Trail Two.');
  await expect(page.locator('.trek-journey-top strong')).toHaveText('At Trail Two 1. Next: Trail Two 2');
  await seenRow(page, 'two');
  await page.reload();
  await openYatra(page);
  await expect(page.locator('.trek-switch-line')).toHaveCount(0);
});
