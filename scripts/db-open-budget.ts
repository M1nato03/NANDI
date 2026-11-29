/*
 * PROPOSAL, not wired into anything (b2 must rule first).
 *
 * Stops the database race creeping back. A bare `indexedDB.open('nandi')` in a test does not just read: when it
 * beats the app's Dexie it CREATES the database at version 1 with no stores, so the caller throws NotFoundError and,
 * while that connection is held, Dexie's upgrade is blocked and the app never paints. Two gates were thrown away
 * before we knew that (29 Nov 2026), and the proof is archived at D:/nandi-gate-logs/zz-race-proof-29nov.spec.ts.
 *
 * Two rules, both cheap:
 *   1. BUDGET. The number of bare opens may never go up. Today it is the number in BUDGET below; every file that is
 *      converted to tests/e2e/helpers/db lowers it. A new test that opens by hand fails the check, and the person
 *      has to use the helper or lower something else first.
 *   2. IMPORT. Any file that still opens by hand must import from helpers/db, so the guard (`waitForDb`) is at hand
 *      and the next reader sees which file it belongs to.
 *
 * Run: npx tsx scripts/db-open-budget.ts
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Lower this as files are converted. It may never be raised: that is the whole point.
 *
 * 109 = 76 in tests/e2e + 33 in tests/shots, measured 29 Nov 12:4x with
 *   grep -ro "indexedDB\.open(" tests --include=*.ts | wc -l   -> 111
 * minus the two inside tests/e2e/helpers/db.ts itself: line 6 names it in a comment and line 58 IS the one
 * sanctioned open, the one that waits for the app's database first. b2 counted 111 and I counted 109; neither was
 * missing a site, we were counting the helper differently. The helper is excluded here on purpose, so the number
 * only ever means "opens that still need converting".
 */
const BUDGET = 109;
const ROOT = 'tests';
const HELPER = 'tests/e2e/helpers/db.ts';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith('.ts') ? [path] : [];
  });
}

const files = walk(ROOT).filter(path => path.replace(/\\/g, '/') !== HELPER);
let total = 0;
const perArea: Record<string, number> = { 'tests/e2e': 0, 'tests/shots': 0, other: 0 };
const unguarded: string[] = [];
for (const path of files) {
  const text = readFileSync(path, 'utf8');
  const opens = text.match(/indexedDB\.open\(/g)?.length ?? 0;
  if (!opens) continue;
  total += opens;
  const slashed = path.replace(/\\/g, '/');
  const area = slashed.startsWith('tests/e2e') ? 'tests/e2e' : slashed.startsWith('tests/shots') ? 'tests/shots' : 'other';
  perArea[area] = (perArea[area] ?? 0) + opens;
  if (!text.includes("helpers/db'")) unguarded.push(`${path.replace(/\\/g, '/')} (${opens})`);
}

const problems: string[] = [];
if (total > BUDGET) problems.push(`bare indexedDB.open calls went up: ${total}, budget ${BUDGET}. Use tests/e2e/helpers/db instead.`);
// Rule 2 is a WARNING until the 31 arrow sites and tests/shots are converted (b2 parked both on 29 Nov); make it a
// problem then by moving this line up to the list above.
if (unguarded.length) console.warn(`warning: ${unguarded.length} files open the database by hand without importing helpers/db:\n  ${unguarded.join('\n  ')}`);

if (problems.length) {
  console.error(`db-open-budget FAILED\n${problems.join('\n')}`);
  process.exit(1);
}
const breakdown = Object.entries(perArea).filter(([, count]) => count > 0).map(([area, count]) => `${area} ${count}`).join(', ');
console.log(`db-open-budget ok: ${total} bare opens against a budget of ${BUDGET} (${breakdown}); the helper's own open is not counted.`);
if (total < BUDGET) console.log(`BUDGET can now be lowered to ${total}.`);
