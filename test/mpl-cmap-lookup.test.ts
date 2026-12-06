import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's colormap lookup (test/mpl_cmap_lookup_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json): unsigned and 64-bit indices past the table (a uint64 of 2**63 takes the last color, in every
// registered colormap), bools, floats scaled in their own dtype, infinities and NaN, and alpha as a number or an array
// of the input's shape (clipped, NaN kept, with bytes, a wrong shape refused).
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("colormap lookup as matplotlib's: unsigned and 64-bit indices, float32, NaN, alpha arrays (test/mpl_cmap_lookup_cases.py)", () => {
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "mpl_cmap_lookup_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_cmap_lookup_cases.py"]);
});
