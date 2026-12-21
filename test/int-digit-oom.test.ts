import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { Worker } from "node:worker_threads";

// int() from text in a small heap (plan-int-digit-oom r4, after master's
// int-digit-limits OOM, Oct 25): memory admission comes before any copy of
// the text, so a literal too large for the session is a MemoryError, never
// V8's fatal out-of-memory; the invalid-literal error is cut at 200 code
// points without the whole repr.  Each case runs in its own fresh child, in
// a heap calibrated on VM1 (the input fits with headroom; the code before
// this fix, which copied the text first, died of OOM or gave a wrong result
// there).
const DIST = __dirname + "/..";
const CLI = DIST + "/src/cli.js";
const TEST = __dirname + "/../../test/";

test("int() from text: the grammar, the bases, the inputs and the error's operand, as CPython 3.14's", () => {
  const name = "int_parse_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" }).split("\n");
  const got = execFileSync(process.execPath, [CLI, TEST + name], { encoding: "utf8" }).split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${name} line ${i + 1}`);
});

// (each: the heap in MiB, the input, the operation, its exact outcome)
const MSG = (digits: number, mib: number, heap: number) => `MemoryError converting an int of about ${digits} digits needs about ${mib} MiB, more than this session's ${heap} MiB`;
const cases: [string, number, string, string, string][] = [
  ["ASCII decimal", 64, "s = '1' * 40_000_000", "int(s)", MSG(40000000, 140, 64)],
  // (the small piece first: a big str + a small one, then used, is two flat copies in pyjs)
  ["underscores", 64, "s = '1' + '_1' * 20_000_000", "int(s)", MSG(20000001, 70, 64)],
  ["whitespace", 64, "s = ' ' + '1' * 40_000_000", "int(s)", MSG(40000000, 140, 64)],
  ["non-ASCII digits", 64, "s = '\\u0661' * 20_000_000", "int(s)", MSG(20000000, 70, 64)],
  ["bytes", 48, "s = b'1' * 40_000_000", "int(s)", MSG(40000000, 140, 48)],
  ["bytearray", 48, "s = bytearray(b'1' * 40_000_000)", "int(s)", MSG(40000000, 140, 48)],
  ["invalid", 64, "s = 'x' + '1' * 40_000_000", "int(s)", "ValueError invalid literal for int() with base 10: 'x" + "1".repeat(198)],
  ["invalid bytes", 48, "s = b'1' * 40_000_000 + b'x'", "int(s)", "ValueError invalid literal for int() with base 10: b'" + "1".repeat(198)],
  ["a power-of-two base", 80, "s = '1' * 22_000_000", "int(s, 16)", MSG(22000000, 84, 80)],
  // ((-1) << N: the negative int made in one allocation, not 1 << N and its
  // negation, two at once.  36 MiB from VM2's margins (shard-7 proposal r1,
  // run 7): the fixed code gives this MemoryError from 30 MiB up, the code
  // before #134 runs out of heap through 40 MiB, idle and with 4 copies on 4
  // CPUs; at 32 MiB with the old setup CI once ran out, PR #144)
  ["a negative int's decimal digits", 36, "s = -1 << 130_000_000", "str(s)", MSG(39133900, 137, 36)],
];
for (const [label, heap, input, op, want] of cases) {
  test(`in a ${heap} MiB heap, ${label}: ${want.split(" ")[0]}, never V8's out-of-memory`, () => {
    const code = `${input}\ntry:\n    r = ${op}\n    print('converted')\nexcept Exception as e:\n    print(type(e).__name__, str(e))\n`;
    const r = spawnSync(process.execPath, [`--max-old-space-size=${heap}`, CLI, "-c", code], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, `status ${r.status} ${r.signal ?? ""}\nstdout: ${r.stdout.slice(0, 400)}\nstderr: ${r.stderr.slice(-800)}`);
    assert.equal(r.stdout.trim(), want);
  });
}

// (the scan's own poll: a request already there when int() starts; the
// literal is invalid, so nothing after the scan polls, and only the scan's
// poll can raise)
test("Stop during int()'s scan of a long literal: KeyboardInterrupt from the scan", async () => {
  const w = new Worker(
    `
    const { parentPort, workerData } = require("node:worker_threads");
    const c = require(workerData.dist + "/src/compile.js");
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.execModule("import builtins\\nbuiltins._sb_s = '1' * 1_000_000 + 'x'", "<setup>", "__main__");
      Atomics.store(c.R.INTR, 0, 1);
      let done;
      try {
        c.execModule("int(_sb_s)", "<test>", "__main__");
        done = "finished";
      } catch (e) {
        done = c.R.formatException(e).trim().split("\\n").pop().slice(0, 60);
      }
      parentPort.postMessage(done);
    });
    `,
    { eval: true, workerData: { dist: DIST } },
  );
  const done = await new Promise((resolve, reject) => (w.on("message", resolve), w.on("error", reject)));
  await w.terminate();
  assert.equal(done, "KeyboardInterrupt");
});

// (a worker with int() under a probe: ops' pollInterrupt counted where the
// scan calls it, and memoryview's bytes() copy counted; `after`: Ctrl-C set
// right after that many of the scan's polls)
function probe(setup: string, expr: string, after = -1): Promise<{ done: string; scanPolls: number; copies: number }> {
  const w = new Worker(
    `
    const { parentPort, workerData: d } = require("node:worker_threads");
    const c = require(d.dist + "/src/compile.js");
    const O = require(d.dist + "/src/runtime/ops.js");
    const MV = require(d.dist + "/src/runtime/memoryview.js").PyMemoryView;
    Promise.resolve(c.initParser && c.initParser()).then(() => {
      c.execModule(d.setup, "<setup>", "__main__");
      let scanPolls = 0, copies = 0;
      const poll = O.pollInterrupt, bytes = MV.prototype.bytes;
      O.pollInterrupt = function () {
        const fromScan = / at (poll|scanInt) /.test(new Error().stack.split("\\n").slice(2, 4).join("\\n"));
        const r = poll.apply(this, arguments);
        if (fromScan && ++scanPolls === d.after) Atomics.store(c.R.INTR, 0, 1);
        return r;
      };
      MV.prototype.bytes = function () { copies++; return bytes.apply(this, arguments); };
      let done;
      try {
        c.execModule("import builtins\\nbuiltins._sb_r = " + d.expr, "<test>", "__main__");
        done = "ok";
      } catch (e) {
        done = c.R.formatException(e).trim().split("\\n").pop().slice(0, 200);
      }
      const intr = Atomics.load(c.R.INTR, 0);
      parentPort.postMessage({ done: done + (intr ? " (INTR still set)" : ""), scanPolls, copies });
    });
    `,
    { eval: true, workerData: { dist: DIST, setup, expr, after } },
  );
  return new Promise((resolve, reject) => (w.on("message", (m) => (w.terminate(), resolve(m))), w.on("error", reject)));
}

// (the hardening review PR134-INTR-1, the correctness review CORR-PR134-1: Stop is tested every 65,536
// characters the scan inspects, across all its passes; positions from the
// two ends shared one watermark, so a long trailing run of spaces hid the
// body, or a leading one the trailing run)
const P = 65536;
for (const [label, s] of [
  ["leading spaces, then the body", `' ' * ${4 * P} + '1' * ${4 * P}`],
  ["the body, then trailing spaces", `'1' * ${4 * P} + ' ' * ${4 * P}`],
  ["leading and trailing spaces", `' ' * ${4 * P} + '1' + ' ' * ${4 * P}`],
]) {
  test(`int()'s scan polls in proportion to its work: ${label}`, async () => {
    const r = await probe(`import builtins\nbuiltins._sb_s = ${s}`, "int(_sb_s)");
    assert.ok(r.scanPolls >= 8 && r.scanPolls <= 9, `${r.scanPolls} polls for about ${8 * P} characters (${r.done})`);
  });
}
test("Stop after the leading spaces' polls stops int() in its trailing pass (astra2's case)", async () => {
  const r = await probe(`import builtins\nbuiltins._sb_s = ' ' * ${4 * P} + '1' + ' ' * ${4 * P}`, "int(_sb_s)", 4);
  assert.equal(r.done, "KeyboardInterrupt");
});

// (the hardening review PR134-MEM-1, the correctness review CORR-PR134-2: a memoryview that isn't
// C-contiguous, or is released, is not bytes for int(), as in CPython, and is
// refused before any copy of it)
for (const [label, setup] of [
  ["a strided memoryview", "import builtins\nbuiltins._sb_m = memoryview(b'1' * 2_000_000)[::2]"],
  ["a reversed memoryview", "import builtins\nbuiltins._sb_m = memoryview(b'1' * 2_000_000)[::-1]"],
  ["a released memoryview", "import builtins\nbuiltins._sb_m = memoryview(b'1' * 2_000_000)\n_sb_m.release()"],
]) {
  test(`int() of ${label}: CPython's TypeError, nothing copied`, async () => {
    const r = await probe(setup, "int(_sb_m)");
    assert.equal(r.done, "TypeError: int() argument must be a string, a bytes-like object or a real number, not 'memoryview'");
    assert.equal(r.copies, 0, "memoryview.bytes() copied it");
  });
}
test("int() of a contiguous memoryview slice, and of one item reversed: read in place, nothing copied", async () => {
  const r = await probe(
    "import builtins\nbuiltins._sb_m = memoryview(b' ' + b'1' * 200_000 + b' ')[1:-1]\nbuiltins._sb_one = memoryview(b'12345')[3:2:-1]",
    "[int(_sb_m) == int('1' * 200_000), int(_sb_one)]\nassert _sb_r == [True, 4], _sb_r",
  );
  assert.equal(r.copies, 0, "memoryview.bytes() copied it");
  assert.equal(r.done, "ok");
});
