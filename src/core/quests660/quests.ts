import type { LedgerRow, SettingRow } from '../../data/types';
import { seededShuffle, seededUnit } from '../learn/engine/shuffle';
import { AREAS, areaOf } from '../courtyard/courtyard';

/**
 * Spec 660 "Quests": one-sitting real-world quests from the courtyard friends (jenil-a9's 66, all approved by Jenil
 * 8 Nov). Everything is derived from ledger facts in their own mode, `quests660`, so the board never touches Plan's
 * weekly side quests (`mode: 'quests'`, unchanged by Jenil's ruling). The fact kinds are prefixed `quest-` because
 * several economy paths read `kind === 'done'` as a Plan task.
 */
export const QUEST_MODE = 'quests660';
export const QUEST_KIND = { accept: 'quest-accept', swap: 'quest-swap', skip: 'quest-skip', own: 'quest-own', done: 'quest-done' } as const;
/** The first day quests pay (written once in reconcile, kept across a restore like v10From/v11From). */
export const QUESTS_FROM_KEY = 'economy.v12From';
export const SAFETY_KEY = 'quests.safety';
export const SAFETY_ASKED_KEY = 'quests.safetyAsked';

export type QuestFriend = 'Nandi' | 'Moti' | 'Chiku' | 'Kapi' | 'Mor' | 'Kachhua';
export const QUEST_FRIENDS: readonly QuestFriend[] = ['Mor', 'Chiku', 'Moti', 'Kapi', 'Nandi', 'Kachhua'];
export type QuestWhere = 'home' | 'travel' | 'outside';
export const QUEST_WHERE: readonly QuestWhere[] = ['home', 'travel', 'outside'];
export type QuestMinutes = 5 | 15 | 30 | 60;
export const QUEST_MINUTES: readonly QuestMinutes[] = [5, 15, 30, 60];
export type QuestTrack = 'courage' | 'speak';
export interface QuestSafety { strangers: boolean; transit: boolean; afterDark: boolean }
export interface BoardQuest {
  id: string; friend: QuestFriend; track?: QuestTrack; step?: number; minutes: QuestMinutes; where: QuestWhere[];
  predicts: boolean; gentle: boolean; safety: QuestSafety; door?: 'read'; from595?: boolean; text: { en: string; hinglish: string };
}
export interface BoardPack { id: string; version: string; title: string; source?: string; quests: BoardQuest[] }

/** The pack's own rules (checked by validate-packs; the board file is not a Learn pack). */
export function boardErrors(pack: BoardPack): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  const perFriend = new Map<QuestFriend, number>();
  const steps = new Map<QuestTrack, number[]>();
  for (const quest of pack.quests ?? []) {
    const at = `quest ${quest.id}`;
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(quest.id ?? '')) errors.push(`${at}: id must be a slug`);
    if (ids.has(quest.id)) errors.push(`${at}: duplicate id`);
    ids.add(quest.id);
    if (!QUEST_FRIENDS.includes(quest.friend)) errors.push(`${at}: unknown friend ${String(quest.friend)}`);
    perFriend.set(quest.friend, (perFriend.get(quest.friend) ?? 0) + 1);
    if (!QUEST_MINUTES.includes(quest.minutes)) errors.push(`${at}: minutes must be 5, 15, 30 or 60`);
    if (!quest.where?.length || quest.where.some(where => !QUEST_WHERE.includes(where))) errors.push(`${at}: where must list home, travel or outside`);
    if (!quest.text?.en?.trim() || !quest.text?.hinglish?.trim()) errors.push(`${at}: needs English and Hinglish`);
    if ((quest.text?.en ?? '').length > 160) errors.push(`${at}: English over 160 characters`);
    if (/\(595|wraps |demo quest/.test(quest.text?.en ?? '')) errors.push(`${at}: an editor’s note is left in the text`);
    // Predictions are for the Courage and Speak steps only (a9 §0: P = no for every friend quest).
    if (quest.predicts !== (quest.track !== undefined)) errors.push(`${at}: predicts must be set on track steps only`);
    if (quest.track) steps.set(quest.track, [...steps.get(quest.track) ?? [], quest.step ?? 0]);
    const safety = quest.safety ?? {};
    if (typeof safety.strangers !== 'boolean' || typeof safety.transit !== 'boolean' || typeof safety.afterDark !== 'boolean') errors.push(`${at}: safety needs strangers, transit and afterDark`);
  }
  for (const friend of QUEST_FRIENDS) if ((perFriend.get(friend) ?? 0) < 6) errors.push(`${friend} needs at least 6 quests`);
  for (const [track, list] of steps) {
    const sorted = [...list].sort((a, b) => a - b);
    if (sorted.some((step, i) => step !== i + 1)) errors.push(`${track} steps must run 1..${sorted.length} with no gaps`);
  }
  return errors;
}

export const NO_SAFETY: QuestSafety = { strangers: false, transit: false, afterDark: false };
/** The three switches; all off until the person turns one on (Jenil 8 Nov: nothing is assumed from a profile). */
export function readSafety(settings: readonly SettingRow[]): QuestSafety {
  const value = settings.find(row => row.key === SAFETY_KEY && !row.deleted)?.value;
  if (!value || typeof value !== 'object') return NO_SAFETY;
  const raw = value as Partial<QuestSafety>;
  return { strangers: raw.strangers === true, transit: raw.transit === true, afterDark: raw.afterDark === true };
}
/** A quest is allowed when every kind it is tagged with has its switch on. */
export const allowed = (quest: BoardQuest, safety: QuestSafety) =>
  (!quest.safety.strangers || safety.strangers) && (!quest.safety.transit || safety.transit) && (!quest.safety.afterDark || safety.afterDark);

export interface BoardFilter { minutes?: QuestMinutes; where?: QuestWhere }
export interface BoardInput {
  day: string; quests: readonly BoardQuest[]; safety: QuestSafety;
  /** A soft day shows gentle quests only. */
  soft?: boolean;
  /** Quests swapped away today (never back the same day). */
  swapped?: readonly string[];
  filter?: BoardFilter;
  /** P19: the friends of the person's picks (spec 52's goals; none for "Everything"). */
  picked?: readonly QuestFriend[];
  /** P19: whose doors were used on each day (`doorsUsedByDay`); only days from `BOARD_HISTORY_FROM` are read. */
  used?: ReadonlyMap<string, ReadonlySet<QuestFriend>>;
  /** FIX 1 (b2 15 Nov): today's board as first drawn on this phone (the day cache), so nothing re-deals it today. */
  drawn?: readonly string[];
  /** FIX 1: quests with an accept or done fact today; each keeps its friend's place. */
  touched?: readonly string[];
  /** FIX 1 (8): what this phone showed on each of the last 3 days (the day cache); used for "not shown in 3 days". */
  shownBefore?: ReadonlyMap<string, readonly string[]>;
}

/**
 * FIX 1 (b2 15 Nov, a9's nine points): today's board, once drawn on this phone, holds until tomorrow. The row keeps
 * today's ids and the last 3 days' (for the no-repeat rule). It describes this phone, so it is device-local: never in a
 * backup, kept through a restore, and losing it loses nothing (the board is drawn again).
 */
export const BOARD_DAY_KEY = 'quests.boardDay';
export interface BoardDay { day: string; ids: string[]; before: { day: string; ids: string[] }[] }
const isIds = (value: unknown): value is string[] => Array.isArray(value) && value.every(id => typeof id === 'string');
const keyDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
/** The stored row, if it is well formed and not dated after `today` (a clock set back reads it as absent). */
export function readBoardDay(settings: readonly SettingRow[], today: string): BoardDay | null {
  const value = settings.find(row => row.key === BOARD_DAY_KEY && !row.deleted)?.value as Partial<BoardDay> | undefined;
  if (!value || typeof value !== 'object' || !keyDay(value.day) || !isIds(value.ids) || value.day > today) return null;
  const before = Array.isArray(value.before) ? value.before.filter((row): row is { day: string; ids: string[] } => !!row && keyDay(row.day) && isIds(row.ids)) : [];
  return { day: value.day, ids: value.ids, before };
}
/** What this phone showed on the 3 days before `today`, from the row (its own day rolls in once it is past). */
export function shownBeforeOf(row: BoardDay | null, today: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (!row) return out;
  const from = dayOf(dayIndex(today) - BOARD_TUNING.noRepeatDays);
  for (const entry of [...row.before, { day: row.day, ids: row.ids }]) if (entry.day >= from && entry.day < today) out.set(entry.day, entry.ids);
  return out;
}
/** The row to store when today's board is (re)drawn: today's ids, and the 3 days before that this phone showed. */
export function nextBoardDay(previous: BoardDay | null, today: string, ids: readonly string[]): BoardDay {
  const before = [...shownBeforeOf(previous, today)].sort(([a], [b]) => a.localeCompare(b)).map(([day, shown]) => ({ day, ids: [...shown] }));
  return { day: today, ids: [...ids], before };
}
/**
 * Today's row holds an id the board can no longer show: swapped away, its safety switch now off, gone from the pack, or
 * (b2 15 Nov) not gentle on a soft day, so a soft day's board is stored too and holds like any other.
 */
export function boardDayStale(row: BoardDay, input: Pick<BoardInput, 'quests' | 'safety' | 'swapped' | 'soft'>): boolean {
  const swapped = new Set(input.swapped ?? []);
  return row.ids.some(id => { const quest = input.quests.find(row => row.id === id); return !quest || !allowed(quest, input.safety) || swapped.has(id) || (!!input.soft && !quest.gentle); });
}

const eligible = (quest: BoardQuest, input: Pick<BoardInput, 'safety' | 'soft' | 'filter'>) => allowed(quest, input.safety) && (!input.soft || quest.gentle)
  && (input.filter?.minutes === undefined || quest.minutes === input.filter.minutes) && (input.filter?.where === undefined || quest.where.includes(input.filter.where));

const EPOCH = Date.parse('2026-01-01T00:00:00Z');
const dayIndex = (day: string) => Math.round((Date.parse(`${day}T00:00:00Z`) - EPOCH) / 86_400_000);
const dayOf = (index: number) => new Date(EPOCH + index * 86_400_000).toISOString().slice(0, 10);

/**
 * P19, 660 §2.3 in full (b2 15 Nov, shape C). Each friend's base weight is its share of the pack (its lane size over
 * the mean), so a person who picked nothing and used no doors gets the old deck's mix. On top: +0.5 when the person
 * picked that friend (spec 52) and up to +1 for the days its door was used in the 14 days before (`doorsUsedByDay`).
 * Each day every friend banks its share of the 3 places (3 x weight / total) and the 3 with the most banked show, each
 * paying 1 back (a seeded nudge of up to `jitter` breaks near ties), so over time each shows in proportion to its weight.
 * A friend not on the board for `dueDays` comes first. The deal replays every day from one fixed start, so each day
 * agrees on what the days before it showed (a deal that restarts in blocks repeated quests and stretched the gaps:
 * see the P19 reachability run, idea-engine/p19).
 */
export const BOARD_TUNING = { pickedWeight: 0.5, usedWeight: 1, usedDays: 14, dueDays: 4, noRepeatDays: 3, jitter: 0.5 };
/** The deal's fixed first day (just before spec 660 shipped on 13 Nov). */
const BOARD_START = '2026-11-01';

/** Which friends' doors were used on each day: the courtyard's own practice facts (a session, a task done, a board, a chapter…). */
export function doorsUsedByDay(facts: readonly LedgerRow[], nightFrom?: string): Map<string, Set<QuestFriend>> {
  const out = new Map<string, Set<QuestFriend>>();
  for (const fact of facts) {
    const area = areaOf(fact, nightFrom);
    if (!area) continue;
    const friend = AREAS.find(row => row.id === area)!.friend;
    const day = out.get(fact.dayKey) ?? new Set<QuestFriend>();
    day.add(friend);
    out.set(fact.dayKey, day);
  }
  return out;
}

/** The first day whose doors matter to any board. */
export const BOARD_HISTORY_FROM = dayOf(dayIndex(BOARD_START) - BOARD_TUNING.usedDays);

interface Lane { size: number; at: (position: number) => BoardQuest }
/**
 * One friend's quests in a seeded order per lap, so every one comes round once a lap. A lap never opens with one of the
 * previous lap's last 3, so a friend shown on four days running never repeats a quest inside 3 days.
 */
function laneOf(quests: readonly BoardQuest[], seed: string): Lane {
  const laps: BoardQuest[][] = [];
  const lap = (k: number): BoardQuest[] => {
    for (let next = laps.length; next <= k; next++) {
      let order = seededShuffle(quests, `${seed}:${next}`);
      const before = laps[next - 1];
      if (before && quests.length >= 6) {
        const tail = new Set(before.slice(-3).map(quest => quest.id));
        const rest = order.filter(quest => !tail.has(quest.id));
        order = [...rest.slice(0, 3), ...order.filter(quest => tail.has(quest.id)), ...rest.slice(3)];
      }
      laps.push(order);
    }
    return laps[k]!;
  };
  return { size: quests.length, at: position => lap(Math.floor(position / quests.length))[position % quests.length]! };
}

interface Deal { boards: Map<number, BoardQuest[]>; order: QuestFriend[]; position: Map<QuestFriend, number>; lanes: Map<QuestFriend, Lane> }
/**
 * The base boards (no soft day, filter or swaps) from `anchor` to `upTo`, and the friends' order and lane positions at
 * the start of `upTo`. Each day: the friends in credit order (due friends first); the first 3 friends with quests each
 * show their lane's next quest.
 */
function deal(anchor: number, upTo: number, input: BoardInput): Deal {
  const picked = new Set(input.picked ?? []);
  const lanes = new Map(QUEST_FRIENDS.map(friend => [friend, laneOf(input.quests.filter(quest => quest.friend === friend && allowed(quest, input.safety)), `quests660:${friend}:${anchor}`)]));
  // b2 15 Nov: nothing picked and no doors used keeps the old deck's mix, each friend by its share of the pack.
  const mean = [...lanes.values()].reduce((sum, lane) => sum + lane.size, 0) / QUEST_FRIENDS.length;
  const base = new Map(QUEST_FRIENDS.map(friend => [friend, mean ? lanes.get(friend)!.size / mean : 0]));
  const position = new Map(QUEST_FRIENDS.map(friend => [friend, 0]));
  const last = new Map(QUEST_FRIENDS.map(friend => [friend, anchor]));
  const boards = new Map<number, BoardQuest[]>();
  // Door days as marks from `anchor - usedDays`, and a running count of each friend's marks in the 14 days before the day.
  const window = BOARD_TUNING.usedDays;
  const from = anchor - window;
  const marks = new Map(QUEST_FRIENDS.map(friend => [friend, new Uint8Array(upTo - from + 1)]));
  for (const [day, friends] of input.used ?? []) {
    const at = dayIndex(day) - from;
    if (at >= 0 && at <= upTo - from) for (const friend of friends) { const row = marks.get(friend); if (row) row[at] = 1; }
  }
  const used = new Map(QUEST_FRIENDS.map(friend => [friend, marks.get(friend)!.subarray(0, window).reduce((a, b) => a + b, 0)]));
  const credit = new Map(QUEST_FRIENDS.map(friend => [friend, 0]));
  /** Each friend's credit after `index`'s share is added (not kept until the day is dealt). */
  const creditOn = () => {
    const weight = (friend: QuestFriend) => lanes.get(friend)!.size ? base.get(friend)! + (picked.has(friend) ? BOARD_TUNING.pickedWeight : 0) + BOARD_TUNING.usedWeight * used.get(friend)! / window : 0;
    const total = QUEST_FRIENDS.reduce((sum, friend) => sum + weight(friend), 0) || 1;
    return new Map(QUEST_FRIENDS.map(friend => [friend, Math.min(2, credit.get(friend)! + 3 * weight(friend) / total)]));
  };
  const orderOn = (index: number, next: Map<QuestFriend, number>) => {
    // The most banked first; a seeded nudge breaks near ties, so the rhythm isn't the same every week.
    const key = (friend: QuestFriend) => next.get(friend)! + BOARD_TUNING.jitter * seededUnit(`quests660:${index}:${friend}`);
    const drawn = [...QUEST_FRIENDS].sort((a, b) => key(b) - key(a));
    const due = (friend: QuestFriend) => index - last.get(friend)! >= BOARD_TUNING.dueDays;
    return [...drawn.filter(due), ...drawn.filter(friend => !due(friend))];
  };
  // After dealing `index`, the window moves on one day: `index` comes in and the day 14 before it goes out (today's own
  // doors never change today's board).
  const slide = (index: number) => {
    for (const friend of QUEST_FRIENDS) { const row = marks.get(friend)!; used.set(friend, used.get(friend)! + row[index - from]! - row[index - from - window]!); }
  };
  for (let index = anchor; ; index++) {
    const next = creditOn();
    const order = orderOn(index, next);
    if (index === upTo) return { boards, order, position: new Map(position), lanes };
    const today: BoardQuest[] = [];
    for (const friend of order) {
      const lane = lanes.get(friend)!;
      if (!lane.size) continue;
      today.push(lane.at(position.get(friend)!));
      position.set(friend, position.get(friend)! + 1);
      last.set(friend, index);
      if (today.length === 3) break;
    }
    for (const friend of QUEST_FRIENDS) credit.set(friend, next.get(friend)! - (today.some(quest => quest.friend === friend) ? 1 : 0));
    boards.set(index, today);
    slide(index);
  }
}

/** The door days that a deal from `from` to `to` reads, as one string (today's own doors are never read). */
function usedSignature(used: BoardInput['used'], from: number, to: number): string {
  const rows: string[] = [];
  for (const [day, friends] of used ?? []) {
    const index = dayIndex(day);
    if (index >= from && index < to && friends.size) rows.push(`${index}:${[...friends].sort().join('')}`);
  }
  return rows.sort().join(';');
}
const deals = new WeakMap<readonly BoardQuest[], Map<string, Deal>>();
/** The same deal for every board on a screen (Home's row, the sheet, a quest page): the deal is the costly part. */
function sharedDeal(anchor: number, upTo: number, input: BoardInput): Deal {
  const key = [anchor, upTo, input.safety.strangers, input.safety.transit, input.safety.afterDark, [...input.picked ?? []].sort().join(','),
    usedSignature(input.used, anchor - BOARD_TUNING.usedDays, upTo)].join('|');
  let byKey = deals.get(input.quests);
  if (!byKey) { byKey = new Map(); deals.set(input.quests, byKey); }
  const hit = byKey.get(key);
  if (hit) return hit;
  const fresh = deal(anchor, upTo, input);
  if (byKey.size >= 8) byKey.clear();
  byKey.set(key, fresh);
  return fresh;
}

/** How many places today's view can fill: one per friend with a quest it can show, up to 3. */
const placesFor = (input: BoardInput) => Math.min(3, new Set(input.quests.filter(quest => eligible(quest, input)).map(quest => quest.friend)).size);

/**
 * FIX 1, a9's order: today's cached ids that still pass (not swapped, allowed, gentle on a soft day, matching the
 * filter), with a quest taken on or done today in its friend's place; then the other quests taken on or done today.
 * Never two from one friend. No deal is needed for this part.
 */
function boardHead(input: BoardInput): BoardQuest[] {
  const swapped = new Set(input.swapped ?? []);
  const byId = (id: string) => input.quests.find(quest => quest.id === id);
  const shows = (quest: BoardQuest | undefined): quest is BoardQuest => !!quest && eligible(quest, input) && !swapped.has(quest.id);
  const touched = (input.touched ?? []).map(byId).filter(shows);
  const head: { quest: BoardQuest; touched: boolean }[] = [];
  const has = (friend: QuestFriend) => head.some(row => row.quest.friend === friend);
  for (const id of input.drawn ?? []) {
    const cached = byId(id);
    if (!cached || has(cached.friend)) continue;
    const mine = touched.find(quest => quest.friend === cached.friend);
    if (mine) head.push({ quest: mine, touched: true });
    else if (shows(cached)) head.push({ quest: cached, touched: false });
  }
  for (const quest of touched) if (!has(quest.friend)) head.push({ quest, touched: true });
  // More than 3: what was taken on or done today keeps its place; cached ones give way from the end.
  while (head.length > 3) { const at = head.map(row => row.touched).lastIndexOf(false); head.splice(at >= 0 ? at : head.length - 1, 1); }
  return head.map(row => row.quest);
}

/** True when today's view needs the deal (and so the doors): the day cache and today's quests don't fill it. */
export const boardNeedsDeal = (input: BoardInput) => input.quests.some(quest => allowed(quest, input.safety)) && boardHead(input).length < placesFor(input);

/**
 * Today's 3 quests, from 3 different friends. Every friend walks its own lane of quests, so the whole pack comes round
 * (a9's reachability bar); the friends a person picked and whose doors they use come up more often (P19). No quest
 * shown on the last 3 days comes back while there are enough others (what this phone showed, where the day cache has
 * it; the replay's idea of those days otherwise). Today's board, once drawn, holds until tomorrow (FIX 1: `drawn`), and
 * a quest taken on or done today keeps its friend's place (`touched`). Today's view then applies a soft day (gentle
 * only), the time/where filter and today's swaps, filling any open place along each friend's lane.
 */
export function boardFor(input: BoardInput): BoardQuest[] {
  if (!input.quests.some(quest => allowed(quest, input.safety))) return [];
  const head = boardHead(input);
  const places = placesFor(input);
  if (head.length >= places) return head;
  const target = dayIndex(input.day);
  // A clock set before the start deals from that day instead (a board is still shown).
  const today = sharedDeal(Math.min(dayIndex(BOARD_START), target), target, input);
  const recent = new Set<string>();
  for (let back = 1; back <= BOARD_TUNING.noRepeatDays; back++) {
    const shown = input.shownBefore?.get(dayOf(target - back)) ?? today.boards.get(target - back)?.map(quest => quest.id) ?? [];
    for (const id of shown) recent.add(id);
  }
  const swapped = input.swapped ?? [];
  const view = (quest: BoardQuest) => eligible(quest, input);
  const taken = new Set(head.map(quest => quest.id));
  // Hold back recent quests while that still leaves 3 friends; a swapped one stays out unless nothing else is left.
  for (const exclude of [new Set([...recent, ...swapped, ...taken]), new Set([...swapped, ...taken]), taken]) {
    const picks = [...head];
    for (const friend of today.order) {
      if (picks.length === 3) break;
      if (picks.some(quest => quest.friend === friend)) continue;
      const lane = today.lanes.get(friend)!;
      const start = today.position.get(friend)!;
      for (let step = 0; step < lane.size; step++) {
        const quest = lane.at(start + step);
        if (view(quest) && !exclude.has(quest.id)) { picks.push(quest); break; }
      }
    }
    if (picks.length === places) return picks;
  }
  return head;
}

/** The ids swapped away on `day` (from the ledger). */
export const swappedOn = (facts: readonly LedgerRow[], day: string) =>
  facts.filter(row => !row.deleted && row.mode === QUEST_MODE && row.kind === QUEST_KIND.swap && row.dayKey === day).map(row => row.refId);

/** Spec 660 §2.3 pay: +5 jar minutes for a 5-15 minute quest, +10 for 30 or more (under the jar's 60-a-day cap). */
export const questJarMinutes = (minutes: number) => minutes >= 30 ? 10 : 5;

/** A finished quest that pays: from the cutoff only, never a night one (the stage-2 night stamp). */
export const paysJar = (fact: LedgerRow, questsFrom: string | undefined) => !fact.deleted && fact.mode === QUEST_MODE && fact.kind === QUEST_KIND.done
  && questsFrom !== undefined && fact.dayKey >= questsFrom && fact.inputs.night !== true;

/**
 * Double pay (Jenil 8 Nov): a quest that wraps a door's own act (Chiku's "read 10 pages" with its chapter fact) pays
 * the quest's jar minutes once. The door fact stays (rings, courtyard growth, XP) and only the jar skips it.
 */
export function wrappedDoorIds(facts: readonly LedgerRow[], questsFrom: string | undefined): Set<string> {
  return new Set(facts.filter(fact => paysJar(fact, questsFrom) && typeof fact.inputs.wraps === 'string').map(fact => fact.inputs.wraps as string));
}

export const questDoneId = (questId: string, day: string) => `quest660:${questId}:${day}`;

export type Prediction = 'ignore' | 'freeze' | 'awkward' | 'other';
export const PREDICTIONS: readonly { id: Prediction; label: string }[] = [
  { id: 'ignore', label: 'They’ll ignore me' }, { id: 'freeze', label: 'I’ll freeze' }, { id: 'awkward', label: 'It’ll be awkward' }, { id: 'other', label: 'Something else' },
];
/** What actually happened. `happened` = the predicted thing came true (an honest miss stays in the Reality Check). */
export type Outcome = 'fine' | 'better' | 'happened' | 'not-done';
export const OUTCOMES: readonly { id: Outcome; label: string }[] = [
  { id: 'better', label: 'Better than I thought' }, { id: 'fine', label: 'It went fine' }, { id: 'happened', label: 'What I feared happened' }, { id: 'not-done', label: 'I didn’t do it this time' },
];
export type Learned = 'try-again' | 'smaller-step' | 'different-time' | 'still-glad';
export const LEARNED: readonly { id: Learned; label: string }[] = [
  { id: 'still-glad', label: 'Still glad I tried' }, { id: 'smaller-step', label: 'Start with a smaller step' }, { id: 'different-time', label: 'Pick a better moment' }, { id: 'try-again', label: 'I’ll try it again' },
];

/** One stone per finished quest-day, keyed by its fact id, so a restore can neither duplicate nor drop one. */
export function questStones(facts: readonly LedgerRow[]): { id: string; questId: string; dayKey: string }[] {
  const seen = new Set<string>();
  return facts.filter(fact => !fact.deleted && fact.mode === QUEST_MODE && fact.kind === QUEST_KIND.done && fact.inputs.outcome !== 'not-done')
    .sort((a, b) => a.dayKey.localeCompare(b.dayKey) || a.updatedAt - b.updatedAt || a.id.localeCompare(b.id))
    .filter(fact => !seen.has(fact.id) && seen.add(fact.id)).map(fact => ({ id: fact.id, questId: fact.refId, dayKey: fact.dayKey }));
}

export interface RealityCheck {
  quests: number;
  /** Per prediction made: how often it was made, and how often it happened (a done quest whose fear did not come true counts). */
  predictions: { id: Prediction; label: string; made: number; happened: number }[];
  fearBefore: number | null; feltAfter: number | null;
}
export const REALITY_CHECK_AFTER = 3;
/** Spec 660 §2.3 step 6: from the predicted quests that were done (not "didn't do it"); null until there are 3. */
export function realityCheck(facts: readonly LedgerRow[]): RealityCheck | null {
  const rows = facts.filter(fact => !fact.deleted && fact.mode === QUEST_MODE && fact.kind === QUEST_KIND.done && typeof fact.inputs.prediction === 'string' && fact.inputs.outcome !== 'not-done');
  if (rows.length < REALITY_CHECK_AFTER) return null;
  // a9 13 Nov (w08 #6): whole numbers, so both read the same way ("4/5 … 2/5").
  const mean = (values: number[]) => values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  const scores = (key: string) => rows.map(row => row.inputs[key]).filter((n): n is number => typeof n === 'number' && n >= 1 && n <= 5);
  return {
    quests: rows.length,
    predictions: PREDICTIONS.map(p => ({ ...p, made: rows.filter(row => row.inputs.prediction === p.id).length, happened: rows.filter(row => row.inputs.prediction === p.id && row.inputs.outcome === 'happened').length })).filter(p => p.made > 0),
    fearBefore: mean(scores('fear')), feltAfter: mean(scores('felt')),
  };
}

/** The Reality Check in one line (the view's headline, the Sunday receipt line). No names, no rankings. */
export function realityLine(check: RealityCheck): string {
  // a9 13 Nov (w08): the headline names a real prediction, never "Something else"; the label keeps its own case ("I’ll").
  const top = [...check.predictions].filter(p => p.id !== 'other').sort((a, b) => b.made - a.made)[0];
  if (!top) {
    const made = check.predictions.reduce((sum, p) => sum + p.made, 0), happened = check.predictions.reduce((sum, p) => sum + p.happened, 0);
    return `Your fear came true ${happened} of ${made} times.`;
  }
  const times = (n: number) => n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
  return `You predicted “${top.label}” ${times(top.made)}. ${top.happened === 0 ? 'It never happened.' : `It happened ${times(top.happened)}.`}`;
}
