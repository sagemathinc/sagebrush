// What the Worker that writes the records about single folders does (../records-writer/src/index.ts), asked by the site: two calls, each with
// a volume's id and nothing else, each answered yes or no.  All else it looks up itself: the folder's row, what holds it, its files.
//   soon   this folder is about to be put away: its name for the copier (soon.ts), one an hour at most
//   held   it's held: its list for the copier (folder.ts), one for each hold as it is now
// Of people's folders it reads only: `folders` has no way to write (readOnly).  A no is never an error for who asked: it's said again
// later, and the folder stays on its disk meanwhile.  Its log says what failed, never whose.

import type { Bucket, Buckets } from "./files.ts";
import { isFolder } from "./files.ts";
import { writeFolder } from "./folder.ts";
import { NightError, type Lock, type Store } from "./night.ts";
import type { Db } from "./signed.ts";
import { writeSoon } from "./soon.ts";
import { readHeld } from "../store/held.ts";
import type { Backend } from "../store/backend.ts";

type Row = Record<string, unknown>;
export interface Writer {
  db: Db; folders: Bucket; store: Store; lock: Lock;
  /** the private half of a key that signs folders' lists and nothing else */
  signingKey: string; site: string;
  /** the site is shut, or its database was put back from an earlier time: nothing is written */
  still(): boolean;
  /** so many calls for one account; false: too many now */
  limit(account: string): Promise<boolean>;
  /** the hash an account goes by in the records, and what opens the folder, as it's sealed in the account's own object */
  hash(account: string): Promise<string>; wraps(hash: string, volume: string): Promise<Row[]>;
  now?: () => Date;
}
/** The folders' bucket as this has it: listed and read, and there's no other call */
export const readOnly = (b: Bucket): Bucket => ({ list: (o) => b.list(o), get: (k) => b.get(k) });
/** An R2 bucket as the records' store: a name is written once */
export function recordsOf(b: { put(k: string, v: Uint8Array, o: object): Promise<unknown>; get(k: string): Promise<{ size: number; arrayBuffer(): Promise<ArrayBuffer>; body?: { cancel(): Promise<void> } } | null>; head(k: string): Promise<{ uploaded: Date } | null>; list(o: { prefix: string; cursor?: string }): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }> }): Store {
  return {
    async add(n, bytes) { if (!(await b.put(n, bytes, { onlyIf: { etagDoesNotMatch: "*" } }))) throw new Error("a name is written once"); },
    async get(n, most) { const f = await b.get(n); if (!f) return null; if (f.size > most) { await f.body?.cancel(); throw new Error("larger than it may be"); } return new Uint8Array(await f.arrayBuffer()); },
    async names(prefix) { const out: string[] = []; for (let cursor: string | undefined; ; ) { const p = await b.list({ prefix, ...(cursor ? { cursor } : {}) }); out.push(...p.objects.map((x) => x.key)); if (!p.truncated) return out; if (!p.cursor || p.cursor === cursor) throw new Error("not listed whole"); cursor = p.cursor; } },
    async uploaded(n) { const f = await b.head(n); if (!f) throw new Error("not there"); return f.uploaded; },
  };
}

async function said(what: "soon" | "held", f: () => Promise<boolean>): Promise<boolean> {
  try { return await f(); } catch (e) {
    // (NightError's words name no person, but may name a volume's file: only the kind of failure is logged)
    console.log(JSON.stringify({ code: `records_${what}`, person: e instanceof NightError && e.person })); return false;
  }
}
/** The folder's row, if it's one to put away, not on its way out, and its account is there; and one more call of that account's is allowed */
async function rowOf(o: Writer, volume: unknown): Promise<Row | null> {
  if (typeof volume !== "string" || !isFolder(volume) || o.still()) return null;
  // (the id's form is checked: it has nothing that ends a text in SQL)
  const r = (await o.db.prepare(`SELECT d.* FROM host_drives d JOIN accounts a ON a.account_id = d.account_id WHERE d.volume = '${volume}' AND d.folder <> '' AND d.deleting IS NULL AND d.goes IS NULL AND a.deleting IS NULL`).first()) as Row | null;
  return r && (await o.limit(r.account_id as string)) ? r : null;
}

export const folderSoon = (o: Writer, volume: unknown): Promise<boolean> => said("soon", async () => {
  const r = await rowOf(o, volume);
  if (!r || r.held !== null) return false;
  await writeSoon(o.store, r.volume as string, (o.now?.() ?? new Date()).getTime());
  return true;
});

export const folderHeld = (o: Writer, volume: unknown): Promise<boolean> => said("held", async () => {
  const row = await rowOf(o, volume);
  if (!row) return false;
  const v = volume as string, folders = readOnly(o.folders);
  // (what holds it is what the store says; and a yes is for the hold that both know, the row and the store)
  const m = (await readHeld({ get: async (_: string, k: string) => { const f = (await folders.get(k)) as { size: number; etag: string; arrayBuffer(): Promise<ArrayBuffer> } | null; return f && { size: f.size, etag: f.etag, body: new Uint8Array(await f.arrayBuffer()) }; } } as unknown as Backend, "sb", v))?.held;
  const same = (r: Row) => !!m && m !== "unclear" && r.held === m.hold && r.held_head === m.sum;
  if (!m || m === "unclear" || m.state === "ended" || !same(row)) return false;
  // (one list for one hold as it is: `n` changes when it's made final, taken back, or begun anew)
  const mark = `listed/${v}/${m.hold}-${m.n}`;
  if ((await o.store.names(mark)).includes(mark)) return true;
  const rows = async () => {
    const drive = await rowOf({ ...o, limit: async () => true }, v);
    if (!drive || !same(drive)) throw new NightError("its row isn't as it was any more");
    const account = await o.hash(drive.account_id as string);
    return { account, drive, wraps: await o.wraps(account, v) };
  };
  if (!(await writeFolder({ buckets: { folders } as Buckets, volume: v, head: m.sum, rows, store: o.store, lock: o.lock, db: o.db, signingKey: o.signingKey, site: o.site, ...(o.now ? { now: o.now } : {}) }))) return false;
  // (lost: it's listed once more, and the copier reads nothing twice)
  await o.store.add(mark, new Uint8Array(0)).catch(() => {});
  return true;
});
