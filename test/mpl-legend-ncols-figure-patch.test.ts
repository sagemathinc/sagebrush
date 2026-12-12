import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Two course-track gaps (#13136): Axes.legend(ncols=/ncol=) and Figure.patch, as matplotlib 3.11.1 has them.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("legend(ncols=/ncol=): matplotlib's column count (ncol when ncols is 1) and its error for 0; entries fill columns top to bottom, the first len % n one longer", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, ax = plt.subplots()",
    "for i in range(5):",
    "    ax.plot([0, 1], [i, i + 1], label=f's{i}')",
    "for kw in (dict(ncol=2), dict(ncols=3), dict(ncol=2, ncols=3), dict(ncols=0), dict(ncols=10)):",
    "    try:",
    "        print(kw, ax.legend(**kw)._ncols)",
    "    except Exception as e: print(kw, type(e).__name__, e)",
    "def cols(fig):",
    "    s = fig._svg(); g = s[s.index('sb-legend'):]; g = g[:g.index('</g>')]",
    "    xs = {}",
    "    for x, y, t in re.findall(r'<text x=\"([^\"]*)\" y=\"([^\"]*)\"[^>]*>(s\\d)<', g): xs.setdefault(x, []).append(t)",
    "    return [xs[x] for x in sorted(xs, key=float)]",
    "ax.legend(ncol=2); print(cols(fig))",
    "ax.legend(ncols=3, loc='upper left'); print(cols(fig))",
    "ax.legend(); print(cols(fig))",
    "plt.close('all'); fig, ax = plt.subplots(); [ax.plot([0, 1], [i, i], label=f's{i}') for i in range(4)]; fig.legend(ncol=2); print(cols(fig))",
  ].join("\n"));
  assert.equal(out, [
    "{'ncol': 2} 2",
    "{'ncols': 3} 3",
    "{'ncol': 2, 'ncols': 3} 3",
    "{'ncols': 0} ValueError number sections must be larger than 0.",
    "{'ncols': 10} 10",
    "[['s0', 's1', 's2'], ['s3', 's4']]",
    "[['s0', 's1'], ['s2', 's3'], ['s4']]",
    "[['s0', 's1', 's2', 's3', 's4']]",
    "[['s0', 's1'], ['s2', 's3']]",
    "",
  ].join("\n"));
});

test("Figure.patch: the figure's background rectangle, its face the figure's facecolor (set_facecolor, set_alpha, set_visible), as matplotlib's", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, ax = plt.subplots(); p = fig.patch",
    "print(type(p).__name__, p.get_facecolor(), p.get_edgecolor(), p.get_linewidth(), p.get_visible())",
    "p.set_facecolor('lightgray'); print(p.get_facecolor())",
    "print(re.findall(r'<rect[^>]*fill=\"(#d3d3d3)\"', fig._svg())[:1])",
    "p.set_alpha(0.5); print(p.get_facecolor())",
    "p.set_visible(False); print('#d3d3d3' in fig._svg(), p.get_visible())",
    "try: p.set_facecolor('notacolor')",
    "except ValueError: print('ValueError')",
  ].join("\n"));
  assert.equal(out, [
    "Rectangle (1.0, 1.0, 1.0, 1.0) (1.0, 1.0, 1.0, 1.0) 0.0 True",
    "(0.8274509803921568, 0.8274509803921568, 0.8274509803921568, 1.0)",
    "['#d3d3d3']",
    "(0.8274509803921568, 0.8274509803921568, 0.8274509803921568, 0.5)",
    "False False",
    "ValueError",
    "",
  ].join("\n"));
});
