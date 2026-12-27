import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const run = (...args: string[]) => execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args], { encoding: "utf8" }).trimEnd();

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1): the data limits the same, the
// box of what is drawn within 3 pixels (the two rasterizers' edges and letters).
test("what is given transform= is drawn, and counts in the data limits, by it, as Matplotlib's", () => {
  const got = run(join(TEST, "mpl_transform_cases.py")).split("\n");
  const want = readFileSync(join(TEST, "mpl_transform_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`;
    const [name, limits, box] = line.split(" | "), [name0, limits0, box0] = want[i].split(" | ");
    assert.equal(`${name} | ${limits}`, `${name0} | ${limits0}`, message);
    const a = (box ?? "").split(" "), b = (box0 ?? "").split(" ");
    assert.equal(a.length, b.length, message);
    assert.ok(a.every((v, j) => v === b[j] || Math.abs(Number(v) - Number(b[j])) <= 3), message);
  });
});

// (each line's figure; numbers, limits to 4 digits and pixels, as Matplotlib's: limits the same, pixels within 3)
test("transform= and clip_on= of contours, bars, texts, pixels at the dpi saved, other Axes' data and blends", () => {
  const got = run(join(TEST, "mpl_transform_rules_cases.py")).split("\n");
  const want = readFileSync(join(TEST, "mpl_transform_rules_cases.out"), "utf8").trimEnd().split("\n");
  const drawn = want.findIndex((l) => l.startsWith("contourf, x data"));
  assert.equal(got.length, want.length);
  assert.deepEqual(got.slice(drawn), want.slice(drawn));
  got.slice(0, drawn).forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`, a = line.split(" "), b = want[i].split(" ");
    assert.equal(a.length, b.length, message);
    assert.ok(a.every((v, j) => v === b[j] || Math.abs(Number(v) - Number(b[j])) <= 3), message);
  });
});

test("a transform Sagebrush's Matplotlib can't draw by is refused by name, not dropped", () => {
  const out = run("-c", `
import matplotlib.pyplot as plt
f, (a, b) = plt.subplots(1, 2)
g = plt.figure()
for t in (g.transFigure, a.transData.inverted(), a.transData.inverted().inverted(), "axes"):
    for draw in (a.plot, a.scatter, a.text):
        try:
            draw([0.1], [0.2], transform=t) if draw != a.text else a.text(0.1, 0.2, "s", transform=t)
            print("drawn")
        except NotImplementedError as e:
            print(str(e).split(":")[0])
print(*a.get_xlim(), *a.get_ylim())`);
  assert.deepEqual(out.split("\n"), [...Array(12).fill("transform="), "0.0 1.0 0.0 1.0"]);
});

test("a legend's bbox_transform is taken where it says what bbox_to_anchor is by already, another refused by name", () => {
  const out = run("-c", `
import re
import matplotlib.pyplot as plt
def draw(whole, by):
    f, a = plt.subplots()
    a.plot([1, 2], label="l")
    kw = {} if by is None else {"bbox_transform": f.transFigure if by == "figure" else a.transAxes}
    (f if whole else a).legend(loc="center", bbox_to_anchor=(0.3, 0.6), **kw)
    return re.sub(r"sbclip[0-9]+", "", f._svg())
print(draw(False, "axes") == draw(False, None), draw(True, "figure") == draw(True, None))
for whole, by in ((False, "figure"), (True, "axes")):
    try:
        draw(whole, by)
    except NotImplementedError as e:
        print(str(e).split(" not ")[0])`);
  assert.deepEqual(out.split("\n"), ["True True", "legend(): bbox_transform", "legend(): bbox_transform"]);
});

test("a 3-D plot takes transform= where it is its Axes' transData; another is refused by name, not dropped", () => {
  const out = run("-c", `
import re
import matplotlib.pyplot as plt
from matplotlib.transforms import IdentityTransform
def svg(a):
    return re.sub(r"sbclip[0-9]+", "", a.figure._svg())
def draw(name, by=None, later=False):
    a = plt.figure().add_subplot(projection="3d")
    before = svg(a)
    t = {"axes": a.transAxes, "pixels": IdentityTransform()}.get(by, a.transData)
    try:
        got = getattr(a, name)([1, 2], [1, 2], [1, 2], **({} if by is None or later else {"transform": t}))
        if later:
            got[0].set_transform(t)
    except NotImplementedError as e:
        return str(e).split(":")[0], later or svg(a) == before
    return svg(a)
for name in ("plot", "scatter"):
    print(draw(name, "data") == draw(name), draw(name, "axes"), draw(name, "pixels"))
print(draw("plot", "data", True) == draw("plot"), draw("plot", "axes", True))`);
  assert.deepEqual(out.split("\n"), [
    "True ('transform=', True) ('transform=', True)",
    "True ('transform=', True) ('transform=', True)",
    "True ('transform=', True)",
  ]);
});
