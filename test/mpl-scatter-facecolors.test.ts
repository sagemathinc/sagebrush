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

test("scatter facecolors are drawn: markers filled red with blue edges, 'none' unfilled, no default blue", () => {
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
    ].join("\n"));
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, "3 3 0\n0\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
