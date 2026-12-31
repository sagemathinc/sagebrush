// The host's loopback port, chosen once and kept: a paired browser remembers ws://127.0.0.1:<port>, so a host that came
// back on another port would be lost to it. The first start picks a free one and writes it to
// <dir>/state/loopback-port.json; every later start (a restart, an upgrade, a reboot) uses that one. If it's taken, the
// host says so and waits for it (under its service: main.ts) or doesn't start: it never moves by itself. A --port given wins, and is kept from then on (--port 0,
// for tests: any free port, this time only).
import { randomInt } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { command, inContainer, isAlive } from "../release/advice.ts";
import { layout } from "../release/upgrade.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";

export const PORT: StateFormat<{ port: number | null }> = {
  name: "loopback port", version: 1, initial: () => ({ port: null }),
  check: (d) => {
    const p = (d as { port?: unknown } | null)?.port;
    if (p !== null && (!Number.isInteger(p) || (p as number) < 1 || (p as number) > 65535)) throw new Error("port: 1 to 65535");
    return { port: p as number | null };
  },
};
export const portFile = (dir: string) => join(dir, "state", "loopback-port.json");
/** The port this host keeps, or null before its first start; throws (a StateFileError) if the file isn't one. */
export const keptPort = (dir: string): number | null => readState(portFile(dir), PORT).port;
export function keepPort(dir: string, port: number) {
  mkdirSync(join(dir, "state"), { recursive: true, mode: 0o700 });
  writeState(portFile(dir), PORT, { port });
}

// (below the ports the OS hands to outgoing connections (Linux from 32768, macOS from 49152): a kept port among those
//  could be some other program's for a while at any restart)
const FIRST = 20_000, END = 32_768;
/** Why this user can't listen on `port` of 127.0.0.1 now (EADDRINUSE, EACCES), or null: it can. */
export function portTaken(port: number): string | null {
  try { Bun.listen({ hostname: "127.0.0.1", port, socket: { data() {} } }).stop(true); return null; } catch (e: any) { return String(e?.code ?? e); }
}
/** A port nothing listens on now, for a first start. */
export function choosePort(): number {
  for (let i = 0; i < 200; i++) { const port = randomInt(FIRST, END); if (!portTaken(port)) return port; }
  throw new Error(`no free port on 127.0.0.1 from ${FIRST} to ${END - 1}`);
}

/** Why the host can't listen on `port`, in one line. (`its`: it's the one this folder's host keeps, so another of this
 *  folder's may have it) */
export function portWhy(dir: string, port: number, code: string, its = true): string {
  if (code === "EACCES") return `port ${port} on 127.0.0.1 isn't this user's to use (EACCES)`;
  if (code !== "EADDRINUSE") return `can't listen on port ${port} of 127.0.0.1 (${code})`;
  let other: number | null = null;
  if (its) try { const a = JSON.parse(readFileSync(layout(dir).admin, "utf8")); if (Number.isSafeInteger(a?.pid) && a.pid !== process.pid && isAlive(a.pid)) other = a.pid; } catch {}
  return `port ${port} on 127.0.0.1 is taken${other ? ` (Sagebrush may be running from this folder already, as process ${other})` : " by another program"}`;
}
/** What to do about it: each command on a line of its own. (`asked`: a port just asked for, not the one the host keeps) */
export function portHelp(dir: string, port: number, code: string, platform: string = process.platform, asked = false): string {
  const why = "Sagebrush keeps its port, because the browsers paired with it look for it there: it never moves to another by itself. ";
  return [
    ...(code === "EADDRINUSE" ? [`${asked ? "" : why}What has the port:`, `  ${platform === "darwin" ? `lsof -nP -iTCP:${port} -sTCP:LISTEN` : `ss -ltnp 'sport = :${port}'`}`] : []),
    ...(inContainer()
      ? ["To move Sagebrush to another port, N (each browser paired over loopback then needs a new link), run the container again, on the same volume, with --port N after the image's name."]
      : ["To move Sagebrush to another port, with its number for N (each browser paired over loopback then needs a new link):", `  ${command(dir, "install", "--port", "N")}`]),
  ].join("\n");
}
