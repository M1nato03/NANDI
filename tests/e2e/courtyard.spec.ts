import { expect, test, type Page } from '@playwright/test';
import { textAt200 } from './helpers/text';
import { openMore } from './helpers/plan';
import { waitForDb } from './helpers/db';

type Fact = { id: string; dayKey: string; mode: string; kind: string; refId: string; inputs: Record<string, unknown>; updatedAt: number; deleted: 0; deviceId: string };
let count = 0;
const fact = (day: string, mode: string, kind: string, inputs: Record<string, unknown> = {}): Fact => ({
  id: `${kind}:courtyard-e2e-${++count}`, dayKey: day, mode, kind, refId: `courtyard-e2e-${count}`, inputs,
  updatedAt: new Date(`${day}T12:00:00`).getTime() + count, deleted: 0, deviceId: 'courtyard-e2e',
});
const daysBefore = (day: string, n: number) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${day}T12:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10));
async function seed(page: Page, facts: Fact[]) {
  await waitForDb(page, ['ledger']);
  await page.evaluate(async rows => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('nandi'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('ledger', 'readwrite');
      for (const row of rows) transaction.objectStore('ledger').put(row);
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    database.close();
  }, facts);
  await page.reload();
}

test('the courtyard grows from practice days and opens from Plan', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-20T12:00:00'));
  await page.goto('/#plan');
  // Seven training days, today included, and one finished task today.
  await seed(page, [...daysBefore('2026-10-20', 7).map(day => fact(day, 'train', 'session', { xp: 100 })), fact('2026-10-20', 'tasks', 'done', { wasPlanned: true })]);
  await openMore(page);
  const banner = page.getByRole('button', { name: /Open the courtyard/ });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('2 friends are busy with you today.');
  await expect(page.locator('.courtyard-banner [data-cast="Nandi"]')).toHaveAttribute('data-pose', 'cheer');
  await expect(page.locator('.courtyard-banner [data-cast="Kapi"]')).toHaveAttribute('data-pose', 'idle');
  await banner.click();
  // Spec 571 stage 2: the banner opens the Courtyard (layout B); a tap on a friend opens its corner (spec 35).
  await expect(page).toHaveURL(/#courtyard$/);
  await expect(page.getByRole('heading', { name: 'Courtyard', exact: true })).toBeAttached();
  await page.locator('.courtyard-friend-tap[data-area="train"]').click();
  await expect(page).toHaveURL(/#courtyard\/view\/train$/);
  const nandi = page.getByRole('region', { name: 'Nandi card' });
  await expect(nandi).toContainText('7 days of training · stage 2 of 5 · done today');
  await expect(nandi).toContainText('7 more days of training add dumbbells.');
  await page.getByRole('button', { name: /^Kachhua, Sleep/ }).click();
  const kachhua = page.getByRole('region', { name: 'Kachhua card' });
  await expect(kachhua).toContainText('0 on-time nights · stage 0 of 5');
  await expect(kachhua).toContainText('3 more on-time nights add a sleeping mat.');
  await expect(page.getByRole('region', { name: 'Neem tree' })).toContainText('7 active days · stage 2 of 5');
});

test('the courtyard sleeps at night and the storybook tells the week', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-19T12:00:00'));
  await page.goto('/#plan');
  await seed(page, [...daysBefore('2026-10-18', 5).map(day => fact(day, 'mind', 'board', { daily: true })), fact('2026-10-14', 'bonuses', 'lightsout', { metTarget: true })]);
  // Monday: Plan offers the story of the week that just ended (in More, item 183).
  await openMore(page);
  await page.getByRole('button', { name: /Your week as a story/ }).click();
  await expect(page.getByRole('heading', { name: 'Your week as a story' })).toBeVisible();
  const book = page.locator('.storybook');
  await expect(book).toContainText('12 Oct – 18 Oct');
  await page.getByRole('button', { name: 'Turn the page' }).click();
  await expect(book).toContainText('5');
  await expect(book.locator('[data-cast="Kapi"]')).toBeVisible();
  await page.getByRole('button', { name: 'Turn the page' }).click();
  await expect(book.locator('[data-cast="Kachhua"]')).toBeVisible();
  await page.getByRole('button', { name: 'Turn the page' }).click();
  await page.getByRole('button', { name: 'The end' }).click();
  await expect(page.getByRole('heading', { name: 'Storybooks' })).toBeVisible();
  await expect(page.getByRole('button', { name: /12 Oct – 18 Oct/ })).toContainText('2 friends in this story');
});

// P28 (b2 14 Nov): a friend's view at 200% text. The six friend chips go two to a row, so no chip's words run past it
// and the page never scrolls sideways; a separator dot keeps to the word before it, so no line starts with "·".
test("a friend's view fits at 200% text", async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-21T12:00:00'));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#you/courtyard');
  await expect(page.locator('div.courtyard-b')).toBeVisible();
  const chips = page.locator('.courtyard-screen .courtyard-chip');
  const rows = () => chips.evaluateAll(nodes => new Set(nodes.map(node => Math.round(node.getBoundingClientRect().top))).size);
  await page.evaluate(() => { location.hash = '#courtyard/view/sleep'; });
  await expect(page.getByRole('region', { name: 'Kachhua card' })).toBeVisible();
  await expect(chips).toHaveCount(6);
  // At normal text the chips stay three to a row.
  expect(await rows()).toBe(2);
  await textAt200(page);
  await expect.poll(rows).toBe(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  for (const chip of await chips.all()) {
    const fit = await chip.evaluate(node => [node, ...node.querySelectorAll('*')].every(part => part.scrollWidth <= part.clientWidth));
    expect(fit, await chip.innerText()).toBe(true);
  }
  // Each "·" sits on the same line as the last letter before it.
  const startsLine = await page.locator('.courtyard-screen').evaluate(root => {
    const chars: { node: Text; at: number }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) for (let at = 0; at < node.data.length; at += 1) chars.push({ node, at });
    const top = ({ node, at }: { node: Text; at: number }) => { const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + 1); return range.getBoundingClientRect().top; };
    const bad: string[] = [];
    chars.forEach((char, index) => {
      if (char.node.data[char.at] !== '·') return;
      let before = index - 1;
      while (before >= 0 && /\s/.test(chars[before]!.node.data[chars[before]!.at]!)) before -= 1;
      if (before >= 0 && Math.abs(top(chars[before]!) - top(char)) > 4) bad.push(char.node.parentElement?.textContent ?? '');
    });
    return bad;
  });
  expect(startsLine).toEqual([]);
});

test('every friend sleeps after bedtime', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-10-21T02:30:00'));
  await page.goto('/#you/courtyard');
  const leave = page.getByRole('button', { name: 'Leave night deck' });
  await expect(leave).toBeVisible();
  await leave.click();
  await page.evaluate(() => { location.hash = '#you/courtyard'; });
  // Layout B (stage 2): the home's courtyard sleeps.
  await expect(page.locator('div.courtyard-b.courtyard-night')).toBeVisible();
  for (const name of ['Nandi', 'Moti', 'Chiku', 'Kapi', 'Mor', 'Kachhua']) await expect(page.locator(`.courtyard-b [data-cast="${name}"]`)).toHaveAttribute('data-pose', 'rest');
  // b2 9 Nov: the card offers no next move at night, only the resting line; the sheet still opens to the week and crew.
  await expect(page.locator('.courtyard-rest-row')).toHaveText('Resting till morning.');
  await expect(page.locator('.courtyard-card .next-move')).toHaveCount(0);
  await expect(page.locator('.courtyard-rest-row').locator('a, button')).toHaveCount(0);
  await page.locator('.courtyard-card-handle').click();
  await expect(page.locator('.courtyard-card .crew-bar, .courtyard-card [data-section="crew"]').first()).toBeVisible();
  // And a corner's view says so in words.
  await page.evaluate(() => { location.hash = '#courtyard/view/sleep'; });
  await expect(page.locator('.courtyard-screen .courtyard-caption')).toHaveText('The courtyard is asleep. See you in the morning.');
  for (const name of ['Nandi', 'Moti', 'Chiku', 'Kapi', 'Mor', 'Kachhua']) await expect(page.locator(`.courtyard-screen .courtyard [data-cast="${name}"]`)).toHaveAttribute('data-pose', 'rest');
  // b2 14 Nov (P20): after the home, the friend's view keeps its two cards in the page, not as the home's fixed sheet
  // stacked over each other (layoutB.css's sheet rule is scoped to the home).
  const cards = page.locator('.courtyard-screen .courtyard-card');
  await expect(cards).toHaveCount(2);
  const boxes = await cards.evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { position: getComputedStyle(node).position, top: r.top, bottom: r.bottom }; }));
  for (const box of boxes) expect(box.position).not.toBe('fixed');
  expect(boxes[0]!.bottom).toBeLessThanOrEqual(boxes[1]!.top);
});
