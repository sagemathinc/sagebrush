// The keepers' program in this host's executable (host/build.ts puts it there, one for its platform), and what the keepers
// that run need of the host's folder.
//   - It's written beside the host it came with, <dir>/versions/<version>/sb-keeper, and stays as long as that version does.
//   - The folder of an agent under a keeper, <dir>/run/<name>/, says in `about` which host started it. That version stays
//     too, whatever is current: the agent starts its tool server from it again when it ends (tools/server.ts). So does each,
//     where one can't be read. One of another folder (this is a copy of it) is that one's: it's never ended from here, nor
//     asked after (whose.ts).
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { aboutOf, AGENT_FOLDER, dropEmpty, isAgentFile, isAgentFolder, isMarked, isOf, isRealFolder, isRunFile, takeAway } from "./whose.ts";
import { bootNow } from "./boot.ts";
import { endMarked } from "./end.ts";
import { exeOf } from "../release/upgrade.ts";
import { mayLive } from "./who.ts";
import { VERSION } from "../release/version.ts";

export const KEEPER = "sb-keeper";
/** The keepers' folder in the host's. */
export const runDir = (dir: string) => join(dir, "run");
/** Where a version's is. */
export const keeperOf = (dir: string, version: string) => join(dirname(exeOf(dir, version)), KEEPER);

/** The one built in; null: none is. */
const builtIn = async (): Promise<Uint8Array | null> => { const f = (Bun.embeddedFiles as (Blob & { name?: string })[]).find((b) => /(^|\/)sb-keeper\b/.test(b.name ?? "")); return f ? new Uint8Array(await f.arrayBuffer()) : null; };
const same = (path: string, b: Uint8Array) => { try { return Buffer.compare(readFileSync(path), b) === 0; } catch { return false; } };

/** The keepers' program for this host, put where it's to stay; or why there's none. From source: the checkout's own build
 *  (cargo build --release in host/keeper), or the one $SB_KEEPER_PROGRAM names. */
export async function keeperProgram(dir: string, given = process.env.SB_KEEPER_PROGRAM): Promise<{ program: string } | { why: string }> {
  if (given) return existsSync(given) ? { program: given } : { why: `there's no ${given}` };
  const b = await builtIn();
  if (!b) {
    const here = new URL("../../keeper/target/release/sb-keeper", import.meta.url).pathname;
    return existsSync(here) ? { program: here } : { why: "this build of sagebrush-host has no keeper program in it" };
  }
  const dest = keeperOf(dir, VERSION), tmp = `${dest}.part`;
  if (same(dest, b)) return { program: dest };
  try {
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    // (renamed over it: one that runs keeps the file it runs)
    writeFileSync(tmp, b, { mode: 0o700 }); chmodSync(tmp, 0o700); renameSync(tmp, dest);
    return { program: dest };
  } catch (e) { rmSync(tmp, { force: true }); return { why: `its program can't be written to ${dirname(dest)}: ${(e as Error).message}` }; }
}

/** host null: what it says of itself can't be read (then it has no mark here either); name "" too: nor can run/ itself. */
export type Kept = { name: string; host: string | null; mark: string; cgroup: string | null };
const unread = (name: string): Kept => ({ name, host: null, mark: "", cgroup: null });
const agentFolders = (dir: string) => readdirSync(runDir(dir)).filter((n) => AGENT_FOLDER.test(n) && isRealFolder(join(runDir(dir), n)));
/** This folder's agents under keepers there are folders of, also one that doesn't say what it is. One that's just being made
 *  (nothing in its folder yet) is the running host's own. */
export function kept(dir: string): Kept[] {
  let names: string[] = [];
  try { names = agentFolders(dir); } catch (e) { return (e as NodeJS.ErrnoException).code === "ENOENT" || !isRealFolder(runDir(dir)) ? [] : [unread("")]; }
  // (what's in one can't be told either where it can't be listed)
  const its = (at: string) => { try { return readdirSync(at).every((f) => isAgentFile(f, join(at, f))); } catch (e) { return (e as NodeJS.ErrnoException).code !== "ENOENT"; } };
  return names.flatMap((name) => {
    const at = join(runDir(dir), name), a = aboutOf(at);
    // (one that can't be read is the host's if run/ is and all that's with it is)
    if (!a) return a === null && isMarked(runDir(dir)) && its(at) ? [unread(name)] : [];
    return isOf(a.of, dir) ? [{ name, host: a.host, mark: a.mark, cgroup: a.cgroup }] : [];
  });
}
/** Whether an agent of this folder's from before may still run: all but those whose keeper wrote that they ended, and those
 *  of an earlier start of the computer (by their journal: run.ts). One that doesn't say what it is can't be ended by its mark,
 *  so it's asked after by its numbers: it may run only while its keeper or its program has one of them, or where that can't be
 *  told. (So with --keepers and without: a file that a power cut spoilt keeps no host from starting) `program`: the keepers' */
export const mayRun = (dir: string, program: string | null): boolean => kept(dir).some((k) => !k.name || runs(dir, k, program));
function runs(dir: string, { name, host }: Kept, program: string | null): boolean {
  // (run/ itself can't be read: without --keepers it's the host's only if its mark can)
  if (!name) return isMarked(runDir(dir));
  const at = join(runDir(dir), name);
  const old = () => { try { const h = JSON.parse(readFileSync(join(runDir(dir), `${AGENT_FOLDER.exec(name)![1]}.log`), "utf8").split("\n", 1)[0]); return h.t === "head" && typeof h.head?.boot === "string" && h.head.boot !== bootNow(); } catch { return false; } };
  return !existsSync(join(at, "ended")) && !old() && (host !== null || mayLive(program ?? keeperOf(dir, VERSION), at));
}
/** The host's versions that agents under keepers were started by; null: it isn't known of all. */
export function versionsInUse(dir: string): Set<string> | null { const l = new Set(kept(dir).map((k) => k.host)); return l.has(null) ? null : (l as Set<string>); }

/** Ends every agent under a keeper of this folder's, and all it started, by the system alone: none is asked. (An uninstall:
 *  they aren't the service's, so they don't end with it) How many there were, and of how many something still runs.
 *  `program` null, or one that can't be run: a Linux host does it itself (end.ts). */
export async function endKept(dir: string, program: string | null): Promise<{ all: number; left: Kept[] }> {
  const l = kept(dir), r = await Promise.all(l.map(async (k) => {
    if (!k.mark) return false;
    const of = `SB_KEEPER=${k.mark}`;
    if (program) try { return (await Bun.spawn([program, "end", of, ...(k.cgroup ? [k.cgroup] : [])], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }).exited) === 0; } catch {}
    return endMarked(of, k.cgroup);
  }));
  return { all: l.length, left: l.filter((_, i) => !r[i]) };
}
/** What's written down of the agents `which` names goes, and nothing else that's in run/. */
function forgetAgents(dir: string, which: (name: string) => boolean, log: (s: string) => void) {
  const run = runDir(dir);
  for (const n of agentFolders(dir).filter(which)) { const at = join(run, n); if (isAgentFolder(n, at)) dropEmpty(at); takeAway(at, isAgentFile, log); }
}
/** A folder that was copied from another host's while its agents ran: what it has of them goes, before anybody takes them for
 *  this one's. They run on, and are the other's. */
export function dropCopied(dir: string, log: (s: string) => void) {
  const run = runDir(dir);
  // (never through a link: that may be the other's own)
  if (!isRealFolder(run) || !isMarked(run)) return;
  try {
    const its = agentFolders(dir).filter((n) => { const a = aboutOf(join(run, n)); return !!a && !isOf(a.of, dir); });
    if (!its.length) return;
    const runs = new Set(its.map((n) => AGENT_FOLDER.exec(n)![1]));
    forgetAgents(dir, (n) => its.includes(n), log);
    takeAway(run, (n, p) => isRunFile(n, p) && runs.has(n.replace(/\.log(\.part)?$/, "")), log);
    log(`[keepers] ${its.length} agent${its.length === 1 ? "" : "s"} in this folder ran from another one that it's a copy of: left to that one`);
  } catch (e) { log(`[keepers] ${(e as Error).message}`); }
}
/** A host without keepers, on a folder of one that had them: their agents are ended, as they'd have been with that host, and
 *  what was written down for them goes. Never a word of it on a folder that no such host was on. Why this host can't start:
 *  one may still run that can't be ended, and its conversation would get a second; null: it can. */
export async function stopKept(dir: string, log: (s: string) => void): Promise<string | null> {
  if (!existsSync(runDir(dir))) return null;
  dropCopied(dir, log);
  const k = kept(dir).length ? await keeperProgram(dir) : null, program = k && "program" in k ? k.program : null, r = k ? await endKept(dir, program) : { all: 0, left: [] };
  if (r.left.length) {
    const said = `${r.left.length} of the agents that ran on without their host (--keepers) couldn't be ended${k && "why" in k ? `: ${k.why}` : ""}`;
    if (r.left.some((x) => runs(dir, x, program))) return `${said}. End them yourself, or start this host with --keepers=on`;
    log(`[keepers] ${said}: what's known of them stays`); return null;
  }
  if (r.all) log(`[keepers] ${r.all} agent${r.all === 1 ? "" : "s"} that ran on without their host ${r.all === 1 ? "was" : "were"} ended: this start has no keepers (--keepers)`);
  const why = (e: string) => log(`[keepers] ${e}`);
  if (!isRealFolder(runDir(dir))) return null;
  try { forgetAgents(dir, (n) => isAgentFolder(n, join(runDir(dir), n)) || !!aboutOf(join(runDir(dir), n)), why); takeAway(runDir(dir), isRunFile, why); } catch (e) { why((e as Error).message); }
  return null;
}
