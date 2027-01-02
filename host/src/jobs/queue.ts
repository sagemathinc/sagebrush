// The jobs that wait for their turn (jobs.ts starts them): a file each, <host>/jobs/queued/<id>-<conversation>.json.
//   - One is on disk before its agent hears that it's queued, so it outlives a restart.
//   - "starting" is on disk, through to the folder, before its command begins, and the record goes once the command has begun:
//     so a host that ends in between finds "starting", and doesn't start it a second time.
//   - "dropped" is on disk before its agent is told that it won't start, and the record goes once the agent is told. Where that
//     can't be written, the record goes at once. One whose agent needn't be told says that, and a start that finds it lets it go.
//   - Each is signed by this host over all it says. One that was changed doesn't start. It says what the agent might do as
//     it queued the job, and holds no value of the environment (they're taken as it starts).
//   - A record is of one conversation, named in the file's name too: a clone or a copy of the chat has another id, and none
//     of its jobs.
import { createHmac, timingSafeEqual } from "node:crypto";
import { closeSync, fsyncSync, openSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { filesIn, openFolder, type StateFormat, writeState } from "../state-file.ts";

/** What an agent may do, as far as a job goes by it: the tools a person turned on for it (null: all), and whether it's kept
 *  to a folder of its own. */
export type Rights = { allow: string[] | null; strict: boolean };
export type Queued = {
  id: string; chat: string; command: string; title: string; at: number; /** its end is to begin no turn */ low?: true;
  /** its place in the queue */
  n: number;
  rights: Rights & { /** the real folder */ cwd: string };
  state: "queued" | "starting" | "dropped";
  /** what its agent is told of a dropped one, and whether only with its next turn */
  why?: string; quietly?: boolean;
  /** …or that it needn't be told */
  told?: true;
};
type Kept = { job: Queued; mac: string };
const VERSION = 1, FORMAT: StateFormat<Kept> = { name: "queued job", version: VERSION, initial: () => { throw new Error("no such record"); } };
const NAME = /^(j[0-9a-f]{8})-([a-z0-9]{1,40})\.json$/;
const RECORD_CHANGED = "won't start: its record was changed or can't be read, so what it would run isn't sure. If it's still wanted, start it again.";
const folder = (dir: string) => { const fd = openSync(dir, "r"); try { fsyncSync(fd); } finally { closeSync(fd); } };

/** What `now` lacks of what an agent might do `then`, in words; null: nothing. */
export function less(then: Rights, now: Rights): string | null {
  if (now.strict && !then.strict) return "you're kept to a folder of your own";
  const gone = now.allow === null ? [] : then.allow === null ? ["some"] : then.allow.filter((x) => !now.allow!.includes(x));
  return gone.length ? "the person has taken back some of what you may do" : null;
}

export function openQueue(o: { dir: string; macKey?: Uint8Array; log: (s: string) => void }) {
  openFolder(o.dir, o.log);
  const fileOf = (q: { id: string; chat: string }) => join(o.dir, `${q.id}-${q.chat}.json`);
  const macOf = (q: Queued) => (o.macKey ? createHmac("sha256", Buffer.from(o.macKey)).update(`sagebrush queued job v1\0${JSON.stringify(q)}`).digest("hex") : "");
  const write = (q: Queued) => writeState(fileOf(q), FORMAT, { job: q, mac: macOf(q) }, folder);
  /** The record as it's on disk, if it's whole and this host's; "newer": a later version's. */
  const read = (id: string, chat: string): Queued | "newer" | null => {
    try {
      const d = JSON.parse(readFileSync(fileOf({ id, chat }), "utf8"));
      if (Number.isSafeInteger(d?.v) && d.v > VERSION) return "newer";
      const q = d.data.job as Queued, mac = Buffer.from(String(d.data.mac), "hex"), own = Buffer.from(macOf(q), "hex");
      return d.v === VERSION && q.id === id && q.chat === chat && mac.length === own.length && timingSafeEqual(mac, own) ? q : null;
    } catch { return null; }
  };
  let qs: Queued[] = [];
  /** let go, and its file couldn't be removed yet */
  const left = new Set<string>();
  /** …and it still says that the job waits, though it was dropped */
  const waits = new Set<string>();
  const unlink = (f: string) => { try { rmSync(f, { force: true }); left.delete(f); waits.delete(f); } catch (e) { if (!left.has(f)) o.log(`[jobs] a queued job's record couldn't be removed (tried again): ${(e as Error).message}`); left.add(f); } };
  /** (dropped, and that couldn't be written yet) */
  const owed = new Set<string>();
  // (a full disk takes no such note, and lets a file go: then there's no record, and so nothing that a later start could begin)
  const mark = (q: Queued) => { try { write(q); owed.delete(q.id); left.delete(fileOf(q)); waits.delete(fileOf(q)); } catch (e) { waits.add(fileOf(q)); unlink(fileOf(q)); if (!owed.has(q.id)) o.log(`[jobs] that a queued job won't start couldn't be written (tried again): ${(e as Error).message}`); owed.add(q.id); } };

  for (const name of filesIn(o.dir)) {
    const m = NAME.exec(name);
    if (!m) continue;
    const q = read(m[1], m[2]);
    if (q === "newer") { o.log(`[jobs] ${name} is of a newer Sagebrush: left as it is, and not started`); continue; }
    if (q?.state === "dropped" && q.told) { unlink(fileOf(q)); continue; }
    if (q) { qs.push(q); continue; }
    const bad: Queued = { id: m[1], chat: m[2], command: "", title: "", at: 0, n: 0, rights: { allow: null, strict: false, cwd: "" }, state: "dropped", why: RECORD_CHANGED };
    o.log(`[jobs] ${name} was changed or can't be read: it isn't started`);
    qs.push(bad); mark(bad);
  }
  qs.sort((a, b) => a.n - b.n);
  const is = (s: Queued["state"]) => qs.filter((q) => q.state === s);
  const set = (q: Queued, x: Partial<Queued>) => { const y = { ...q, ...x }; qs = qs.map((z) => (z.id === q.id ? y : z)); return y; };
  return {
    all: () => is("queued"), begun: () => is("starting"), dropped: () => is("dropped"),
    of: (chat: string) => is("queued").filter((q) => q.chat === chat),
    /** Throws if it couldn't be written: then it isn't queued. */
    add(x: Omit<Queued, "n" | "state">): Queued {
      const q: Queued = { ...x, n: qs.reduce((n, y) => Math.max(n, y.n), 0) + 1, state: "queued" };
      try { write(q); } catch (e) { unlink(fileOf(q)); throw e; }
      qs = [...qs, q];
      return q;
    },
    /** Is its record on disk still the one that was written? */
    same: (q: Queued) => JSON.stringify(read(q.id, q.chat)) === JSON.stringify(q),
    /** On disk before its command begins; throws if it can't be written. */
    starting(q: Queued) { write({ ...q, state: "starting" }); set(q, { state: "starting" }); },
    drop(some: Queued[], why: string, quietly = false) { for (const q of some) mark(set(q, { state: "dropped", why, ...(quietly ? { quietly } : {}) })); },
    /** Dropped, and nobody is told: its agent did that itself, or its conversation is archived or gone. */
    letGo(some: Queued[]) { for (const q of some) mark(set(q, { state: "dropped", told: true })); this.gone(some); },
    /** Is there one that was dropped, and whose record still says that it waits? */
    stuck: (chat: string) => [...waits].some((f) => f.endsWith(`-${chat}.json`)),
    gone(some: Queued[]) { const ids = new Set(some.map((q) => q.id)); qs = qs.filter((q) => !ids.has(q.id)); for (const q of some) { owed.delete(q.id); unlink(fileOf(q)); } },
    tidy() { for (const f of [...left]) unlink(f); for (const q of is("dropped")) if (owed.has(q.id)) mark(q); },
  };
}
