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

// (review round 1 of #6843: the alpha is checked where Matplotlib 3.11.1 makes the collection, after c is parsed, the
// marker's warnings and the cycle's color; a NumPy float reported as a Python float)
test("scatter's alpha check comes after the color cycle, c's error and the marker warnings", () => {
  const out = py(`
import warnings
import numpy as np
import matplotlib.pyplot as plt
from matplotlib.colors import to_hex
fig, ax = plt.subplots()
try:
    ax.scatter([1], [2], alpha=-.25)
except ValueError as e:
    print("ValueError", e)
print(to_hex(ax.scatter([3], [4]).get_facecolor()[0]))
try:
    plt.scatter([1, 2], [3, 4], c="bogus", alpha=-.25)
except ValueError as e:
    print("ValueError", e)
warnings.simplefilter("error", UserWarning)
for kw in ({"marker": ","}, {"marker": "x", "edgecolors": "red"}):
    try:
        plt.scatter([1], [2], alpha=-.25, **kw)
    except (UserWarning, ValueError) as e:
        print(type(e).__name__, str(e).split(";")[0].split(".")[0])
warnings.resetwarnings()
for kw in ({"color": "red"}, {"c": [1]}):
    try:
        plt.scatter([1], [2], alpha=np.float32(1.3), **kw)
    except ValueError as e:
        print("ValueError", e)
`);
  assert.equal(out, [
    "ValueError alpha (-0.25) is outside 0-1 range",
    "#ff7f0e",
    "ValueError 'c' argument must be a color, a sequence of colors, or a sequence of numbers, not 'bogus'",
    "UserWarning The pixel maker ',' is not supported on scatter()",
    "UserWarning You passed an edgecolor/edgecolors ('red') for an unfilled marker ('x')",
    "ValueError alpha (1.2999999523162842) is outside 0-1 range",
    "ValueError alpha (1.2999999523162842) is outside 0-1 range",
    "",
  ].join("\n"));
});

// (review round 2 of #6843: the check sees a NumPy alpha as a Python float, but the colormap still gets the alpha as
// given, a np.float32; Matplotlib 3.11.1 draws both markers in the colormap's first color, #12ab34)
test("scatter hands a NumPy scalar alpha to the colormap unchanged", () => {
  const out = py(`
import io
import numpy as np
import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
class DtypeMap(ListedColormap):
    def __call__(self, X, alpha=None, bytes=False):
        X = np.zeros(np.shape(X)) if isinstance(alpha, np.float32) else np.ones(np.shape(X))
        return super().__call__(X, alpha=alpha, bytes=bytes)
plt.scatter([1, 2], [3, 4], c=[1, 2], cmap=DtypeMap(["#12ab34", "#cd5678"]), alpha=np.float32(.5))
b = io.StringIO()
plt.savefig(b, format="svg")
print(b.getvalue().count("#12ab34") >= 2, "#cd5678" in b.getvalue())
`);
  assert.equal(out, "True False\n");
});
