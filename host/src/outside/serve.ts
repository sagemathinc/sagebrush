// The one program of an agent outside on its computer (program.ts), as its commands start it and ask it: one for each folder.
//   - Which one that is, is a lock the system lets go of as its process ends, however it ends (an exclusive transaction on
//     lock.db, which holds nothing): so there are never two, and never a lock left over.
//   - It's asked over a socket in the agent's folder, which only its user can enter: a line of JSON each way (cli.ts).
//   - Before it's let in it's there too, for its person's page to reach (join.ts): from then on it's the program.
//   - It stays until it's told to stop. A command of a newer version tells it so, and starts its own; and it starts anew by
//     itself once a newer one is there (install.ts).
import { Database } from "bun:sqlite";
import { appendFileSync, chmodSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { loadKeys } from "../link/keys.ts";
import { compareVersions } from "../release/upgrade.ts";
import { isAgentFolder, openDisk } from "./disk.ts";
import { type Join, openJoin } from "./join.ts";
import { openProgram, type Program, type ProgramOptions } from "./program.ts";
import { socketOf } from "./where.ts";

const LOG_MAX = 1 << 20;
/** What it did, for the person or their agent to look at: never a message's text, nor a key. */
export function logTo(dir: string) {
  const file = join(dir, "program.log");
  return (s: string) => { try { try { if (statSync(file).size > LOG_MAX) renameSync(file, `${file}.1`); } catch {} appendFileSync(file, `${new Date().toISOString()} ${s}\n`, { mode: 0o600 }); } catch {} };
}
/** This process is the one for the folder, or null: another is. */
export function lockFolder(dir: string): { free(): void } | null {
  const db = new Database(join(dir, "lock.db"), { create: true });
  try { db.exec("PRAGMA busy_timeout = 0; PRAGMA journal_mode = DELETE; BEGIN EXCLUSIVE"); return { free() { db.close(); } }; }
  catch (e) { db.close(); if (/lock|busy/i.test(String((e as Error).message))) return null; throw e; }
}

export type ServeOptions = Pick<ProgramOptions, "times" | "now" | "dial"> & { dir: string; version: string; /** how often it asks the relay whether it's let in yet */ everyMs?: number; log?: (s: string) => void; /** it was told to stop; anew: to start as a newer version */ stopped?: (anew?: boolean) => void; /** how it's brought up to date, for doctor */ update?: () => string };
/** Whether a command of version `a` takes the place of a program of version `b`. An older one doesn't: two that wait, one of
 *  each, would put each other out for ever. */
const newer = (a: string, b: string) => { const d = compareVersions(a, b); return Number.isNaN(d) ? a !== b : d > 0; };
/** The program, listening; or null: another one runs already. */
export async function serve(o: ServeOptions) {
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  chmodSync(o.dir, 0o700);
  const lock = lockFolder(o.dir);
  if (!lock) return null;
  const log = o.log ?? logTo(o.dir), path = socketOf(o.dir), socks = new Set<Socket>();
  try {
    let p: Program | null = null, j: Join | null = null;
    /** who waits to hear how the asking ends */
    const asks = new Set<() => void>(), told = () => { for (const f of [...asks]) f(); };
    /** how many commands wait for something to come */
    let waits = 0;
    const begin = () => { p?.stop(); p = isAgentFolder(o.dir) ? openProgram({ disk: openDisk(o.dir, log), keys: loadKeys(o.dir, log), version: o.version, log, times: o.times, now: o.now, dial: o.dial }) : null; };
    const asking = (what?: { name: string; computer: string; site: string }) => { j?.stop(); j = openJoin(o.dir, loadKeys(o.dir, log), { log, now: o.now, everyMs: o.everyMs, joined: () => { j = null; begin(); told(); }, late: () => { j = null; told(); if (!p) leave(); } }, what); };
    const it = (): Program => { if (p) return p; throw new Error(j ? "your person hasn't let you in yet: they open the link and press Allow (`connect` shows it again)" : "you aren't connected"); };
    const joining = () => (j ? { asking: { name: j.name, link: j.link, word: j.word, until: j.until, allowed: j.allowed } } : {});
    begin(); asking();
    const DO: Record<string, (q: any, signal: AbortSignal) => unknown> = {
      /** Asks to be let in; the same question again where it's asked already. */
      connect: (q) => { const l = j as Join | null; if (!l || l.name !== q.name) { if (p && !p.ended() && !q.again) return { connected: true, ...p.status() }; asking({ name: q.name, computer: q.computer, site: q.site }); } return joining(); },
      /** …how that ends: let in, or not in time; or neither, till `ms` are over. */
      joined: async (q, signal) => { if (j) await new Promise<void>((r) => { const end = () => { asks.delete(end); clearTimeout(t); r(); }, t = setTimeout(end, Math.min(Number(q.ms) || 0, 3_600_000)); asks.add(end); signal.addEventListener("abort", end); }); return j ? joining() : p && !p.ended() ? { connected: true, ...p.status() } : { late: true }; },
      send: (q) => it().send(q.to, q.text, { within: q.within, lot: q.lot }),
      inbox: () => it().inbox(), done: (q) => it().done(q.which),
      wait: async (q, signal) => { waits++; try { return await it().wait(q.ms, signal); } finally { waits--; } }, waits: () => ({ n: waits, over: !!p?.ended() }),
      agents: async () => { await it().refresh(); return it().agents(); },
      status: async (q) => { const up = o.update ? { update: o.update() } : {}; if (!p && j) return { version: o.version, ...joining(), ...up }; const p1 = it(); p1.kick(); return { ...p1.status(), ...joining(), ...up, ...(q.id ? { about: p1.about(q.id) } : { recent: p1.recent() }) }; },
      drop: (q) => it().drop(q.id), leave: () => it().leave(),
      stop: () => { leave(); return {}; },
    };
    if (dirname(path) !== o.dir) { mkdirSync(dirname(path), { recursive: true, mode: 0o700 }); chmodSync(dirname(path), 0o700); }
    // (left by one that was killed: no other runs, by the lock)
    rmSync(path, { force: true });
    const server = createServer((s) => {
      let text = "", asked = false;
      const gone = new AbortController();
      socks.add(s); s.setEncoding("utf8");
      s.on("error", () => {}); s.on("close", () => { socks.delete(s); gone.abort(); });
      s.on("data", (d: string) => {
        if (asked) return;
        text += d;
        const i = text.indexOf("\n");
        if (i < 0) { if (text.length > 4_000_000) s.destroy(); return; }
        asked = true;
        void (async () => {
          let a: unknown;
          try {
            const q = JSON.parse(text.slice(0, i));
            // (of a newer version: it starts its own in this one's place. A wait goes on asking)
            if (newer(String(q.v), o.version) && q.cmd !== "stop") { a = { other: o.version }; leave(); }
            else a = Object.hasOwn(DO, q.cmd) ? { r: (await DO[q.cmd](q, gone.signal)) ?? {} } : { error: `no command ${String(q.cmd).slice(0, 40)}` };
          } catch (e) { a = { error: String((e as Error)?.message ?? e).slice(0, 400) }; }
          if (!gone.signal.aborted) s.end(`${JSON.stringify(a)}\n`);
        })();
      });
    });
    await new Promise<void>((r, no) => { server.once("error", no); server.listen(path, () => { try { chmodSync(path, 0o600); } catch {} r(); }); });
    let over = false;
    /** It stops once this is answered, and nothing more is asked of it: the next command finds nobody, and starts another. */
    const leave = () => { try { rmSync(path, { force: true }); } catch {} setTimeout(() => stop(), 50); };
    const stop = (anew = false) => {
      if (over) return;
      over = true;
      log("stopped");
      try { rmSync(path, { force: true }); } catch {}
      p?.stop(); j?.stop(); told(); server.close();
      for (const s of socks) s.destroy();
      lock.free(); o.stopped?.(anew);
    };
    log(`started (${o.version})`);
    // (nothing here yet, and nobody asks for anything: it doesn't stay for that)
    if (!p && !j) setTimeout(() => { if (!p && !j) stop(); }, 60_000).unref?.();
    return { get program() { return p; }, get asking() { return j; }, stop };
  } catch (e) { lock.free(); throw e; }
}
