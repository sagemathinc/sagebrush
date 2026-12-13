import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

// A log to a symbolic base just above 1 is finite (a known difference from
// Sage 10.10, sage-tests/test_cc_merge_followup.deviations.md):
// log_b(-2) = (log 2 + i pi) / log(1 + 2^-52), and log(1 + 2^-52) is about
// 2.22e-16, not 0, so the value is about 3.12e15 + 1.41e16 i at 100 bits;
// Sage gives +infinity + +infinity*I, the value of a zero log(b).  Pinned in
// both forms, so a low-precision fallback can't bring the infinity back.
test("log(RealField(100)(-2), SR(1 + 2^-52)) is finite and correct, in both forms", () => {
  const src = [
    "x = RealField(100)(-2)",
    "b = SR(RR(1) + RR(2)^-52)",
    "for v in (x.log(b), log(x, b)):",
    "    print(v.real(), v.imag())",
  ].join("\n") + "\n";
  const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--sage"], { input: src, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 2, r.stdout);
  for (const line of lines) {
    assert.doesNotMatch(line, /infinity/, line);
    // (the exact value, from a 400-bit evaluation: 3121657384082679.9510141739469 and 14148475504056882.1223282136249)
    assert.match(line, /^3\.12165738408267995101417\d*e15 1\.41484755040568821223282\d*e16$/, line);
  }
});
