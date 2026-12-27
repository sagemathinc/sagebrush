// The TimeTravel of a notebook of this browser's own, looked at beside a chat (notebook-chrome.ts shows it): the versions
// kept already, by every page that saves the notebook, and nothing new in how they're kept. A save here puts what it saved
// in line for its TimeTravel (stores.js IdbStore.save, pendingHistory); whoever opens that next makes the versions of it, as
// the notebook page does (page/session.ts startHistory). So it's opened as it's looked at, and closed again after. Another
// history of the same notebook may be open in this tab meanwhile, an agent's change's (workspace/agent-history.ts): each
// makes its versions by drain(), which reads what is stored first, one at a time (a lock of the browser's).
// Of a notebook in My files, those Cloud has are among them (workspace/cloud-history.ts), also from the account's other
// devices: each in its place by when it was saved, but for one that is just what the version before or after it is.
import { withCellIds } from "../notebook/nbformat.js";
import { takeMissed } from "../workspace/agent-history";
import type { Version } from "../workspace/cloud-history";

/** One version: as history.js versions() gives them, `cloud` for one of My files'. */
export type PastVersion = { time: string; ms: number; index: number; cloud?: Version };
export type Past = {
  versions(): PastVersion[];
  /** the notebook as it was then; Cloud's is read as it's asked for */
  docAt(time: string): any;
  metaOf(time: string): any;
  /** the newest version made here, and what a notebook would be as one: the same when it is that */
  headKey(): string | null;
  versionKey(doc: unknown): string;
  on(f: () => void): () => void;
  /** what was saved since is among its versions once this resolves */
  catchUp(): Promise<void>;
  /** where looking in Cloud is, in words ("": there's nothing to say), and what looks further back, if that waits to be asked */
  cloud(): { said: string; more: (() => void) | null };
  close(): void;
};
/** My files' versions of it, newest first (null after each change looked through), and one's bytes. */
export type CloudPast = { versions(): Promise<AsyncGenerator<Version | null>>; read(v: Version): Promise<Uint8Array> };

/** Changes of My files looked through, and for how long, before asking whether to go on; and how large a version may be to
 *  be read as it's found (to know whether it is another one): a larger one only when it's looked at. */
export const PAST = { look: 300, lookMs: 20_000, read: 2 << 20 };

/** The TimeTravel of the notebook `ref`, `h` once it's open: the one this makes of what is stored, or (sync's journal) the
 *  store's own. `main`: the workspace's database; `may`: whether it's still open here; `mod`: the notebook component's
 *  module (its stores, and what reads a file). */
export async function openPast(o: { ref: string; name: string; main: IDBDatabase; mod: any; load: () => Promise<any>; may: () => boolean; own?: any; cloud?: CloudPast | null }): Promise<Past> {
  const subs = new Set<() => void>(), tell = () => { for (const f of [...subs]) f(); };
  const here = o.own ? { h: o.own, catchUp: async () => {}, close() {} } : await openHere(o);
  const { h } = here, off = h.on(tell);
  let closed = false;
  // ---- Cloud's
  const CLOUD = "cloud:", found = new Map<string, Version>(), keys = new Map<string, string>();
  let said = "", more: (() => void) | null = null;
  const parse = (bytes: Uint8Array) => { const d = o.mod.fromFile(o.name, new TextDecoder().decode(bytes)); return { mode: d.mode, cells: withCellIds(o.ref, d.cells) }; };
  const read = async (v: Version) => { const d = parse(await o.cloud!.read(v)); keys.set(CLOUD + v.snapshot, h.versionKey(d)); return d; };
  async function look() {
    let looked = 0, n = 0, since = Date.now();
    const words = (t: string, go: (() => void) | null = null) => { said = t; more = go; if (!closed) tell(); };
    try {
      words("Looking for its versions in Cloud…");
      for await (const v of await o.cloud!.versions()) {
        if (closed) return;
        // (one that can't be read is there all the same: looked at, it says why)
        if (v) { if (v.size <= PAST.read) await read(v).catch(() => {}); found.set(CLOUD + v.snapshot, v); tell(); continue; }
        looked++;
        if (++n < PAST.look && Date.now() - since < PAST.lookMs) continue;
        await new Promise<void>((go) => words(`The last ${looked} changes of My files looked through for its versions in Cloud.`, go));
        if (closed) return;
        words("Looking further back in Cloud…");
        n = 0; since = Date.now();
      }
      words("");
    } catch (e) { words(`Its versions in Cloud couldn't be read: ${String((e as Error)?.message ?? e).slice(0, 200)}.`); }
  }
  const keyAt = (v: PastVersion) => { let k = keys.get(v.time); if (k === undefined && !v.cloud) keys.set(v.time, (k = h.versionKey(h.docAt(v.time)) as string)); return k; };
  if (o.cloud) void look();
  return {
    versions() {
      const own: PastVersion[] = h.versions();
      if (!found.size) return own;
      const all = [...own, ...[...found].map(([time, v]) => ({ time, ms: v.time, index: 0, cloud: v }))].sort((a, b) => a.ms - b.ms), out: PastVersion[] = [];
      for (const v of all) {
        const k = v.cloud && out.length ? keyAt(v) : undefined;
        if (k === undefined || k !== keyAt(out.at(-1)!)) out.push(v);
      }
      return out.filter((v, i) => !v.cloud || i === out.length - 1 || keyAt(v) === undefined || keyAt(v) !== keyAt(out[i + 1])).map((v, index) => ({ ...v, index }));
    },
    docAt: (time) => (found.has(time) ? read(found.get(time)!) : h.docAt(time)),
    metaOf: (time) => (found.has(time) ? null : h.metaOf(time)),
    headKey: () => h.headKey(),
    versionKey: (doc) => h.versionKey(doc),
    on(f) { subs.add(f); return () => subs.delete(f); },
    catchUp: () => here.catchUp(),
    cloud: () => ({ said, more }),
    close() { closed = true; subs.clear(); off(); more?.(); here.close(); },
  };
}

/** The history of `ref` opened, from what is stored. */
async function openHere(o: { ref: string; main: IDBDatabase; mod: any; load: () => Promise<any>; may: () => boolean }): Promise<{ h: any; catchUp(): Promise<void>; close(): void }> {
  const [hist, db] = await Promise.all([o.load(), o.mod.openHistoryDb()]);
  if (!db) throw new Error("it needs this browser's storage, which is not available here");
  const store = new o.mod.IdbPatchStore(db, o.ref), h = new hist.NotebookHistory(store);
  let last: Promise<unknown> = h.init(), closed = false;
  // (a file written whole, by an agent say, has no save in line: the notebook as it's stored is a version too)
  const reconcile = async (record: any) => {
    if (!record || !o.may()) return;
    const doc = { ...record, cells: withCellIds(o.ref, record.cells ?? []) }, id = record.historyAutosaveId;
    await h.keepVersion(doc, id ? { autosaveId: id } : takeMissed(o.ref, h.missedKey(doc)) ?? undefined);
  };
  const close = () => {
    if (closed) return;
    closed = true;
    void last.catch(() => {}).then(() => { h.close(); return store.appending; }).catch(() => {}).then(() => db.close());
  };
  try { await last; } catch (e) { close(); throw e; }
  return {
    h, close,
    catchUp() {
      const p = last.catch(() => {}).then(() => (closed || !o.may() ? undefined : h.drain(o.main, { reconcile })));
      last = p;
      return p as Promise<void>;
    },
  };
}
