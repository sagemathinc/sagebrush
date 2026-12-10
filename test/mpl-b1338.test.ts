import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Matplotlib 3.11.1 (CPython 3.14.10, NumPy 2.5.1) printed the expected values below for the same programs: a
// colorbar keeps its colormap's and its image's transparency; top-only x tick labels are drawn above the Axes;
// text with in_layout=False stays out of a tight export; an annotation whose two ends coincide draws no head.
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("a colorbar's strip keeps the colormap's alpha (0x40: Matplotlib's 0.25098) and the image's alpha=0.5", () => {
  // (Matplotlib: cb.solids' face alphas [0.25098], its alpha 0.5; opaque by default)
  const out = run(["-c", `import matplotlib.pyplot as plt, base64, zlib, struct
from matplotlib.colors import ListedColormap
def alphas(cb):
    png = base64.b64decode(cb.ax._prims[0].href.split(",", 1)[1])
    w, h = struct.unpack(">II", png[16:24])
    i, idat = 8, b""
    while i < len(png):
        n, kind = struct.unpack(">I", png[i:i + 4])[0], png[i + 4:i + 8]
        if kind == b"IDAT":
            idat += png[i + 8:i + 8 + n]
        i += 12 + n
    raw = zlib.decompress(idat)
    return sorted(set(round(raw[r * (4 * w + 1) + 1 + 4 * c + 3] / 255, 5) for r in range(h) for c in range(w)))
for kw in ({"cmap": ListedColormap(["#ff00ff40", "#00ff8040"])}, {"alpha": 0.5}, {}):
    fig, ax = plt.subplots()
    print(alphas(fig.colorbar(ax.imshow([[0, 1]], **kw))))`]);
  assert.equal(out, "[0.25098]\n[0.50196]\n[1.0]\n");
});

test("labeltop=True, labelbottom=False: the tick label is at (0.5, 1) and drawn above the Axes", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots()
ax.set_xticks([.5], ["First"])
ax.tick_params(labeltop=True, labelbottom=False)
s = fig._svg()
print([(t.get_text(), tuple(float(v) for v in t.get_position())) for t in ax.get_xticklabels()])
top = float(re.search(r'<clipPath id="[^"]*"><rect x="[0-9.]+" y="([0-9.]+)"', s).group(1))
ys = [float(y) for y in re.findall(r'<text[^>]*y="([0-9.]+)"[^>]*>First<', s)]
print(len(ys) == 1 and ys[0] < top)`]);
  assert.equal(out, "[('First', (0.5, 1.0))]\nTrue\n");
});

test("bbox_inches='tight' leaves out text with in_layout=False (the same width as without it), not in_layout=True", () => {
  const out = run(["-c", `import matplotlib.pyplot as plt, io, re
def width(**kw):
    fig, ax = plt.subplots()
    if kw:
        ax.text(2, .5, "AuditText", **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg", bbox_inches="tight")
    plt.close(fig)
    return float(re.search(r'viewBox="[-0-9.]+ [-0-9.]+ ([0-9.]+)', b.getvalue()).group(1))
w0 = width()
print(width(in_layout=False) == w0, width(in_layout=True) > 1.5 * w0)`]);
  assert.equal(out, "True True\n");
});

test("an annotation whose ends coincide (figure fraction and data) is one zero-length path, no head", () => {
  // (Matplotlib: a single path, M 57.6 43.2 Q 57.6 43.2 57.6 43.2)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
for style in ("->", "<->", "-|>", "-"):
    fig = plt.figure(figsize=(4, 3))
    ax = fig.add_axes([0, 0, 1, 1])
    ax.annotate("", xy=(.2, .8), xytext=(.2, .8), xycoords="figure fraction", textcoords="data", arrowprops=dict(arrowstyle=style))
    print(style, re.findall(r'<path d="([^"]*)"[^>]*stroke-linecap="round"', fig._svg(background=False)))
    plt.close(fig)`]);
  assert.equal(out, "-> ['M80 60Q80 60 80 60']\n<-> ['M80 60Q80 60 80 60']\n-|> ['M80 60Q80 60 80 60']\n- ['M80 60Q80 60 80 60']\n");
});
