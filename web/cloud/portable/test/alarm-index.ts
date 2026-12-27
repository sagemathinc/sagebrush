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

/** Two alarms, one after the other, and the index not readable `times` times from the first on: in the due list, in the
 * look for the next one after it, or in both */
async function broken(dir: string, how: string, sql: string, times: number): Promise<void> {
  exitWithParent();
  registerWorkersShim();
  freshSite(join(dir, "state"));
  let faults = 0, on = false;
  const ran = new Set<string>(), left: string[] = [];
  // (an error left to itself ends the server; here, while the module is still loading, it wouldn't end this process)
  for (const e of ["unhandledRejection", "uncaughtException"]) process.on(e, (x) => void left.push(String(x)));
  const g = new DiskGate(join(dir, "state"), { fault: (_w, q) => {
    if (!on || faults >= times || !q?.includes(sql)) return;
    faults++;
    throw how === "disk" ? Object.assign(new Error("disk I/O error (test)"), { code: "SQLITE_IOERR" }) : Object.assign(new Error("database is locked (test)"), { code: "SQLITE_BUSY" });
  } });
  setGate(g);
  const runtime = new PortableRuntime({ dataDir: dir, stateDir: join(dir, "state"), classes: { Probe: { construct: (state) => ({ set: (ms: number) => state.storage.setAlarm(Date.now() + ms), alarm: () => void ran.add(state.id.name!) }) } } });
  // (far enough off for both to be set, and the fault on, before the first is due, also on a slow machine; if not, it says so)
  const FIRST = 3000, SECOND = 4000, due = Date.now() + FIRST;
  for (const [name, ms] of [["first", FIRST], ["second", SECOND]] as const) {
    const actor = await runtime.get("Probe", name);
    await actor.submit("setup", () => (actor.instance as { set(ms: number): Promise<void> }).set(ms));
  }
  if (ran.size || Date.now() >= due) {
    process.stdout.write(JSON.stringify({ tooSlow: `the two alarms were set only ${Date.now() - due + FIRST} ms after the start, when the first was due already: nothing is tested by this`, ran: [...ran] }) + "\n");
    process.exit(1);
  }
  on = true;
  // (a disk error ends it all: waited for till well after the second was due)
  for (const end = Date.now() + SECOND + (how === "disk" ? 1500 : 2500 + 5000 * times); Date.now() < end && !(ran.size === 2 && how !== "disk"); ) await Bun.sleep(50);
  process.stdout.write(JSON.stringify({ faults, ran: [...ran].sort(), left, poisoned: g.poisoned }) + "\n");
  process.kill(process.pid, "SIGKILL");
}

async function runBroken(root: string, how: string, sql: string, name: string, times = 1): Promise<Row> {
  const p = spawn(process.execPath, [import.meta.path, "--broken", join(root, `${how}-${name}`), how, sql, String(times)], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout!.on("data", (d) => (out += String(d)));
  p.stderr!.on("data", (d) => (err += String(d)));
  await new Promise<void>((r) => p.once("exit", () => r()));
  const got = JSON.parse(out.trim() || "null") as Row | null;
  // (a due list that failed: both alarms run at the retry; the look after it: the first had run already)
  const again = err.match(/couldn't be read .*tried again in 5 seconds/g)?.length ?? 0;
  const good = got?.faults === times && got.left.length === 0 && (how === "disk"
    ? got.poisoned === true && again === 0 && got.ran.join() === (name === "due" ? "" : "first")
    : got.poisoned === false && again === times && got.ran.join() === "first,second");
  if (!good) throw new Error(`FAILED: the index not readable (${how}, ${name}, ${times}): ${JSON.stringify(got)} ${err.slice(-600)}`);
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

if (process.argv[2] === "--broken") await broken(process.argv[3], process.argv[4], process.argv[5], Number(process.argv[6]));
else if (process.argv[2] === "--child") await child(process.argv[3], process.argv[4], process.argv[5]);
else {
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-alarm-index";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const results: Row[] = [];
  for (const change of ["delete", "later", "earlier"]) for (const phase of ["after-index", "after-commit", "none"]) results.push(await run(root, change, phase));
  results.push(...await Promise.all([
    ...["busy", "disk"].flatMap((how) => [["due", "FROM object_alarms WHERE at <="], ["next", "FROM object_alarms ORDER BY at"]].map(([name, sql]) => runBroken(root, how, sql, name))),
    runBroken(root, "busy", "SELECT class, name, at FROM object_alarms", "any", 2),
  ]));
  console.log(JSON.stringify({ bun: Bun.version, results, ok: true }, null, 2));
}
