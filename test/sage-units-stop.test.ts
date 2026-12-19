import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";

// Stop during NumberField.units() of a real quadratic field (#14330): the continued-fraction loop in lib/_sage_nf.py
// is compiled Python, and every while-loop iteration tests the interrupt flag (src/emit.ts, INTR_CHECK), so Ctrl-C
// ends it with KeyboardInterrupt. The program runs as the launcher runs it (a Worker, the launcher's thread setting
// the flag on SIGINT), as in test/expat.test.ts. What is pinned is the outcome, never a time: KeyboardInterrupt out
// of units(), and the session usable afterwards.
const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const boot = `
const { Worker } = require("node:worker_threads");
let intr = null;
process.on("SIGINT", () => { if (intr) { Atomics.or(intr, 0, 1); Atomics.notify(intr, 0); } });
const w = new Worker(${JSON.stringify(`require(${JSON.stringify(CLI)});`)}, { eval: true, stdout: true, stderr: true,
  workerData: { sagebrushCli: { argv: ${JSON.stringify(["--sage", join(ROOT, "test", "units_stop.sage")])}, limits: null, entry: ${JSON.stringify(CLI)} } } });
w.on("message", (m) => { if (m && m.interrupt) intr = new Int32Array(m.interrupt); });
w.on("exit", (c) => { process.exitCode = c; });`;

test("Stop during units() of QQ(sqrt(10^12 + 39)): KeyboardInterrupt out of the continued-fraction loop, the session goes on", async () => {
  const p = spawn(process.execPath, ["-e", boot], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  let err = "";
  let sent = false;
  // (a guard against a hang, not a bound: uninterrupted, the loop runs for tens of seconds)
  const guard = setTimeout(() => p.kill("SIGKILL"), 600000);
  p.stdout.on("data", (d) => {
    out += d;
    if (!sent && out.includes("begun\n")) {
      sent = true;
      p.kill("SIGINT");
    }
  });
  p.stderr.on("data", (d) => (err += d));
  const [code, signal] = await new Promise<[number | null, string | null]>((res) => p.on("close", (c, s) => res([c, s])));
  clearTimeout(guard);
  assert.deepEqual([code, signal, err], [0, null, ""], out);
  const lines = out.trim().split("\n");
  assert.equal(lines[0], "begun");
  const r = JSON.parse(lines[lines.length - 1]);
  assert.deepEqual(r, { outcome: "KeyboardInterrupt", again: "(b + 1,)" });
});
