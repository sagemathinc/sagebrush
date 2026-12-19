import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The limits Axes.sharex/sharey joins leave (test/mpl_share_join_limits_cases.py), against what Matplotlib 3.11.1
// printed for the same program (CPython 3.14.10, NumPy 2.5.1): sequential joins, a joiner whose autoscale was still
// pending on its other axis (#16313), and an empty joiner onto a target with explicit limits (#16407, seen on a head
// of #16267, master right); with neighbours: both join orders, three Axes, auto True and False, set_xlim after the
// join and autoscale(False).
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "16313 issue sharey then sharex (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2)\n16313 sharex then sharey (1.8, 6.2) (0, 1) | (1.8, 6.2) (0, 1)\n16313 target with data (-0.05, 1.05) (-0.3, 6.3) | (-0.05, 1.05) (-0.3, 6.3)\n16313 read between joins (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2)\n16313 three in sequence (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2)\n16313 three chained (0, 1) (0.75, 6.25) | (0.9, 3.1) (0.75, 6.25) | (0.9, 3.1) (0.75, 6.25)\n16313 data after the joins (1.8, 6.2) (1.8, 6.2) | (1.8, 6.2) (1.8, 6.2)\n16313 set_xlim after the joins (1, 5) (1.8, 6.2) | (1, 5) (1.8, 6.2)\n16313 joiner autoscale(False) x (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2)\n16313 joiner autoscale(False) before data (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2)\n16313 target autoscale(False) after the joins (0, 1) (1.8, 6.2) | (0, 1) (1.8, 6.2)\n16313 target autoscale(False) (0, 1) (0, 1) | (0, 1) (0, 1)\n16407 issue auto=True (10, 20) (0, 1) | (10, 20) (-0.055, 0.055)\n16407 auto=False (10, 20) (0, 1) | (10, 20) (-0.055, 0.055)\n16407 no autoscale call (10, 20) (0, 1) | (10, 20) (-0.055, 0.055)\n16407 joiner with data auto=True (0.9, 3.1) (0, 1) | (0.9, 3.1) (0.9, 3.1)\n16407 joiner with data auto=False (10, 20) (0, 1) | (10, 20) (0.9, 3.1)\n16407 sharey auto=True (0, 1) (10, 20) | (-0.055, 0.055) (10, 20)\n16407 set_xlim after the join (12, 18) (0, 1) | (12, 18) (-0.055, 0.055)\n16407 data after the join (0.9, 3.1) (0, 1) | (0.9, 3.1) (0.9, 3.1)\n16407 joiner autoscale(False) (10, 20) (0, 1) | (10, 20) (0, 1)\n16407 autoscale(False) after the join (0.9, 3.1) (0, 1) | (0.9, 3.1) (-0.055, 0.055)\n16407 target autoscale(False) (10, 20) (0, 1) | (10, 20) (-0.055, 0.055)\n16407 both joins (10, 20) (-5, 5) | (10, 20) (-5, 5)\n16407 three, empty last (10, 20) (0, 1) | (10, 20) (0, 1) | (10, 20) (-0.055, 0.055)\n";

test("sharex/sharey joins: limits as Matplotlib's after sequential joins and empty joiners (#16313, #16407)", () => {
  assert.equal(run([TEST + "mpl_share_join_limits_cases.py"]), expected);
});
