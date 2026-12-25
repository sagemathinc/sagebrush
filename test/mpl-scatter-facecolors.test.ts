import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// scatter's facecolors and facecolor (test/mpl_scatter_facecolors_cases.py, against what CPython with matplotlib
// 3.11.1 printed: test/mpl-oracle.json): the points' colors without c, never values to map; a color given then the
// edges'; c winning with matplotlib's warning; the alias pair refused; matplotlib's errors. And the drawing: the markers
// filled with them, not the cycle's blue (#15129).
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("scatter facecolors as matplotlib's (test/mpl_scatter_facecolors_cases.py)", () => {
  const got = execFileSync(process.execPath, [CLI, TEST + "mpl_scatter_facecolors_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_scatter_facecolors_cases.py"]);
});

test("mapped scatter with a point left out: per-point edges drawn right; after set_offsets it is outlined in its own edge color, without a face, as Matplotlib 3.11.1's get_facecolors and get_edgecolors say", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-scatter-so-"));
  try {
    const f = join(dir, "t.py");
    writeFileSync(f, [
      "import io",
      "import matplotlib.pyplot as plt",
      "for kw in (dict(edgecolors=['r', 'g', 'b']), dict(alpha=[0.2, 0.4, 0.6])):",
      "    fig, ax = plt.subplots()",
      "    p = ax.scatter([1, 2, 3], [1, 2, 3], c=[1, float('nan'), 3], **kw)",
      "    buf = io.StringIO(); fig.savefig(buf, format='svg'); s = buf.getvalue()",
      "    print(s.count('<circle'), s.count('stroke=\"#ff0000\"'), s.count('stroke=\"#0000ff\"'), s.count('stroke=\"#008000\"'))",
      "    p.set_offsets([[1, 1], [2, 2], [3, 3]])",
      "    buf = io.StringIO(); fig.savefig(buf, format='svg'); s = buf.getvalue()",
      "    print(*(s.count('stroke=\"%s\"' % c) for c in ('#ff0000', '#008000', '#0000ff')), s.count('fill=\"none\" stroke=\"#008000\"'))",
      "    print([[round(float(v), 2) for v in p.get_facecolors()[i]] for i in (0, 1)], len(p.get_edgecolors()))",
      "    plt.close(fig)",
    ].join("\n"));
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, ["2 1 1 0", "1 1 1 1", "[[0.27, 0.0, 0.33, 1.0], [0.0, 0.0, 0.0, 0.0]] 3",
      "2 0 0 0", "0 0 0 0", "[[0.27, 0.0, 0.33, 0.2], [0.0, 0.0, 0.0, 0.0]] 3", ""].join("\n"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("scatter facecolors are drawn: filled or hollow with visible edges (aliases, rcParams), alpha over a color's own, 'none' in a list, (color, alpha) pairs", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-scatter-fc-"));
  try {
    const f = join(dir, "t.py");
    writeFileSync(f, [
      "import io",
      "import matplotlib.pyplot as plt",
      "def svg(**kw):",
      "    fig, ax = plt.subplots()",
      "    ax.scatter([1, 2, 3], [1, 2, 3], **kw)",
      "    buf = io.StringIO(); fig.savefig(buf, format='svg'); plt.close(fig)",
      "    return buf.getvalue()",
      "s = svg(facecolors='red', edgecolors='blue')",
      "print(s.count('fill=\"#ff0000\"'), s.count('stroke=\"blue\"'), s.count('#1f77b4'))",
      "s = svg(facecolors='none', edgecolors='k')",
      "print(s.count('#1f77b4'))",
      "import matplotlib",
      "for kw in (dict(edgecolor='blue'), dict(ec='blue')):",
      "    s = svg(facecolors='none', **kw)",
      "    print(s.count('fill=\"none\" stroke=\"blue\"'))",
      "with matplotlib.rc_context({'scatter.edgecolors': 'blue'}):",
      "    s = svg(facecolors='none')",
      "print(s.count('fill=\"none\" stroke=\"blue\"'))",
      "s = svg(facecolors='none', color=(0, 0, 1, 0), alpha=1)",
      "print(s.count('stroke=\"#0000ff\"'))",
      "s = svg(facecolors=['none'], alpha=0.5)",
      "print(s.count('fill=\"#000000\"'), 'fill-opacity=\"0.501961\"' in s)",
      "s = svg(facecolors='red', color=('blue', 0.5))",
      "print(s.count('stroke=\"rgba(0, 0, 255, 0.5)\"'))",
      "s = svg(facecolors=('r', 0.5))",
      "print(s.count('fill=\"rgba(255, 0, 0, 0.5)\"'))",
      "with matplotlib.rc_context({'scatter.edgecolors': 'black'}):",
      "    s = svg(color='red')",
      "    print(s.count('stroke=\"#000000\"'), s.count('stroke=\"black\"'))",
      "    s = svg(color='none')",
      "    print(s.count('stroke=\"#000000\"'), s.count('stroke=\"black\"'))",
      "    s = svg(facecolors='red')",
      "    print(s.count('stroke=\"black\"') + s.count('stroke=\"#000000\"'))",
      "s = svg(facecolors='none', color=[0, 0, 1])",
      "print(s.count('stroke=\"rgba(0, 0, 255, 1)\"') + s.count('stroke=\"#0000ff\"'))",
      "def black(s):",
      "    return s.count('stroke=\"#000000\"') + s.count('stroke=\"black\"') + s.count('stroke=\"rgba(0, 0, 0')",
      "print(black(svg(facecolors='red', edgecolors=['none'], alpha=1)), black(svg(facecolors='red', edgecolors=['none'], alpha=0.5)),",
      "      black(svg(facecolors='red', color=['none'], alpha=1)), black(svg(facecolors='red', edgecolors=['none'] * 3, alpha=1)))",
      "fig, ax = plt.subplots(); ax.scatter([1], [1], facecolors='red', edgecolors=['none'], alpha=1)",
      "buf = io.StringIO(); fig.savefig(buf, format='svg'); plt.close(fig)",
      "print(black(buf.getvalue()), black(svg(facecolors='red', edgecolors=['None'], alpha=1)))",
      "s = svg(facecolors='none', edgecolors=['r', 'g', 'b'])",
      "print(s.count('stroke=\"#ff0000\"'), s.count('stroke=\"#008000\"'), s.count('stroke=\"#0000ff\"'))",
      "s = svg(facecolors='r', edgecolors='k', alpha=[0.2, 0.3, 0.4])",
      "print(s.count('fill=\"rgba(255, 0, 0, 0.3)\" stroke=\"rgba(0, 0, 0, 0.3)\"'))",
      "s = svg(color=['r', 'g', 'b'])",
      "print(s.count('fill=\"#008000\"'))",
      "s = svg(c=[1, float('nan'), 3], edgecolors=['r', 'g', 'b'])",
      "print(s.count('stroke=\"#ff0000\"'), s.count('stroke=\"#008000\"'), s.count('stroke=\"#0000ff\"'))",
      "s = svg(c=[1, 2, 3], edgecolors=['r', 'g', 'b'], alpha=[0.2, 0.4, 0.6])",
      "print(s.count('stroke=\"rgba(0, 128, 0, 0.4)\"'))",
      "s = svg(facecolors='none', edgecolors=['r', 'none', 'b'], alpha=0.5)",
      "print(s.count('stroke=\"#000000\"'))",
      "import array",
      "b = array.array('d', [0.2, 0.4, 0.6])",
      "fig, ax = plt.subplots(); ax.scatter([1, 2, 3], [1, 2, 3], color='red', alpha=b); b[0] = 0.75",
      "buf = io.StringIO(); fig.savefig(buf, format='svg'); plt.close(fig)",
      "print(buf.getvalue().count('fill=\"rgba(255, 0, 0, 0.75)\"'))",
      "s = svg(color=['r', 'g', 'b'], edgecolors='face', linewidths=6)",
      "print(s.count('stroke=\"#008000\" stroke-width=\"6\"'))",
      "s = svg(facecolors='r', edgecolors='face', alpha=[0.2, 0.4, 0.6], linewidths=6)",
      "print(s.count('stroke=\"rgba(255, 0, 0, 0.4)\" stroke-width=\"6\"'))",
      "import numpy as np",
      "def saves(edit_at, alpha, **kw):",
      "    fig, ax = plt.subplots(); ax.scatter([1, 2, 3], [1, 2, 3], alpha=alpha, **kw); out = []",
      "    for i in range(2):",
      "        if i == edit_at: alpha[0] = 0.75",
      "        buf = io.StringIO(); fig.savefig(buf, format='svg'); out.append(buf.getvalue().count(', 0.75)\"'))",
      "    plt.close(fig); return out",
      "print(saves(0, [0.2, 0.4, 0.6], color='red', edgecolors='k'), saves(1, np.array([0.2, 0.4, 0.6]), color='red'),",
      "      saves(0, np.array([0.2, 0.4, 0.6]), c=[1, 2, 3], edgecolors=['r', 'g', 'b']), saves(1, np.array([0.2, 0.4, 0.6]), c=[1, 2, 3]))",
    ].join("\n"));
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, "3 3 0\n0\n3\n3\n3\n3\n3 True\n3\n3\n0 0\n0 0\n3\n3\n0 0 0 3\n1 3\n1 1 1\n1\n1\n1 0 1\n1\n1\n1\n1\n1\n[0, 0] [0, 0] [2, 2] [0, 1]\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
