// The saving process: the host starts it for one save (or one measuring of a folder) and it ends with it, so its memory
// goes back and it can be stopped at any moment. It runs at low priority. What it's to do, with the password and the
// credentials, comes as lines of JSON on its standard input, and it answers on its standard output: never an argument
// or an environment variable, which other programs can read. It ends when its input does (the host is gone).
//   in:  {job, volume, rate}, {restore, volume, rate} or {look: {folder, rules, ms}}, then {creds} or {refused} for each {want}; or {trim, volume, rate}, and {lists} too
//   out: {want: "creds", fresh}, {want: "lists"} (the site's, of old versions), {progress}, {mixed: true} (a version is saved that has only a part of what changed), {away} (what's gone
//        from the folder and still in the copy; null: nothing), and last {done} or {failed: {code, message, status?}}
//   sagebrush-host drive-saver   (bun host/src/drive/saver.ts from source)
import { realpathSync } from "node:fs";
import { setPriority } from "node:os";
import { Pace, StoreError, VolumeStore, type Creds } from "./s3.ts";
import { OlderCopy, restore, type RestoreJob } from "./restore.ts";
import { lastLook, trim, type TrimJob, type TrimOptions } from "./trim.ts";
import { look, type Look } from "./look.ts";
import { save, SaveError, type Full, type SaveJob } from "./save.ts";

/** Credentials are asked for again this long before they end. */
const SPARE_S = 300;

/** `needs`: the size of what didn't fit in the room last time */
export type Order = { job: SaveJob; volume: string; rate: number; needs?: number } | { restore: RestoreJob; volume: string; rate: number } | { look: Look }
  /** old versions taken out, or, with a list's `id`, the last look before the site deletes what it names */
  | { trim: TrimJob | (Pick<TrimJob, "volume" | "host" | "password"> & { id: string }); volume: string; rate: number };
export type Refusal = { code: string; message: string; status?: number; full?: Full[]; whose?: "account" | "computer"; needs?: number; /** the site's own address ("key") */ address?: string; /** seconds before it may be asked again */ wait?: number; /** ("older": which copy that is) */ asks?: { snapshot: string; time?: number } };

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
  const lines: string[] = []; let wake: (() => void) | null = null, buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d: string) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; ) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); } wake?.(); });
  process.stdin.on("end", () => process.exit(0));
  const line = async () => { while (!lines.length) await new Promise<void>((r) => { wake = r; }); wake = null; return JSON.parse(lines.shift()!); };

  const order = (await line()) as Order;
  let again: (() => Promise<unknown>) | null = null;
  const end = (m: unknown) => { process.stdout.write(JSON.stringify(m) + "\n", () => process.exit(0)); };
  try {
    if ("look" in order) return end({ done: await look(order.look) });
    // (one question at a time: an answer goes with the last {want})
    let creds: Creds | null = null, asking: Promise<Creds> | null = null;
    const ask = async (fresh: boolean): Promise<Creds> => {
      say({ want: "creds", fresh });
      const a = (await line()) as { creds?: Creds; refused?: Refusal };
      if (!a.creds) throw Object.assign(new Error(a.refused?.message ?? "refused"), { refused: a.refused });
      return (creds = a.creds);
    };
    const access = (fresh: boolean): Promise<Creds> => (!fresh && creds && creds.expires - SPARE_S > Date.now() / 1000 ? Promise.resolve(creds) : (asking ??= ask(fresh).finally(() => { asking = null; })));
    again = () => access(true);
    const store = new VolumeStore({
      volume: order.volume, pace: new Pace(order.rate), ...("restore" in order ? { inPace: new Pace(order.rate) } : {}),
      creds: access,
    });
    const { loadCore } = await import("./core-module.ts");
    let told = 0;
    const o = { store, core: await loadCore(), progress: (p: unknown) => { if (Date.now() - told > 500) { told = Date.now(); say({ progress: p }); } } };
    if ("trim" in order) {
      // (asked once HEAD was read, when no question about access is open)
      const lists = async () => { say({ want: "lists" }); const a = (await line()) as { lists?: Awaited<ReturnType<TrimOptions["lists"]>>; refused?: Refusal }; if (!a.lists) throw Object.assign(new Error(a.refused?.message ?? "refused"), { refused: a.refused }); return a.lists; };
      return end({ done: "id" in order.trim ? await lastLook(order.trim, { ...o, lists }) : await trim(order.trim, { ...o, lists }) });
    }
    // (stopped: not in the middle of a file, which is written and moved in one go)
    if ("restore" in order) process.once("SIGTERM", () => process.exit(143));
    end({ done: "restore" in order ? await restore(order.restore, o) : await save(order.job, { ...o, mayAdd: () => (creds?.may_add === undefined ? undefined : { bytes: creds.may_add, whose: creds.full ?? "account", needs: "job" in order ? order.needs : undefined }), mixed: () => say({ mixed: true }), away: (a) => say({ away: a }) }) });
  } catch (e) { end({ failed: refusal(await overNow(e, again)) }); }
}

if (import.meta.main) void runSaver();
