import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { dayKey } from '../../core/time';
import { formatDayKey } from '../../core/time/formatDayKey';
import { requestPersist } from '../../platform/storage';
import { db } from '../../data/db';
import { recordOpens, switchPauseToTen } from '../../data/repos/pause';
import { capturePhoneUsageOnce } from '../../data/repos/phoneUsage';
import { settleCalm } from '../yatra/calmKeeper';
import { privateTopicPacks } from '../../data/packs/privateBooks';
import { setPrivateTopics } from '../learn/flow';
import { getOrCreateDeviceId } from '../../data/device';
import { reconcileSolvedBoards } from '../../data/repos/puzzleRuns';
import { recordError } from '../errorRing';
import { Today } from '../screens/Today';
import { Now } from '../screens/Now';
import { TodayRings } from '../rings/TodayRings';
import { useLiveQuery } from 'dexie-react-hooks';
import { effectiveShutdown } from '../../core/tasks/planner';
import { useFocusKeeper } from '../tasks/useTaskBoard';
import { RULES } from '../../core/rules.config';
import { DelayedCardSkeleton } from './DelayedCardSkeleton';
import { back, backDestination, go, initializeHistory, navigationEventName, route, screenKey, tabOf } from './router';
import { changeRoute, routeMotionDone } from './routeMotion';
import { markLinkedEntry } from './entry';
import { areaOf } from '../areas';
import { useAreaOverride } from './AreaScope';
import { TabBar } from './TabBar';
import { useAppearance } from './useAppearance';
import { OfflineReady, UpdateBar } from './UpdateBar';
import { startReminderSync } from '../../platform/reminderSync';
import { recordAppOpened } from '../../platform/nudgeSync';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { nightPauseAvailable, nightPauseStatus } from '../../platform/nightPause';
import { startNightPauseSync } from '../../platform/nightPauseSync';
import { useNativeUpdater } from './useNativeUpdater';
import { NativeUpdateBar } from './NativeUpdateBar';
import { ContentReview } from '../screens/ContentReview';
import { OwnerPanel } from '../screens/OwnerPanel';
import { recordOwnerOpen } from '../../data/repos/owner';
import { OPEN_GAP_MS } from '../../core/owner/metrics';
import { adaptiveNight, shiftClock } from '../../core/adaptive/day';
import { useAutoBackup } from './useAutoBackup';
import { useForegroundMinutes } from './useForegroundMinutes';
import { useWidgetSync } from './useWidgetSync';
import { consumeWidgetLaunchRoute } from '../../platform/widget';
import { nightRouteTime, nightRouteTransition } from './nightRoute';
import { EconomyFeedback } from './EconomyFeedback';
import { MeetCast } from '../cast/MeetCast';
import { OpenMoment } from '../cast/OpenMoment';
import { StorybookList, StorybookScreen, weekFromRoute } from '../courtyard/Storybook';
import { HelpsWith } from '../screens/HelpsWith';
import { takeLaunchLink } from '../../platform/links';
import { useWelcomeNeeded, Welcome } from '../welcome/Welcome';

const Grow = lazy(() => import('../grow/Grow').then(module => ({ default: module.Grow })));
const QuestScreen = lazy(() => import('../quests660/Quests').then(module => ({ default: module.QuestScreen })));
const YouQuests = lazy(() => import('../quests660/Quests').then(module => ({ default: module.YouQuests })));
const QuestSettings = lazy(() => import('../quests660/Quests').then(module => ({ default: module.QuestSettings })));
const BookGameScreen = lazy(() => import('../bookGame/BookGame').then(module => ({ default: module.BookGameScreen })));
const SleepDoor = lazy(() => import('../grow/SleepDoor').then(module => ({ default: module.SleepDoor })));
const CrewScreen = lazy(() => import('../yatra/Crew').then(module => ({ default: module.CrewScreen })));
const CrewLinkScreen = lazy(() => import('../yatra/Crew').then(module => ({ default: module.CrewLinkScreen })));
const NightPlanSetting = lazy(() => import('../screens/NightPlanSetting').then(module => ({ default: module.NightPlanSetting })));
const Backup = lazy(() => import('../screens/Backup').then(module => ({ default: module.Backup })));
const GeneratorCheck = lazy(() => import('../screens/GeneratorCheck').then(module => ({ default: module.GeneratorCheck })));
const Learn = lazy(() => import('../screens/Learn').then(module => ({ default: module.Learn })));
const Chapter = lazy(() => import('../learn/Chapter').then(module => ({ default: module.Chapter })));
const BookCheck = lazy(() => import('../learn/BookCheck').then(module => ({ default: module.BookCheck })));
const HaveliDemo = lazy(() => import('../learn/HaveliDemo').then(module => ({ default: module.HaveliDemo })));
const KolamScreen = lazy(() => import('../night/KolamScreen').then(module => ({ default: module.KolamScreen })));
const ChikuDemo = lazy(() => import('../learn/ChikuDemo').then(module => ({ default: module.ChikuDemo })));
const ItemDemo = import.meta.env.VITE_E2E === '1' ? lazy(() => import('../learn/ItemDemo').then(module => ({ default: module.ItemDemo }))) : null;
// Spec 43: the practice engine on its test fixture. Only the e2e build has this import at all, so no release chunk
// carries the fixture (scripts/check-release-bundle.ts checks dist/).
const SkillDemo = import.meta.env.VITE_E2E === '1' ? lazy(() => import('../learn/SkillDemo').then(module => ({ default: module.SkillDemo }))) : null;
const Planner = lazy(() => import('../screens/Planner').then(module => ({ default: module.Planner })));
const Train = lazy(() => import('../screens/Train').then(module => ({ default: module.Train })));
const Mind = lazy(() => import('../screens/Mind').then(module => ({ default: module.Mind })));
const Ground = lazy(() => import('../screens/Ground').then(module => ({ default: module.Ground })));
const You = lazy(() => import('../screens/You').then(module => ({ default: module.You })));
// Spec 571 stage 2: the Yatra tab is the trek strip above Mor's plan; the Courtyard tab is home.
const loadYatraTab = () => import('../yatra/YatraTab');
const loadCourtyardHome = () => import('../courtyard/CourtyardHome');
const YatraTab = lazy(() => loadYatraTab().then(module => ({ default: module.YatraTab })));
const CourtyardHome = lazy(() => loadCourtyardHome().then(module => ({ default: module.CourtyardHome })));
/**
 * P18 follow-up (a9): the opening home screen's code starts loading with the first reads, not after the night check
 * lets the screen show (the night deck, Now, is in the main bundle). The lazy screen then finds the module loaded.
 */
function preloadOpening(key: string): void {
  const load = key.startsWith('you/courtyard') ? loadCourtyardHome : key === 'yatra' || key === 'plan' || key.startsWith('plan/quest/') ? loadYatraTab : null;
  void load?.().catch(() => undefined);
}
const CourtyardScreen = lazy(() => import('../courtyard/Courtyard').then(module => ({ default: module.CourtyardScreen })));
const Calm = lazy(() => import('../yatra/Calm').then(module => ({ default: module.Calm })));
const Journal = lazy(() => import('../yatra/Yatra').then(module => ({ default: module.Journal })));
const UsefulDays = lazy(() => import('../yatra/Yatra').then(module => ({ default: module.UsefulDays })));
const YouHistory = lazy(() => import('../screens/EconomyScreens').then(module => ({ default: module.YouHistory })));
const Night = lazy(() => import('../screens/Night').then(module => ({ default: module.Night })));
const NightPauseCard = lazy(() => import('../screens/NightPauseCard').then(module => ({ default: module.NightPauseCard })));
// Spec 39: by day the pause is the Pause card (the person's own plan); at night it stays the night card.
const PauseCard = lazy(() => import('../pause/PauseCard').then(module => ({ default: module.PauseCard })));
const PauseSetup = lazy(() => import('../pause/PauseSetup').then(module => ({ default: module.PauseSetup })));

export function AppShell() {
  const [path, setPath] = useState(route);
  // The route the screen shows or is crossing over to (popstate and hashchange both fire for one Back).
  const shownPath = useRef(path);
  // Spec 33 §7: private books imported on this phone join the library; a change re-renders the screen (booksGen).
  const privateRows = useLiveQuery(() => db.privatePacks.toArray(), []);
  const [booksGen, setBooksGen] = useState(0);
  useEffect(() => { if (privateRows && setPrivateTopics(privateTopicPacks(privateRows))) queueMicrotask(() => setBooksGen(gen => gen + 1)); }, [privateRows]);
  const [today, setToday] = useState(() => dayKey(Date.now()));
  const [clockTime, setClockTime] = useState(Date.now);
  const [pause, setPause] = useState<{ packageName: string; reason: string; minutes: number } | null>(null);
  // When the phone last answered whether a Pause card is waiting (the opening breath never covers one).
  const [pauseCheckedAt, setPauseCheckedAt] = useState(0);
  const nightSettings = useLiveQuery(() => db.settings.toArray(), []);
  const todayTasks = useLiveQuery(() => db.tasks.where('dayKey').equals(today).toArray(), [today]);
  const openingChecked = useRef(false);
  // P18 (post-16): the screen waits for the opening night check, so Home never paints and then gives way to the night
  // deck. A slow first read (more than ~400 ms) shows the screen anyway; the deck then opens as before.
  const [openingShown, setOpeningShown] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setOpeningShown(true), 400); return () => window.clearTimeout(timer); }, []);
  useEffect(() => preloadOpening(screenKey(route())), []);
  const wasNight = useRef<boolean | null>(null);
  const appearance = useAppearance();
  // A restore clears and refills every table; remount the always-visible live views so none keep stale rows.
  const [restoreGen, setRestoreGen] = useState(0);
  const restored = async () => { await appearance.reload(); setRestoreGen(gen => gen + 1); };
  const nativeUpdater = useNativeUpdater();
  const autoBackupWarning = useAutoBackup();
  // a11y C5: the phone ran out of room for NANDI's data: one line says so, and leads to a backup to keep a copy.
  const [storageFull, setStorageFull] = useState(false);
  useEffect(() => {
    const full = (reason: unknown) => {
      const error = reason as { name?: string; inner?: { name?: string } } | null;
      if (error?.name === 'QuotaExceededError' || error?.inner?.name === 'QuotaExceededError') setStorageFull(true);
    };
    const rejected = (event: PromiseRejectionEvent) => full(event.reason);
    const failed = (event: ErrorEvent) => full(event.error);
    const told = () => setStorageFull(true);
    window.addEventListener('unhandledrejection', rejected);
    window.addEventListener('error', failed);
    window.addEventListener('nandi:storage-full', told);
    return () => { window.removeEventListener('unhandledrejection', rejected); window.removeEventListener('error', failed); window.removeEventListener('nandi:storage-full', told); };
  }, []);
  useForegroundMinutes();
  const [welcomeNeeded, closeWelcome] = useWelcomeNeeded();
  useWidgetSync();
  // Spec 37: the app opens on Yatra, so the open focus is kept up to date (guard, Still working?) on every screen.
  useFocusKeeper();
  useEffect(() => {
    const refreshDate = () => { const now = Date.now(); setToday(dayKey(now)); setClockTime(now); };
    const interval = window.setInterval(refreshDate, 60_000);
    document.addEventListener('visibilitychange', refreshDate);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', refreshDate); };
  }, []);
  // Spec 45a: a route change cross-fades the page (routeMotion); the route is read when the change applies, so the latest wins.
  useEffect(() => { initializeHistory(); let first = true; const update = () => { const resolved = route(); if (location.hash !== `#${resolved}`) history.replaceState(history.state ?? { nandi: true }, '', `#${resolved}`); if (resolved === shownPath.current) return; shownPath.current = resolved; changeRoute(() => setPath(route()), { first }); first = false; }; update(); first = false; window.addEventListener('hashchange', update); window.addEventListener('popstate', update); window.addEventListener(navigationEventName(), update); void requestPersist(); return () => { window.removeEventListener('hashchange', update); window.removeEventListener('popstate', update); window.removeEventListener(navigationEventName(), update); }; }, []);
  // Spec 45a: the opening breath waits for the widget's answer, and a widget open is not an ordinary open.
  const [widgetChecked, setWidgetChecked] = useState(false);
  useEffect(() => { void consumeWidgetLaunchRoute().then(path => { if (path === '#night' || path === '#plan') { markLinkedEntry(); go(path.slice(1)); } }).catch(error => recordError('promise', error)).finally(() => setWidgetChecked(true)); }, []);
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
  useEffect(() => { void reconcileSolvedBoards(db).catch(error => recordError('window', error)); }, []);
  useEffect(() => {
    const now = Date.now(), today = dayKey(now);
    void db.settings.get('economyVisibleFrom').then(async row => {
      if (typeof row?.value === 'string' && row.value <= today && !row.deleted) return;
      await db.settings.put({ key: 'economyVisibleFrom', value: today, updatedAt: now, deleted: 0, deviceId: await getOrCreateDeviceId(db, now) });
    }).catch(error => recordError('promise', error));
  }, []);
  useEffect(() => {
    // Owner panel: one open per cold start, and one per return after a minute or more away.
    let hiddenAt = 0;
    const count = () => void recordOwnerOpen(db, Date.now()).catch(error => recordError('promise', error));
    count();
    const visibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= OPEN_GAP_MS) { hiddenAt = 0; count(); }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, []);
  useEffect(() => {
    if (Capacitor.isNativePlatform()) recordAppOpened();
    const opened = () => { if (Capacitor.isNativePlatform() && document.visibilityState === 'visible') recordAppOpened(); };
    document.addEventListener('visibilitychange', opened);
    window.addEventListener('pageshow', opened);
    const stop = startReminderSync(error => recordError('promise', error));
    return () => { stop(); document.removeEventListener('visibilitychange', opened); window.removeEventListener('pageshow', opened); };
  }, []);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let remove: (() => Promise<void>) | undefined;
    void LocalNotifications.addListener('localNotificationActionPerformed', async action => {
      const id = action.notification.extra?.reminderId;
      if (typeof id !== 'string') return;
      markLinkedEntry();
      const destination = id.startsWith('nudge:night:') ? 'night' : id.startsWith('nudge:morning:') ? 'plan' : (await db.reminders.get(id))?.refType === 'session' ? 'train' : 'plan';
      history.replaceState({ nandi: true, deckIndex: 0 }, '', `#${destination}`);
      window.dispatchEvent(new Event(navigationEventName()));
    }).then(handle => { if (disposed) void handle.remove(); else remove = () => handle.remove(); }).catch(error => recordError('promise', error));
    return () => { disposed = true; void remove?.(); };
  }, []);
  useEffect(() => startNightPauseSync(error => recordError('promise', error)), []);
  // Spec 55: a crew link that opened the app (App Links) is taken as a string and routed like any hash.
  useEffect(() => {
    const take = () => { void takeLaunchLink().then(route => { if (route) go(route); }).catch(error => recordError('promise', error)); };
    take(); window.addEventListener('nandi:link', take); document.addEventListener('visibilitychange', take);
    return () => { window.removeEventListener('nandi:link', take); document.removeEventListener('visibilitychange', take); };
  }, []);
  // Spec 38: a Calm sit the phone's player ended while NANDI was away is saved on return (once).
  useEffect(() => {
    const settle = () => { if (document.visibilityState === 'visible') void settleCalm(Date.now()).catch(error => recordError('promise', error)); };
    settle(); document.addEventListener('visibilitychange', settle);
    return () => document.removeEventListener('visibilitychange', settle);
  }, []);
  // Spec 39b: an "every open" Pause card moves to "after 10 min a day" once.
  useEffect(() => { void switchPauseToTen(db, Date.now()).catch(error => recordError('promise', error)); }, []);
  useEffect(() => {
    // Availability is read at each look: on the web it is the e2e stand-in, which a test can set after the app opened.
    // The opens log reads the phone's usage log at most every 10 minutes (spec 39).
    let readAt = 0;
    const check = () => {
      if (Capacitor.isNativePlatform() && document.visibilityState === 'visible' && Date.now() - readAt > 600_000) { readAt = Date.now(); void recordOpens(db, readAt).catch(error => recordError('promise', error)); }
      // Spec 46a: the daily minutes record reads finished days on the same opens (one read at a time, at most every 10 minutes).
      if (nightPauseAvailable() && document.visibilityState === 'visible') void capturePhoneUsageOnce(db, Date.now())?.catch(error => recordError('promise', error));
      if (nightPauseAvailable() && document.visibilityState === 'visible') void nightPauseStatus().then(status => { if (status.pendingPackage) setPause({ packageName: status.pendingPackage, reason: status.pendingReason ?? 'night', minutes: Number(status.pendingMinutes ?? 0) }); }).catch(error => recordError('promise', error)).finally(() => setPauseCheckedAt(Date.now()));
      else setPauseCheckedAt(Date.now());
    };
    check(); document.addEventListener('visibilitychange', check); window.addEventListener('pageshow', check); window.addEventListener('nandi:night-pause', check);
    return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('pageshow', check); window.removeEventListener('nandi:night-pause', check); };
  }, []);
  // a11y C8: after a route change (Back too), focus moves to the new screen's heading, or to main while it loads, so
  // reading starts at the new screen. Nothing moves if the person already focused something else or a dialog is open.
  // It keeps watch for about a second: a screen that loads in replaces its heading, and focus is placed again.
  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) { firstPath.current = false; return; }
    const before = document.activeElement;
    let tries = 0, frame = 0, live = true;
    let placed: HTMLElement | null = null;
    const place = () => {
      const now = document.activeElement;
      if ((now !== before && now !== document.body && now !== placed) || document.querySelector('[aria-modal="true"]')) return;
      const main = document.getElementById('main');
      const target = main?.querySelector<HTMLElement>('h1') ?? (tries >= 30 ? main : null);
      if (target && target !== now) {
        if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
        target.focus({ preventScroll: true });
        placed = target;
      }
      if (tries++ < 60) frame = requestAnimationFrame(place);
    };
    // Spec 45a: focus moves once the page has finished crossing over.
    void routeMotionDone().then(() => { if (live) frame = requestAnimationFrame(place); });
    return () => { live = false; cancelAnimationFrame(frame); };
  }, [path]);
  const tab = tabOf(path);
  const areaOverride = useAreaOverride();
  let screen;
  // Spec 571 stage 1: a moved screen is looked up by its old key (grow/read → read, grow/play → yatra/mind, …).
  const key = screenKey(path);
  if (key === 'ground/backup' || key === 'you/backup') screen = <Backup onRestored={restored} />;
  else if (key === 'you/history') screen = <YouHistory />;
  else if (key === 'you/contentreview') screen = <ContentReview />;
  else if (key === 'you/cast') screen = <MeetCast />;
  else if (key === 'you/courtyard') screen = <CourtyardHome />;
  // Spec 660: a quest card (courtyard/quest/<id>), and the board opened from a link (courtyard/quests[/<minutes>]).
  else if (/^you\/courtyard\/quest\/[a-z0-9-]+$/.test(key)) screen = <QuestScreen key={key} questId={key.split('/')[3]!} />;
  else if (/^you\/courtyard\/quests(\/(5|15|30|60))?$/.test(key)) screen = <CourtyardHome key={key} open boardMinutes={key.split('/')[3] ? Number(key.split('/')[3]) as 5 | 15 | 30 | 60 : undefined} />;
  else if (key === 'you/quests') screen = <YouQuests />;
  else if (key === 'you/quests/settings') screen = <QuestSettings />;
  // Spec 35, kept in layout B: a tap on a friend opens its corner (its area, its days, what the next stage adds).
  else if (key.startsWith('you/courtyard/view')) screen = <CourtyardScreen key={key} area={key.split('/')[3]} />;
  else if (key === 'you/stories') screen = <StorybookList />;
  else if (key === 'you/helps') screen = <HelpsWith />;
  // Spec 55: the crew screen, and where crew links land (every one goes through the one link validator).
  else if (key === 'yatra/crew' || key === 'yatra/crew/paste') screen = <CrewScreen key={key} paste={key === 'yatra/crew/paste'} />;
  else if (key.startsWith('crew/')) screen = <CrewLinkScreen key={key} route={key} />;
  else if (/^you\/story\/\d{8}$/.test(key)) screen = <StorybookScreen key={key} weekStart={weekFromRoute(key.slice(10))} />;
  else if (key === 'you/owner') screen = <OwnerPanel />;
  else if (key === 'you/night') screen = <Night />;
  // Spec 18: "Sleep earlier" starts on tonight's plan.
  else if (key === 'you/tonight') screen = <section className="screen"><p className="eyebrow">Sleep earlier</p><h1>Tonight</h1><NightPlanSetting firstRun /></section>;
  else if (key === 'you/settings') screen = <section className="screen"><p className="eyebrow">You</p><h1>Settings</h1>{nativeUpdater.available && <section className="card"><h2>App updates</h2>
    <p>Current version: {nativeUpdater.installed ? `${nativeUpdater.installed.versionName} (${nativeUpdater.installed.versionCode})` : 'Checking…'}</p>
    {/* Jenil 10 Nov: a found update can always be installed from here, Later or not. */}
    {nativeUpdater.update && nativeUpdater.installed ? <button type="button" disabled={nativeUpdater.busy} onClick={() => void nativeUpdater.install()}>{nativeUpdater.error ? 'Try again' : `Update to ${nativeUpdater.update.versionName} (${nativeUpdater.update.versionCode})`}</button>
      : <button type="button" className="secondary" onClick={() => void nativeUpdater.check(true)}>Check for updates</button>}
    {nativeUpdater.progress !== null && <progress value={nativeUpdater.progress} max={100} aria-label="Update download" />}
    {nativeUpdater.message && <p role="status">{nativeUpdater.message}</p>}
  </section>}<Ground {...appearance} /></section>;
  else if (key === 'mind/generator' || key === 'you/mind/generator') screen = <GeneratorCheck />;
  else if (key === 'tasks/plan' || key === 'plan/morning') screen = <Planner mode="plan" />;
  else if (key === 'tasks/shutdown' || key === 'plan/shutdown') screen = <Planner mode="shutdown" />;
  else if (key === 'plan/focus') screen = <Today />;
  else if (key === 'plan/pause') screen = <PauseSetup />;
  else if (import.meta.env.VITE_E2E === '1' && key === 'read/chiku-demo') screen = <ChikuDemo />;
  else if (ItemDemo && key === 'read/item-demo') screen = <ItemDemo />;
  else if (SkillDemo && key === 'read/skill-demo') screen = <SkillDemo />;
  // Spec 33: Read (books, chapters, the old drop) and its Games (Kapi's shelf, the old Mind).
  else if (key === 'read' || key === 'read/drop') screen = <Learn entry={key.split('/')[1]} />;
  else if (/^read\/book\/[a-z0-9-]+$/.test(key)) screen = <Learn key={key} entry="book" book={key.split('/')[2]} />;
  // Spec 40: the book game, and a deep link to one of its months (read-only once played, a plain line while locked).
  else if (/^read\/game\/[a-z0-9-]+(\/[a-z]{3})?$/.test(key)) screen = <BookGameScreen key={key} bookId={key.split('/')[2]!} month={key.split('/')[3]} />;
  else if (/^read\/chapter\/[a-z0-9-]+\/[a-z0-9-]+$/.test(key)) screen = <Chapter key={key} topicId={key.split('/')[2]!} moduleId={key.split('/')[3]!} />;
  else if (/^read\/check\/[a-z0-9-]+\/[a-z0-9-]+$/.test(key)) screen = <BookCheck key={key} topicId={key.split('/')[2]!} moduleId={key.split('/')[3]!} />;
  else if (key === 'read/lesson' || key === 'read/unit' || key === 'read/courses') screen = <Mind key={key} entry={key.split('/')[1]} />;
  // Spec 34: Yatra and its corners: Train (Nandi), Kapi's shelf (Mind) and Calm (Kachhua).
  else if (key === 'yatra') screen = <YatraTab />;
  else if (key === 'yatra/mind' || key.startsWith('yatra/mind/')) screen = <Mind key={key} entry={key.split('/').slice(2).join('/')} />;
  else if (key === 'yatra/train' || key.startsWith('yatra/train/')) screen = <Train entry={key.split('/')[2]} />;
  else if (key === 'yatra/calm') screen = <Calm />;
  else if (key === 'yatra/journal') screen = <Journal />;
  else if (key.startsWith('yatra/journal/')) screen = <Journal key={key} focus={key.slice('yatra/journal/'.length)} />;
  else if (key === 'yatra/days') screen = <UsefulDays />;
  // Spec 47c: every finished season's result, from the record.
  else if (key === 'ground') screen = <section className="screen"><h1>Ground</h1><Ground {...appearance} /></section>;
  else if (key === 'night') screen = <Now />;
  else if (key === 'kolam') screen = <KolamScreen />;
  else if (import.meta.env.VITE_E2E === '1' && key === 'read/haveli-demo') screen = <HaveliDemo />;
  else if (key === 'grow') screen = <Grow />;
  else if (key === 'grow/remember') screen = <Learn key={key} entry="remember" />;
  else if (key === 'grow/sleep') screen = <SleepDoor />;
  else if (key === 'plan' || key.startsWith('plan/quest/')) screen = <YatraTab questId={key.startsWith('plan/quest/') ? key.split('/')[2] : undefined} />;
  else if (tab === 'You') screen = <You />;
  else screen = <YatraTab />;
  const root = ['courtyard', 'plan', 'grow', 'yatra', 'you'].includes(path);
  // Spec 25: the route's area colours the screen; You stays neutral.
  return <div className={`app-shell${path === 'night' ? ' night-route' : ''}`} data-area={areaOverride ?? areaOf(path)} data-books={booksGen}><NativeUpdateBar updater={nativeUpdater} /><UpdateBar />{autoBackupWarning && <button type="button" className="auto-backup-warning" onClick={() => go('you/backup')}>Automatic backup couldn’t be saved. Tap to export by hand.</button>}{storageFull && <button type="button" className="auto-backup-warning storage-full" onClick={() => go('you/backup')}>This phone is out of room for NANDI’s data. Tap to save a backup copy.</button>}<header className="topbar"><div className="brand-slot"><h1 className="brand"><span className="brand-mark" aria-hidden="true">●</span>NANDI</h1><OfflineReady /></div><span className="top-date">{formatDayKey(today)}</span><TodayRings key={restoreGen} now={clockTime} /></header><main id="main" className="content">{!root && path !== 'night' && <div className="screen"><button type="button" className="screen-back" aria-label={`Back to ${backDestination()}`} onClick={() => back()}><span className="back-chevron" aria-hidden="true">‹</span>Back</button></div>}<Suspense fallback={<DelayedCardSkeleton />}>{openingShown ? screen : null}</Suspense></main>{path !== 'night' && <TabBar current={tab} />}<EconomyFeedback key={restoreGen} />{pause && <Suspense fallback={null}>{pause.reason === 'night' ? <NightPauseCard packageName={pause.packageName} reason={pause.reason} minutes={pause.minutes} close={() => setPause(null)} /> : <PauseCard packageName={pause.packageName} close={() => setPause(null)} />}</Suspense>}<OpenMoment night={path === 'night' || nightRouteTime(clockTime, RULES.night.defaultShutdown)} pause={!!pause} pauseCheckedAt={pauseCheckedAt} widgetChecked={widgetChecked} />{welcomeNeeded && <Welcome onDone={closeWelcome} />}</div>;
}
