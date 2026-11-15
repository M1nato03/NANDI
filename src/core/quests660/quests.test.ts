import { describe, expect, it } from 'vitest';
import pack from '../../../content/quests660/board.json';
import type { LedgerRow } from '../../data/types';
import { deriveJar, jarActs } from '../yatra/jar';
import {
  allowed, BOARD_DAY_KEY, boardDayStale, boardErrors, boardFor, boardNeedsDeal, doorsUsedByDay, nextBoardDay, NO_SAFETY, readBoardDay, shownBeforeOf, QUEST_FRIENDS, QUEST_KIND, QUEST_MODE, questDoneId, questStones, readSafety, realityCheck, realityLine,
  type BoardPack, type BoardQuest, type QuestFriend, type QuestSafety,
} from './quests';

const board = pack as BoardPack;
const quests = board.quests;
const fact = (over: Partial<LedgerRow> & { inputs?: Record<string, unknown> }): LedgerRow => ({
  id: 'f', kind: QUEST_KIND.done, refId: 'q', mode: QUEST_MODE, dayKey: '2026-11-13', inputs: {}, updatedAt: 1, deleted: 0, deviceId: 'd', ...over,
});
const done = (questId: string, day: string, inputs: Record<string, unknown> = {}, at = 1) => fact({ id: questDoneId(questId, day), refId: questId, dayKey: day, inputs: { minutes: 5, ...inputs }, updatedAt: at });
const days = (from: string, count: number) => Array.from({ length: count }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));

describe('spec 660 pack: all 66 of jenil-a9\'s quests (Jenil: "no keep all the quests")', () => {
  it('passes its own rules', () => expect(boardErrors(board)).toEqual([]));
  it('66 quests: 48 friend quests (8 each), Courage 1-10, Speak 1-8; per friend 13/14/10/11/9/9; 42 gentle', () => {
    expect(quests).toHaveLength(66);
    expect(quests.filter(q => !q.track)).toHaveLength(48);
    for (const friend of QUEST_FRIENDS) expect(quests.filter(q => !q.track && q.friend === friend), friend).toHaveLength(8);
    expect(quests.filter(q => q.track === 'courage').map(q => q.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(quests.filter(q => q.track === 'speak').map(q => q.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const per = Object.fromEntries(QUEST_FRIENDS.map(friend => [friend, quests.filter(q => q.friend === friend).length]));
    expect(per).toEqual({ Mor: 13, Moti: 14, Chiku: 10, Kapi: 11, Nandi: 9, Kachhua: 9 });
    expect(quests.filter(q => q.gentle)).toHaveLength(42);
  });
  it('safety tags: 3 strangers (email-admired, ask-near-you, ask-directions), 1 transit (stop-early), none after dark', () => {
    expect(quests.filter(q => q.safety.strangers).map(q => q.id).sort()).toEqual(['courage-ask-directions', 'courage-ask-near-you', 'courage-email-admired']);
    expect(quests.filter(q => q.safety.transit).map(q => q.id)).toEqual(['nandi-stop-early']);
    expect(quests.filter(q => q.safety.afterDark)).toEqual([]);
  });
  it('predicts on every Courage/Speak step and on no friend quest; every quest has Hinglish; the Read door is Chiku\'s new spot', () => {
    expect(quests.every(q => q.predicts === !!q.track)).toBe(true);
    expect(quests.every(q => q.text.hinglish.trim().length > 0)).toBe(true);
    expect(quests.filter(q => q.door).map(q => q.id)).toEqual(['chiku-new-spot']);
  });
  it('the validator catches a gap in a track, a friend under 6, a note left in, predicts on a friend quest', () => {
    const base = quests.slice();
    const broken: BoardPack = { ...board, quests: [
      ...base.filter(q => q.id !== 'courage-tell-them' && q.friend !== 'Nandi'),
      { ...base.find(q => q.id === 'mor-bag-reset')!, id: 'mor-note', text: { en: 'Empty your bag. (595 bag)', hinglish: 'x' } },
      { ...base.find(q => q.id === 'mor-done-list')!, id: 'mor-predicts', predicts: true },
    ] };
    const errors = boardErrors(broken).join('\n');
    expect(errors).toContain('courage steps must run');
    expect(errors).toContain('Nandi needs at least 6');
    expect(errors).toContain("editor’s note");
    expect(errors).toContain('predicts must be set on track steps only');
  });
});

describe('safety: asked once, all off by default (Jenil 8 Nov)', () => {
  it('no setting = all three off; only true turns one on; there is no gender or hostel field', () => {
    expect(readSafety([])).toEqual(NO_SAFETY);
    expect(readSafety([{ key: 'quests.safety', value: { strangers: 'yes', transit: true }, updatedAt: 1, deleted: 0, deviceId: 'd' }])).toEqual({ strangers: false, transit: true, afterDark: false });
    expect(Object.keys(readSafety([])).sort()).toEqual(['afterDark', 'strangers', 'transit']);
  });
  it('all off: the 4 tagged quests never show (62 left); each switch lets in only its own kind', () => {
    expect(quests.filter(q => allowed(q, NO_SAFETY))).toHaveLength(62);
    const only = (s: Partial<QuestSafety>) => quests.filter(q => allowed(q, { ...NO_SAFETY, ...s }) && !allowed(q, NO_SAFETY)).map(q => q.id).sort();
    expect(only({ strangers: true })).toEqual(['courage-ask-directions', 'courage-ask-near-you', 'courage-email-admired']);
    expect(only({ transit: true })).toEqual(['nandi-stop-early']);
    expect(only({ afterDark: true })).toEqual([]);
    const seen = new Set(days('2026-11-13', 120).flatMap(day => boardFor({ day, quests, safety: NO_SAFETY }).map(q => q.id)));
    for (const id of ['courage-ask-directions', 'courage-ask-near-you', 'courage-email-admired', 'nandi-stop-early']) expect(seen.has(id), id).toBe(false);
  });
});

describe('P19 XS (b2 15 Nov): every lane is long enough for the no-repeat rule', () => {
  it('with every safety switch off each friend still has 6 or more quests (the smallest today is 7)', () => {
    // The lap rule (a lap never opens with one of the last lap's 3) needs 6 quests a friend.
    const sizes = Object.fromEntries(QUEST_FRIENDS.map(friend => [friend, quests.filter(q => q.friend === friend && allowed(q, NO_SAFETY)).length]));
    for (const friend of QUEST_FRIENDS) expect(sizes[friend], friend).toBeGreaterThanOrEqual(6);
    expect(Math.min(...Object.values(sizes))).toBe(7);
  });
});

describe('the board: today\'s 3', () => {
  const at = (day: string, extra: Partial<Parameters<typeof boardFor>[0]> = {}) => boardFor({ day, quests, safety: NO_SAFETY, ...extra });
  it('3 quests from 3 different friends, the same for the same day', () => {
    for (const day of days('2026-11-13', 60)) {
      const picks = at(day);
      expect(picks, day).toHaveLength(3);
      expect(new Set(picks.map(q => q.friend)).size, day).toBe(3);
      expect(at(day).map(q => q.id)).toEqual(picks.map(q => q.id));
    }
  });
  it('no quest repeats within 3 days', () => {
    const list = days('2026-11-13', 90).map(day => at(day).map(q => q.id));
    for (let i = 0; i < list.length; i++) for (let back = 1; back <= 3 && back <= i; back++) for (const id of list[i]!) expect(list[i - back], `day ${i} ${id}`).not.toContain(id);
  });
  it('the board moves through the whole pack: every allowed quest shows within 120 days', () => {
    const seen = new Set(days('2026-11-13', 120).flatMap(day => at(day).map(q => q.id)));
    expect(seen.size).toBe(62);
  });
  it('a swapped quest never comes back the same day, and the board stays at 3 friends', () => {
    const day = '2026-11-20';
    const first = at(day);
    const after = at(day, { swapped: [first[0]!.id] });
    expect(after.map(q => q.id)).not.toContain(first[0]!.id);
    expect(after).toHaveLength(3);
    expect(new Set(after.map(q => q.friend)).size).toBe(3);
  });
  it('a soft day shows gentle quests only', () => {
    for (const day of days('2026-11-13', 30)) expect(at(day, { soft: true }).every(q => q.gentle), day).toBe(true);
  });
  it('the time filter: 5 min at home shows only 5-minute home quests', () => {
    for (const day of days('2026-11-13', 20)) {
      const picks = at(day, { filter: { minutes: 5, where: 'home' } });
      expect(picks.length).toBeGreaterThan(0);
      expect(picks.every(q => q.minutes === 5 && q.where.includes('home'))).toBe(true);
    }
  });
});

describe('P19 (660 §2.3 in full): picks and the doors used lean in', () => {
  const at = (day: string, extra: Partial<Parameters<typeof boardFor>[0]> = {}) => boardFor({ day, quests, safety: NO_SAFETY, ...extra });
  const usedEvery = (friends: QuestFriend[], from = '2026-10-01', count = 200) => new Map(days(from, count).map(day => [day, new Set(friends)]));
  const showings = (list: BoardQuest[][]) => Object.fromEntries(QUEST_FRIENDS.map(friend => [friend, list.flat().filter(q => q.friend === friend).length]));
  it('picked friends come up more often, and every allowed quest still shows within 120 days', () => {
    const plain = showings(days('2026-11-16', 120).map(day => at(day)));
    const list = days('2026-11-16', 120).map(day => at(day, { picked: ['Mor', 'Chiku'] }));
    const leaned = showings(list);
    for (const friend of ['Mor', 'Chiku'] as const) expect(leaned[friend], friend).toBeGreaterThan(plain[friend]! + 10);
    for (const friend of ['Moti', 'Kapi', 'Nandi', 'Kachhua'] as const) expect(leaned[friend], friend).toBeLessThan(leaned.Mor!);
    expect(new Set(list.flat().map(q => q.id)).size).toBe(62);
  });
  it('a friend whose door is used daily comes up more; nobody drops out', () => {
    const plain = showings(days('2026-11-16', 120).map(day => at(day)));
    const list = days('2026-11-16', 120).map(day => at(day, { used: usedEvery(['Kapi']) }));
    const leaned = showings(list);
    expect(leaned.Kapi).toBeGreaterThan(plain.Kapi! + 10);
    for (const friend of QUEST_FRIENDS) expect(leaned[friend], friend).toBeGreaterThan(20);
    expect(new Set(list.flat().map(q => q.id)).size).toBe(62);
  });
  it('a door used today never changes today\'s board (only the 14 days before count)', () => {
    for (const day of days('2026-11-16', 30)) {
      const before = new Map(days('2026-10-01', 200).filter(key => key < day).map(key => [key, new Set<QuestFriend>(['Nandi'])]));
      const withToday = new Map(before);
      withToday.set(day, new Set<QuestFriend>(['Kapi', 'Moti', 'Mor']));
      expect(at(day, { used: withToday }).map(q => q.id), day).toEqual(at(day, { used: before }).map(q => q.id));
    }
  });
  it('the board for a day is fixed: doors used on later days never change it, so every day agrees on the days before it', () => {
    const later = new Map(days('2026-12-10', 40).map(key => [key, new Set<QuestFriend>(['Nandi', 'Kapi'])]));
    for (const day of days('2026-11-20', 20)) expect(at(day, { used: later }).map(q => q.id), day).toEqual(at(day).map(q => q.id));
    // Somewhere in 30 days, Kapi used yesterday changes a board (the weight is real).
    const changed = days('2026-11-20', 30).some(key => {
      const yesterday = new Date(Date.parse(`${key}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
      return at(key, { used: new Map([[yesterday, new Set<QuestFriend>(['Kapi'])]]) }).map(q => q.id).join() !== at(key).map(q => q.id).join();
    });
    expect(changed).toBe(true);
  });
  it('with picks and doors: 3 friends a day and no quest repeats within 3 days', () => {
    const list = days('2026-11-16', 120).map(day => at(day, { picked: ['Kapi'], used: usedEvery(['Kapi', 'Moti']) }).map(q => q.id));
    for (let i = 0; i < list.length; i++) {
      expect(new Set(list[i]!.map(id => quests.find(q => q.id === id)!.friend)).size).toBe(3);
      for (let back = 1; back <= 3 && back <= i; back++) for (const id of list[i]!) expect(list[i - back], `day ${i} ${id}`).not.toContain(id);
    }
  });
  it('one board per set of inputs: switching picks and back gives the first board again (the shared deal is keyed by them)', () => {
    const day = '2026-12-01';
    const first = at(day, { picked: ['Mor'] }).map(q => q.id);
    const other = at(day, { picked: ['Kachhua'], used: usedEvery(['Kachhua']) }).map(q => q.id);
    expect(at(day, { picked: ['Mor'] }).map(q => q.id)).toEqual(first);
    expect(at(day, { used: usedEvery(['Kachhua']), picked: ['Kachhua'] }).map(q => q.id)).toEqual(other);
  });
  it('a clock set before the board began still gets 3 quests', () => {
    expect(at('2026-06-01')).toHaveLength(3);
    expect(at('2026-10-31')).toHaveLength(3);
  });
  it('doorsUsedByDay: each courtyard fact gives its friend for that day; a deleted or plain fact gives none', () => {
    const row = (over: Partial<LedgerRow> & { inputs?: Record<string, unknown> }) => fact({ inputs: {}, ...over });
    const used = doorsUsedByDay([
      row({ id: 'a', mode: 'train', kind: 'session', dayKey: '2026-11-20' }),
      row({ id: 'b', mode: 'tasks', kind: 'done', dayKey: '2026-11-20' }),
      row({ id: 'c', mode: 'night', kind: 'lightsout', dayKey: '2026-11-21', inputs: { metTarget: true } }),
      row({ id: 'd', mode: 'mind', kind: 'board', dayKey: '2026-11-21' }),
      row({ id: 'e', mode: 'mind', kind: 'card', dayKey: '2026-11-22' }),
      row({ id: 'f', mode: 'mind', kind: 'learn-drop', dayKey: '2026-11-22' }),
      row({ id: 'g', mode: 'mind', kind: 'board', dayKey: '2026-11-23', deleted: 1 }),
      row({ id: 'h', mode: QUEST_MODE, kind: QUEST_KIND.done, dayKey: '2026-11-23' }),
    ]);
    expect([...used.entries()].map(([day, friends]) => [day, [...friends].sort()])).toEqual([
      ['2026-11-20', ['Mor', 'Nandi']], ['2026-11-21', ['Kachhua', 'Kapi']], ['2026-11-22', ['Chiku', 'Moti']],
    ]);
  });
});

describe('P19 FIX 1 (b2 15 Nov): today\'s board holds until tomorrow (the day cache)', () => {
  const at = (day: string, extra: Partial<Parameters<typeof boardFor>[0]> = {}) => boardFor({ day, quests, safety: NO_SAFETY, ...extra });
  const ids = (list: BoardQuest[]) => list.map(q => q.id);
  const back = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const friendsOf = (list: BoardQuest[]) => new Set(list.map(q => q.friend)).size;
  it('a door fact for 5 days back arriving after the first draw: today\'s board changed on 0 of 60 days', () => {
    let changed = 0;
    for (const day of days('2026-11-20', 60)) {
      const before = new Map(days('2026-11-01', 80).filter(key => key < day).map(key => [key, new Set<QuestFriend>(['Mor'])]));
      const first = ids(at(day, { used: before }));
      const after = new Map(before);
      after.set(back(day, 5), new Set<QuestFriend>(['Mor', 'Kapi']));
      if (ids(at(day, { used: after, drawn: first })).join() !== first.join()) changed++;
    }
    expect(changed).toBe(0);
  });
  it('a pick made today leans from tomorrow: today\'s drawn board stays as it was', () => {
    for (const day of days('2026-11-20', 20)) {
      const first = ids(at(day));
      expect(ids(at(day, { picked: ['Kapi', 'Moti'], drawn: first })), day).toEqual(first);
    }
  });
  it('update day (no cache): a quest taken on today keeps its friend\'s place on the board, and it still pays', () => {
    const day = '2026-11-20';
    const fresh = at(day);
    const taken = quests.find(q => !fresh.some(f => f.id === q.id) && fresh.some(f => f.friend === q.friend) && allowed(q, NO_SAFETY) && q.minutes === 15)!;
    const board = at(day, { touched: [taken.id] });
    expect(ids(board)).toContain(taken.id);
    expect(board).toHaveLength(3);
    expect(friendsOf(board)).toBe(3);
    const accept = fact({ id: `quest660-accept:${taken.id}:${day}`, kind: QUEST_KIND.accept, refId: taken.id, dayKey: day, inputs: { minutes: 15 } });
    expect(jarActs([accept, done(taken.id, day, { minutes: 15 }, 2)], [], undefined, day).map(act => [act.kind, act.minutes])).toEqual([['quest', 5]]);
  });
  it('with a cache: a quest taken on today (a same-day restore) takes its friend\'s place from the cached one', () => {
    const day = '2026-11-21';
    const drawn = at(day);
    const other = quests.find(q => q.friend === drawn[1]!.friend && q.id !== drawn[1]!.id && allowed(q, NO_SAFETY))!;
    const board = at(day, { drawn: ids(drawn), touched: [other.id] });
    expect(ids(board)).toEqual([drawn[0]!.id, other.id, drawn[2]!.id]);
  });
  it('a swapped cached quest leaves, the other two stay, and the place is filled from another friend\'s lane', () => {
    const day = '2026-11-22';
    const drawn = at(day);
    const board = at(day, { drawn: ids(drawn), swapped: [drawn[0]!.id] });
    expect(ids(board)).not.toContain(drawn[0]!.id);
    expect(ids(board).slice(0, 2)).toEqual([drawn[1]!.id, drawn[2]!.id]);
    expect(board).toHaveLength(3);
    expect(friendsOf(board)).toBe(3);
  });
  it('a stale cached id (gone from the pack, or its safety switch off) is dropped and the place filled', () => {
    const day = '2026-11-23';
    const drawn = ids(at(day));
    const gone = at(day, { drawn: ['no-such-quest', drawn[1]!, drawn[2]!] });
    expect(gone).toHaveLength(3);
    expect(ids(gone).slice(0, 2)).toEqual([drawn[1], drawn[2]]);
    const stranger = quests.find(q => q.safety.strangers)!;
    const switchedOff = at(day, { drawn: [stranger.id, drawn[1]!, drawn[2]!] });
    expect(ids(switchedOff)).not.toContain(stranger.id);
    expect(switchedOff).toHaveLength(3);
    expect(boardDayStale({ day, ids: [stranger.id, drawn[1]!, drawn[2]!], before: [] }, { quests, safety: NO_SAFETY })).toBe(true);
    expect(boardDayStale({ day, ids: drawn, before: [] }, { quests, safety: NO_SAFETY })).toBe(false);
    expect(boardDayStale({ day, ids: drawn, before: [] }, { quests, safety: NO_SAFETY, swapped: [drawn[0]!] })).toBe(true);
  });
  it('a soft day keeps the cached gentle quests and fills the rest with gentle ones', () => {
    for (const day of days('2026-11-20', 20)) {
      const drawn = at(day);
      const soft = at(day, { drawn: ids(drawn), soft: true });
      expect(soft.every(q => q.gentle), day).toBe(true);
      for (const q of drawn.filter(q => q.gentle)) expect(ids(soft), day).toContain(q.id);
    }
  });
  it('a soft day stores its own board (gentle only), so a late door fact leaves it as it was', () => {
    let changed = 0;
    for (const day of days('2026-11-20', 30)) {
      const before = new Map(days('2026-11-01', 60).filter(key => key < day).map(key => [key, new Set<QuestFriend>(['Mor'])]));
      const first = at(day, { used: before, soft: true });
      expect(first.every(q => q.gentle), day).toBe(true);
      // A plain cached board with a non-gentle quest is stale on a soft day; the soft one is not.
      const plain = ids(at(day, { used: before }));
      if (plain.some(id => !quests.find(q => q.id === id)!.gentle)) expect(boardDayStale({ day, ids: plain, before: [] }, { quests, safety: NO_SAFETY, soft: true }), day).toBe(true);
      expect(boardDayStale({ day, ids: ids(first), before: [] }, { quests, safety: NO_SAFETY, soft: true }), day).toBe(false);
      const after = new Map(before);
      after.set(back(day, 3), new Set<QuestFriend>(['Mor', 'Kapi', 'Nandi']));
      if (ids(at(day, { used: after, soft: true, drawn: ids(first) })).join() !== ids(first).join()) changed++;
      expect(boardNeedsDeal({ day, quests, safety: NO_SAFETY, soft: true, drawn: ids(first) }), day).toBe(false);
    }
    expect(changed).toBe(0);
  });
  it('with a full cache the board needs no deal (so no doors query); without one it does', () => {
    const day = '2026-11-24';
    expect(boardNeedsDeal({ day, quests, safety: NO_SAFETY })).toBe(true);
    expect(boardNeedsDeal({ day, quests, safety: NO_SAFETY, drawn: ids(at(day)) })).toBe(false);
    expect(boardNeedsDeal({ day, quests, safety: NO_SAFETY, drawn: ids(at(day)), swapped: [ids(at(day))[0]!] })).toBe(true);
  });
  it('(8) "not shown in the last 3 days" uses what this phone showed', () => {
    const day = '2026-11-25';
    const fresh = ids(at(day));
    const board = ids(at(day, { shownBefore: new Map([[back(day, 1), fresh]]) }));
    for (const id of fresh) expect(board).not.toContain(id);
    expect(board).toHaveLength(3);
  });
  it('the row: a row dated after today reads as absent; yesterday\'s board rolls into the 3 days before', () => {
    const setting = (value: unknown) => [{ key: BOARD_DAY_KEY, value, updatedAt: 1, deleted: 0 as const, deviceId: 'd' }];
    expect(readBoardDay(setting({ day: '2026-11-26', ids: ['a'], before: [] }), '2026-11-25')).toBeNull();
    expect(readBoardDay(setting({ day: 'x', ids: ['a'] }), '2026-11-25')).toBeNull();
    const row = readBoardDay(setting({ day: '2026-11-24', ids: ['a', 'b', 'c'], before: [{ day: '2026-11-20', ids: ['old'] }, { day: '2026-11-23', ids: ['d'] }] }), '2026-11-25')!;
    expect([...shownBeforeOf(row, '2026-11-25')]).toEqual([['2026-11-23', ['d']], ['2026-11-24', ['a', 'b', 'c']]]);
    expect(nextBoardDay(row, '2026-11-25', ['e', 'f', 'g'])).toEqual({ day: '2026-11-25', ids: ['e', 'f', 'g'], before: [{ day: '2026-11-23', ids: ['d'] }, { day: '2026-11-24', ids: ['a', 'b', 'c'] }] });
  });
});

describe('pay: jar minutes from economy.v12From only', () => {
  const chapter = (day: string, at: number): LedgerRow => ({ id: `chapter:book:c1:${day}`, kind: 'chapter', refId: 'book:c1', mode: 'read', dayKey: day, inputs: {}, updatedAt: at, deleted: 0, deviceId: 'd' });
  it('+5 for 5-15 min, +10 for 30+, under the 60-a-day cap', () => {
    const facts = [done('a', '2026-11-13', { minutes: 5 }, 1), done('b', '2026-11-13', { minutes: 15 }, 2), done('c', '2026-11-13', { minutes: 30 }, 3), done('d', '2026-11-13', { minutes: 60 }, 4)];
    expect(jarActs(facts, [], undefined, '2026-11-13').map(act => act.minutes)).toEqual([5, 5, 10, 10]);
    const many = Array.from({ length: 8 }, (_, i) => done(`q${i}`, '2026-11-13', { minutes: 60 }, i));
    const counted = deriveJar(jarActs(many, [], undefined, '2026-11-13'), '2026-11-01', '2026-11-13').reduce((sum, entry) => sum + entry.counted, 0);
    expect(counted).toBe(60);
  });
  it('before the cutoff, or with no cutoff, the jar is identical (G4)', () => {
    const facts = [chapter('2026-11-12', 1), done('chiku-new-spot', '2026-11-12', { minutes: 15, wraps: 'chapter:book:c1:2026-11-12' }, 2)];
    const without = jarActs([chapter('2026-11-12', 1)], []);
    expect(jarActs(facts, [])).toEqual(without);
    expect(jarActs(facts, [], undefined, '2026-11-13')).toEqual(without);
  });
  it('a night quest pays nothing; a done quest is one act however often it is read', () => {
    expect(jarActs([done('kachhua-five-good', '2026-11-13', { night: true })], [], undefined, '2026-11-13')).toEqual([]);
    const once = done('a', '2026-11-13');
    expect(jarActs([once], [], undefined, '2026-11-13')).toHaveLength(1);
  });
  it('double pay: "read 10 pages" + its chapter fact fill the jar once, with the quest\'s minutes', () => {
    const facts = [chapter('2026-11-13', 1), done('chiku-new-spot', '2026-11-13', { minutes: 15, wraps: 'chapter:book:c1:2026-11-13' }, 2)];
    const acts = jarActs(facts, [], undefined, '2026-11-13');
    expect(acts.map(act => [act.kind, act.minutes])).toEqual([['quest', 5]]);
  });
});

describe('stones and Reality Check', () => {
  it('one stone per finished quest-day, by fact id (a restore can neither duplicate nor drop one); "didn\'t do it" earns none', () => {
    const rows = [done('a', '2026-11-13'), done('a', '2026-11-13'), done('b', '2026-11-14'), done('c', '2026-11-14', { outcome: 'not-done' })];
    expect(questStones(rows).map(stone => stone.questId)).toEqual(['a', 'b']);
  });
  it('appears after 3 predicted quests and keeps the honest misses', () => {
    const rows = [
      done('courage-ask-at-home', '2026-11-13', { prediction: 'ignore', outcome: 'fine', fear: 4, felt: 2 }),
      done('courage-tell-them', '2026-11-14', { prediction: 'ignore', outcome: 'happened', fear: 4, felt: 3 }),
    ];
    expect(realityCheck(rows)).toBeNull();
    rows.push(done('courage-class-question', '2026-11-15', { prediction: 'freeze', outcome: 'better', fear: 5, felt: 1 }));
    const check = realityCheck(rows)!;
    expect(check.quests).toBe(3);
    expect(check.predictions.find(p => p.id === 'ignore')).toMatchObject({ made: 2, happened: 1 });
    expect(check.fearBefore).toBe(4);
    expect(check.feltAfter).toBe(2);
    expect(realityLine(check)).toBe('You predicted “They’ll ignore me” twice. It happened once.');
  });
  it('a9 13 Nov (w08): the label keeps its case, 0 reads "It never happened.", and "Something else" is never the headline', () => {
    const freeze = [
      done('courage-ask-at-home', '2026-11-13', { prediction: 'freeze', outcome: 'better', fear: 4, felt: 1 }),
      done('courage-tell-them', '2026-11-14', { prediction: 'freeze', outcome: 'fine', fear: 3, felt: 2 }),
      done('speak-spin-60', '2026-11-15', { prediction: 'other', outcome: 'fine', fear: 2, felt: 2 }),
      done('courage-class-question', '2026-11-16', { prediction: 'other', outcome: 'happened', fear: 2, felt: 2 }),
      done('courage-ask-twice', '2026-11-17', { prediction: 'other', outcome: 'fine', fear: 2, felt: 2 }),
    ];
    expect(realityLine(realityCheck(freeze)!)).toBe('You predicted “I’ll freeze” twice. It never happened.');
    const others = freeze.map(row => ({ ...row, inputs: { ...row.inputs, prediction: 'other' } }));
    expect(realityLine(realityCheck(others)!)).toBe('Your fear came true 1 of 5 times.');
  });
  it('b2 12 Nov (§2.3 "honest misses included"): a done quest whose prediction did not come true counts, made 1 happened 0', () => {
    const rows = [
      done('courage-ask-at-home', '2026-11-13', { prediction: 'freeze', outcome: 'better', fear: 4, felt: 1 }),
      done('courage-tell-them', '2026-11-14', { prediction: 'freeze', outcome: 'fine', fear: 3, felt: 2 }),
      done('speak-spin-60', '2026-11-15', { prediction: 'awkward', outcome: 'fine', fear: 2, felt: 2 }),
    ];
    const check = realityCheck(rows)!;
    expect(check.quests).toBe(3);
    expect(check.predictions.find(p => p.id === 'freeze')).toMatchObject({ made: 2, happened: 0 });
    expect(check.predictions.find(p => p.id === 'awkward')).toMatchObject({ made: 1, happened: 0 });
  });
  it('a quest not done this time is left out of the Reality Check', () => {
    const rows = ['a', 'b', 'c'].map((id, i) => done(id, `2026-11-1${i + 3}`, { prediction: 'awkward', outcome: i === 2 ? 'not-done' : 'fine' }));
    expect(realityCheck(rows)).toBeNull();
  });
});

describe('the board never touches Plan\'s side quests', () => {
  it('its own fact mode and quest- kinds (deriveEconomy reads kind "done" as a Plan task)', () => {
    expect(QUEST_MODE).not.toBe('quests');
    expect(Object.values(QUEST_KIND).every(kind => kind.startsWith('quest-'))).toBe(true);
  });
  it('a BoardQuest is a plain record (no profile field)', () => {
    const keys = new Set(quests.flatMap(q => Object.keys(q as BoardQuest)));
    expect([...keys].some(key => /gender|hostel/i.test(key))).toBe(false);
  });
});
