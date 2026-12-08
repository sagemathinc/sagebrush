import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// dict keys and items views as set operands on either side (|, -, ^, &), as CPython's dictviews_* slots: the view's
// reflected operators, and & as _PyDictView_Intersect. test/dict_view_setops_cases.py; its .out is CPython 3.14.10's.
const ROOT = join(__dirname, "../..");
const CLI = join(__dirname, "../src/cli.js");
const CASES = join(ROOT, "test/dict_view_setops_cases.py");
const OUT = join(ROOT, "test/dict_view_setops_cases.out");

test("dict views as set operands on either side, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [CLI, CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 80, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `dict_view_setops_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("dict_view_setops_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  assert.equal(execFileSync("python3", ["-I", CASES], { encoding: "utf8" }), readFileSync(OUT, "utf8"));
});

// (a Python program in a worker, Stop (the shared interrupt flag) set after ms: the last line of its traceback, or
// "finished"; as test/file-once.test.ts's)
function stopAfter(code: string, ms: number): Promise<string> {
  const { Worker } = require("node:worker_threads");
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.R.importModule("sys").path.push(c.libDir());
      parentPort.postMessage({ intr: c.R.INTR.buffer });
      try {
        c.execModule(workerData.code, "<test>", "__main__");
        parentPort.postMessage({ done: "finished" });
      } catch (e) {
        parentPort.postMessage({ done: c.R.formatException(e).trim().split("\\n").pop() });
      }
    });
    `,
    { eval: true, workerData: { dist: __dirname + "/..", code } },
  );
  return new Promise((resolve, reject) => {
    let stop: any;
    const timer = setTimeout(() => (w.terminate(), resolve("not interrupted")), ms + 60000);
    w.on("message", (m: any) => {
      if (m.intr) stop = setTimeout(() => Atomics.store(new Int32Array(m.intr), 0, 1), ms);
      if (m.done) (clearTimeout(timer), clearTimeout(stop), w.terminate(), resolve(m.done));
    });
    w.on("error", reject);
  });
}

// (a long walk of the other operand polls Stop, as CPython's checks its interrupts: & on either side, and a
// reflected | building its set)
for (const code of ["{0: 0}.keys() & range(10 ** 9)", "range(10 ** 9) & {0: 0}.keys()", "range(10 ** 9) | {0: 0}.keys()"]) {
  test(`Stop interrupts ${code}`, async () => {
    assert.equal(await stopAfter(`r = ${code}`, 300), "KeyboardInterrupt");
  });
}
