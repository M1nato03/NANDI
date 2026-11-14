// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SettingRow, TaskRow } from '../../data/types';
import { route } from './router';
import { OPENING_FALLBACK_MS, useNightRoute } from './useNightRoute';

// P18 (post-16, a9): the screen waits for the opening night check, with a fallback for slow reads.
const late = new Date('2026-10-17T23:30:00').getTime();
const noon = new Date('2026-10-17T12:00:00').getTime();
type Reads = { settings?: SettingRow[]; tasks?: TaskRow[]; at: number };
const open = (initialProps: Reads) => renderHook(({ settings, tasks, at }: Reads) => useNightRoute(settings, tasks, at), { initialProps });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  history.replaceState(null, '', '#courtyard');
  delete document.documentElement.dataset.nightChecked;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

it('reads held after shutdown: Home shows at the fallback, and the deck still opens when the reads land', async () => {
  const hook = open({ at: late });
  expect(hook.result.current).toBe(false);
  act(() => { vi.advanceTimersByTime(OPENING_FALLBACK_MS - 1); });
  expect(hook.result.current).toBe(false);
  act(() => { vi.advanceTimersByTime(1); });
  expect(hook.result.current).toBe(true);
  expect(route()).toBe('courtyard');
  expect(document.documentElement.dataset.nightChecked).toBeUndefined();
  await act(async () => { hook.rerender({ settings: [], tasks: [], at: late }); });
  expect(route()).toBe('night');
  expect(document.documentElement.dataset.nightChecked).toBe('1');
  expect(hook.result.current).toBe(true);
});

it('reads in time after shutdown: the screen shows once the check has run, on the deck, before the fallback', async () => {
  const hook = open({ at: late });
  act(() => { vi.advanceTimersByTime(50); });
  expect(hook.result.current).toBe(false);
  await act(async () => { hook.rerender({ settings: [], tasks: [], at: late }); });
  expect(route()).toBe('night');
  expect(hook.result.current).toBe(true);
});

it('by day the check keeps Home and lets it show', async () => {
  const hook = open({ settings: [], tasks: [], at: noon });
  await act(async () => { await Promise.resolve(); });
  expect(route()).toBe('courtyard');
  expect(document.documentElement.dataset.nightChecked).toBe('1');
  expect(hook.result.current).toBe(true);
});
