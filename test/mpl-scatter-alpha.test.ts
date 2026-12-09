import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// scatter's single alpha, checked as Matplotlib 3.11.1's set_alpha checks it (issue #4055): outside [0, 1] it is
// refused with matplotlib's message; inside, kept.
const py = (code: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", code], { encoding: "utf8" });

test("scatter refuses a single alpha outside [0, 1], as matplotlib's set_alpha", () => {
  const out = py(`
import matplotlib.pyplot as plt
for a in (-.25, 1.5, float("nan")):
    try:
        plt.scatter([1, 2], [3, 4], color="red", alpha=a); print(a, "accepted")
    except ValueError as e:
        print("ValueError", e)
for a in (0, 1, .5):
    plt.scatter([1, 2], [3, 4], color="red", alpha=a); print(a, "accepted")
try:
    plt.scatter([1, 2], [3, 4], c=[1, 2], alpha=2)
except ValueError as e:
    print("ValueError", e)
`);
  assert.equal(out, [
    "ValueError alpha (-0.25) is outside 0-1 range",
    "ValueError alpha (1.5) is outside 0-1 range",
    "ValueError alpha (nan) is outside 0-1 range",
    "0 accepted",
    "1 accepted",
    "0.5 accepted",
    "ValueError alpha (2) is outside 0-1 range",
    "",
  ].join("\n"));
});
