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

test("a short arrow (ends 1e-13 apart in data) keeps its head; coincident ends with 'simple' draw nothing to see", () => {
  // (Matplotlib 3.11.1: the short arrow a shaft and a head; the 'simple' one every vertex at the point)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
f = plt.figure(figsize=(4, 3))
ax = f.add_axes([0, 0, 1, 1])
ax.annotate("", xy=(.2, .8), xytext=(.2 + 1e-13, .8), arrowprops=dict(arrowstyle="->", shrinkA=0, shrinkB=0))
print(len(re.findall(r'<path d="M[^"]*"[^>]*stroke-linecap="round"', f._svg(background=False))))
f = plt.figure(figsize=(4, 3))
ax = f.add_axes([0, 0, 1, 1])
ax.annotate("", xy=(.2, .8), xytext=(.2, .8), xycoords="figure fraction", textcoords="data", arrowprops=dict(arrowstyle="simple"))
print(re.findall(r'<path d="(M[^"]*)"[^>]*fill="#', f._svg(background=False)))`]);
  assert.equal(out, "2\n['M80 60Q80 60 80 60Z']\n");
});

test("top-only tick labels: turned by labelrotation, under the title, minor ones too, a top colorbar's, the offset text kept", () => {
  // (Matplotlib 3.11.1: the label turned 45 degrees; the title clear above the labels; a minor label at (0.5, 1) and
  // drawn; a top colorbar's labeltop label drawn; '+1e8' drawn)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots()
ax.set_xticks([.5], ["ProbeTick"])
ax.tick_params(labeltop=True, labelbottom=False, labelrotation=45)
print(len(re.findall(r'<text[^>]*rotate\\(-45 [^)]*\\)[^>]*>ProbeTick<', fig._svg())))
fig, ax = plt.subplots()
ax.set_xticks([.5], ["Wide tick same x"])
ax.tick_params(labeltop=True, labelbottom=False)
ax.set_title("Wide title same x")
s = fig._svg()
ly = float(re.search(r'<text[^>]*y="([0-9.]+)"[^>]*>Wide tick same x<', s).group(1))
ty = float(re.search(r'<text[^>]*y="([0-9.]+)"[^>]*>Wide title same x<', s).group(1))
ts, tts = 10 / 0.72, 12 / 0.72
print(ty + 0.24 * tts < ly - 0.76 * ts)
fig, ax = plt.subplots()
ax.set_xticks([.5], ["ProbeTick"], minor=True)
ax.tick_params(which="minor", labeltop=True, labelbottom=False)
print(">ProbeTick<" in fig._svg(), [tuple(float(v) for v in t.get_position()) for t in ax.get_xticklabels(minor=True)])
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow([[0, 1]]), location="top", ticks=[.5])
cb.ax.set_xticklabels(["Midpoint"])
cb.ax.tick_params(labeltop=True, labelbottom=False)
print(">Midpoint<" in fig._svg())
fig, ax = plt.subplots()
ax.set_xlim(1e8, 1e8 + 2)
ax.set_xticks([1e8, 1e8 + 1, 1e8 + 2])
ax.tick_params(labeltop=True, labelbottom=False)
print(">+1e8<" in fig._svg())`]);
  assert.equal(out, "1\nTrue\nTrue [(0.5, 1.0)]\nTrue\nTrue\n");
});

test("a 512-color colorbar has a cell per color (a transparent one kept); in_layout=np.False_ is excluded from a tight box", () => {
  // (Matplotlib 3.11.1: the colorbar's face alphas [0, 1]; the tight SVG as wide as without the text)
  const out = run(["-c", `import matplotlib.pyplot as plt, numpy as np, base64, zlib, struct, io, re
from matplotlib.colors import ListedColormap
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow([[0, 1]], cmap=ListedColormap(["red", "#ff000000"] + ["red"] * 510)))
png = base64.b64decode(cb.ax._prims[0].href.split(",", 1)[1])
w, h = struct.unpack(">II", png[16:24])
i, idat = 8, b""
while i < len(png):
    n, k = struct.unpack(">I", png[i:i + 4])[0], png[i + 4:i + 8]
    idat += png[i + 8:i + 8 + n] if k == b"IDAT" else b""
    i += 12 + n
raw = zlib.decompress(idat)
print(h, sorted(set(raw[r * (4 * w + 1) + 4] for r in range(h))))
def width(**kw):
    fig, ax = plt.subplots()
    if kw:
        ax.text(2, .5, "ProbeText", **kw)
    b = io.StringIO()
    fig.savefig(b, format="svg", bbox_inches="tight")
    return re.search(r'viewBox="[-0-9.]+ [-0-9.]+ ([0-9.]+)', b.getvalue()).group(1)
print(width() == width(in_layout=np.bool_(False)))`]);
  assert.equal(out, "512 [0, 255]\nTrue\n");
});

test("final review: a top colorbar's bottom labels, a 2e-16 arrow's head, a turned label's title on the canvas, the offset text inside it, minor labels under the title, a top colorbar's turned labels", () => {
  // (Matplotlib 3.11.1: labelbottom=True on a top colorbar draws the label below the bar (bar bottom 113.04 px from
  // the top, label box to 137.1); an arrow 2e-16 long has its head; the title of a 45-degree top label 'initial
  // fitting' at most 5 px from the top, on the canvas; '+1e8' with top-only labels in the canvas (box 5.9 to 19.8 px
  // up); a minor top label under the title; a top colorbar's labelrotation=45 turned)
  const out = run(["-c", `import matplotlib.pyplot as plt, re
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow([[0, 1]]), location="top", ticks=[.5])
cb.ax.set_xticklabels(["Midpoint"])
cb.ax.tick_params(labeltop=False, labelbottom=True)
s = fig._svg()
x, y, w, h = (float(v) for v in re.findall(r'data-box="([^"]*)"', s)[-1].split())
print([y + h < float(v) < 140 for v in re.findall(r'<text[^>]*y="([0-9.]+)"[^>]*>Midpoint<', s)])
f = plt.figure(figsize=(4, 3))
ax = f.add_axes([0, 0, 1, 1])
ax.annotate("", xy=(.2, .8), xytext=(.2 + 2e-16, .8), arrowprops=dict(arrowstyle="->", shrinkA=0, shrinkB=0))
print(len(re.findall(r'<path d="M[^"]*"[^>]*stroke-linecap="round"', f._svg(background=False))))
fig = plt.figure()
ax = fig.add_axes([.125, .15, .775, .63])
ax.set_xticks([.5], ["initial fitting"])
ax.tick_params(labeltop=True, labelbottom=False, labelrotation=45)
ax.set_title("Model title")
print(float(re.search(r'<text[^>]*y="([-0-9.]+)"[^>]*>Model title<', fig._svg()).group(1)) - 12 * 0.76 / 0.72 > 0)
fig, ax = plt.subplots()
ax.set_position([.125, .05, .775, .75])
ax.set_xlim(1e8, 1e8 + 2)
ax.set_xticks([1e8, 1e8 + 1, 1e8 + 2])
ax.tick_params(labeltop=True, labelbottom=False)
print(float(re.search(r'<text[^>]*y="([-0-9.]+)"[^>]*>\\+1e8<', fig._svg()).group(1)) < 480)
fig, ax = plt.subplots()
ax.set_xticks([.5], ["Long centered tick"], minor=True)
ax.tick_params(which="minor", labeltop=True, labelbottom=False)
ax.set_title("Centered title")
s = fig._svg()
ly = float(re.search(r'<text[^>]*y="([-0-9.]+)"[^>]*>Long centered tick<', s).group(1))
ty = float(re.search(r'<text[^>]*y="([-0-9.]+)"[^>]*>Centered title<', s).group(1))
print(ty + 0.24 * 12 / 0.72 < ly - 0.76 * 10 / 0.72, ty - 0.76 * 12 / 0.72 > 0)
fig, ax = plt.subplots()
cb = fig.colorbar(ax.imshow([[0, 1]]), location="top", ticks=[.5])
cb.ax.set_xticklabels(["Midpoint"])
cb.ax.tick_params(labeltop=True, labelbottom=False, labelrotation=45)
print(len(re.findall(r'<text[^>]*rotate\\(-45 [^)]*\\)[^>]*>Midpoint<', fig._svg())))`]);
  assert.equal(out, "[True]\n2\nTrue\nTrue\nTrue True\n1\n");
});
