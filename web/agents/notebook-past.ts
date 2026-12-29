// The TimeTravel of a notebook of this browser's own, looked at beside a chat (notebook-chrome.ts shows it): the versions
// kept already, by every page that saves the notebook, and nothing new in how they're kept. A save here puts what it saved
// in line for its TimeTravel (stores.js IdbStore.save, pendingHistory); whoever opens that next makes the versions of it, as
// the notebook page does (page/session.ts startHistory). So it's opened as it's looked at, and closed again after. Another
// history of the same notebook may be open in this tab meanwhile, an agent's change's (workspace/agent-history.ts): each
// makes its versions by drain(), which reads what is stored first, one at a time (a lock of the browser's).
// Of a notebook in My files, those Cloud has are among them (workspace/cloud-history.ts), also from the account's other
// devices: each in its place by when it was saved, but for one that is just what its neighbour is.
import { withCellIds } from "../notebook/nbformat.js";
import type { Version } from "../workspace/cloud-history";

/** One version: as history.js versions() gives them, `cloud` for one of My files'. */
export type PastVersion = { time: string; ms: number; index: number; cloud?: Version };
export type Past = {
  /** history.js NotebookHistory: the versions made here, alone */
  own: any;
  /** the oldest first; `at`: the one that is looked at now, which is never left out */
  versions(at?: string): PastVersion[];
  /** the notebook as it was then; Cloud's is read as it's asked for (`made`: the cells' ids its file hasn't) */
  docAt(time: string): any;
  metaOf(time: string): any;
  /** whether `doc` is the newest version made here, cell for cell; `says`: what it says is, whatever the cells' ids */
  isHead(doc: unknown, says?: boolean): boolean;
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
 *  be read as it's found (to know whether it is another one), and all that are read so: others only when they're looked at.
 *  `sentMs`: how long one may take from being read here to having its time in Cloud. */
export const PAST = { look: 300, lookMs: 20_000, read: 2 << 20, readAll: 32 << 20, sentMs: 3_000 };

/** The cells of an earlier version as the notebook gets them again: one whose code is as it is now keeps its output, until it's
 *  computed again. `made`: the ids that aren't the version's own (Cloud's, of a file from before cells had ids): such a cell is
 *  the one there is now with the same text, if that isn't another's. One with an id of its own is that one and no other. */
export function cellsBack(old: any[], now: any[], made?: ReadonlySet<string>): any[] {
  const by = new Map<string, any>(now.map((c) => [c.id, c])), ids = new Set(old.map((c) => c.id)), left = made?.size ? now.filter((c) => !ids.has(c.id)) : [];
  return old.map((c) => {
    const i = by.has(c.id) || !made?.has(c.id) ? -1 : left.findIndex((k) => k.code === c.code && (k.type ?? "code") === (c.type ?? "code"));
    // (an output its file has is its own: of several with the same text, the one there is now may be another)
    if (i >= 0) { c = { ...c, id: left.splice(i, 1)[0].id }; if (c.outputs?.length) return c; }
    const k = by.get(c.id);
    return k && !c.type && !k.type && k.code === c.code ? { ...c, outputs: k.outputs, n: k.n } : c;
  });
}

/** The versions made here, each by when it was saved. One made only as TimeTravel is opened has that moment in its id, and
 *  so has the notebook from before its first save; when a save was asked for is in the save's own id (autosaveId). */
function dated(h: any): PastVersion[] {
  const vs: PastVersion[] = h.versions().map((v: PastVersion) => ({ ...v }));
  const wall = vs.map((v) => { const t = String(h.metaOf(v.time)?.autosaveId ?? "").split(".")[2], n = Number(t); return t && Number.isSafeInteger(n) && n > 0 ? n : null; });
  for (let i = vs.length - 1; i >= 0; i--) vs[i].ms = wall[i] ?? Math.min(vs[i].ms, vs[i + 1]?.ms ?? Infinity);
  for (let i = 1; i < vs.length; i++) vs[i].ms = Math.max(vs[i].ms, vs[i - 1].ms);
  return vs;
}

/** The TimeTravel of the notebook `ref`, `h` once it's open: the one this makes of what is stored, or (sync's journal) the
 *  store's own. `main`: the workspace's database; `may`: whether it's still open here; `mod`: the notebook component's
 *  module (its stores, and what reads a file); `hist`: history.js; `missed`: agent-history.ts takeMissed (its note is the page's). */
export async function openPast(o: { ref: string; name: string; main: IDBDatabase; mod: any; hist: any; missed: (ref: string, key: string) => object | null; writing: (ref: string) => Promise<{ ended: Promise<void> } | null>; may: () => boolean; own?: any; cloud?: CloudPast | null }): Promise<Past> {
  const subs = new Set<() => void>(), tell = () => { for (const f of [...subs]) f(); };
  const here = o.own ? { h: o.own, catchUp: async () => {}, close() {} } : await openHere(o);
  const { h } = here, off = h.on(tell);
  // (a file from before cells had ids gets others each time it's read: such versions are compared by what they say)
  const says = (d: any): string => h.versionKey({ ...d, cells: d.cells.map((c: any, i: number) => ({ ...c, id: String(i) })) });
  let closed = false;
  // ---- Cloud's
  const CLOUD = "cloud:", found = new Map<string, Version>(), keys = new Map<string, string>();
  let said = "", more: (() => void) | null = null;
  const parse = (bytes: Uint8Array) => {
    const text = new TextDecoder().decode(bytes), d = o.mod.fromFile(o.name, text), cells = withCellIds(o.ref, d.cells);
    // (the ids the file has; any other was made as it was read)
    let own = new Set<unknown>();
    try { own = new Set(JSON.parse(text).cells.map((c: any) => c?.id)); } catch {}
    return { mode: d.mode, cells, made: new Set<string>(cells.map((c: any) => c.id).filter((id: string) => !own.has(id))) };
  };
  const read = async (v: Version) => { const d = parse(await o.cloud!.read(v)); keys.set(CLOUD + v.snapshot, says(d)); return d; };
  async function look() {
    let looked = 0, n = 0, bytes = 0, since = Date.now();
    const words = (t: string, go: (() => void) | null = null) => { said = t; more = go; if (!closed) tell(); };
    try {
      words("Looking for its versions in Cloud…");
      for await (const v of await o.cloud!.versions()) {
        if (closed) return;
        // (one that can't be read is there all the same: looked at, it says why)
        if (v) { if (v.size <= PAST.read && (bytes += v.size) <= PAST.readAll) await read(v).catch(() => {}); found.set(CLOUD + v.snapshot, v); tell(); continue; }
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
  const keyAt = (v: PastVersion) => { let k = keys.get(v.time); if (k === undefined && !v.cloud) keys.set(v.time, (k = says(h.docAt(v.time)))); return k; };
  if (o.cloud) void look();
  return {
    own: h,
    versions(at) {
      const own = dated(h);
      if (!found.size) return own;
      const same = (v: PastVersion, w: PastVersion) => keyAt(v) !== undefined && keyAt(v) === keyAt(w);
      const all = [...own, ...[...found].map(([time, v]): PastVersion => ({ time, ms: v.time, index: 0, cloud: v }))].sort((a, b) => a.ms - b.ms), out: PastVersion[] = [], sent = new Set<string>();
      for (const v of all) {
        let i = out.length - 1;
        if (!v.cloud) {
          // (Cloud's just before gives way to the same one made here, which was so by then)
          let ms = v.ms;
          for (; i >= 0 && out[i].cloud && out[i].time !== at && same(out[i], v); i--) { ms = out.pop()!.ms; sent.add(v.time); }
          out.push({ ...v, ms });
          continue;
        }
        // (what was read to go to Cloud may be saved over here before Cloud's has its time: looked for past those too, but
        //  never past one that Cloud had by then: the same as before that one is a return to it)
        while (i >= 0 && !same(out[i], v) && !out[i].cloud && !sent.has(out[i].time) && out[i].ms >= v.ms - PAST.sentMs) i--;
        const has = i >= 0 && same(out[i], v) && (i === out.length - 1 || !out[i].cloud);
        if (has) sent.add(out[i].time);
        if (has && v.time !== at) continue;
        if (has && out[i].cloud) out.splice(i, 1);
        out.push(v);
      }
      return out.map((v, index) => ({ ...v, index }));
    },
    docAt: (time) => (found.has(time) ? read(found.get(time)!) : h.docAt(time)),
    metaOf: (time) => (found.has(time) ? null : h.metaOf(time)),
    isHead(doc, bySays) { const key = bySays ? says : (d: any) => h.versionKey(d); return !!h.head() && key(h.docOfHead()) === key(doc); },
    on(f) { subs.add(f); return () => subs.delete(f); },
    catchUp: () => here.catchUp(),
    cloud: () => ({ said, more }),
    close() { closed = true; subs.clear(); off(); more?.(); here.close(); },
  };
}

/** The history of `ref` opened, from what is stored. */
async function openHere(o: { ref: string; main: IDBDatabase; mod: any; hist: any; missed: (ref: string, key: string) => object | null; writing: (ref: string) => Promise<{ ended: Promise<void> } | null>; may: () => boolean }): Promise<{ h: any; catchUp(): Promise<void>; close(): void }> {
  const db = await o.mod.openHistoryDb();
  if (!db) throw new Error("it needs this browser's storage, which is not available here");
  const store = new o.mod.IdbPatchStore(db, o.ref), h = new o.hist.NotebookHistory(store);
  let last: Promise<unknown> = h.init(), closed = false;
  // (a file written whole, by an agent say, has no save in line: the notebook as it's stored is a version too)
  const reconcile = async (record: any) => {
    if (!record || !o.may()) return;
    const doc = { ...record, cells: withCellIds(o.ref, record.cells ?? []) }, id = record.historyAutosaveId;
    // (what an agent is writing now is kept by its own write, as the agent's: looked at again once that's done)
    const agent = id ? null : await o.writing(o.ref).catch(() => null);
    if (agent) return void agent.ended.then(() => here.catchUp()).catch((e) => console.warn("history: queued for retry", e));
    await h.keepVersion(doc, id ? { autosaveId: id } : o.missed(o.ref, h.missedKey(doc)) ?? undefined);
  };
  const close = () => {
    if (closed) return;
    closed = true;
    void last.catch(() => {}).then(() => { h.close(); return store.appending; }).catch(() => {}).then(() => db.close());
  };
  try { await last; } catch (e) { close(); throw e; }
  const here = {
    h, close,
    catchUp() {
      const p = last.catch(() => {}).then(() => (closed || !o.may() ? undefined : h.drain(o.main, { reconcile })));
      last = p;
      return p as Promise<void>;
    },
  };
  return here;
}
