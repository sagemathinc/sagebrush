import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// bytes and bytearray methods by ASCII rules, as CPython 3.14's: case, the predicates, whitespace, line ends,
// a bytearray's repr (test/bytes_ascii_cases.py),
// compared with CPython.
const TEST = __dirname + "/../../test/";
test("bytes and bytearray follow ASCII rules, as CPython's", () => {
  const name = "bytes_ascii_cases.py";
  const want = execFileSync("python3", [TEST + name], { encoding: "utf8" });
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + name], { encoding: "utf8" });
  const w = want.split("\n"), g = got.split("\n");
  for (let i = 0; i < Math.max(w.length, g.length); i++) assert.equal(g[i], w[i], `${name} line ${i + 1}`);
});
