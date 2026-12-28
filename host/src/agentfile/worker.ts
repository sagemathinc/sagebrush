// An agent's file read or made in a process of its own, for the host (files.ts): a long chat is read whole for either, which
// would stand in the way of everything else the host does. One job on stdin, one answer on stdout.
import { setPriority } from "node:os";
import { join } from "node:path";
import { isAlive } from "../release/advice.ts";
import { type Make, make, type Made } from "./make.ts";
import { type Look, look, openFile, type Place, unpack, type Unpacked } from "./read.ts";

export type Job = { make: Make } | { look: string } | { unpack: string; place: Place; known: string[] };
export type Answer = { ok: true; made?: Made; look?: Look; unpacked?: Unpacked } | { ok: false; error: string };

export async function runWorker(): Promise<void> {
  try { setPriority(5); } catch {}
  let a: Answer;
  try {
    const j = JSON.parse(await Bun.stdin.text()) as Job & { parent: number };
    // An old worker can be resumed long after a new host has cleared the previous import.
    const check = () => { if (!isAlive(j.parent) || (process.platform !== "win32" && process.ppid !== j.parent)) process.exit(1); };
    check();
    setInterval(check, 1000).unref();
    a = "make" in j ? { ok: true, made: make(j.make) } : "look" in j ? { ok: true, look: await look(await openFile(j.look)) } : { ok: true, unpacked: await unpack(await openFile(j.unpack), j.place, j.known) };
  } catch (e) { a = { ok: false, error: (e as Error)?.message ?? String(e) }; }
  await Bun.write(Bun.stdout, JSON.stringify(a));
  process.exit(0);
}
if (import.meta.main) void runWorker();

/** This program, started for one job: itself when it's the packaged executable, else Bun with the source. */
export async function inWorker(j: Job): Promise<Extract<Answer, { ok: true }>> {
  const packaged = Bun.main.startsWith("/$bunfs/") || /^[A-Za-z]:\\~BUN\\/.test(Bun.main);
  const p = Bun.spawn([process.execPath, ...(packaged ? ["agent-file"] : [join(import.meta.dir, "worker.ts")])], { stdin: "pipe", stdout: "pipe", stderr: "ignore", cwd: "/", env: Object.fromEntries(["PATH", "HOME", "TMPDIR", "LANG", "SystemRoot"].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : []))) });
  p.stdin.write(JSON.stringify({ ...j, parent: process.pid })); await p.stdin.end();
  const out = await new Response(p.stdout).text(); await p.exited;
  let a: Answer | null = null; try { a = JSON.parse(out); } catch {}
  if (!a) throw new Error("reading or making the file stopped half way: is there enough memory and room on the disk?");
  if (!a.ok) throw new Error(a.error);
  return a;
}
