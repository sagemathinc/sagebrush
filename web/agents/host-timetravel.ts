// TimeTravel's versions of the hosts' files, in every browser paired with them (page/host-files.ts): this browser's own are sent
// to each file's host (workspace/tt-sender.ts, tt-host.ts), which keeps them in its own folder, and the pages that show
// TimeTravel get everyone's (tt-ask.ts). Nothing of them goes anywhere else. And a file that goes from one place to another
// takes its versions along (tt-carry.ts).
// Fetched once a host is listed: agents/host-timetravel.js, no part of the page's first load.
import { Again } from "../workspace/tt-again";
import { answer } from "../workspace/tt-ask";
import { carry, kindOf, type Side } from "../workspace/tt-carry";
import { hostTimeTravel, type HostPlace } from "../workspace/tt-host";
import { Notes } from "../workspace/tt-notes";
import { newId } from "../workspace/tt-logs";
import { historiesUnder, IdbPatchStore, renameHistories } from "../notebook/stores.js";
import { HISTORIES, linesBy, snapBy } from "../workspace/tt-here";
import { TtSender } from "../workspace/tt-sender";
import type { Line } from "../workspace/tt-logs";
import { versionLine, type Env, type TtFile } from "../workspace/tt-store";
import type { HostConn } from "../workspace/hostlink/host-location";

export { carry };
/** What this browser has itself of a history. */
async function ownLines(key: string): Promise<Line[]> {
  const out: Line[] = [];
  for (const h of HISTORIES) {
    const st = (await h.open())?.transaction("history", "readonly").objectStore("history");
    if (st) for (const { env } of await new Promise<{ env?: Env }[]>((ok, no) => { const r = st.getAll(IDBKeyRange.bound([key, ""], [key, []], false, true)); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); })) if (typeof env?.time === "string") out.push(versionLine(env));
  }
  return out;
}

type One = { place: HostPlace; sender: TtSender; stop(): void };
export class HostVersions {
  private readonly notes = new Notes();
  private readonly hosts = new Map<string, One>();
  /** the files whose versions are still to go to another volume */
  readonly again: Again;
  /** `account`: a hash of whose browser this is ("": nobody's); `mine`: their My files, while it's here. */
  constructor(private readonly account: string, private readonly mine: () => Side | null) {
    this.again = new Again({ notes: this.notes, account, side: (place) => this.side(place) });
  }

  /** This host's from now on, over its connection. Returns what ends it. */
  follow(id: string, conn: HostConn): () => void {
    let over = false, stop = () => {};
    // (until it's known, nothing kept here of this host's files is sent, and a page that opens one waits)
    this.owned(id).then(() => { if (!over) stop = this.begin(id, conn); }, (e) => console.warn("history:", e));
    return () => { over = true; stop(); };
  }
  /** What is kept here of a host's files is whoever's hosts these are. Another account's, who had the same host here before and
   *  signed out, is set aside: it isn't shown, and doesn't go to the host, until they have it here again. */
  private owned(id: string): Promise<void> {
    const of = `place:machine:${id}:`, aside = (who: string) => `was:${who}:${of}`, me = this.account;
    // (never over versions that are there)
    const move = async (from: string, to: string) => { for (const h of HISTORIES) { const db = await h.open(); if (db) await renameHistories(db, from, to, new Set((await historiesUnder(db, to)).map((k) => from + k.slice(to.length)))); } };
    const go = async () => {
      const was = await this.notes.get<string>("owner", id, "");
      if (was && was !== me) await move(of, aside(was));
      if (was !== me) await this.notes.put("owner", id, "", me);
      if (me) await move(aside(me), of);
    };
    return navigator.locks ? navigator.locks.request(`sagebrush-tt-owner ${id}`, go) : go();
  }
  private begin(id: string, conn: HostConn): () => void {
    this.hosts.get(id)?.stop();
    const of = `place:machine:${id}:`, place = hostTimeTravel(conn, { host: id, account: this.account });
    // (or of a file whose name another one has now: by its id)
    const fileOf = (key: string): TtFile | null => {
      const at = key.startsWith(of) ? key.slice(of.length) : "", h = /\n([0-9a-f]{32})[0-9a-f]{8}$/.exec(at), path = h ? at.slice(0, h.index) : at;
      return path.startsWith("/") ? { path, kind: kindOf(path), ...(h ? { h: h[1] } : {}) } : null;
    };
    // (one tab of this browser sends: two would send each version twice, which is no harm where there are no locks)
    let sends = !navigator.locks, over = () => {};
    const ends = new AbortController();
    void navigator.locks?.request(`sagebrush-tt ${place.id}`, { signal: ends.signal }, () => new Promise<void>((r) => { over = r; sends = true; void all(); })).catch(() => {});
    const sender = new TtSender({ place, notes: this.notes, histories: HISTORIES, fileOf, mine: () => sends && conn.online(),
      lines: linesBy(() => new URL("../sagebrush-tt.js", import.meta.url)), snapshot: snapBy(() => new URL("../sagebrush-tt.js", import.meta.url)) });
    const all = () => sender.all().catch((e) => console.warn("history:", e));
    sender.start();
    const pages = answer(place, fileOf);
    // (it's there again: what waited goes)
    const off = conn.onState(() => { if (!conn.online()) return; if (sends) void all(); void this.again.go(); });
    const one: One = { place, sender, stop: () => { if (this.hosts.get(id) === one) this.hosts.delete(id); ends.abort(); over(); off(); pages.off(); sender.stop(); place.close(); } };
    this.hosts.set(id, one);
    void this.again.go();
    return one.stop;
  }
  /** The file a history here is kept for, by its key, asked for as it's opened, or changed there: whether it's another one by
   *  now under the same name. Then what is kept here stays the one's it was made of, and goes to its history; and this file's
   *  begins anew. `may`: still wanted; `leave`: done once nobody here writes to it. Out of reach: not known, and as it was. */
  async another(key: string, may: () => boolean, leave: () => Promise<unknown> = async () => {}): Promise<boolean> {
    const [, id, path] = /^place:machine:([^:]+):(\/.*)$/s.exec(key) ?? [];
    // (as the page starts its hosts come one by one)
    while (id && !this.hosts.has(id) && may()) await new Promise((r) => setTimeout(r, 50));
    const it = this.hosts.get(id ?? "");
    if (!it || !may()) return false;
    const now = await it.place.fileId(path).catch(() => null);
    if (!now || !may()) return false;
    const { h, none } = await it.sender.whose(key);
    if (h === now || !may()) return false;
    if (!h) { if (none) await it.sender.is(key, now); return false; }
    await leave();
    const aside = `${key}\n${h}${newId().slice(0, 8)}`;
    for (const x of HISTORIES) { const db = await x.open(); if (db) await new IdbPatchStore(db, key).renameTo(aside); }
    await it.sender.is(key, now);
    it.sender.look(aside);
    return true;
  }
  /** Files here have other names now: what is kept under the new ones is looked at. */
  moved() { for (const h of this.hosts.values()) void h.sender.all().catch((e) => console.warn("history:", e)); }

  /** All that no host was seen to have, sent now, `ms` at most (before a sign-out). */
  async flush(ms: number): Promise<void> {
    const all = Promise.all([...this.hosts.values()].map(async ({ sender }) => { await Promise.all((await sender.waiting()).map((k) => sender.send(k).catch(() => false))); }));
    await Promise.race([all.catch((e) => console.warn("history:", e)), new Promise((r) => setTimeout(r, ms))]);
  }
  /** How many files of the hosts here have versions that aren't known to be there. */
  async waiting(): Promise<number> { return (await Promise.all([...this.hosts.values()].map((h) => h.sender.waiting(true)))).reduce((n, l) => n + l.length, 0); }
  /** A place as Files names it, that files go to or come from; null: it keeps no histories, or isn't here. */
  side(at: string): Side | null {
    if (at === "browser") return this.mine();
    const id = at.startsWith("machine:") ? at.slice("machine:".length) : "", place = this.hosts.get(id)?.place;
    return place ? { place, own: (path) => ownLines(`place:${at}:${path}`), mark: (path) => place.idOf(path), marked: async (h) => ({ files: await place.byId(h) }), there: (path) => place.there(path) } : null;
  }
}
