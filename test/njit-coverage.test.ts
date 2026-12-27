// The functions of bench/njit/coverage.py, unmarked and marked: the same results, the ones that compile still do, and
// none is slower for being marked. The same without a mark, with the switch of design/jit-auto.md on.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const NOT_YET = `mandel_complex calls_unmarked list_append comprehension`.split(/\s+/);

// A time on a busy machine is only an upper bound: what is too slow is measured again, and fails when it is so each time.
function measured(program: string[], slow: (out: string) => string[]): string {
  let out = "", late: string[] = [];
  for (let i = 0; i < 4; i++) {
    out = execFileSync(process.execPath, ["dist/src/cli.js", ...program], { encoding: "utf8" });
    const now = slow(out);
    late = i ? late.filter(x => now.includes(x)) : now;
    if (!late.length) return out;
  }
  assert.fail(`slower each time: ${late.join(", ")}\n${out}`);
}

test("marking a function never makes it slower, and its result is the same", () => {
  // (loops of array reads and integers past 2**53: about twice as fast)
  const gains = ["sum_of_cubes", "rolling_hash"];
  const out = measured(["bench/njit/coverage.py", "--check"], out => out.trim().split("\n").map(l => l.split(" "))
    .filter(r => r[3] !== "fine" || (gains.includes(r[0]) && !(Number(r[4]) > 1.25))).map(r => r[0]));
  const rows = out.trim().split("\n").map(line => line.split(" "));
  assert.equal(rows.length, 63, out);
  assert.deepEqual(rows.filter(r => r[2] !== "same").map(r => r[0]), []);
  assert.deepEqual(rows.filter(r => r[1] !== "compiled").map(r => r[0]), NOT_YET);
});

test("the smallest marked functions cost no more than a fraction of a microsecond a call", () => {
  // Without a loop there is nothing to gain: such a call has to cost next to nothing. (Codex measured 0.23 microseconds.)
  measured(["bench/njit/small_calls.py"], out => {
    const rows = out.trim().split("\n").slice(2).map(line => line.split("|").map(x => x.trim()));
    assert.equal(rows.length, 10, out);
    return rows.filter(([, , loop, plain, marked]) => !(Number(marked) - Number(plain) < (loop === "yes" ? 1500 : 300))).map(r => r[1]);
  });
});

test("without a mark and with the switch on, no function is slower than with it off, and its result is the same", () => {
  const out = measured(["bench/njit/auto_speed.py", "--check"], out => out.trim().split("\n").map(l => l.split(" "))
    .filter(r => r[3] !== "fine").map(r => r[0]));
  const rows = out.trim().split("\n").map(line => line.split(" "));
  assert.equal(rows.length, 69, out);
  assert.deepEqual(rows.filter(r => r[2] !== "same").map(r => r[0]), []);
  // (every result was compared, also of the timed calls; these had none from compiled code: what the source filter
  //  leaves out, or the compiler does not take)
  assert.deepEqual(rows.filter(r => r[1] === "compiled" && !(Number(r[4]) >= 1)).map(r => r.join(" ")), []);
  assert.deepEqual(rows.filter(r => r[1] !== "compiled").map(r => r[0]), `mandel_complex fib rmse gaussian where_mask list_append
    comprehension list_total lookups objects longest text`.split(/\s+/));
});

test("that comparison sees a wrong result of compiled code in every function that compiles", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-fault-")), hook = join(dir, "fault.cjs");
  // every compiled call answers 0, or 1 where 0 is right
  writeFileSync(hook, `const M = require("module"), load = M._load;
M._load = function (name, ...rest) {
  const m = load.call(this, name, ...rest);
  if (/emit-js$/.test(name) && !m.spoilt) {
    const { invoke } = m;
    m.spoilt = true;
    m.invoke = (...xs) => { const r = invoke(...xs); return r.ok ? { ...r, value: r.value === 0 ? 1 : 0 } : r; };
  }
  return m;
};`);
  try {
    const r = spawnSync(process.execPath, ["--require", hook, "dist/src/cli.js", "bench/njit/auto_speed.py", "--check", "--results"], { encoding: "utf8" });
    const rows = r.stdout.trim().split("\n").map(line => line.split(" "));
    assert.equal(rows.length, 69, r.stdout + r.stderr);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /57 functions with a different result/);
    assert.deepEqual(rows.filter(r => (r[1] === "compiled") !== (r[2] === "DIFFERENT")).map(r => r.join(" ")), []);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("one operation on whole arrays is never slower for being marked, alone or in a loop", () => {
  // (a slow case is measured again in a new process: how the engine compiled what ran before it can hold it back for the
  //  whole of one process, whatever the number of rounds there. A different result fails at once)
  for (const kind of [[], ["--float32"]]) measured(["bench/njit/array_ops.py", "--check", ...kind], out => {
    const rows = out.trim().split("\n").map(line => line.split(" "));
    assert.equal(rows.length, 180, out);
    assert.deepEqual(rows.filter(r => r[3] !== "same").map(r => r.join(" ")), [], kind[0]);
    return rows.filter(r => r[4] !== "fine").map(r => [...kind, ...r.slice(0, 3)].join(" "));
  });
});
