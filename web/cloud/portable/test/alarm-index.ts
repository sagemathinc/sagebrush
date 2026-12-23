// The alarm index across SIGKILL: an object whose committed alarm is deleted, moved later or moved earlier, killed
// between the index's pre-COMMIT write and the object's COMMIT, and between the COMMIT and the exact index write.
// Whatever the object then has stored, the index must hold an entry at or before it.
//   bun web/cloud/portable/test/alarm-index.ts <empty dir>

import { exitWithParent } from "./watchdog";
import { registerWorkersShim } from "../workers-shim";
import { PortableRuntime } from "../runtime";
import type { FaultPhase, GroupInfo } from "../actor";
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

if (process.argv[2] === "--child") await child(process.argv[3], process.argv[4], process.argv[5]);
else {
  const root = process.argv[2] ?? "/tmp/sagebrush-portable-alarm-index";
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  const results: Row[] = [];
  for (const change of ["delete", "later", "earlier"]) for (const phase of ["after-index", "after-commit", "none"]) results.push(await run(root, change, phase));
  console.log(JSON.stringify({ bun: Bun.version, results, ok: true }, null, 2));
}
