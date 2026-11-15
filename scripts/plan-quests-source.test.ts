import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// P19 FIX 2 (b2 15 Nov): Plan's quest links read only today's quest facts: no doors query and no deal on Plan.
describe('P19 FIX 2: PlanQuests is facts-only', () => {
  it('PlanQuests uses useQuestFacts, and useQuestFacts reads no doors and deals no board', () => {
    const source = readFileSync('src/ui/quests660/Quests.tsx', 'utf8');
    const body = (name: string) => { const start = source.indexOf(`export function ${name}(`); return source.slice(start, source.indexOf('\n}\n', start)); };
    expect(body('PlanQuests')).toMatch(/useQuestFacts\(\)/);
    expect(body('PlanQuests')).not.toMatch(/useQuestBoard|boardFor/);
    expect(body('useQuestFacts')).not.toMatch(/COURTYARD_KINDS|boardFor|doorsUsedByDay|settings/);
  });
});
