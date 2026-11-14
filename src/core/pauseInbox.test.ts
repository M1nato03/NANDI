import { describe, expect, it } from 'vitest';
import manifest from '../../android/app/src/main/AndroidManifest.xml?raw';
import { INBOX_CANDIDATES, INBOX_LINKS, inboxFor, type InboxLink } from './pauseInbox';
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
