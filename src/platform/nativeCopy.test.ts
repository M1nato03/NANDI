import { describe, expect, it } from 'vitest';

// P23 (b2 14 Nov): the phone's own notices follow the house form too. No native test harness exists, so this reads the
// Java sources: every literal in a notification's title or text uses the curly apostrophe (written as ’).
const sources = import.meta.glob('../../android/app/src/main/java/app/nandi/personal/*.java', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;

describe('P23: native notification copy', () => {
  it('reads the services that post notices', () => {
    expect(Object.keys(sources).some(path => path.endsWith('NightPauseService.java'))).toBe(true);
  });
  it('no notification title or text has a straight apostrophe', () => {
    const literals = Object.entries(sources).flatMap(([path, source]) => [...source.matchAll(/setContent(?:Title|Text)\(((?:[^()]|\([^()]*\))*)\)/g)]
      .flatMap(match => [...match[1]!.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(literal => ({ path, text: literal[1]! }))));
    expect(literals.length).toBeGreaterThan(5);
    for (const { path, text } of literals) expect(text, `${path}: ${text}`).not.toContain("'");
  });
  it('the App pause notice says "App pause is on" and opens NANDI, as its sibling notices do', () => {
    const service = Object.entries(sources).find(([path]) => path.endsWith('NightPauseService.java'))![1];
    expect(service).toContain('setContentTitle("App pause is on").setContentText("You can turn it off in You > Settings > App pause.")\n                .setContentIntent(openApp(43011));');
    expect(service).toContain('Other apps don\\u2019t.');
  });
});
