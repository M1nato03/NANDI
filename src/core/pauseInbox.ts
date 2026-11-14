import type { PauseReason } from './pauseReasons';

/**
 * Spec 661 (Jenil 13 Nov: "for now we should only include opening messaging"): on the Pause card, "Open anyway" with
 * the reason "Reply to someone" opens the app's message inbox instead of its feed, where a checked link exists. No
 * blocking, no new permission; the quiet time after it is the same as any open.
 * `uri` is opened only inside `target` (or the paused app itself), never in a browser or another app.
 */
export type InboxLink = { uri: string; target?: string };

/**
 * The links that open the inbox. ONLY the rows Jenil's phone check marked "Opens the inbox"
 * (idea-engine/spec661/inbox-check-<date>.txt), with the app versions they were checked on. Empty until that check:
 * every button then stays "Open for N min", so the feature is off by construction.
 */
export const INBOX_LINKS: Readonly<Record<string, InboxLink>> = {};

/**
 * The inbox link for an open with this reason, or null (the app opens as today).
 * b2 13 Nov: a link whose target is itself one of the person's picked apps isn't used, so the card can never show over
 * the app it just opened (the phone keeps one quiet app at a time).
 */
export function inboxFor(packageName: string, why: PauseReason | null, picked: readonly string[], links: Readonly<Record<string, InboxLink>> = INBOX_LINKS): InboxLink | null {
  const link = why === 'reply' ? links[packageName] ?? null : null;
  return link && link.target && picked.includes(link.target) ? null : link;
}

/** What the owner's inbox check tries, one app at a time (unconfirmed until the check; not used by the card). */
export type InboxCandidate = { app: string; packageName: string; tries: readonly InboxLink[] };
export const INBOX_CANDIDATES: readonly InboxCandidate[] = [
  { app: 'Instagram', packageName: 'com.instagram.android', tries: [{ uri: 'instagram://direct-inbox' }, { uri: 'https://www.instagram.com/direct/inbox/' }] },
  { app: 'X', packageName: 'com.twitter.android', tries: [{ uri: 'twitter://messages' }, { uri: 'https://x.com/messages' }] },
  { app: 'Facebook (Messenger)', packageName: 'com.facebook.katana', tries: [{ uri: 'fb-messenger://', target: 'com.facebook.orca' }, { uri: 'https://www.messenger.com/', target: 'com.facebook.orca' }] },
  { app: 'Threads', packageName: 'com.instagram.barcelona', tries: [{ uri: 'barcelona://direct_inbox' }, { uri: 'https://www.threads.com/direct' }] },
];
