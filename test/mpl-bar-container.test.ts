import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// bar, barh and hist return a BarContainer, as matplotlib's (#4029): a sequence of one Rectangle a bar, sized,
// iterable and indexable, also as .patches; hist of several datasets a list of them (#4996). The first three lines
// are the issue's, checked against matplotlib 3.11.2; a negative height is kept as given (matplotlib's bar makes
// each Rectangle at its bottom with the height given), and set_height moves the bar drawn.
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("bar, barh and hist return a BarContainer of Rectangles", () => {
  const out = run(["-c", `
import matplotlib.pyplot as plt
fig, ax = plt.subplots()
n, b, p = ax.hist([1, 2, 2, 3, 3, 3], bins=3)
print(len(p))
n, b, p = ax.hist([1, 2, 2, 3], bins=2)
print([(q.get_x(), q.get_width(), q.get_height()) for q in p])
bc = ax.bar([0, 1], [3, 5])
print([q.get_height() for q in bc])
print(type(bc).__name__, len(bc.patches), bc[0].get_xy(), bc[-1].get_y(), bc.patches[1] is bc[1])
bc = ax.bar([0, 1], [3, -5])
print([(q.get_y(), q.get_height()) for q in bc])
bc[1].set_height(2)
print(bc._prim.rects[1])
bh = ax.barh([0, 1], [3, 5])
print([(q.get_x(), q.get_y(), q.get_width(), q.get_height()) for q in bh])
n, b, ps = ax.hist([[1, 2, 3], [2, 3, 3]], bins=2)
print(len(ps), ps[1][1].get_height())
`]);
  assert.deepEqual(out.trim().split("\n"), [
    "3",
    "[(1.0, 1.0, 1.0), (2.0, 1.0, 3.0)]",
    "[3.0, 5.0]",
    "BarContainer 2 (-0.4, 0.0) 0.0 True",
    "[(0.0, 3.0), (0.0, -5.0)]",
    "(0.6, 0.0, 0.8, 2.0)",
    "[(0.0, -0.4, 3.0, 0.8), (0.0, 0.6, 5.0, 0.8)]",
    "2 3.0",
  ]);
});
