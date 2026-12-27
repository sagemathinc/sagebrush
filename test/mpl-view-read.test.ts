import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// What reads an Axes' view and what only asks for autoscaling, log=True, and an animation's frames
// (test/mpl_view_read_cases.py), against what Matplotlib 3.11.1 printed for the same program (CPython 3.14.10,
// NumPy 2.5.1), in test/mpl_view_read_cases.out.
const TEST = __dirname + "/../../test/mpl_view_read_cases";

test("views after ticks, labels, layouts, colorbars, log=True and animations are Matplotlib's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", TEST + ".py"], { encoding: "utf8" });
  assert.equal(out, readFileSync(TEST + ".out", "utf8"));
});
