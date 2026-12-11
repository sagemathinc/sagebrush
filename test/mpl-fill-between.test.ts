import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// matplotlib's fill_between (test/mpl_fill_between_cases.py, against what CPython with matplotlib printed:
// test/mpl-oracle.json): where, interpolate, step, points not finite, single values broadcast, the size checks; and,
// Sagebrush's own, strings and dates refused (matplotlib's unit conversion isn't in Sagebrush yet) and a polygon made
// of several drawn as that many outlines in the SVG.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));

test("fill_between as matplotlib's: where, interpolate, step, gaps, broadcasting (test/mpl_fill_between_cases.py)", () => {
  const got = execFileSync(process.execPath, [CLI, TEST + "mpl_fill_between_cases.py"], { encoding: "utf8" });
  assert.equal(got, oracle["mpl_fill_between_cases.py"]);
});

test("fill_between: strings and dates refused, not drawn as numbers; a gap drawn as two outlines", () => {
  const dir = mkdtempSync(join(tmpdir(), "sb-fill-between-"));
  try {
    const f = join(dir, "t.py");
    writeFileSync(f, [
      "import datetime, io",
      "import matplotlib.pyplot as plt",
      "for x in (['2'], [datetime.date(2025, 1, 1)], [b'2']):",
      "    fig, ax = plt.subplots()",
      "    try:",
      "        ax.fill_between(x, [1])",
      "        print('drawn')",
      "    except NotImplementedError as e:",
      "        print('refused')",
      "fig, ax = plt.subplots()",
      "ax.fill_between([0, 1, 2, 3, 4], [1, 1, float('nan'), 1, 1], color='red')",
      "buf = io.StringIO()",
      "fig.savefig(buf, format='svg')",
      "path = [l for l in buf.getvalue().split('<path') if 'fill=\"#ff0000\"' in l or 'fill=\"red\"' in l]",
      "print(len(path), path[0].count('M') if path else 0)",
    ].join("\n") + "\n");
    const got = execFileSync(process.execPath, [CLI, f], { encoding: "utf8" });
    assert.equal(got, "refused\nrefused\nrefused\n1 2\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
