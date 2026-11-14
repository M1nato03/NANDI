import { describe, expect, it } from 'vitest';
import manifest from '../../android/app/src/main/AndroidManifest.xml?raw';
import { INBOX_CANDIDATES, INBOX_LINKS, inboxCheckBlock, inboxFor, inboxTryKey, type InboxLink } from './pauseInbox';
import { PAUSE_REASONS } from './pauseReasons';

// A seeded map stands in for the checked one (INBOX_LINKS ships empty until Jenil's phone check).
const links: Record<string, InboxLink> = {
  'com.instagram.android': { uri: 'instagram://direct-inbox' },
  'com.facebook.katana': { uri: 'fb-messenger://', target: 'com.facebook.orca' },
};
const queried = new Set([...manifest.matchAll(/<package android:name="([^"]+)"/g)].map(match => match[1]));

describe('spec 661: "Reply to someone" opens the inbox', () => {
  it('Reply on a mapped app gives its inbox link', () => {
    expect(inboxFor('com.instagram.android', 'reply', ['com.instagram.android'], links)).toEqual({ uri: 'instagram://direct-inbox' });
  });
  it('Reply on an app with no link gives null, so it opens as today', () => {
    expect(inboxFor('com.google.android.youtube', 'reply', ['com.google.android.youtube'], links)).toBeNull();
  });
  it('every other reason, and no reason, gives null for every app', () => {
    for (const why of [...PAUSE_REASONS.map(reason => reason.id).filter(id => id !== 'reply'), null]) {
      for (const packageName of [...Object.keys(links), 'com.google.android.youtube']) expect(inboxFor(packageName, why, [packageName], links), `${why} ${packageName}`).toBeNull();
    }
  });
  it('b2 13 Nov: a link whose target is a picked app is not used (Messenger picked: Facebook opens as today)', () => {
    expect(inboxFor('com.facebook.katana', 'reply', ['com.facebook.katana'], links)).toEqual({ uri: 'fb-messenger://', target: 'com.facebook.orca' });
    expect(inboxFor('com.facebook.katana', 'reply', ['com.facebook.katana', 'com.facebook.orca'], links)).toBeNull();
  });
  it('the shipped map is empty until the phone check, so every button stays "Open for N min"', () => {
    // The phone-check commit replaces this with the exact "Opens the inbox" rows of inbox-check-<date>.txt.
    expect(INBOX_LINKS).toEqual({});
  });
  it('every shipped link is one the check tries for that app, and its app and target are visible to NANDI (<queries>)', () => {
    for (const [packageName, link] of Object.entries(INBOX_LINKS)) {
      const candidate = INBOX_CANDIDATES.find(row => row.packageName === packageName);
      expect(candidate?.tries, packageName).toContainEqual(link);
      expect(queried.has(packageName), packageName).toBe(true);
      if (link.target) expect(queried.has(link.target), link.target).toBe(true);
    }
  });
  it('every app the check tries is visible to NANDI (<queries>)', () => {
    expect(queried.size).toBeGreaterThan(5);
    for (const candidate of INBOX_CANDIDATES) expect(queried.has(candidate.packageName), candidate.packageName).toBe(true);
  });
});

describe('spec 661 §5: the owner check’s copyable record', () => {
  it('names the date, Android, NANDI, each app with its version (and Messenger’s), and each link’s mark with what the phone did', () => {
    const block = inboxCheckBlock({
      day: '2026-11-18', android: '14', model: 'Pixel 7', nandi: '0.1.0 abc1234',
      versions: { 'com.instagram.android': { installed: true, versionName: '312.0.0.33.111' }, 'com.twitter.android': { installed: false, versionName: '' }, 'com.facebook.katana': { installed: true, versionName: '450.0' }, 'com.facebook.orca': { installed: false, versionName: '' } },
      tries: {
        [inboxTryKey('com.instagram.android', { uri: 'instagram://direct-inbox' })]: { phone: 'inbox', mark: 'Opens the inbox' },
        [inboxTryKey('com.facebook.katana', { uri: 'fb-messenger://', target: 'com.facebook.orca' })]: { phone: 'app' },
      },
    });
    expect(block.split('\n')).toEqual([
      'NANDI inbox links check, 2026-11-18',
      'Android 14 (Pixel 7), NANDI 0.1.0 abc1234',
      'Instagram: com.instagram.android 312.0.0.33.111',
      '- instagram://direct-inbox: Opens the inbox (the phone opened the link)',
      '- https://www.instagram.com/direct/inbox/: not tried',
      'X: com.twitter.android not installed',
      '- twitter://messages: not tried',
      '- https://x.com/messages: not tried',
      'Facebook (Messenger): com.facebook.katana 450.0; com.facebook.orca not installed',
      '- fb-messenger:// in com.facebook.orca: not marked (the phone fell back to the app)',
      '- https://www.messenger.com/ in com.facebook.orca: not tried',
      'Threads: com.instagram.barcelona unknown',
      '- barcelona://direct_inbox: not tried',
      '- https://www.threads.com/direct: not tried',
    ]);
  });
});
