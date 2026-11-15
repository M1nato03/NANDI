import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// P19 FIX 2 (b2 15 Nov): Plan's quest links read only today's quest facts: no doors query and no deal on Plan.
describe('P19 FIX 2: screens that do not show the board are facts-only', () => {
  it('PlanQuests uses useQuestFacts, and useQuestFacts reads no doors and deals no board', () => {
    const source = readFileSync('src/ui/quests660/Quests.tsx', 'utf8');
    const body = (name: string) => { const start = source.indexOf(`export function ${name}(`); return source.slice(start, source.indexOf('\n}\n', start)); };
    expect(body('PlanQuests')).toMatch(/useQuestFacts\(\)/);
    expect(body('PlanQuests')).not.toMatch(/useQuestBoard|boardFor/);
    expect(body('useQuestFacts')).not.toMatch(/COURTYARD_KINDS|boardFor|doorsUsedByDay|settings/);
  });
  it('a quest\'s page and You › your quests use useQuestFacts; Settings › Quests reads only the switches', () => {
    const source = readFileSync('src/ui/quests660/Quests.tsx', 'utf8');
    const body = (name: string) => { const start = source.indexOf(`export function ${name}(`); return source.slice(start, source.indexOf('\n}\n', start)); };
    for (const name of ['QuestScreen', 'YouQuests']) {
      expect(body(name), name).toMatch(/useQuestFacts\(\)/);
      expect(body(name), name).not.toMatch(/useQuestBoard|boardFor/);
    }
    expect(body('QuestSettings')).toMatch(/useQuestSafety\(\)/);
    expect(body('QuestSettings')).not.toMatch(/useQuestBoard|boardFor/);
    expect(body('useQuestSafety')).not.toMatch(/COURTYARD_KINDS|boardFor|doorsUsedByDay|ledger/);
    // Only the board's own users keep the board hook: Home's courtyard card and the board sheet.
    expect(source.match(/useQuestBoard\(/g)).toHaveLength(2);
  });
});
