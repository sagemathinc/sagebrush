import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// A colorbar's extend= (test/mpl_colorbar_extend_cases.py), against what Matplotlib 3.11.1 printed for the same program
// (CPython 3.14.10, NumPy 2.5.1): cb.extend, the colorbar Axes' position once drawn, the error for an unknown value.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "neither ['neither', [0.7838, 0.11, 0.0289, 0.77]]\nboth, LogNorm ['both', [0.7838, 0.145, 0.0289, 0.7]]\nmin ['min', [0.7838, 0.1467, 0.0289, 0.7333]]\nmax ['max', [0.7838, 0.11, 0.0289, 0.7333]]\nmax, horizontal ['max', [0.125, 0.1738, 0.7381, 0.0517]]\nboth, top ['both', [0.1602, 0.7645, 0.7045, 0.0517]]\nboth, left ['both', [0.2124, 0.145, 0.0289, 0.7]]\nunknown \"ValueError: 'bogus' is not a valid value for extend. Supported values are 'neither', 'both', 'min', 'max'\"\ncontourf extend=both ['both', [0.7838, 0.145, 0.0289, 0.7]]\ncontourf extend=min, colorbar extend=neither ['min', [0.7838, 0.1467, 0.0289, 0.7333]]\ncontourf's extend 'max'\nextend='' \"ValueError: '' is not a valid value for extend. Supported values are 'neither', 'both', 'min', 'max'\"\nextend=0 \"ValueError: 0 is not a valid value for extend. Supported values are 'neither', 'both', 'min', 'max'\"\nextend=False \"ValueError: False is not a valid value for extend. Supported values are 'neither', 'both', 'min', 'max'\"\nextend=[] \"TypeError: cannot use 'list' as a dict key (unhashable type: 'list')\"\nextend=None 'neither'\ncontourf extend='' ''\nexplicit cax, both [0.82, 0.2273, 0.04, 0.5455]\ninverted, max: its room at the bottom [0.2124, 0.1467, 0.0289, 0.7333]\nLogNorm, format= and extend='both' [['0.1', '1', '10', '100', '1000', '10000'], [0.7838, 0.145, 0.0289, 0.7]]\na contour set's extend over extend='ignored' 'min'\na contour set's extend over extend=[] 'min'\n";

test("a colorbar's extend= is Matplotlib's: cb.extend, its Axes shortened for each extension", () => {
  assert.equal(run([TEST + "mpl_colorbar_extend_cases.py"]), expected);
});

test("a colorbar's extension triangles are drawn where Matplotlib draws them, in the colormap's end colors", () => {
  // (Matplotlib's cb._extend_patches: three vertices each, in px from the top left, and the face color)
  const want: Record<string, [number[][], string][]> = {
    "max horizontal": [[[[552.4, 396.6], [576.0, 384.2], [552.4, 371.8]], "#fde725"]],
    "both top": [[[[102.5, 113.0], [80.0, 100.6], [102.5, 88.2]], "#440154"], [[[553.5, 113.0], [576.0, 100.6], [553.5, 88.2]], "#fde725"]],
    "both left": [[[[135.9, 410.4], [145.2, 427.2], [154.4, 410.4]], "#440154"], [[[135.9, 74.4], [145.2, 57.6], [154.4, 74.4]], "#fde725"]],
  };
  const out = run(["-c", `import matplotlib.pyplot as plt, re, json
cases = {"max horizontal": {"extend": "max", "orientation": "horizontal"}, "both top": {"extend": "both", "location": "top"},
         "both left": {"extend": "both", "location": "left"}}
res = {}
for name, kw in cases.items():
    fig, ax = plt.subplots()
    fig.colorbar(ax.imshow([[0, 10]]), **kw)
    res[name] = [[[[float(v) for v in xy.split()] for xy in d.split("L")], c] for d, c in re.findall(r'<path d="M([\\d. ]+L[\\d. ]+L[\\d. ]+)Z" fill="(#[0-9a-f]{6})"/>', fig._svg())]
    plt.close(fig)
print(json.dumps(res))`]);
  const got = JSON.parse(out) as Record<string, [number[][], string][]>;
  for (const [name, tips] of Object.entries(want)) {
    assert.equal(got[name].length, tips.length, name);
    tips.forEach(([pts, color], i) => {
      assert.equal(got[name][i][1], color, name);
      pts.forEach((p, j) => p.forEach((v, k) => assert.ok(Math.abs(got[name][i][0][j][k] - v) <= 0.2, `${name} ${got[name][i][0][j]} vs ${p}`)));
    });
  }
});

test("a colorbar's extension colors, opacity and ends are Matplotlib's: contour colors, alpha, inverted and moved views", () => {
  // (Matplotlib 3.11.1's cb._extend_patches on a left colorbar: face color, its alpha, and the vertices' y in px from
  // the top, lower patch first)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
from matplotlib.colors import ListedColormap, LogNorm
def tips(fig):
    return [(c, float(o) if o else 1.0, [round(float(v.split()[1]), 1) for v in d.split("L")]) for d, c, o in
            re.findall(r'<path d="M([\\d. ]+L[\\d. ]+L[\\d. ]+)Z" fill="(#[0-9a-f]{6})"(?: fill-opacity="([\\d.]+)")?/>', fig._svg())]
def run(label, make, setup=lambda cb: None, **kw):
    plt.close("all")
    fig, ax = plt.subplots()
    cb = fig.colorbar(make(ax), location="left", **kw)
    setup(cb)
    print(label, tips(fig))
run("named", lambda ax: ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], colors=["red", "green"], extend="both"))
run("four", lambda ax: ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], colors=["#ff0000", "#008000", "#0000ff", "#ffff00"], extend="both"))
run("alpha", lambda ax: ax.imshow([[0, 10]], alpha=.25), extend="both")
run("contour alpha", lambda ax: ax.contourf([[0, 1], [2, 3]], alpha=.25, extend="both"))
run("listed", lambda ax: ax.imshow([[0, 10]], cmap=ListedColormap([(0, 0, 1, .5), (1, 0, 0, .3)])), extend="both")
plt.rcParams["image.cmap"] = "gray"
fig, ax = plt.subplots()
cs = ax.contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], extend="both")
plt.rcParams["image.cmap"] = "viridis"
fig.colorbar(cs, location="left")
print("made gray", tips(fig))
run("inverted", lambda ax: ax.imshow([[0, 10]]), lambda cb: cb.ax.invert_yaxis(), extend="max")
run("ylim", lambda ax: ax.imshow([[0, 10]]), lambda cb: cb.ax.set_ylim(-5, 15), extend="both")
run("wide log", lambda ax: ax.imshow([[1e-160, 1e150]], norm=LogNorm(1e-160, 1e150)), extend="min")`]);
  const both = "[410.4, 427.2, 410.4]), (";
  assert.equal(out, [
    "named [('#ff0000', 1.0, " + both + "'#008000', 1.0, [74.4, 57.6, 74.4])]",
    "four [('#ff0000', 1.0, " + both + "'#ffff00', 1.0, [74.4, 57.6, 74.4])]",
    "alpha [('#440154', 0.25, " + both + "'#fde725', 0.25, [74.4, 57.6, 74.4])]",
    "contour alpha [('#440154', 0.25, " + both + "'#fde725', 0.25, [74.4, 57.6, 74.4])]",
    "listed [('#0000ff', 0.5, " + both + "'#ff0000', 0.3, [74.4, 57.6, 74.4])]",
    "made gray [('#000000', 1.0, " + both + "'#ffffff', 1.0, [74.4, 57.6, 74.4])]",
    "inverted [('#fde725', 1.0, [409.6, 427.2, 409.6])]",
    "ylim [('#440154', 1.0, " + both + "'#fde725', 1.0, [74.4, 57.6, 74.4])]",
    "wide log [('#440154', 1.0, [409.6, 427.2, 409.6])]",
  ].join("\n") + "\n");
});

test("an explicit cax with extend='both' is shortened and its triangles fit in the box given, as Matplotlib's", () => {
  // (Matplotlib's: the strip from 109.1 to 370.9 px from the top, the apexes at 96 and 384, the box's edges)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots()
cax = fig.add_axes([.82, .2, .04, .6])
fig.colorbar(ax.imshow([[0, 10]]), cax=cax, extend="both")
s = fig._svg()
y, h = [float(v) for v in re.findall(r'y="([^"]*)" width="[^"]*" height="([^"]*)"', re.findall(r"<image[^>]*>", s)[1])[0]]
apex = [float(d.split("L")[1].split()[1]) for d in re.findall(r'<path d="M([\\d. ]+L[\\d. ]+L[\\d. ]+)Z" fill="#', s)]
print(round(y, 1), round(y + h, 1), apex)`]);
  assert.equal(out, "109.1 370.9 [384.0, 96.0]\n");
});

test("a colorbar's extensions: an artist's alpha over the colormap's, a subplot cax, an inverted right bar, iterator colors", () => {
  // (Matplotlib 3.11.1: both tips at opacity 0.25 when the artist has alpha=.25 (its colormap's own alpha replaced, a
  // scatter's too); a subplot used as cax keeps its apexes at 57.6 and 427.2 px, its box's edges; an inverted bar's
  // 'max' tip has its room at the bottom: its strip from 57.6 to 409.6 px, the apex at 427.2, inside the bar's
  // unextended box; colors given as an iterator are drawn)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
from matplotlib.colors import ListedColormap
def tips(fig):
    return [(float(o) if o else 1.0, [round(float(v.split()[1]), 1) for v in d.split("L")]) for d, o in
            re.findall(r'<path d="M([\\d. ]+L[\\d. ]+L[\\d. ]+)Z" fill="#[0-9a-f]{6}"(?: fill-opacity="([\\d.]+)")?/>', fig._svg())]
fig, ax = plt.subplots()
fig.colorbar(ax.imshow([[0, 10]], cmap=ListedColormap([(0, 0, 1, .5), (1, 0, 0, .3)]), alpha=.25), extend="both", location="left")
print([o for o, _ in tips(fig)])
fig, ax = plt.subplots()
fig.colorbar(ax.scatter([0, 1], [0, 1], c=[0, 10], alpha=.25), extend="both", location="left")
print([o for o, _ in tips(fig)])
fig, (ax, cax) = plt.subplots(1, 2)
fig.subplots_adjust(wspace=.35)
fig.colorbar(ax.imshow([[0, 10]]), cax=cax, extend="both")
print([ys[1] for _, ys in tips(fig)])
fig, ax = plt.subplots()
plain = re.findall(r'<image[^>]*?y="([^"]*)" width="[^"]*" height="([^"]*)"', (lambda f: (f.colorbar(ax.imshow([[0, 10]])), f._svg())[1])(fig))[1]
bottom = float(plain[0]) + float(plain[1])
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow([[0, 10]]), extend="max")
cb.ax.invert_yaxis()
y, h = [float(v) for v in re.findall(r'<image[^>]*?y="([^"]*)" width="[^"]*" height="([^"]*)"', fig._svg())[1]]
apex = tips(fig)[0][1][1]
print(round(y, 1) == 57.6 and round(y + h, 1) == 409.6, round(apex, 1) == 427.2 and apex <= bottom)
cs = plt.subplots()[1].contourf([[0, 1], [2, 3]], levels=[.5, 1.5, 2.5], colors=iter(["#ff0000", "#008000"]))
print(type(cs).__name__)`]);
  assert.equal(out, "[0.25, 0.25]\n[0.25, 0.25]\n[427.2, 57.6]\nTrue True\nContourSet\n");
});

test("a colorbar's extensions keep a small alpha (0.004), as Matplotlib's, not rounded to 0", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots()
fig.colorbar(ax.scatter([0, 1], [0, 1], c=[0, 10], alpha=.004), location="left", extend="both")
print(re.findall(r'fill="#[0-9a-f]{6}" fill-opacity="([^"]*)"/>', fig._svg()))`]);
  assert.equal(out, "['0.004', '0.004']\n");
});
