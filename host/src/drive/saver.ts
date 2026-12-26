// The saving process: the host starts it for one save (or one measuring of a folder) and it ends with it, so its memory
// goes back and it can be stopped at any moment. It runs at low priority. What it's to do, with the password and the
// credentials, comes as lines of JSON on its standard input, and it answers on its standard output: never an argument
// or an environment variable, which other programs can read. It ends when its input does (the host is gone).
//   in:  {job, volume, rate}, {restore, volume, rate} or {look: {folder, rules, ms}}, then {creds} or {refused} for each {want}
//   out: {want: "creds", fresh}, {progress}, and last {done} or {failed: {code, message, status?}}
//   sagebrush-host drive-saver   (bun host/src/drive/saver.ts from source)
import { realpathSync } from "node:fs";
import { setPriority } from "node:os";
import { Pace, StoreError, VolumeStore, type Creds } from "./s3.ts";
import { restore, type RestoreJob } from "./restore.ts";
import { save, SaveError, type SaveJob } from "./save.ts";
import { FILES_MAX, leaveOut, walk, type Rules } from "./walk.ts";

/** Credentials are asked for again this long before they end. */
const SPARE_S = 300;

export type Order = { job: SaveJob; volume: string; rate: number } | { restore: RestoreJob; volume: string; rate: number } | { look: { folder: string; rules: Rules; ms: number } };
export type Refusal = { code: string; message: string; status?: number };

export async function runSaver(): Promise<void> {
  try { setPriority(15); } catch {}
  const say = (m: unknown) => process.stdout.write(JSON.stringify(m) + "\n");
  const lines: string[] = []; let wake: (() => void) | null = null, buf = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d: string) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0; ) { lines.push(buf.slice(0, i)); buf = buf.slice(i + 1); } wake?.(); });
  process.stdin.on("end", () => process.exit(0));
  const line = async () => { while (!lines.length) await new Promise<void>((r) => { wake = r; }); wake = null; return JSON.parse(lines.shift()!); };

  const order = (await line()) as Order;
  const end = (m: unknown) => { process.stdout.write(JSON.stringify(m) + "\n", () => process.exit(0)); };
  try {
    if ("look" in order) {
      // (all of it, also past what can be saved: then it's known what to leave out)
      const l = order.look, own = new Map<string, number>(), w = await walk(realpathSync(l.folder), l.rules, { ms: l.ms, max: Infinity, file: ({ path: p }) => { const d = p.slice(0, Math.max(0, p.lastIndexOf("/"))); own.set(d, (own.get(d) ?? 0) + 1); } });
      const { unknown: _u, big: _b, unknownIds: _i, ...told } = w;
      return end({ done: w.files > FILES_MAX ? { ...told, stopped: "files", counted: w.stopped === null, most: FILES_MAX, leave: leaveOut(own) } : told });
    }
    // (one question at a time: an answer goes with the last {want})
    let creds: Creds | null = null, asking: Promise<Creds> | null = null;
    const ask = async (fresh: boolean): Promise<Creds> => {
      say({ want: "creds", fresh });
      const a = (await line()) as { creds?: Creds; refused?: Refusal };
      if (!a.creds) throw Object.assign(new Error(a.refused?.message ?? "refused"), { refused: a.refused });
      return (creds = a.creds);
    };
    const store = new VolumeStore({
      volume: order.volume, pace: new Pace(order.rate), ...("restore" in order ? { inPace: new Pace(order.rate) } : {}),
      creds: (fresh) => (!fresh && creds && creds.expires - SPARE_S > Date.now() / 1000 ? Promise.resolve(creds) : (asking ??= ask(fresh).finally(() => { asking = null; }))),
    });
    const { loadCore } = await import("./core-module.ts");
    let told = 0;
    const o = { store, core: await loadCore(), progress: (p: unknown) => { if (Date.now() - told > 500) { told = Date.now(); say({ progress: p }); } } };
    // (stopped: not in the middle of a file, which is written and moved in one go)
    if ("restore" in order) process.once("SIGTERM", () => process.exit(143));
    end({ done: "restore" in order ? await restore(order.restore, o) : await save(order.job, o) });
  } catch (e) {
    const x = e as Error & { refused?: Refusal; kind?: string; code?: string };
    end({ failed: x.refused ?? (e instanceof SaveError ? { code: e.code, message: e.message } : e instanceof StoreError ? { code: e.code, message: e.message, status: e.status }
      // (words, never a path: the message can reach a log)
      : { code: "error", message: x.kind ? `the encrypted copy: ${x.kind}` : typeof x.code === "string" ? `the disk: ${x.code}` : x.message || "it failed" }) });
  }
}

if (import.meta.main) void runSaver();
