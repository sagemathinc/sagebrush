// One host at a time on a folder: a lock the system holds for the host's whole life, whatever ends it, and lets go by
// itself at that moment. Two would write over each other's conversations, and with keepers both would write to one agent.
//   - It's SQLite's own lock on <dir>/state/host.lock (a POSIX record lock on Linux and macOS): a transaction that's begun
//     and never ended. Nothing is ever written to it; the file stays, and says nothing by being there. (Nothing else in this
//     process may open it, closing it again would let go of the lock: held.ts)
//   - No child of the host has it: such a lock isn't inherited, so an agent, or a keeper, that lives on after its host
//     doesn't keep the next one out. (flock's is, by every program that's started with the file open)
//   - A disk that has no locks (some network folders): said, and the host runs as it did before there was one. Keepers
//     need it: without it there are none.
import { Database } from "bun:sqlite";
import { chmodSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { holds } from "./held.ts";
import { layout } from "./release/upgrade.ts";

export const lockFile = (dir: string) => join(dir, "state", "host.lock");
/** how long another that is just ending is waited for */
const ENDING_MS = 3000;
export type Lock = { held: true; /** (tests: a host holds it till it ends) */ letGo(): void } | { held: false; /** another host has it */ taken: true; pid: number | null } | { held: false; taken: false; why: string };

/** (kept from being collected: closing it would let go of it) */
const held = new Set<Database>();
const once = (dir: string): Lock => {
  let db: Database | null = null;
  try {
    mkdirSync(join(dir, "state"), { recursive: true, mode: 0o700 });
    db = new Database(lockFile(dir), { create: true });
    try { chmodSync(lockFile(dir), 0o600); } catch {}
    db.exec("PRAGMA busy_timeout = 0"); db.exec("PRAGMA journal_mode = MEMORY"); db.exec("BEGIN EXCLUSIVE");
    const mine = db, known = holds(lockFile(dir)); held.add(mine);
    return { held: true, letGo: () => { known(); held.delete(mine); mine.close(); } };
  } catch (e) {
    const code = String((e as { code?: unknown }).code ?? "");
    try { db?.close(); } catch {}
    if (!/^SQLITE_BUSY/.test(code)) return { held: false, taken: false, why: (e as Error).message };
    let pid: number | null = null;
    try { const p = JSON.parse(readFileSync(layout(dir).admin, "utf8")).pid; if (Number.isSafeInteger(p) && p > 1) pid = p; } catch {}
    return { held: false, taken: true, pid };
  }
};
/** The lock on a host's folder, for as long as this process lives. */
export async function lockFolder(dir: string, waitMs = ENDING_MS): Promise<Lock> {
  for (const till = performance.now() + waitMs; ; await new Promise((ok) => setTimeout(ok, 100))) {
    const l = once(dir);
    if (l.held || !l.taken || performance.now() >= till) return l;
  }
}
