import { useEffect, useState } from 'react';
import { calendarDayKey } from '../../core/phoneUsage/calendarDay';
import { deviceFromUserAgent } from '../../core/phoneUsage/audit';
import { INBOX_CANDIDATES, INBOX_MARKS, inboxCheckBlock, inboxTryKey, type InboxLink, type InboxTry } from '../../core/pauseInbox';
import { readAppVersion, tryInboxLink, type AppVersion } from '../../platform/nightPause';

const KEPT = 'nandi.owner.inboxCheck';
const keptTries = (): Record<string, InboxTry> => { try { return JSON.parse(sessionStorage.getItem(KEPT) ?? '{}') as Record<string, InboxTry>; } catch { return {}; } };
const keepTries = (tries: Record<string, InboxTry>) => { try { sessionStorage.setItem(KEPT, JSON.stringify(tries)); } catch { /* the marks just stay on screen */ } };
const currentTime = () => Date.now();
const PACKAGES = [...new Set(INBOX_CANDIDATES.flatMap(row => [row.packageName, ...row.tries.flatMap(link => link.target ? [link.target] : [])]))];
const installedLine = (found: AppVersion | null | undefined) => found === undefined ? 'Checking…' : found === null ? 'The phone can’t say here' : found.installed ? `Installed, version ${found.versionName || 'unknown'}` : 'Not installed';

/**
 * Spec 661 §5: the owner's inbox links check, inside the unlocked owner panel. Each Try opens one candidate link exactly
 * as the Pause card would; the owner marks where it landed. The marks stay in this session only (so they survive the
 * trip to the app and back) and in the block the owner copies by hand. Nothing is written to the ledger or sent anywhere.
 */
export function InboxLinksCheck({ onBack }: { onBack: () => void }) {
  const [versions, setVersions] = useState<Record<string, AppVersion | null>>({});
  const [tries, setTries] = useState<Record<string, InboxTry>>(keptTries);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let live = true;
    for (const packageName of PACKAGES) void readAppVersion(packageName).then(found => { if (live) setVersions(current => ({ ...current, [packageName]: found })); }, () => { if (live) setVersions(current => ({ ...current, [packageName]: null })); });
    return () => { live = false; };
  }, []);
  const save = (next: Record<string, InboxTry>) => { setTries(next); keepTries(next); };
  async function tryLink(packageName: string, link: InboxLink) {
    setMessage('');
    const phone = await tryInboxLink(packageName, link);
    save({ ...tries, [inboxTryKey(packageName, link)]: { phone } });
  }
  const { model, androidVersion } = deviceFromUserAgent(navigator.userAgent);
  const block = inboxCheckBlock({ day: calendarDayKey(currentTime()), android: androidVersion, model, nandi: `${__APP_VERSION__} ${__BUILD_COMMIT__}`, versions, tries });
  async function copy() {
    try { await navigator.clipboard.writeText(block); setMessage('Copied.'); }
    catch { setMessage('Couldn’t copy. Select the text above and copy it.'); }
  }

  return <section className="screen owner-panel inbox-check" aria-label="Inbox links check">
    <p className="eyebrow">Owner</p><h1>Inbox links check</h1>
    <p className="small">Try each link, see where the app lands, come back and mark it. Nothing is saved or sent; copy the results at the end.</p>
    {INBOX_CANDIDATES.map(candidate => <section className="card inbox-check-app" key={candidate.packageName} aria-label={candidate.app}>
      <h2>{candidate.app}</h2>
      <p className="small">{installedLine(versions[candidate.packageName])}</p>
      {[...new Set(candidate.tries.flatMap(link => link.target ? [link.target] : []))].map(target => <p className="small" key={target}>Opens in {target}: {installedLine(versions[target]).toLowerCase()}</p>)}
      {candidate.tries.map((link, index) => {
        const key = inboxTryKey(candidate.packageName, link);
        const tried = tries[key];
        return <div className="inbox-check-try" key={key}>
          <p className="small inbox-check-uri">{link.uri}</p>
          <button type="button" className="secondary" disabled={versions[candidate.packageName]?.installed === false} onClick={() => void tryLink(candidate.packageName, link)}>Try link {index + 1}</button>
          {tried && <>
            <p className="small">{tried.phone === 'inbox' ? 'The phone opened the link.' : tried.phone === 'app' ? 'The phone fell back to the app.' : 'The phone couldn’t open it.'}</p>
            <div className="inbox-check-marks" role="group" aria-label={`${candidate.app}, link ${index + 1}: where did it land?`}>
              {INBOX_MARKS.map(mark => <button type="button" key={mark} className="secondary" aria-pressed={tried.mark === mark} onClick={() => save({ ...tries, [key]: { ...tried, mark } })}>{mark}</button>)}
            </div>
          </>}
        </div>;
      })}
    </section>)}
    <label className="inbox-check-block">Results to copy<textarea readOnly rows={12} value={block} /></label>
    <button type="button" onClick={() => void copy()}>Copy the results</button>
    {message && <p role="status">{message}</p>}
    <button type="button" className="secondary" onClick={onBack}>Back to owner numbers</button>
  </section>;
}
