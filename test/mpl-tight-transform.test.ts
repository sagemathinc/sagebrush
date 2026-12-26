import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TEST = join(__dirname, "..", "..", "test");
const run = (...args: string[]) => execFileSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), ...args], { encoding: "utf8" }).trimEnd().split("\n");

// Each line is Matplotlib 3.11.1's for the same program (CPython 3.14.10, NumPy 2.5.1): the size of the PNG and the box of
// the red ink, within 4 pixels at 100 dpi and 6 at 150 (a tight box is measured here from the ink, there from the texts'
// lines and the lines' ends); with the Axes' frame 9 and 14, as its tick labels are 3 to 4 closer to it here.
test("what is given transform= is where Matplotlib puts it in a tight save, the first and later ones, at any dpi", () => {
  const got = run(join(TEST, "mpl_tight_transform_cases.py"));
  const want = readFileSync(join(TEST, "mpl_tight_transform_cases.out"), "utf8").trimEnd().split("\n");
  assert.equal(got.length, want.length);
  got.forEach((line, i) => {
    const message = `${line}\nMatplotlib: ${want[i]}`;
    const a = line.split(" | "), b = want[i].split(" | ");
    assert.equal(a.length, b.length, message);
    a.forEach((part, j) => {
      const within = part.startsWith("tight 150 ") ? (line.startsWith("frame") ? 14 : 6) : line.startsWith("frame") ? 9 : 4;
      const u = part.split(" "), v = b[j].split(" ");
      assert.equal(u.length, v.length, message);
      u.forEach((w, k) => assert.ok(w === v[k] || Math.abs(Number(w) - Number(v[k])) <= within, message));
    });
    // (the same picture each time it is saved tight at one dpi)
    const again = a.filter((part) => /^tight (?!150 )/.test(part));
    assert.ok(again.every((part) => part === again[0]), line);
  });
});

// (the twin's autoscale still pending when it is first shown: the x limits set, before there is a twin)
test("a notebook shows a line placed by a twin's data the first time, as an SVG and as a PNG", () => {
  const got = run("-c", [
    "import matplotlib.pyplot as plt",
    "def figure():",
    "    f, a = plt.subplots(); a.set_xlim(0, 4); a.set_ylim(0, 4); b = a.twinx(); b.plot([1, 3], [10, 30])",
    "    a.plot([1, 3], [25, 15], transform=b.transData, color='red'); return f",
    "f, g = figure(), figure()",
    "import re",
    "same = lambda s: re.sub(r'sbclip[0-9]+', '', s)",
    "print(same(f._sagebrush_svg_()) == same(f._sagebrush_svg_()), g._sagebrush_png_(2)[0] == g._sagebrush_png_(2)[0])",
    "import io, numpy as np",
    "p = np.asarray(plt.imread(io.BytesIO(figure()._sagebrush_png_(1)[0])))",
    "print(((p[:, :, 0] > .8) & (p[:, :, 1] < .3)).sum() > 200)",
  ].join("\n"));
  assert.deepEqual(got, ["True True", "True"]);
});

test("a tight SVG and an animation's frame count the figure's pixels at their own dpi", () => {
  const got = run("-c", [
    "import io, re, matplotlib.pyplot as plt",
    "from matplotlib.transforms import IdentityTransform",
    "f = plt.figure(figsize=(4, 4), dpi=200); a = f.add_axes([.2, .2, .6, .6]); a.set_axis_off()",
    "a.plot([180, 200], [180, 180], color='red', transform=IdentityTransform(), clip_on=False)",
    "at = lambda s: [round(float(v), 1) for v in re.search(r'<path d=\"M([\\d.]+) ([\\d.]+)[^>]*stroke=\"red\"', s).groups()]",
    "print(at(f._frame()[0]))",
    "b = io.StringIO(); f.savefig(b, format='svg', bbox_inches='tight', pad_inches=.1); s = b.getvalue()",
    "x, y, w, h = [float(v) for v in re.search(r'viewBox=\"([^\"]*)\"', s)[1].split()]; u, v = at(s)",
    "print(round((u - x) * .72), round((y + h - v) * .72))",
  ].join("\n"));
  assert.deepEqual(got, ["[90.0, 310.0]", "180 180"]);
});
