import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Shared axes (audit B1549's P1s), against Matplotlib 3.11.1 (CPython 3.14.10, NumPy 2.5.1): a 3-D follower cleared
// keeps the shared view; a 3-D limit reaches a 2-D peer; joining another group brings followers along; a twin or a
// repeated sharex takes the leader's view for itself alone; hlines adds its corners (a NaN end leaves the other, a
// log axis's smallest positive value a corner's); a log peer of a cleared leader keeps its lower limit, warning
// (test/mpl_share_groups_cases.py).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "1 ((1.0, 4.0), (1.0, 4.0)) []\n2 (1.0, 4.0) []\n3 (1.0, 4.0) []\n4 ((1.0, 2.0), (7.0, 8.0), (7.0, 8.0)) []\n5 (1.0, 2.0) []\n5b (1.0, 2.0) []\n6 ((7.56, 8.44), (7.56, 8.44)) []\n7 ((0.891251, 11.220185), (0.891251, 11.220185)) []\n8 ((0.891251, 1.0), 'log') ['Attempt to set non-positive xlim on a log-scaled a']\n";

test("shared axes as Matplotlib's: 3-D groups and a 2-D peer, joins, twins, hlines corners, a cleared log leader", () => {
  assert.equal(run([TEST + "mpl_share_groups_cases.py"]), expected);
});
