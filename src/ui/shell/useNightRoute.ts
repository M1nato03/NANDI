import { useEffect, useRef, useState } from 'react';
import { adaptiveNight, shiftClock } from '../../core/adaptive/day';
import { RULES } from '../../core/rules.config';
import { effectiveShutdown } from '../../core/tasks/planner';
import { dayKey } from '../../core/time';
import type { SettingRow, TaskRow } from '../../data/types';
import { nightRouteTime, nightRouteTransition } from './nightRoute';
import { go, route } from './router';

/** P18 (post-16): how long the screen waits for the opening night check before it shows anyway. */
export const OPENING_FALLBACK_MS = 400;

/**
 * The night route: on open, after shutdown, the night deck opens; later, crossing shutdown or morning moves between the
 * deck and the day (nightRouteTransition). Returns whether the screen may show: P18 holds it until the opening check has
 * run, so Home never paints and then gives way to the deck. Reads slower than OPENING_FALLBACK_MS show the screen anyway,
 * and the deck still opens once they land.
 */
export function useNightRoute(nightSettings: readonly SettingRow[] | undefined, todayTasks: readonly TaskRow[] | undefined, clockTime: number): boolean {
  const openingChecked = useRef(false);
  const wasNight = useRef<boolean | null>(null);
  const [openingShown, setOpeningShown] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setOpeningShown(true), OPENING_FALLBACK_MS); return () => window.clearTimeout(timer); }, []);
  useEffect(() => {
    if (!nightSettings || !todayTasks) return;
    const setting = (key: string, fallback: string) => {
      const value = nightSettings.find(row => row.key === key && !row.deleted)?.value;
      return typeof value === 'string' ? value : fallback;
    };
    // A busy day moves the whole night later (spec 11 W5); shutdown moves with the bedtime.
    const night = adaptiveNight(nightSettings, todayTasks, dayKey(clockTime));
    const shutdown = shiftClock(effectiveShutdown(setting('planner.shutdown', RULES.night.defaultShutdown), setting('planner.bedtime', RULES.night.defaultBedtime)), night.shift);
    const active = nightRouteTime(clockTime, shutdown);
    if (!openingChecked.current) {
      openingChecked.current = true;
      wasNight.current = active;
      if (active && route() !== 'night') go('night');
      // K2 (Sat): the opening night check has run (the deck, if due, is open now); tests wait on it, not on a time.
      document.documentElement.dataset.nightChecked = '1';
      queueMicrotask(() => setOpeningShown(true));
      return;
    }
    const destination = nightRouteTransition(wasNight.current ?? active, active, route());
    wasNight.current = active;
    if (destination) go(destination);
  }, [nightSettings, todayTasks, clockTime]);
  return openingShown;
}
