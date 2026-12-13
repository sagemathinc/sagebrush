import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The default colorbar (on the right), drawn as Matplotlib 3.11.1 draws it (CPython 3.14.10, NumPy 2.5.1): the bar and
// its Axes' image in the boxes Matplotlib's make_axes geometry gives them, at the default size and on a 4x3-inch figure
// (#5043, whose labels ran past the canvas).
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("a colorbar on the right is drawn in Matplotlib's boxes, the image's and the bar's (wide, square-ish, tall; two sizes)", () => {
  // (Matplotlib's ax.get_window_extent() and cb.ax.get_window_extent(), rounded: x, y from the top, width, height, in px)
  const expected = "None (1, 8) [80, 218, 397, 50] [502, 58, 18, 370]\nNone (2, 3) [80, 110, 397, 265] [502, 58, 18, 370]\nNone (8, 1) [431, 58, 46, 370] [502, 58, 18, 370]\n(4, 3) (1, 8) [50, 136, 248, 31] [314, 36, 12, 231]\n(4, 3) (2, 3) [50, 69, 248, 165] [314, 36, 12, 231]\n(4, 3) (8, 1) [269, 36, 29, 231] [314, 36, 12, 231]\n";
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
for figsize in [None, (4, 3)]:
    for shape in [(1, 8), (2, 3), (8, 1)]:
        fig, ax = plt.subplots(figsize=figsize)
        fig.colorbar(ax.imshow(np.arange(np.prod(shape)).reshape(shape)))
        print(figsize, shape, *[[round(float(v)) for v in re.findall(r'(?:x|y|width|height)="([^"]*)"', m)[:4]] for m in re.findall(r"<image[^>]*>", fig._svg())])
        plt.close(fig)`]);
  assert.equal(out, expected);
});

test("a colorbar's tick labels on a 4x3-inch figure start right of its bar and end inside the canvas, as Matplotlib's", () => {
  // (Matplotlib's labels from x=334.77 to 361.77 of 400; its bar 313.50-325.05: Sagebrush's start at the bar's edge and
  // pad, 6 px, and the widest, '100', fits)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots(figsize=(4, 3))
fig.colorbar(ax.imshow([[0, 100], [100, 0]], aspect="auto"))
s = fig._svg()
bar = [float(v) for v in re.findall(r'(?:x|width)="([^"]*)"', re.findall(r"<image[^>]*>", s)[1])[:2]]
xs = [float(x) for x in re.findall(r'<text x="([^"]*)"[^>]*text-anchor="start"[^>]*>[\\d.]+</text>', s)]
print(round(bar[0], 2), round(bar[0] + bar[1], 2), len(xs) > 0 and all(round(x - (bar[0] + bar[1]), 2) == 6 for x in xs), max(xs) + 27 <= 400)`]);
  assert.equal(out, "313.5 325.05 True True\n");
});

test("colorbar geometry is Matplotlib's: set_position on the parent or the bar, a subplot row, use_gridspec, panchor, extendfrac", () => {
  const TEST = __dirname + "/../../test/";
  assert.equal(run([TEST + "mpl_colorbar_geometry_cases.py"]), "1a parent set_position ([0.2, 0.2, 0.5, 0.5], [0.7838, 0.11, 0.0289, 0.77])\n1b cax set_position ([0.125, 0.2194, 0.62, 0.5511], [0.7, 0.2, 0.0225, 0.6])\n2 row [[0.125, 0.11, 0.2818, 0.77], [0.5477, 0.11, 0.3523, 0.77]]\n3 default ([0.2, 0.2867, 0.48, 0.4267], [0.71, 0.2, 0.0225, 0.6])\n3 gridspec False ([0.2, 0.2333, 0.6, 0.5333], [0.7837, 0.11, 0.0289, 0.77])\n3 gridspec True ([0.2, 0.2867, 0.48, 0.4267], [0.71, 0.2, 0.0225, 0.6])\n4 short [0.0, 100.0]\n5 panchor False [0.5488, 0.11, 0.0722, 0.77]\n6 extendfrac [0.7838, 0.2062, 0.0289, 0.4813]\n");
});

test("those colorbars are drawn in Matplotlib's boxes, and a short bar has Matplotlib's two ticks", () => {
  // (Matplotlib 3.11.1's get_window_extent() boxes, x, y from the top, width, height in px, rounded to 0.1, each
  // compared within 0.2; the image boxes in the order the program lists its Axes)
  const want = "1a [[80.0, 90.0, 200.0, 150.0], [313.5, 36.0, 11.6, 231.0]]\n1b [[50.0, 68.8, 248.0, 165.3], [280.0, 60.0, 9.0, 180.0]]\n2 [[80.0, 57.6, 180.4, 369.6], [271.6, 57.6, 18.5, 369.6], [350.5, 57.6, 225.5, 369.6]]\n3 [[80.0, 70.0, 240.0, 160.0], [313.5, 36.0, 11.5, 231.0]]\n4 ['0', '100']\n5 [[219.5, 36.0, 28.9, 231.0], [313.5, 36.0, 11.6, 231.0], [260.8, 36.0, 11.6, 231.0]]\n6 [[50.0, 68.8, 248.0, 165.3], [313.5, 93.8, 11.6, 144.4]]\n7 [[50.0, 36.0, 198.4, 231.0], [313.5, 36.0, 11.6, 231.0], [260.8, 36.0, 11.6, 231.0]]\n8 [[50.0, 36.0, 310.0, 231.0], [313.5, 36.0, 11.5, 231.0]]\n9 [[50.0, 68.8, 248.0, 165.3], [313.5, 93.8, 11.6, 144.4]]\n10 [[50.0, 68.8, 248.0, 165.3], [313.5, 36.9, 11.6, 229.2]]\n".trim().split("\n");
  const out = run([__dirname + "/../../test/mpl_colorbar_geometry_drawn.py"]);
  const got = out.trim().split("\n");
  assert.equal(got.length, want.length);
  const parse = (l: string) => { const [k, ...r] = l.split(" "); return [k, JSON.parse(r.join(" ").replace(/'/g, '"'))] as [string, any]; };
  got.forEach((l, i) => {
    const [k, g] = parse(l), [, w] = parse(want[i]);
    if (k === "4") return assert.deepEqual(g, w);
    const sorted = (bs: number[][]) => [...bs].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const [gs, ws] = [sorted(g), sorted(w)];
    assert.equal(gs.length, ws.length, k);
    gs.forEach((b, j) => b.forEach((v, n) => assert.ok(Math.abs(v - ws[j][n]) <= 0.2, `${k}: ${JSON.stringify(b)} vs ${JSON.stringify(ws[j])}`)));
  });
});

test("a contour set's colorbar with extendfrac='auto' gives each extension one band's length, drawn where Matplotlib draws it", () => {
  // (Matplotlib 3.11.1's cb.ax.get_window_extent() on 4x3-inch figures, x, y from the top, width, height in px: 2 bands
  // on the right, 4 on the left, 2 below; each compared within 0.2)
  const want: Record<string, number[]> = {
    right: [313.5, 93.8, 11.6, 115.5],
    left: [84.9, 74.5, 11.6, 154.0],
    bottom: [127.5, 232.3, 155.0, 15.5],
  };
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, re
x = np.linspace(0, 1, 5)
z = np.add.outer(x, x)
for loc, levels in (("right", [0.5, 1, 1.5]), ("left", [0, .5, 1, 1.5, 2]), ("bottom", [0.5, 1, 1.5])):
    fig, ax = plt.subplots(figsize=(4, 3))
    fig.colorbar(ax.contourf(x, x, z, levels=levels, extend="both"), location=loc, extendfrac="auto")
    s = fig._svg()
    box = re.findall(r'<g class="sb-panel"[^>]*data-box="([^"]*)"', s)[-1]
    # (the two extension tips, triangles on the strip's ends: each one's length along the bar)
    tips = []
    for d in re.findall(r'<path d="(M[-0-9.]+ [-0-9.]+L[-0-9.]+ [-0-9.]+L[-0-9.]+ [-0-9.]+Z)"', s[s.rfind("sb-panel"):]):
        v = [float(t) for t in re.findall(r"[-0-9.]+", d)]
        tips.append(abs(v[3] - v[1]) if loc in ("right", "left") else abs(v[2] - v[0]))
    print(loc, " ".join(box.split()), "|", " ".join("%.2f" % t for t in tips))
    plt.close(fig)`]);
  // (Matplotlib's extension patches: each one band's length, 57.75, 38.5 and 77.5 px)
  const tips: Record<string, number> = { right: 57.75, left: 38.5, bottom: 77.5 };
  for (const line of out.trim().split("\n")) {
    const [head, tail] = line.split(" | ");
    const [loc, ...vs] = head.split(" ");
    assert.equal(vs.length, 4, `${loc}: a box of four values, ${vs}`);
    vs.map(Number).forEach((v, i) => assert.ok(Math.abs(v - want[loc][i]) <= 0.2, `${loc}: ${vs} vs ${want[loc]}`));
    const ts = (tail || "").split(" ").filter((t) => t).map(Number);
    assert.equal(ts.length, 2, `${loc}: two tips, ${tail}`);
    ts.forEach((t) => assert.ok(Math.abs(t - tips[loc]) <= 0.2, `${loc}: tip ${t} vs ${tips[loc]}`));
  }
  assert.equal(out.trim().split("\n").length, 3);
});
