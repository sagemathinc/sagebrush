// The alarm index across SIGKILL: an object whose committed alarm is deleted, moved later or moved earlier, killed
// between the index's pre-COMMIT write and the object's COMMIT, and between the COMMIT and the exact index write.
// Whatever the object then has stored, the index must hold an entry at or before it.
// And the timer's own read of the index failing: the server lives on, and the alarm runs later, or after a disk error
// not at all, the site stopped as it is.
//   bun web/cloud/portable/test/alarm-index.ts <empty dir>

import { exitWithParent } from "./watchdog";
import { registerWorkersShim } from "../workers-shim";
import { PortableRuntime } from "../runtime";
import type { FaultPhase, GroupInfo } from "../actor";
import { DiskGate, freshSite, setGate } from "../disk-gate";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";

type Row = Record<string, any>;
const T1 = 60_000, LATER = 120_000, EARLIER = 30_000;

async function child(dir: string, change: string, phase: string): Promise<void> {
  exitWithParent();
  registerWorkersShim();
  const runtime = new PortableRuntime({
    dataDir: dir,
    stateDir: join(dir, "state"),
    hooks: {
      fault(p: FaultPhase, g: GroupInfo) {
        if (p === phase && g.alarm && g.kinds.includes("change")) process.kill(process.pid, "SIGKILL");
      },
    },
    classes: {
      Probe: {
        construct: (state) => ({
          set: (ms: number) => state.storage.setAlarm(Date.now() + ms),
          remove: () => state.storage.deleteAlarm(),
        }),
      },
    },
  });
  const actor = await runtime.get("Probe", "probe");
  const obj = actor.instance as { set(ms: number): Promise<void>; remove(): Promise<void> };
  // (a committed alarm, then the change under test)
  await actor.submit("setup", () => obj.set(T1));
  await actor.submit("change", () => (change === "delete" ? obj.remove() : obj.set(change === "later" ? LATER : EARLIER)));
  process.stdout.write("completed\n");
  process.exit(0);
}

/** An alarm due while the index can't be read, in the due list or in the look for the next one after it */
async function broken(dir: string, how: string, sql: string): Promise<void> {
  exitWithParent();
  registerWorkersShim();
  freshSite(join(dir, "state"));
  let faults = 0, ran = 0, on = false;
  const g = new DiskGate(join(dir, "state"), { fault: (_w, q) => {
    if (!on || faults || !q?.includes(sql)) return;
    faults++;
    throw how === "disk" ? Object.assign(new Error("disk I/O error (test)"), { code: "SQLITE_IOERR" }) : Object.assign(new Error("database is locked (test)"), { code: "SQLITE_BUSY" });
  } });
  setGate(g);
  const runtime = new PortableRuntime({ dataDir: dir, stateDir: join(dir, "state"), classes: { Probe: { construct: (state) => ({ set: (ms: number) => state.storage.setAlarm(Date.now() + ms), alarm: () => void ran++ }) } } });
  const actor = await runtime.get("Probe", "probe");
  await actor.submit("setup", () => (actor.instance as { set(ms: number): Promise<void> }).set(300));
  on = true;
  for (const end = Date.now() + (how === "disk" ? 1500 : 9000); Date.now() < end && !(faults && ran && how !== "disk"); ) await Bun.sleep(50);
  process.stdout.write(JSON.stringify({ faults, ran, poisoned: g.poisoned }) + "\n");
  process.kill(process.pid, "SIGKILL");
}

async function runBroken(root: string, how: string, sql: string, name: string): Promise<Row> {
  const p = spawn(process.execPath, [import.meta.path, "--broken", join(root, `${how}-${name}`), how, sql], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout!.on("data", (d) => (out += String(d)));
  p.stderr!.on("data", (d) => (err += String(d)));
  await new Promise<void>((r) => p.once("exit", () => r()));
  const got = JSON.parse(out.trim() || "null") as Row | null;
  // (a due list that failed: the alarm runs at the retry; the look after it: it had run already)
  const good = got?.faults === 1 && (how === "disk" ? got.poisoned === true && !/tried again/.test(err) && got.ran === (name === "due" ? 0 : 1) : got.poisoned === false && got.ran === 1 && /couldn't be read .*tried again in 5 seconds/.test(err));
  if (!good) throw new Error(`FAILED: the index not readable once (${how}, ${name}): ${JSON.stringify(got)} ${err.slice(-600)}`);
  return { indexNotRead: how, at: name, ...got };
}

function stored(dir: string): { actor: number | null; index: number | null } {
  const objects = join(dir, "objects", "Probe");
  const a = new Database(join(objects, readdirSync(objects).find((f) => f.endsWith(".sqlite"))!), { readonly: true });
  const i = new Database(join(dir, "state", "runtime.sqlite"), { readonly: true });
  try {
    return {
      actor: ((a.query("SELECT at FROM _cf_portable_alarm").get() as Row | null)?.at ?? null) as number | null,
      index: ((i.query("SELECT at FROM object_alarms WHERE class = 'Probe'").get() as Row | null)?.at ?? null) as number | null,
    };
  } finally {
    a.close();
    i.close();
  }
}

async function run(root: string, change: string, phase: string): Promise<Row> {
  const dir = join(root, `${change}-${phase}`);
  const p = spawn(process.execPath, [import.meta.path, "--child", dir, change, phase], { stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  p.stdout!.on("data", (d) => (out += String(d)));
  const how = await new Promise<string>((r) => p.once("exit", (code, sig) => r(sig ?? String(code))));
  const st = stored(dir);
  const covered = st.actor === null || (st.index !== null && st.index <= st.actor);
  if (!covered) throw new Error(`FAILED: the index misses the stored alarm (${change}, killed at ${phase}): ${JSON.stringify({ how, ...st })}`);
  if (phase === "none" && st.index !== st.actor) throw new Error(`FAILED: after a completed change the index is exact (${change}): ${JSON.stringify(st)}`);
  return { change, killedAt: phase === "none" ? null : phase, exit: how, actorAlarm: st.actor === null ? null : "set", indexCovers: covered, indexExact: st.index === st.actor };
}

if (process.argv[2] === "--broken") await broken(process.argv[3], process.argv[4], process.argv[5]);
else if (process.argv[2] === "--child") await child(process.argv[3], process.argv[4], process.argv[5]);
else {
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-alarm-index";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const results: Row[] = [];
  for (const change of ["delete", "later", "earlier"]) for (const phase of ["after-index", "after-commit", "none"]) results.push(await run(root, change, phase));
  for (const how of ["busy", "disk"]) for (const [name, sql] of [["due", "FROM object_alarms WHERE at <="], ["next", "FROM object_alarms ORDER BY at"]]) results.push(await runBroken(root, how, sql, name));
  console.log(JSON.stringify({ bun: Bun.version, results, ok: true }, null, 2));
}
