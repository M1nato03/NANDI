import type { Page } from '@playwright/test';

/**
 * The one way an e2e test may touch the app's database.
 *
 * Why this exists (29 Nov 2026, after two gates failed): tests reached for `indexedDB.open('nandi')` with no version
 * at 80 places in tests/e2e (counted with `grep -ro "indexedDB\.open(" tests/e2e | wc -l`; 116 across tests/, none
 * of them passing a version). A bare open does not just read — it CREATES. When it wins the race against the app's
 * own Dexie it makes `nandi` at version 1 with no stores, and then two things go wrong, both proved on demand in
 * `D:/nandi-gate-logs/zz-race-proof-29nov.spec.ts`:
 *   A. the caller's own transaction throws "NotFoundError: ... One of the specified object stores was not found"
 *      (printed with `version=1 stores=0`), and
 *   B. while that connection is held, Dexie's versioned upgrade is BLOCKED, the app never paints, and the failure
 *      arrives as a bare timeout with no page snapshot at all.
 * Which spec it hits is luck, so each gate failed six different tests and memory was never the cause.
 *
 * The rule this helper keeps: **never be the one who creates the database.** It waits until the app has listed
 * `nandi` in `indexedDB.databases()` AND the stores the caller asked for exist, then opens, works, and always closes.
 *
 * ORDER, and it matters: let the app boot once so Dexie builds the schema, then seed, then `page.reload()` so the
 * screen reads what you wrote. Most e2e files already follow that shape (`reload()` after seeding). A test that
 * needs state before the first paint still uses this order — boot, seed, reload — rather than writing earlier, since
 * writing earlier is the bug this file exists to remove.
 */

// 15 s, not 10: two workers booting the app at once is the normal case, and the slack costs nothing when
// the database is already there.
const TIMEOUT_MS = 15_000;

type Op =
  | { kind: 'ready' }
  | { kind: 'put'; rows: Record<string, readonly unknown[]> }
  | { kind: 'get'; store: string; key: IDBValidKey }
  | { kind: 'getAll'; store: string }
  | { kind: 'delete'; store: string; key: IDBValidKey }
  | { kind: 'clear'; store: string }
  | { kind: 'count'; store: string };

/** Runs one operation against the app's database, after waiting for it and its stores. Always closes. */
async function run<T>(page: Page, stores: readonly string[], op: Op): Promise<T> {
  // The argument and the result are typed by hand: letting TypeScript infer through page.evaluate with the Op union
  // hits TS2589 ("type instantiation is excessively deep").
  type Input = { stores: string[]; op: Op; timeout: number };
  const input: Input = { stores: [...stores], op, timeout: TIMEOUT_MS };
  const result = await page.evaluate(async (raw: unknown): Promise<unknown> => {
    const { stores: want, op: operation, timeout } = raw as Input;
    const deadline = Date.now() + timeout;
    const sleep = () => new Promise(resolve => setTimeout(resolve, 50));

    // Wait for the app to have made the database, and never make it ourselves.
    let database: IDBDatabase | null = null;
    for (;;) {
      const listed = (await indexedDB.databases()).some(entry => entry.name === 'nandi');
      if (listed) {
        // A request that is blocked (or errors) still finishes later: if nobody closes that late connection it is
        // held open, which is exactly what blocks Dexie in CASE B of the proof. So a late success closes itself.
        const opened = await new Promise<IDBDatabase | null>(resolve => {
          const request = indexedDB.open('nandi');
          let settled = false;
          request.onsuccess = () => {
            if (settled) { request.result.close(); return; }
            settled = true;
            resolve(request.result);
          };
          request.onerror = () => { if (!settled) { settled = true; resolve(null); } };
          request.onblocked = () => { if (!settled) { settled = true; resolve(null); } };
        });
        if (opened) {
          // While we hold it, the app must still be able to upgrade: step aside the moment Dexie asks.
          opened.onversionchange = () => opened.close();
          const missing = want.filter(name => !opened.objectStoreNames.contains(name));
          if (missing.length === 0) { database = opened; break; }
          opened.close();                       // the schema is still being built: let go and look again
        }
      }
      if (Date.now() > deadline) {
        const names = (await indexedDB.databases()).map(entry => `${entry.name}@${entry.version}`).join(', ') || '(none)';
        throw new Error(`helpers/db: the app's database did not come up with [${want.join(', ')}] within ${timeout} ms. Databases now: ${names}. Did the page boot the app before this call?`);
      }
      await sleep();
    }

    try {
      if (operation.kind === 'ready') return undefined;    // the wait above was the whole job
      if (operation.kind === 'put') {
        const names = Object.keys(operation.rows);
        await new Promise<void>((resolve, reject) => {
          const transaction = database!.transaction(names, 'readwrite');
          for (const name of names) for (const row of operation.rows[name]!) transaction.objectStore(name).put(row);
          transaction.oncomplete = () => resolve();
          transaction.onerror = () => reject(transaction.error);
          transaction.onabort = () => reject(transaction.error);
        });
        return undefined;
      }
      const mode = operation.kind === 'delete' || operation.kind === 'clear' ? 'readwrite' : 'readonly';
      return await new Promise<unknown>((resolve, reject) => {
        const transaction = database!.transaction(operation.store, mode);
        const store = transaction.objectStore(operation.store);
        const request = operation.kind === 'get' ? store.get(operation.key)
          : operation.kind === 'getAll' ? store.getAll()
          : operation.kind === 'delete' ? store.delete(operation.key)
          : operation.kind === 'clear' ? store.clear()
          : store.count();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  }, input as unknown);
  return result as T;
}

/**
 * Waits until the app's own database exists with these stores, and closes again. Put it before code that opens the
 * database by hand: once the database is there, a later open ATTACHES to it instead of creating the empty version 1
 * that throws NotFoundError and blocks Dexie. The typed calls below are the better end state, file by file; this is
 * the one line that closes the race everywhere tonight (b2's route (b), 29 Nov).
 */
export const waitForDb = (page: Page, stores: readonly string[]) => run<void>(page, stores, { kind: 'ready' });

/** Writes rows into one store. `await putRows(page, 'ledger', facts)` then `page.reload()`. */
export const putRows = (page: Page, store: string, rows: readonly unknown[]) =>
  run<void>(page, [store], { kind: 'put', rows: { [store]: rows } });

/** Writes into several stores in ONE transaction: `putStores(page, { settings: [...], ledger: [...] })`. */
export const putStores = (page: Page, rows: Record<string, readonly unknown[]>) =>
  run<void>(page, Object.keys(rows), { kind: 'put', rows });

export const getRow = <T>(page: Page, store: string, key: IDBValidKey) =>
  run<T | undefined>(page, [store], { kind: 'get', store, key });

export const getRows = <T>(page: Page, store: string) => run<T[]>(page, [store], { kind: 'getAll', store });

export const countRows = (page: Page, store: string) => run<number>(page, [store], { kind: 'count', store });

export const deleteRow = (page: Page, store: string, key: IDBValidKey) =>
  run<void>(page, [store], { kind: 'delete', store, key });

export const clearStore = (page: Page, store: string) => run<void>(page, [store], { kind: 'clear', store });

/** A settings row read by key: the single commonest thing the suite does with the database. */
export const settingValue = async <T>(page: Page, key: string): Promise<T | undefined> =>
  (await getRow<{ value: T }>(page, 'settings', key))?.value;
