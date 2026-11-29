import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// test/itertools_fidelity_cases.py, compared with CPython line for line.
const TEST = __dirname + "/../../test/";
test("itertools is CPython 3.14's: types, arguments, each source's iterator taken once, groupby, count, tee, product, islice, batched", () => {
  const name = "itertools_fidelity_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});

// product and tee under a 128 MiB heap: product's first result at once, tee's wide fan-out made (the same lines as
// CPython's)
test("itertools under a 128 MiB heap: product makes one result at a time, tee a wide fan-out", () => {
  const name = "itertools_heap_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, ["--max-old-space-size=128", __dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  assert.equal(got, want);
});
