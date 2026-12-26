import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Stop during NumberField.units() of a real quadratic field (#14330): the continued-fraction loop in lib/_sage_nf.py
// is compiled Python, and every while-loop iteration tests the interrupt flag (src/emit.ts, INTR_CHECK), so Ctrl-C
// ends it with KeyboardInterrupt. The program runs as the launcher runs it (a Worker, the launcher's thread setting
// the flag on SIGINT), as in test/expat.test.ts. What is pinned is where the interrupt is raised, never a time: on a
// line of the loop in units() (read from the traceback), and the session usable afterwards. A runtime whose loop
// does not poll raises it only after the loop, at the next call that does: that fails here.
const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const bootFor = (argv: string[]) => `
const { Worker } = require("node:worker_threads");
let intr = null;
process.on("SIGINT", () => { if (intr) { Atomics.or(intr, 0, 1); Atomics.notify(intr, 0); } });
const w = new Worker(${JSON.stringify(`require(${JSON.stringify(CLI)});`)}, { eval: true, stdout: true, stderr: true,
  workerData: { sagebrushCli: { argv: ${JSON.stringify(argv)}, limits: null, entry: ${JSON.stringify(CLI)} } } });
w.on("message", (m) => { if (m && m.interrupt) intr = new Int32Array(m.interrupt); });
w.on("exit", (c) => { process.exitCode = c; });`;

// The lines of the continued-fraction loop in units(): from its "while True:" through its "break" (1-based).
function loopLines(): [number, number] {
  const src = readFileSync(join(ROOT, "lib", "_sage_nf.py"), "utf8").split("\n");
  const def = src.findIndex((l) => /^    def units\(/.test(l));
  const start = src.findIndex((l, i) => i > def && l.trim() === "while True:");
  const end = src.findIndex((l, i) => i > start && l.trim() === "break");
  assert.ok(def >= 0 && start > def && end > start, "the while True: ... break loop of units() in lib/_sage_nf.py");
  return [start + 1, end + 1];
}

// One run, SIGINT sent `delay` ms after "begun".
async function run(delay: number, argv = ["--sage", join(ROOT, "test", "units_stop.sage")]) {
  const p = spawn(process.execPath, ["-e", bootFor(argv)], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  let sent = false;
  // (a guard against a hang, not a bound: uninterrupted, the loop runs for tens of seconds)
  const guard = setTimeout(() => p.kill("SIGKILL"), 600000);
  p.stdout.on("data", (d) => {
    out += d;
    if (!sent && out.includes("begun\n")) {
      sent = true;
      setTimeout(() => p.kill("SIGINT"), delay);
    }
  });
  p.stderr.on("data", (d) => (err += d));
  const [code, signal] = await new Promise<[number | null, string | null]>((res) => p.on("close", (c, s) => res([c, s])));
  clearTimeout(guard);
  assert.deepEqual([code, signal, err], [0, null, ""], out);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "begun");
  return JSON.parse(lines[lines.length - 1]) as { outcome: string; where: string; again: string };
}

test("Stop during units() of QQ(sqrt(10^12 + 39)): KeyboardInterrupt inside the continued-fraction loop, the session goes on", async () => {
  const [first, last] = loopLines();
  // Before the loop, units() applies the proof policy and takes the regulator; an interrupt that lands there says
  // nothing about the loop, so the run is repeated with SIGINT sent later. One landing after the loop is a failure.
  for (const delay of [0, 500, 1000, 2000, 4000, 8000]) {
    const r = await run(delay);
    assert.equal(r.again, "(b + 1,)");
    assert.equal(r.outcome, "KeyboardInterrupt", `SIGINT ${delay} ms after begun: units() finished without the interrupt`);
    // the innermost frame of units() in the traceback
    const frames = [...r.where.matchAll(/File "[^"]*_sage_nf\.py", line (\d+), in units\n/g)];
    assert.ok(frames.length > 0, r.where);
    const line = Number(frames[frames.length - 1][1]);
    if (line > last) {
      assert.fail(`SIGINT ${delay} ms after begun: KeyboardInterrupt at line ${line}, after the loop (lines ${first}-${last})\n${r.where}`);
    }
    if (line >= first) return;
  }
  assert.fail(`every KeyboardInterrupt was raised before the loop (lines ${first}-${last})`);
});

// The searches for general fundamental units and for class group relations (lib/_sage_nf_classgroup.py) are bounded
// by work counts, not the clock; Ctrl-C during either ends it with KeyboardInterrupt, and the session goes on.
for (const which of ["units", "classes"]) {
  test(`Stop during the ${which} search of lib/_sage_nf_classgroup.py: KeyboardInterrupt, the session goes on`, async () => {
    const r = await run(which === "units" ? 1500 : 200, ["--sage", join(ROOT, "test", "units_stop_search.sage"), which]);
    assert.equal(r.outcome, "KeyboardInterrupt");
    assert.equal(r.again, "(b, b^2 - 2)");
  });
}
