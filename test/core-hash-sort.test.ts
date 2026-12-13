import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// test/core_hash_sort_cases.py, compared with CPython line for line.
const TEST = __dirname + "/../../test/";
test("hashing, comparisons and sorting are CPython 3.14's: complex hashes, reflected subtype comparisons, bytes, timsort", () => {
  const name = "core_hash_sort_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
