// The saving process: the host starts it for one save (or one measuring of a folder) and it ends with it, so its memory
// goes back and it can be stopped at any moment. It runs at low priority. What it's to do, with the password and the
// credentials, comes as lines of JSON on its standard input, and it answers on its standard output: never an argument
// or an environment variable, which other programs can read. It ends when its input does (the host is gone).
//   in:  {job, volume, rate}, {restore, volume, rate} or {look: {folder, rules, ms}}, then {creds} or {refused} for each {want}; or {trim, volume, rate}, and {lists} too
//        with {way} it goes as fast as the line allows (line.ts) in place of at the rate, or with "all" unbraked; {hurry}: the person waits for it now; {gently}: as what goes by itself
//        for a folder that's put away: {awayLook}, {compare}, {sample}, {list}, {names} (Order, below)
//   out: {want: "creds", fresh}, {want: "lists"} (the site's, of old versions), {progress}, {mixed: true} (a version is saved that has only a part of what changed), {away} (what's gone
//        from the folder and still in the copy; null: nothing), {speed} (speed.ts: how fast it went, where that says something), and last {done} or {failed: {code, message, status?}}
//   sagebrush-host drive-saver   (bun host/src/drive/saver.ts from source)
import { realpathSync } from "node:fs";
import { setPriority } from "node:os";
import { asker, giveWay, type Way } from "./line.ts";
import { quietFolders, type Search } from "./short-room.ts";
import { Meter } from "./speed.ts";
import { Pace, StoreError, VolumeStore, type Creds } from "./s3.ts";
import { OlderCopy, restore, type RestoreJob } from "./restore.ts";
import { lastLook, trim, type TrimJob, type TrimOptions } from "./trim.ts";
import { look, type Look } from "./look.ts";
import { compareAway, type CompareJob } from "./away-compare.ts";
import { extras } from "./away-extras.ts";
import { awayLook, type AwayRules } from "./away-look.ts";
import { namesAway, type NamesJob } from "./away-names.ts";
import { sampleAway, type SampleJob } from "./away-sample.ts";
import { storeList } from "./away-store.ts";
import { save, SaveError, type Full, type SaveJob } from "./save.ts";

/** Credentials are asked for again this long before they end. */
const SPARE_S = 300;

/** `needs`: the size of what didn't fit in the room last time */
export type Order = { job: SaveJob; volume: string; rate: number; needs?: number; way?: Way } | { restore: RestoreJob; volume: string; rate: number; way?: Way } | { look: Look } | { quiet: Search }
  /** a folder that's put away (away-work.ts): looked at; compared with its copy, by the look that has to be the same before and after; a part of it brought
   *  back as a trial; all that lies in its store; the names in it */
  | { awayLook: AwayLooks } | { compare: Omit<CompareJob, "look">; as?: { id: string; rules: AwayLooks["rules"] }; volume: string; rate: number; way?: Way } | { sample: SampleJob; volume: string; rate: number; way?: Way } | { list: true; volume: string; rate: number; way?: Way } | { names: NamesJob; volume: string; rate: number; way?: Way }
  /** old versions taken out, or, with a list's `id`, the last look before the site deletes what it names */
  | { trim: TrimJob | (Pick<TrimJob, "volume" | "host" | "password"> & { id: string }); volume: string; rate: number; way?: Way };
export type AwayLooks = { folder: string; rules: Pick<AwayRules, "never" | "homes"> };
export type Refusal = { code: string; message: string; status?: number; full?: Full[]; whose?: "account" | "computer"; needs?: number; /** the site's own address ("key") */ address?: string; /** …which it doesn't know: nothing can be signed for it */ unset?: true; /** seconds before it may be asked again */ wait?: number; /** ("older": which copy that is) */ asks?: { snapshot: string; time?: number } };

/** What went wrong, as the host is told it (words, never a path: the message can reach a log). */
export function refusal(e: unknown): Refusal {
  const x = e as Error & { refused?: Refusal; kind?: string; code?: string };
  if (x.refused) return x.refused;
  if (e instanceof SaveError) return { code: e.code, message: e.message, ...(e.full?.length ? { full: e.full.slice(0, 20) } : {}), ...(e instanceof OlderCopy ? { asks: { snapshot: e.snapshot, ...(e.time === undefined ? {} : { time: e.time }) } } : {}) };
  if (e instanceof StoreError) return { code: e.code, message: e.message, status: e.status, ...(e.whose ? { whose: e.whose, needs: e.needs } : {}) };
  return { code: /^(ENOSPC|EDQUOT|SQLITE_FULL)$/.test(String(x.code)) ? "room" : "error", message: x.kind ? `the encrypted copy: ${x.kind}` : typeof x.code === "string" ? `the disk: ${x.code}` : x.message || "it failed" };
}

/** A copy that can't be read may be one that's being removed: the store still lets it be read for a few seconds, part of
 *  it gone already. So the site is asked once more, and if it has ended this host's access, that is what went wrong. */
async function overNow(e: unknown, again: (() => Promise<unknown>) | null): Promise<unknown> {
  if (!again || !(e instanceof SaveError) || e.code !== "broken") return e;
  try { await again(); } catch (x) { if ((x as { refused?: Refusal }).refused?.code === "ended") return x; }
  return e;
}

export async function runSaver(): Promise<void> {
  try { setPriority(15); } catch {}
  const say = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n");
  const lines: string[] = []; let wake: (() => void) | null = null, buf = "", way: Way = "quiet", gentle = false, gives: ReturnType<typeof giveWay> | null = null;
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d: string) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; ) {
    const l = buf.slice(0, i); buf = buf.slice(i + 1);
    if (l === '{"hurry":true}') { if (way === "quiet") way = "wait"; gives?.hurry(); } else if (l === '{"gently":true}') { gentle = true; gives?.gently(); } else lines.push(l);
  } wake?.(); });
  process.stdin.on("end", () => process.exit(0));
  const line = async () => { while (!lines.length) await new Promise<void>((r) => { wake = r; }); wake = null; return JSON.parse(lines.shift()!); };

  const order = (await line()) as Order;
  let again: (() => Promise<unknown>) | null = null;
  // (only what goes as fast as it can from its start to its end: not by itself, nor at a rate of the person's own)
  const meter = "way" in order && order.way && order.way !== "quiet" ? new Meter(order.way === "all" ? {} : { full: () => !!gives?.line.full }) : null;
  let of = 0;
  if (meter) setInterval(() => meter.beat(), 1000).unref();
  const speed = () => { const s = gentle ? null : meter?.end(of); if (s) say({ speed: s }); };
  const end = (m: unknown) => { process.stdout.write(JSON.stringify(m) + "\n", () => process.exit(0)); };
  try {
    const { LARGE_FILES, loadCore } = await import("./core-module.ts");
    if ("look" in order) return end({ done: await look(order.look, { large: LARGE_FILES }) });
    const lookAway = (l: AwayLooks, seen?: AwayRules["seen"]) => awayLook(l.folder, { ...l.rules, extras, seen });
    if ("awayLook" in order) { let at = 0; return end({ done: await lookAway(order.awayLook, (files, bytes) => { if (Date.now() - at > 500) { at = Date.now(); say({ seen: [files, bytes] }); } }) }); }
    if ("quiet" in order) return end({ done: await quietFolders(order.quiet) });
    // (one question at a time: an answer goes with the last {want})
    let creds: Creds | null = null, asking: Promise<Creds> | null = null;
    const ask = async (fresh: boolean): Promise<Creds> => {
      say({ want: "creds", fresh });
      const t0 = meter?.since(), a = (await line()) as { creds?: Creds; refused?: Refusal };
      if (t0) meter!.asked(t0);
      if (!a.creds) throw Object.assign(new Error(a.refused?.message ?? "refused"), { refused: a.refused });
      return (creds = a.creds);
    };
    const access = (fresh: boolean): Promise<Creds> => (!fresh && creds && creds.expires - SPARE_S > Date.now() / 1000 ? Promise.resolve(creds) : (asking ??= ask(fresh).finally(() => { asking = null; })));
    again = () => access(true);
    const pace = new Pace(order.rate), inPace = "restore" in order || "compare" in order || "sample" in order || "list" in order || "names" in order ? new Pace(order.rate) : null;
    if ("way" in order && order.way) {
      if (order.way !== "quiet") way = order.way;
      // (where the bytes go, and nowhere else: its answers are as late as they are)
      gives = giveWay(inPace ?? pace, way, asker(() => (creds ? `${creds.endpoint}/${creds.bucket}` : null)).ask);
      if (gentle) gives.gently();
    }
    const store = new VolumeStore({
      volume: order.volume, pace, ...(inPace ? { inPace } : {}),
      creds: access, ...(meter ? { meter } : {}),
    });
    let told = 0;
    const o = { store, core: await loadCore(), progress: (p: { bytes: number }) => { of = p.bytes; if (Date.now() - told > 500) { told = Date.now(); say({ progress: p }); } } };
    if ("trim" in order) {
      // (asked once HEAD was read, when no question about access is open)
      const lists = async () => { say({ want: "lists" }); const a = (await line()) as { lists?: Awaited<ReturnType<TrimOptions["lists"]>>; refused?: Refusal }; if (!a.lists) throw Object.assign(new Error(a.refused?.message ?? "refused"), { refused: a.refused }); return a.lists; };
      return end({ done: "id" in order.trim ? await lastLook(order.trim, { ...o, lists }) : await trim(order.trim, { ...o, lists }) });
    }
    if ("compare" in order) {
      const { as } = order, folder = order.compare.folder, c = await compareAway({ ...order.compare, ...(as ? { look: { id: as.id, of: async () => (await lookAway({ folder, rules: as.rules })).id } } : {}) }, o);
      return end({ done: { ...c, ...(c.store ? { store: { ...c.store, sizes: undefined } } : {}) } });
    }
    if ("sample" in order) return end({ done: await sampleAway(order.sample, o) });
    if ("names" in order) return end({ done: await namesAway(order.names, o) });
    if ("list" in order) return end({ done: { ...(await storeList(store)), sizes: undefined } });
    // (stopped: not in the middle of a file, which is written and moved in one go)
    if ("restore" in order) process.once("SIGTERM", () => process.exit(143));
    const done = "restore" in order ? await restore(order.restore, o) : await save(order.job, { ...o, mayAdd: () => (creds?.may_add === undefined ? undefined : { bytes: creds.may_add, ...(creds.left === undefined ? {} : { left: creds.left }), whose: creds.full ?? "account", needs: "job" in order ? order.needs : undefined }), mixed: () => say({ mixed: true }), away: (a) => say({ away: a }) });
    speed();
    end({ done });
  } catch (e) { speed(); end({ failed: refusal(await overNow(e, again)) }); }
}

if (import.meta.main) void runSaver();
