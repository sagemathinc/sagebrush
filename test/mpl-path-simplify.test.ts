import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Line plots drawn as matplotlib draws them: a Line2D's path of 128 points or more simplified (rcParams
// "path.simplify", "path.simplify_threshold"; lib/matplotlib/_path_simplify.py, ported from Matplotlib 3.11.1), and
// the SVG's numbers written for all the points at once (lib/_graphics.py _path_text), the same text as one at a time.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

// (Matplotlib 3.11.1's Path.cleaned(remove_nans=True, simplify=True[, clip=(10, 70, 120, 130)]) of the same path,
// CPython 3.14.10: its vertices, STOP left out, each "%.6f")
const WHOLE = "M0.000000 140.000000L2.000000 130.094444L4.000000 121.611111L5.000000 117.827778L7.000000 111.477778L8.000000 108.761111L9.500000 105.427778L11.000000 102.894444L12.500000 101.161111L14.000000 100.227778L15.000000 100.000000L16.000000 100.277778L16.500000 100.400000L18.000000 101.600000L19.500000 103.600000L21.000000 106.400000L22.500000 110.000000L24.000000 114.400000L26.000000 121.561111L28.000000 130.144444L29.000000 134.894444L30.000000 140.000000L32.000000 130.094444L34.000000 121.611111L35.000000 117.827778L37.000000 111.477778L38.000000 108.761111L39.500000 105.427778L41.000000 102.894444L42.500000 101.161111L44.000000 100.227778L45.000000 100.000000L46.000000 100.277778L46.500000 100.400000L48.000000 101.600000L49.500000 103.600000L51.000000 106.400000L52.500000 110.000000L54.000000 114.400000L56.000000 121.561111L58.000000 130.144444L59.000000 134.894444L60.000000 140.000000L62.000000 130.094444L64.000000 121.611111L65.000000 117.827778L67.000000 111.477778L68.000000 108.761111L69.500000 105.427778L71.000000 102.894444L72.500000 101.161111L74.000000 100.227778L74.500000 100.144444M75.500000 100.094444L77.000000 100.761111L78.500000 102.227778L80.000000 104.494444L81.500000 107.561111L83.000000 111.427778L84.500000 116.094444L86.500000 123.611111L87.500000 127.827778L89.500000 137.477778L90.000000 140.000000L92.000000 130.094444L94.000000 121.611111L95.000000 117.827778L97.000000 111.477778L98.000000 108.761111L99.500000 105.427778L101.000000 102.894444L102.500000 101.161111L104.000000 100.227778L105.000000 100.000000L106.000000 100.277778L106.500000 100.400000L108.000000 101.600000L109.500000 103.600000L111.000000 106.400000L112.500000 110.000000L114.000000 114.400000L116.000000 121.561111L118.000000 130.144444L119.000000 134.894444L120.000000 140.000000L122.000000 130.094444L124.000000 121.611111L125.000000 117.827778L127.000000 111.477778L128.000000 108.761111L129.500000 105.427778L131.000000 102.894444L132.500000 101.161111L134.000000 100.227778L135.000000 100.000000L136.000000 100.277778L136.500000 100.400000L138.000000 101.600000L139.500000 103.600000L141.000000 106.400000L142.500000 110.000000L144.000000 114.400000L146.000000 121.561111L148.000000 130.144444L149.000000 134.894444L149.500000 137.477778L149.500000 137.477778";
const CLIPPED = "M9.000000 106.400000L10.500000 103.600000L12.000000 101.600000L13.500000 100.400000L15.000000 100.000000L16.000000 100.277778L16.500000 100.400000L18.000000 101.600000L19.500000 103.600000L21.000000 106.400000L22.500000 110.000000L24.000000 114.400000L26.000000 121.561111L28.189655 131.000000M31.803614 131.000000L33.500000 123.561111L35.500000 116.144444L36.500000 112.894444L38.000000 108.761111L39.500000 105.427778L41.000000 102.894444L42.500000 101.161111L44.000000 100.227778L45.000000 100.000000L46.000000 100.277778L46.500000 100.400000L48.000000 101.600000L49.500000 103.600000L51.000000 106.400000L52.500000 110.000000L54.000000 114.400000L56.000000 121.561111L58.189655 131.000000M61.803614 131.000000L63.500000 123.561111L65.500000 116.144444L66.500000 112.894444L68.000000 108.761111L69.500000 105.427778L71.000000 102.894444L72.500000 101.161111L74.000000 100.227778L74.500000 100.144444M75.500000 100.094444L77.000000 100.761111L78.500000 102.227778L80.000000 104.494444L81.500000 107.561111L83.000000 111.427778L84.500000 116.094444L86.500000 123.611111L87.500000 127.827778L88.189655 131.000000M91.803614 131.000000L93.500000 123.561111L95.500000 116.144444L96.500000 112.894444L98.000000 108.761111L99.500000 105.427778L101.000000 102.894444L102.500000 101.161111L104.000000 100.227778L105.000000 100.000000L106.000000 100.277778L106.500000 100.400000L108.000000 101.600000L109.500000 103.600000L111.000000 106.400000L112.500000 110.000000L114.000000 114.400000L116.000000 121.561111L118.189655 131.000000L118.189655 131.000000";

test("the simplification ported: the vertices of Matplotlib 3.11.1's own, with NaN gaps and clipping", () => {
  const out = run(`
from matplotlib._path_simplify import clip_path, simplify_path
xs = [i * 0.5 for i in range(300)]
ys = [100 + 40 * (((i % 60) - 30) / 30) ** 2 + 0.05 * ((i * 7) % 3) for i in range(300)]
ys[150] = float("nan")
pts, pen = [], False
for x, y in zip(xs, ys):
    if y == y:
        pts.append((not pen, x, y))
    pen = y == y
text = lambda p: "".join(("M" if c else "L") + "%.6f %.6f" % (x, y) for c, x, y in p)
whole = simplify_path(pts, 1 / 9)
print(len(whole), text(whole))
# (matplotlib's clip rectangle, a pixel wider each way)
clipped = simplify_path(clip_path(*zip(*pts), (9.0, 69.0, 121.0, 131.0)), 1 / 9)
print(len(clipped), text(clipped))`).trim().split("\n");
  assert.equal(out[0], "107 " + WHOLE);
  assert.equal(out[1], "73 " + CLIPPED);
});

test("plot: 128 points or more simplified by default; not with path.simplify off, a threshold of 0, or fewer points", () => {
  const out = run(`
import io, re
import numpy as np
import matplotlib.pyplot as plt
def segments(n, marker=None, **rc):
    with plt.rc_context(rc):
        fig = plt.figure()
        x = np.linspace(0, 10, n)
        plt.plot(x, np.sin(x), marker=marker) if marker else plt.plot(x, np.sin(x))
        b = io.StringIO()
        fig.savefig(b, format="svg")
        plt.close(fig)
    s = b.getvalue()
    d = re.findall(r'<path d="(M[^"]*)" fill="none" stroke="#1f77b4"', s)[0]
    return d.count("L"), s.count("<circle")
print(segments(10000)[0] < 1000, segments(10000, **{"path.simplify": False}), segments(10000, **{"path.simplify_threshold": 0.0}))
print(segments(127), segments(300, marker="o"))`).trim().split("\n");
  assert.equal(out[0], "True (9999, 0) (9999, 0)");
  const [few, marked] = out[1].split(") (");
  assert.equal(few, "(126, 0");
  // (a line with markers: its line simplified, a marker at every point, as matplotlib's)
  assert.match(marked, /^\d+, 300\)$/);
  assert.ok(Number(marked.split(",")[0]) < 299);
});

test("the SVG's numbers for many points at once: the text _fmt writes one at a time, halves of a hundredth too", () => {
  const out = run(`
import numpy as np
import _graphics as G
rng = np.random.default_rng(5)
v = np.concatenate([rng.uniform(-1e5, 1e5, 4000), rng.uniform(-2, 2, 4000), np.arange(-400, 400) / 200.0,
                    np.array([0.005, -0.005, 0.015, 1.005, -1.005, 2.675, 0.0, -0.0, 99.995, -0.0049])])
x, y = v[0::2], v[1::2]
move = rng.uniform(0, 1, len(x)) < 0.1
fast = G._path_text(np, move, x, y)
slow = "".join(("M" if m else "L") + G._fmt(a) + " " + G._fmt(b) for m, a, b in zip(move.tolist(), x.tolist(), y.tolist()))
print(fast == slow, len(x))`);
  assert.equal(out, "True 4405\n");
});
