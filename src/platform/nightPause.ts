import { Capacitor, registerPlugin } from '@capacitor/core';
import { RULES } from '../core/rules.config';
import type { LockEvent, UsageEvent } from '../core/plan/chhutti';
import type { GuardEvent } from '../core/focusGuard';
import { INBOX_LINKS, type InboxLink } from '../core/pauseInbox';

type Status = { usageAllowed: boolean; overlayAllowed: boolean; pendingPackage: string; pendingReason?: string; pauseOffUntil?: number };
type NightPausePlugin = {
  status(): Promise<Status>;
  openUsageSettings(): Promise<void>;
  openAppInfo(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  test(options: { durationMs: number }): Promise<void>;
  configure(options: { enabled: boolean; bedtime: string; packages: string; leadMinutes: number; dayMode: string; dayLimitMinutes: number; pauseCard: boolean; pauseFrom: string; pauseTo: string }): Promise<void>;
  launcherApps(): Promise<{ apps: { packageName: string; label: string }[] }>;
  focusEvents(options: { from: number; to: number }): Promise<{ available: boolean; events?: { type: string; at: number; pkg?: string }[] }>;
  clearPending(): Promise<void>;
  openApp(options: { packageName: string; snoozeMs: number; uri?: string; target?: string }): Promise<{ opened?: string }>;
  appVersion(options: { packageName: string }): Promise<{ installed?: boolean; versionName?: string }>;
  windowEvents(options: { from: number; to: number; packages: string }): Promise<{ available: boolean; logStart?: number; events?: UsageEvent[]; lockSafe?: boolean }>;
  lockEvents(options: { since: number }): Promise<{ available: boolean; events?: LockEvent[] }>;
  installedApps(options: { packages: string }): Promise<{ installed: string[] }>;
};

const native = registerPlugin<NightPausePlugin>('NightPause');

/**
 * End-to-end tests describe what the phone's pause would report (spec 39), the same way focusGuard.ts does: a pending
 * app, the permissions, and a log of what NANDI asked the phone to do. Never set in the app itself.
 */
// b2 15 Nov: only the Playwright build (VITE_E2E=1) has the stand-in, as platform/updater.ts; production bundles drop it,
// its key and all, so nothing in sessionStorage can steer the phone or the card.
const E2E_PAUSE = import.meta.env.VITE_E2E === '1' ? 'nandi.e2ePause' : '';
type FakePause = Partial<Status> & { did?: string[]; usage?: GuardEvent[]; inboxLinks?: Record<string, InboxLink>; appVersions?: Record<string, AppVersion> };
function fake(): FakePause | null {
  if (!E2E_PAUSE) return null;
  try { const raw = sessionStorage.getItem(E2E_PAUSE); return raw ? JSON.parse(raw) as FakePause : null; } catch { return null; }
}
function fakeDid(change: Partial<FakePause>, action: string): void {
  const current = fake();
  if (!current) return;
  try { sessionStorage.setItem(E2E_PAUSE, JSON.stringify({ ...current, ...change, did: [...(current.did ?? []), action] })); } catch { /* storage is optional */ }
}

export const nightPauseAvailable = () => Capacitor.isNativePlatform() || fake() !== null;
export async function nightPauseStatus(): Promise<Status> {
  const test = fake();
  if (test) return { usageAllowed: test.usageAllowed ?? true, overlayAllowed: test.overlayAllowed ?? true, pendingPackage: test.pendingPackage ?? '', pendingReason: test.pendingReason, pauseOffUntil: test.pauseOffUntil };
  return Capacitor.isNativePlatform() ? native.status() : { usageAllowed: false, overlayAllowed: false, pendingPackage: '' };
}
export async function openUsageSettings(): Promise<void> { if (Capacitor.isNativePlatform()) await native.openUsageSettings(); }
export async function openNightPauseAppInfo(): Promise<void> { if (Capacitor.isNativePlatform()) await native.openAppInfo(); }
export async function openOverlaySettings(): Promise<void> { if (Capacitor.isNativePlatform()) await native.openOverlaySettings(); }
/** Treats the next few minutes as the bedtime window, so the pause can be tried by day. */
export async function testNightPause(durationMs: number): Promise<void> { if (Capacitor.isNativePlatform()) await native.test({ durationMs }); }
/**
 * The night pause, and (spec 39) the Pause card: by day it pauses only while `pause.on`, inside `from`–`to` or, with no
 * window, all day until the night window starts.
 */
export async function configureNightPause(enabled: boolean, bedtime: string, packages: string[], day: { mode: string; limitMinutes: number }, pause: { on: boolean; from: string; to: string } = { on: false, from: '', to: '' }): Promise<void> {
  if (Capacitor.isNativePlatform()) await native.configure({ enabled, bedtime, packages: packages.join(','), leadMinutes: RULES.night.pauseLeadMin, dayMode: day.mode, dayLimitMinutes: day.limitMinutes, pauseCard: pause.on, pauseFrom: pause.from, pauseTo: pause.to });
}
export async function clearNightPause(): Promise<void> {
  if (fake()) return fakeDid({ pendingPackage: '' }, 'clear');
  if (Capacitor.isNativePlatform()) await native.clearPending();
}
/** Spec 661: with `inbox` the phone opens that link inside its target app (falling back to the app itself). */
export async function openPausedApp(packageName: string, snoozeMs: number, inbox?: InboxLink | null): Promise<void> {
  if (fake()) return fakeDid({ pendingPackage: '' }, `open:${packageName}:${snoozeMs}${inbox ? `:${inbox.uri}${inbox.target ? `>${inbox.target}` : ''}` : ''}`);
  if (Capacitor.isNativePlatform()) await native.openApp({ packageName, snoozeMs, ...(inbox ? { uri: inbox.uri, ...(inbox.target ? { target: inbox.target } : {}) } : {}) });
}
/** Spec 661: the checked inbox links (the e2e stand-in may seed its own, as the map ships empty until the phone check). */
export const pauseInboxLinks = (): Readonly<Record<string, InboxLink>> => fake()?.inboxLinks ?? INBOX_LINKS;
export type AppVersion = { installed: boolean; versionName: string };
/** Spec 661, the owner's inbox check: whether an app is installed and its version name (null where the phone can't say, as on the web). */
export async function readAppVersion(packageName: string): Promise<AppVersion | null> {
  const test = fake();
  if (test) return test.appVersions?.[packageName] ?? { installed: false, versionName: '' };
  if (!Capacitor.isNativePlatform()) return null;
  const result = await native.appVersion({ packageName });
  return { installed: result.installed === true, versionName: typeof result.versionName === 'string' ? result.versionName : '' };
}
/**
 * Spec 661, the owner's inbox check: opens one candidate link exactly as the card would, with a minute of quiet so no
 * Pause card covers where it lands. 'inbox': the phone opened the link; 'app': it fell back to the app; 'failed'.
 */
export async function tryInboxLink(packageName: string, link: InboxLink): Promise<'inbox' | 'app' | 'failed'> {
  if (fake()) { fakeDid({}, `try:${packageName}:${link.uri}${link.target ? `>${link.target}` : ''}`); return 'inbox'; }
  if (!Capacitor.isNativePlatform()) return 'failed';
  try {
    const result = await native.openApp({ packageName, snoozeMs: 60_000, uri: link.uri, ...(link.target ? { target: link.target } : {}) });
    return result?.opened === 'inbox' ? 'inbox' : 'app';
  } catch { return 'failed'; }
}
/** Spec 39: every app this phone can open, for "Add another app" (null on the web). */
export async function readLauncherApps(): Promise<{ packageName: string; label: string }[] | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const result = await native.launcherApps();
  return Array.isArray(result.apps) ? result.apps.filter(app => typeof app?.packageName === 'string' && typeof app?.label === 'string') : [];
}

/** Spec 39, the opens log: the phone's usage events from `from` to `to`, or null where there is no usage log (web, no access). */
export async function readUsageEvents(from: number, to: number): Promise<GuardEvent[] | null> {
  const test = fake();
  if (test) return test.usage ? test.usage.filter(event => event.at >= from && event.at <= to) : null;
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const log = await native.focusEvents({ from, to });
    return log.available ? (log.events ?? []) as GuardEvent[] : null;
  } catch { return null; }
}

/** Spec 24 #1: the phone's usage events (every app, screen, start-up) for one past window; null where there is no usage log (web, no access). */
export async function readWindowEvents(from: number, to: number, packages: string[]): Promise<{ logStart?: number; events: UsageEvent[]; lockSafe?: boolean } | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const result = await native.windowEvents({ from, to, packages: packages.join(',') });
  return result.available ? { logStart: result.logStart, events: Array.isArray(result.events) ? result.events : [], lockSafe: result.lockSafe === true } : null;
}

/** The lock self-test's events since `since`: NANDI's own activities resumed and paused, and the lock screen shown. */
export async function readLockEvents(since: number): Promise<LockEvent[] | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const result = await native.lockEvents({ since });
  return result.available ? (Array.isArray(result.events) ? result.events : []) : null;
}

/** Which of these packages this phone can see installed now (the default apps are in the manifest's <queries>). */
export async function readInstalledApps(packages: string[]): Promise<string[] | null> {
  if (!Capacitor.isNativePlatform()) return null;
  const result = await native.installedApps({ packages: packages.join(',') });
  return Array.isArray(result.installed) ? result.installed : [];
}
