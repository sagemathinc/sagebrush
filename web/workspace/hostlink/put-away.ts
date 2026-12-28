// What an account wrote for all its agents (agents/global/db.ts) and no host has, once that account is signed out here:
// put away, shut, in a database of its own, for that account alone. It's put back where it was as the same account is
// signed in again (agents/global/index.ts, takeBack), and another account's sign-in leaves it where it is: nothing reads it
// then, and nothing here gives it to anybody. (Off the page, not out of the computer: whoever can read this browser's
// storage can read it. Signing out can delete it instead: sign-out.ts, forgetHosts.)
//   - Each step adds before it takes away: a page closed in the middle leaves a thing in both places, never in none, and it
//     has the same id in both, so it's there once after the next try.
//   - Taken away from here is only what was read here: put away again meanwhile (a sign-out in another tab, as this one had
//     it back), it stays (`put`).
//   - Each time is put away once (DONE, the numbers of those that were, no account's name with them): a page that comes to it
//     late, when another has done it and it's back in its place since, or was deleted, brings nothing back.
import { openDb } from "../../board/idb-open";

export const AWAY_DB = "sagebrush-global-away-v1";
/** a record as it was kept (agents/global/copy.ts, Row), the account it's of, and which putting away this is */
type Row = { id: string };
export type Away = { of: string; id: string; row: Row; put: string };
const req = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function within<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => Promise<T>, turn?: AbortSignal): Promise<T> {
  const db = await openDb(AWAY_DB, 1, (d) => { d.createObjectStore("rows", { keyPath: ["of", "id"] }); });
  let stop = () => {};
  try {
    if (turn?.aborted) throw new Error("the page was left");
    const t = db.transaction("rows", mode, { durability: "strict" });
    const done = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error("it couldn't be kept")); });
    done.catch(() => {});
    stop = () => { try { t.abort(); } catch {} };
    turn?.addEventListener("abort", stop);
    const late = setTimeout(stop, 8000);
    // (all of it or nothing, and done once it's on the disk)
    try { const out = await run(t.objectStore("rows")); await done; return out; } catch (e) { stop(); throw e; } finally { clearTimeout(late); }
  } finally { turn?.removeEventListener("abort", stop); db.close(); }
}
const DONE = " done";
/** These times are done with: which of them had been before. */
async function once(s: IDBObjectStore, puts: string[]): Promise<Set<string>> {
  const was = (await req(s.get([DONE, ""]) as IDBRequest<{ puts: string[] } | undefined>))?.puts ?? [], fresh = puts.filter((p) => !was.includes(p));
  if (fresh.length) s.put({ of: DONE, id: "", puts: [...was, ...fresh].slice(-200) });
  return new Set(was);
}
const all = (of: string) => IDBKeyRange.bound([of], [of, []]);
/** These are put away for the account `of`; `put`: which time this is, the same when it's tried again. True once they are, on the disk. */
export const putAway = (of: string, rows: Row[], put: string, turn?: AbortSignal): Promise<boolean> =>
  within("readwrite", async (s) => { if (!(await once(s, [put])).has(put)) for (const row of rows) s.put({ of, id: row.id, row, put } satisfies Away); }, turn).then(() => true, (e) => { console.warn("sign-out:", e); return false; });
/** What is put away for an account. Throws where it can't be read. */
export const awayOf = (of: string): Promise<Away[]> => within("readonly", (s) => req(s.getAll(all(of)) as IDBRequest<Away[]>));
/** The accounts something is put away for ("": nobody's, taken back by the person). Throws where it can't be read. */
export const awayFor = (): Promise<string[]> => within("readonly", async (s) => [...new Set((await req(s.getAllKeys()) as [string, string][]).map(([of]) => of).filter((of) => of !== DONE))]);
/** Those are where they were again (none named: they're deleted for good, all of that account's, if that's `still` to be done as it comes to it; `puts`: times not put away yet that never are to be). True when they're gone. */
export const notAway = (of: string, read?: Away[], still = () => true, puts: string[] = []): Promise<boolean> =>
  within("readwrite", async (s) => { if (!read) { await req(s.count()); if (still()) { s.delete(all(of)); await once(s, puts); } } else for (const x of read) if ((await req(s.get([of, x.id]) as IDBRequest<Away | undefined>))?.put === x.put) s.delete([of, x.id]); }).then(() => true, () => false);
