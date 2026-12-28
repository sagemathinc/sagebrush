// What the kill tests share: a folder with one agent, its host's side started and killed, and what must be true of it at the end.
import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { goOn } from "../../src/keeper/side.ts";
export const KEEPER = process.env.KEEPER ?? new URL("../../keeper/target/x86_64-unknown-linux-musl/die/sb-keeper", import.meta.url).pathname;
export type Kit = ReturnType<typeof kit>;
export function kit(base = tmpdir(), at?: string) {
  const dir = at ?? mkdtempSync(join(base, "k-")), read = (n: string) => (existsSync(join(dir, n)) ? readFileSync(join(dir, n), "utf8") : "");
  let host: ChildProcess | null = null;
  const log = () => read("log").split("\n").slice(0, -1).map((l) => JSON.parse(l));
  const me = {
    dir, read, log,
    say(...m: object[]) { appendFileSync(join(dir, "inbox"), m.map((x) => JSON.stringify(x) + "\n").join("")); },
    start(env: Record<string, string> = {}) { const h = (host = spawn(process.execPath, [new URL("host-side.ts", import.meta.url).pathname, dir, KEEPER], { env: { ...process.env, ...env } as NodeJS.ProcessEnv, stdio: ["ignore", "ignore", "pipe"] })); let e = ""; h.stderr!.on("data", (b) => (e += b)); const ended = new Promise<string>((r) => h.on("exit", (c, s) => { if (s !== "SIGKILL") appendFileSync(join(dir, "crash"), `${c} ${s} ${e}\n`); r(String(s ?? c)); })); return ended; },
    /** its host's side runs no more */
    dead: () => !!host && (host.exitCode !== null || host.signalCode !== null),
    kill() { host?.kill("SIGKILL"); },
    /** every message is answered */
    done(ids: string[]) { const l = log(), gone = new Set(l.flatMap((e) => (e.t === "line" && e.done ? e.done : []))), cut = new Set(l.flatMap((e) => (e.t === "over" ? e.seen : []))); const sent = new Set(l.filter((e) => e.t === "send").map((e) => e.id));
      const last = l.filter((e) => e.t === "send").at(-1); return ids.every((i) => sent.has(i) && (gone.has(i) || cut.has(i))) && (!last || gone.has(last.id)) && !goesLeft(l).length; },
    async until(ok: () => boolean, ms = 30_000) { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) return false; await Bun.sleep(10); } return true; },
    /** what's wrong with it, or nothing */
    wrong(ids: string[]): string[] {
      const out: string[] = [], l = log(), sess = read("session").split("\n").slice(0, -1);
      if (read("TWO")) out.push(`two agents: ${read("TWO")}`);
      if (read("crash")) out.push(`the host's side crashed: ${read("crash").slice(0, 600)}`);
      if (new Set(sess).size !== sess.length) out.push(`given twice: ${sess}`);
      for (const i of ids) if (!sess.includes(i)) out.push(`${i} never arrived`);
      if (goesLeft(l).length) out.push(`not told to go on: ${goesLeft(l)}`);
      // each keeper's lines in the log are the first ones its agent wrote; all of them, if it wasn't killed
      const wrote = readdirSync(dir).filter((n) => n.startsWith("wrote.")).map((n) => read(n).split("\n").slice(0, -1));
      const gens = [...new Set<number>(l.filter((e) => e.t === "line").map((e) => e.gen))];
      for (const g of gens) {
        const lines = l.filter((e) => e.t === "line" && e.gen === g), w = wrote.find((w) => lines.every((x, i) => x.text === w[i]));
        if (!w) out.push(`the log of ${g} isn't what its agent wrote`);
        else { let at = 0; for (const x of lines) { at += Buffer.byteLength(x.text) + 1; if (x.end !== at) { out.push(`a line of ${g} ends at ${x.end}, not ${at}`); break; } } if (!l.some((e) => e.t === "over" && e.gen === g) && lines.length !== w.length) out.push(`${w.length - lines.length} lines of ${g} are missing`); }
      }
      const f = readdirSync(join(dir, "k")), rest = l.at(-1)?.t === "over"; if (f.length !== (rest ? 0 : 1)) out.push(`folders: ${f}`);
      const run = mine(); if (run.filter((x) => x.includes("stand-in-agent.mjs") && !x.includes("sb-keeper")).length !== (rest ? 0 : 1)) out.push(`running: ${run.join(" | ")}`);
      return out;
    },
    end() { me.kill(); for (const p of pids()) try { process.kill(p, "SIGKILL"); } catch {} rmSync(dir, { recursive: true, force: true }); },
    keeperPid() { try { return Number(read(`k/${readdirSync(join(dir, "k"))[0]}/began`).split(" ")[2]) || 0; } catch { return 0; } },
  };
  const goesLeft = (l: any[]) => { const sent = new Set(l.filter((e) => e.t === "send").map((e) => e.id)), out: string[] = []; let open: string[] = []; for (const e of l) { if (e.t === "send") open.push(e.id); if (e.t === "line" && e.done) open = open.filter((x) => !e.done.includes(x)); if (e.t === "over") { if (open.some((x) => e.seen.includes(x)) && !sent.has(goOn(e.gen))) out.push(goOn(e.gen)); open = []; } } return out; };
  /** (processes that have this folder in their command: only this test's own) */
  const pids = () => readdirSync("/proc").filter((n) => /^\d+$/.test(n)).map(Number).filter((p) => { try { return p !== process.pid && readFileSync(`/proc/${p}/cmdline`, "utf8").includes(dir); } catch { return false; } });
  const mine = () => pids().map((p) => { try { return readFileSync(`/proc/${p}/cmdline`, "utf8").replaceAll("\0", " "); } catch { return ""; } }).filter((x) => x && !x.includes("host-side.ts"));
  return me;
}
/** All of them, `at` at a time. */
export async function pool<T, R>(l: T[], at: number, f: (x: T) => Promise<R>): Promise<R[]> { const out: R[] = []; let i = 0; await Promise.all(Array.from({ length: at }, async () => { while (i < l.length) { const n = i++; out[n] = await f(l[n]); } })); return out; }
