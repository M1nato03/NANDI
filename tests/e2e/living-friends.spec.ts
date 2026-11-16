import { expect, test } from '@playwright/test';

// Spec 31, living friends: one shared set of small moments for every friend, never in the way.
test('Meet the cast: tapping a pose card plays its natural moment, once per tap', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-03T12:00:00')); // daytime: after shutdown the app opens the night deck
  await page.goto('/?e2e#you/cast');
  const card = page.getByRole('button', { name: 'Kapi cheer: play' });
  await card.click();
  await expect(card.locator('svg')).toHaveAttribute('data-moment', 'hop');
  await page.getByRole('button', { name: 'Kachhua rest: play' }).click();
  await expect(page.getByRole('button', { name: 'Kachhua rest: play' }).locator('svg')).toHaveAttribute('data-moment', 'settle');
});

test('a friend mid-hop never blocks a tap on what lies under it', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-03T12:00:00')); // daytime: after shutdown the app opens the night deck
  await page.goto('/?e2e#you/cast');
  const card = page.getByRole('button', { name: 'Nandi cheer: play' });
  await card.click();
  const first = await card.locator('.cast-move').evaluate(node => { (node as HTMLElement).dataset.mark = 'first'; return true; });
  expect(first).toBe(true);
  // The svg takes no pointer events, so a second tap mid-animation still reaches the card and restarts the hop.
  await card.click();
  await expect(card.locator('svg')).toHaveCSS('pointer-events', 'none');
  await expect(card.locator('svg')).toHaveAttribute('data-moment', 'hop');
  await expect(card.locator('.cast-move[data-mark="first"]')).toHaveCount(0);
});

test('reduced motion: no friend moves anywhere, only the pose', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.setFixedTime(new Date('2026-11-03T12:00:00'));
  // Spec 571: Read now opens through Grow.
  // b2 16 Nov (CI 43759816077): a route is read only once it is on screen. While a lazy route loads, React keeps the
  // screen before it in the DOM, hidden (display: none !important); a hash-only goto returns at once, so the old read
  // saw the hidden cast screen on grow/read and plan, and once read nodes the swap had just detached (all "").
  // So: the route's own landmark, no hidden screen, its friends drawn, then every node read in one evaluate.
  const routes = [
    ['you/cast', page.getByRole('heading', { name: 'Meet the cast' })],
    ['grow/read', page.getByRole('region', { name: "Chiku's stage" })],
    ['plan', page.getByRole('region', { name: "Mor's stage" })],
  ] as const;
  for (const [route, landmark] of routes) {
    await page.goto(`/?e2e#${route}`);
    await expect(landmark, route).toBeVisible();
    await expect(page.locator('#main [style*="display: none"]'), route).toHaveCount(0);
    // b2 16 Nov: the friends come in after the landmark (plan's trail read 5 of its 11 at the first one), so wait until
    // the count holds: two reads about 300 ms apart give the same number, above 0.
    let last = -1;
    await expect.poll(async () => {
      const now = await page.locator('#main .cast-svg').count();
      const held = now > 0 && now === last;
      last = now;
      return held;
    }, { message: `${route}: the friends drawn hold steady`, intervals: [300] }).toBe(true);
    if (route === 'you/cast') await page.getByRole('button', { name: 'Mor cheer: play' }).click();
    const seen = await page.evaluate(() => ({
      friends: document.querySelectorAll('#main .cast-svg').length,
      moving: [...document.querySelectorAll('.cast-svg, .cast-svg *')].map(node => getComputedStyle(node).animationName).filter(name => name !== 'none'),
    }));
    // A route with no friend on it would pass with nothing checked.
    expect(seen.friends, route).toBeGreaterThan(0);
    expect(seen.moving, route).toEqual([]);
  }
});

test('six friends hopping together move only by transform and opacity (no layout work)', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-03T12:00:00')); // daytime: after shutdown the app opens the night deck
  await page.goto('/?e2e#you/cast');
  const props = await page.evaluate(() => {
    const seen = new Set<string>();
    for (const sheet of [...document.styleSheets]) {
      let rules: CSSRuleList;
      try { rules = sheet.cssRules; } catch { continue; }
      for (const rule of [...rules]) {
        if (!(rule instanceof CSSKeyframesRule) || !/^cast-/.test(rule.name)) continue;
        for (const frame of [...rule.cssRules] as CSSKeyframeRule[]) for (const name of [...frame.style]) seen.add(name);
      }
    }
    return [...seen];
  });
  expect(props.length).toBeGreaterThan(0);
  expect(props.filter(name => !['transform', 'opacity'].includes(name))).toEqual([]);
});

