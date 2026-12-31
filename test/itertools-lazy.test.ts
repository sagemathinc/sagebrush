import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Under a heap far too small for the whole lists, the first tuples come at once
// (test/itertools_lazy_cases.py). A version that builds the list first runs out
// of memory, or of the time given here.
test("itertools' product, permutations and combinations are made as they are read", () => {
  const source = __dirname + "/../../test/itertools_lazy_cases.py";
  const want = execFileSync("python3", [source], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", source], { encoding: "utf8", timeout: 15000 });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `line ${i + 1}`);
});
