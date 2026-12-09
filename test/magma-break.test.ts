import test from "node:test";
import assert from "node:assert/strict";
import { magmaToPython } from "../src/magma";

// Magma-mode rows (break), kept out of test/magma.test.ts so that PRs adding rows don't edit one file (Magma rows
// go in a file of their area; once test/magma/ lands, under it)

test("translation stays linear in the number of top-level statements (a rejected statement's bindings are undone by a journal, not by copying them all)", () => {
  const prog = (n: number) => Array.from({ length: n }, (_, i) => `x${i} := ${i};\n`).join("");
  const time = (n: number) => {
    const src = prog(n);
    const t0 = process.hrtime.bigint();
    magmaToPython(src);
    return Number(process.hrtime.bigint() - t0) / 1e6;
  };
  time(2000);  // (warm up)
  // (the least of 3 runs each, against runner jitter)
  const best = (n: number) => Math.min(time(n), time(n), time(n));
  const small = best(10000), large = best(40000);
  // (4 times the statements: about 4 times the time; a copy per statement would be about 16 times)
  assert.ok(large < 10 * small + 200, `10000 statements: ${small.toFixed(0)} ms, 40000: ${large.toFixed(0)} ms`);
});

