// The one program of an agent outside on its computer (program.ts), as its commands start it and ask it: one for each folder.
//   - Which one that is, is a lock the system lets go of as its process ends, however it ends (an exclusive transaction on
//     lock.db, which holds nothing): so there are never two, and never a lock left over.
//   - It's asked over a socket in the agent's folder, which only its user can enter: a line of JSON each way (cli.ts).
//   - It stays until it's told to stop. A command of another version tells it so, and starts its own.
import { Database } from "bun:sqlite";
import { appendFileSync, chmodSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { dirname, join } from "node:path";
import { loadKeys } from "../link/keys.ts";
import { openDisk } from "./disk.ts";
import { openProgram, type ProgramOptions } from "./program.ts";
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

export type ServeOptions = Pick<ProgramOptions, "times" | "now" | "dial"> & { dir: string; version: string; log?: (s: string) => void; /** it was told to stop */ stopped?: () => void };
/** The program, listening; or null: another one runs already. */
export async function serve(o: ServeOptions) {
  mkdirSync(o.dir, { recursive: true, mode: 0o700 });
  chmodSync(o.dir, 0o700);
  const lock = lockFolder(o.dir);
  if (!lock) return null;
  const log = o.log ?? logTo(o.dir), path = socketOf(o.dir), socks = new Set<Socket>();
  try {
    const disk = openDisk(o.dir, log), p = openProgram({ disk, keys: loadKeys(o.dir, log), version: o.version, log, times: o.times, now: o.now, dial: o.dial });
    const DO: Record<string, (q: any, signal: AbortSignal) => unknown> = {
      send: (q) => p.send(q.to, q.text, { within: q.within, lot: q.lot }),
      inbox: () => p.inbox(), wait: (q, signal) => p.wait(q.ms, signal), done: (q) => p.done(q.which),
      agents: async () => { await p.refresh(); return p.agents(); },
      status: async (q) => { p.kick(); return { ...p.status(), ...(q.id ? { about: p.about(q.id) } : { recent: p.recent() }) }; },
      drop: (q) => p.drop(q.id), leave: () => p.leave(),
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
            // (of another version: it starts its own in this one's place. A wait goes on asking)
            if (q.v !== o.version && q.cmd !== "stop") { a = { other: o.version }; leave(); }
            else a = Object.hasOwn(DO, q.cmd) ? { r: (await DO[q.cmd](q, gone.signal)) ?? {} } : { error: `no command ${String(q.cmd).slice(0, 40)}` };
          } catch (e) { a = { error: String((e as Error)?.message ?? e).slice(0, 400) }; }
          if (!gone.signal.aborted) s.end(`${JSON.stringify(a)}\n`);
        })();
      });
    });
    await new Promise<void>((r, no) => { server.once("error", no); server.listen(path, () => { try { chmodSync(path, 0o600); } catch {} r(); }); });
    let over = false;
    /** It stops once this is answered, and nothing more is asked of it: the next command finds nobody, and starts another. */
    const leave = () => { try { rmSync(path, { force: true }); } catch {} setTimeout(stop, 50); };
    const stop = () => {
      if (over) return;
      over = true;
      log("stopped");
      try { rmSync(path, { force: true }); } catch {}
      p.stop(); server.close();
      for (const s of socks) s.destroy();
      lock.free(); o.stopped?.();
    };
    log(`started (${o.version})`);
    return { program: p, disk, stop };
  } catch (e) { lock.free(); throw e; }
}
