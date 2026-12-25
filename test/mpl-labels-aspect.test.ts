import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const TEST = __dirname + "/../../test/";

// test/mpl_labels_aspect_cases.out: what Matplotlib 3.11.1 printed for the same program (CPython 3.14.10, NumPy 2.5.1)
test("tick labels set without their ticks on Axes with a fixed aspect (imshow, set_aspect): Matplotlib's boxes and limits, no RecursionError", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + "mpl_labels_aspect_cases.py"], { encoding: "utf8" });
  assert.equal(out, readFileSync(TEST + "mpl_labels_aspect_cases.out", "utf8"));
});
