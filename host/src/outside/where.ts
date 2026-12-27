// Where an agent outside has its folder and its program's socket, and how its commands ask that program. Loaded by every
// command, so it takes nothing else of the host's in.
import { createHash } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { createConnection } from "node:net";
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";

/** The folder that has a folder for each agent outside of this user's here. */
export const HOME = () => resolve(process.env.SAGEBRUSH_OUTSIDE_HOME || join(homedir(), ".sagebrush-outside"));
/** Those there: let in, or asking to be. */
export const agentsHere = (home = HOME()): string[] => { try { return readdirSync(home).filter((n) => /^[a-z0-9-]+$/.test(n) && (existsSync(join(home, n, "agent.json")) || existsSync(join(home, n, "asking.json")))).sort(); } catch { return []; } };
/** Its program's socket: in its folder, or, where that path is longer than a socket's may be, in one of this user's own.
 *  (macOS: 104 bytes, the last a zero.) */
export function socketOf(dir: string, env: Record<string, string | undefined> = process.env): string {
  const own = join(dir, "program.sock");
  if (Buffer.byteLength(own) <= 103) return own;
  const run = env.XDG_RUNTIME_DIR, name = `${createHash("sha256").update(resolve(dir)).digest("hex").slice(0, 12)}.sock`;
  return join(run && isAbsolute(run) ? run : homedir(), run && isAbsolute(run) ? "sagebrush-outside" : ".sagebrush-outside-run", name);
}

export type Ask = { cmd: string; v: string; [k: string]: unknown };
/** One question of the program there, and its answer; or "gone": nothing listens, or it went before it answered. */
export function askProgram(socket: string, q: Ask, signal?: AbortSignal): Promise<{ r: any } | { error: string } | "gone"> {
  return new Promise((done) => {
    let text = "", over = false;
    const end = (x: { r: any } | { error: string } | "gone") => { if (over) return; over = true; signal?.removeEventListener("abort", stop); s.destroy(); done(x); }, stop = () => end("gone");
    const s = createConnection({ path: socket }, () => s.write(`${JSON.stringify(q)}\n`));
    s.setEncoding("utf8");
    s.on("data", (d: string) => { text += d; const i = text.indexOf("\n"); if (i >= 0) try { end(JSON.parse(text.slice(0, i))); } catch { end({ error: "the program's answer can't be read" }); } });
    s.on("error", () => end("gone")); s.on("close", () => end("gone"));
    signal?.addEventListener("abort", stop);
  });
}
