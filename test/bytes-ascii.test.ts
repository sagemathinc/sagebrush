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

// (a bounded whitespace split or an ASCII predicate on a large input needs memory for its result only, as
// CPython's: 100 MB of words split once under a 512 MB heap, which collecting every word first would not fit)
test("a bounded bytes split and the ASCII predicates scan in place, in memory for the result only", () => {
  const src = 'b = b"a " * 50_000_000\nr = b.split(None, 1)\nq = b.rsplit(None, 1)\nprint(len(r), len(r[1]), len(q), len(q[0]), b.isalpha(), b.islower(), b.isspace())';
  const out = execFileSync(process.execPath, ["--max-old-space-size=512", __dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" });
  assert.equal(out, "2 99999998 2 99999997 False True False\n");
});
