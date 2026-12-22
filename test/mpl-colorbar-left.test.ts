import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar with location="left", drawn as Matplotlib 3.11.1 draws it (CPython 3.14.10, NumPy 2.5.1): left of its
// Axes, its ticks and label on its left, the image in the box Matplotlib's geometry leaves it.
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("a colorbar on the left is drawn in Matplotlib's boxes, the image's and the strip's (wide, square-ish, tall)", () => {
  // (Matplotlib's ax.get_window_extent() and cb.ax.get_window_extent(): x, y from the top, width, height, in px)
  const expected: Record<string, number[][]> = {
    "(1, 8)": [[204, 219, 372, 46.5], [136, 58, 18, 370]],
    "(2, 3)": [[204, 118, 372, 248], [136, 58, 18, 370]],
    "(8, 1)": [[204, 58, 46, 370], [136, 58, 18, 370]],
  };
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for shape in [(1, 8), (2, 3), (8, 1)]:
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(np.arange(np.prod(shape)).reshape(shape)), location="left")
    print(shape, *[[float(v) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", fig._svg())])
    plt.close(fig)`]);
  for (const line of out.trim().split("\n")) {
    const m = line.match(/^(\(\d+, \d+\)) (\[.*?\]) (\[.*?\])$/);
    assert.ok(m, line);
    const got = [JSON.parse(m[2]), JSON.parse(m[3])];
    expected[m[1]].forEach((box, i) => box.forEach((v, j) => assert.ok(Math.abs(got[i][j] - v) <= 1, `${line}: ${v}`)));
  }
});

test("a colorbar on the left has its ticks and label on its left; one on the right keeps them on its right", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for loc in ("left", "right"):
    fig, ax = plt.subplots()
    cb = fig.colorbar(ax.imshow(np.arange(6).reshape(2, 3)), location=loc, label="CB-LABEL")
    s = fig._svg()
    x, w = [float(v) for v in re.findall(r'(?:x|width)="([^"]*)"', re.findall(r"<image[^>]*>", s)[1])[:2]]
    ticks = [(float(tx), a) for tx, a in re.findall(r'<text x="([^"]*)"[^>]*text-anchor="(start|end)"[^>]*>[0-5]</text>', s) if abs(float(tx) - (x if loc == "left" else x + w)) < 20]
    label = float(re.findall(r'<text x="([^"]*)"[^>]*>CB-LABEL</text>', s)[0])
    if loc == "left":
        print(loc, len(ticks) == 6 and all(a == "end" and tx < x for tx, a in ticks), label < min(tx for tx, _ in ticks))
    else:
        print(loc, len(ticks) == 6 and all(a == "start" and tx > x + w for tx, a in ticks), label > max(tx for tx, _ in ticks))
    plt.close(fig)`]);
  assert.equal(out, "left True True\nright True True\n");
});
