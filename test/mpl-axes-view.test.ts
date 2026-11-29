import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes view state (test/mpl_axes_view_cases.py), against what matplotlib 3.11.2 printed for the same program:
// autoscale(tight=True), imshow with limits already set, imshow(aspect='auto') and autoscale() of a reversed axis.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "tight both ((0.0, 1.0), (0.0, 1.0))\ntight x ((0.0, 1.0), (-0.05, 1.05))\ntight y then data ((-0.1, 2.1), (0.0, 3.0))\ntight False ((-0.05, 1.05), (-0.05, 1.05))\ntight disabled ((-0.05, 1.05), (-0.05, 1.05))\ntight scatter ((1.0, 3.0), (2.0, 5.0))\nfixed then imshow upper ((0.0, 10.0), (0.0, 10.0))\nfixed then imshow lower ((0.0, 10.0), (0.0, 10.0))\nfixed x only then imshow ((0.0, 10.0), (1.5, -0.5))\nautoscale off then imshow ((-0.25, 5.25), (-0.25, 5.25))\nfixed, imshow extent ((-1.0, 1.0), (0.0, 2.0))\nimshow then set_xlim ((0.0, 10.0), (1.5, -0.5))\nplain imshow ((-0.5, 1.5), (1.5, -0.5))\nequal then auto auto\nimshow auto auto\nimshow default 1.0\nimshow 2 2.0\nreversed extent autoscale ((4.0, -2.0), (8.0, -3.0))\nreversed x only autoscale ((4.0, -2.0), (-3.0, 8.0))\nlower origin autoscale ((-0.5, 1.5), (-0.5, 1.5))\nupper origin autoscale ((-0.5, 1.5), (1.5, -0.5))\ninverted line autoscale ((1.05, -0.05), (-0.05, 1.05))\nset_xlim reversed then autoscale (1.05, -0.05)\nset_xlim then autoscale x (-0.05, 1.05)\npartial xlim (-2.0, 1.05)\n";

test("axes limits and aspect as matplotlib's: tight autoscale, fixed limits kept by imshow, aspect auto, reversed axes", () => {
  assert.equal(run([TEST + "mpl_axes_view_cases.py"]), expected);
});
