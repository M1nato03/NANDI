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

/** The owner's marks for one tried link: where the app landed, and what the phone itself did. */
export const INBOX_MARKS = ['Opens the inbox', 'Opens the feed', 'Nothing or error'] as const;
export type InboxMark = typeof INBOX_MARKS[number];
export type InboxTry = { phone: 'inbox' | 'app' | 'failed'; mark?: InboxMark };
export const inboxTryKey = (packageName: string, link: InboxLink) => `${packageName}|${link.uri}`;
const PHONE_SAID: Record<InboxTry['phone'], string> = { inbox: 'the phone opened the link', app: 'the phone fell back to the app', failed: 'the phone couldn’t open it' };
const version = (found: { installed: boolean; versionName: string } | null | undefined) => !found ? 'unknown' : found.installed ? found.versionName || 'installed' : 'not installed';

/** Spec 661 §5: the copyable record of the check (app, version, Android version, date, result). Nothing else is kept. */
export function inboxCheckBlock(input: { day: string; android: string; model: string; nandi: string; versions: Readonly<Record<string, { installed: boolean; versionName: string } | null>>; tries: Readonly<Record<string, InboxTry>> }): string {
  const lines = [`NANDI inbox links check, ${input.day}`, `Android ${input.android || 'unknown'}${input.model ? ` (${input.model})` : ''}, NANDI ${input.nandi}`];
  for (const candidate of INBOX_CANDIDATES) {
    const targets = [...new Set(candidate.tries.flatMap(link => link.target ? [link.target] : []))];
    lines.push(`${candidate.app}: ${candidate.packageName} ${version(input.versions[candidate.packageName])}${targets.map(target => `; ${target} ${version(input.versions[target])}`).join('')}`);
    for (const link of candidate.tries) {
      const tried = input.tries[inboxTryKey(candidate.packageName, link)];
      lines.push(`- ${link.uri}${link.target ? ` in ${link.target}` : ''}: ${!tried ? 'not tried' : `${tried.mark ?? 'not marked'} (${PHONE_SAID[tried.phone]})`}`);
    }
  }
  return lines.join('\n');
}
