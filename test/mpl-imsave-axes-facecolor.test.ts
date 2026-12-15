import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Two course-track gaps (#13883 and #8649): matplotlib.image.imsave (and pyplot.imsave) and Axes.set_facecolor, as
// matplotlib 3.11.1 has them. Each imsave row is the PNG read back with imread, the values matplotlib's.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("imsave: a 2-D array through the colormap (its range, vmin/vmax, cmap, origin; NaN in it all transparent), colors as given, pyplot.imsave the same, a bad shape matplotlib's ValueError", () => {
  const d = mkdtempSync(join(tmpdir(), "imsave-"));
  const out = run([
    "import os, numpy as np, matplotlib.image as mpimg, matplotlib.pyplot as plt",
    `d = ${JSON.stringify(d)}`,
    "def rt(name, arr, **kw):",
    "    p = os.path.join(d, name); mpimg.imsave(p, arr, **kw); a = mpimg.imread(p)",
    "    return a.shape, str(a.dtype), [round(float(v), 4) for v in a[0, 0]], [round(float(v), 4) for v in a[-1, -1]], round(float(a.sum()), 3)",
    "print(rt('z.png', np.zeros((4, 5))))",
    "print(rt('g.png', np.arange(20.).reshape(4, 5)))",
    "print(rt('gr.png', np.arange(20.).reshape(4, 5), cmap='gray', vmin=0, vmax=40, origin='lower'))",
    "print(rt('nan.png', np.array([[0., np.nan], [1., 2.]])))",
    "print(rt('rgb.png', np.random.default_rng(0).random((3, 4, 3))))",
    "print(rt('u8.png', np.arange(48, dtype=np.uint8).reshape(3, 4, 4)))",
    "plt.imsave(os.path.join(d, 'p.png'), np.eye(3)); print(mpimg.imread(os.path.join(d, 'p.png')).shape)",
    "try: mpimg.imsave(os.path.join(d, 'x.png'), np.zeros((2, 2, 5)))",
    "except Exception as e: print(type(e).__name__, e)",
  ].join("\n"));
  assert.equal(out, [
    "((4, 5, 4), 'float32', [0.2667, 0.0039, 0.3294, 1.0], [0.2667, 0.0039, 0.3294, 1.0], 32.0)",
    "((4, 5, 4), 'float32', [0.2667, 0.0039, 0.3294, 1.0], [0.9922, 0.9059, 0.1412, 1.0], 45.831)",
    "((4, 5, 4), 'float32', [0.3765, 0.3765, 0.3765, 1.0], [0.098, 0.098, 0.098, 1.0], 34.2)",
    "((2, 2, 4), 'float32', [0.0, 0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], 0.0)",
    "((3, 4, 4), 'float32', [0.6353, 0.2667, 0.0392, 1.0], [0.7176, 0.5216, 0.3098, 1.0], 30.733)",
    "((3, 4, 4), 'float32', [0.0, 0.0039, 0.0078, 0.0118], [0.1725, 0.1765, 0.1804, 0.1843], 4.424)",
    "(3, 3, 4)",
    "ValueError Third dimension must be 3 or 4",
    "",
  ].join("\n"));
});

test("Axes.set_facecolor / get_facecolor: the background drawn, its RGBA read back, rcParams' axes.facecolor by default, an invalid color matplotlib's ValueError", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, ax = plt.subplots(); print(ax.get_facecolor())",
    "print(ax.set_facecolor('black'), ax.get_facecolor())",
    "print(re.findall(r'<rect[^>]*fill=\"(#000000)\"', fig._svg())[:1])",
    "ax.set_fc((0, 0, 1, .5)); print(ax.get_fc())",
    "try: ax.set_facecolor('notacolor')",
    "except ValueError: print('ValueError')",
  ].join("\n"));
  assert.equal(out, ["(1.0, 1.0, 1.0, 1.0)", "None (0.0, 0.0, 0.0, 1.0)", "['#000000']", "(0.0, 0.0, 1.0, 0.5)", "ValueError", ""].join("\n"));
});

test("TESTS review of #13885: float colors outside [0, 1] matplotlib's ValueError (not wrapped), a NaN pixel transparent; with explicit limits +inf the colormap's over color and -inf its under one, NaN transparent", () => {
  const d = mkdtempSync(join(tmpdir(), "imsave-"));
  const out = run("import os\nd = " + JSON.stringify(d) + "\nimport numpy as np, matplotlib.image as mpimg\nfor arr in (np.full((2, 2, 3), 1.2), np.full((2, 2, 4), -0.1), np.full((2, 2, 3), np.nan)):\n    try:\n        mpimg.imsave(os.path.join(d, 'x.png'), arr); print('ok', [round(float(v), 4) for v in mpimg.imread(os.path.join(d, 'x.png'))[0, 0]])\n    except Exception as e: print(type(e).__name__, e)\nmpimg.imsave(os.path.join(d, 'y.png'), np.array([[np.inf, -np.inf], [np.nan, 0.5]]), vmin=0, vmax=1)\na = mpimg.imread(os.path.join(d, 'y.png')); print([[round(float(v), 4) for v in a[i, j]] for i in range(2) for j in range(2)])\n");
  assert.equal(out, "ValueError Floating point image RGB values must be in the [0,1] range\nValueError Floating point image RGB values must be in the [0,1] range\nok [0.0, 0.0, 0.0, 0.0]\n[[0.9922, 0.9059, 0.1412, 1.0], [0.2667, 0.0039, 0.3294, 1.0], [0.0, 0.0, 0.0, 0.0], [0.1255, 0.5647, 0.549, 1.0]]\n");
});

test("Codex review of #13885: imsave checks everything before writing (RGB range with NaN beside, RGB dtypes, cmap names, origin, empty arrays, an extensionless path) and normalizes float32 in float32; +inf with automatic limits, equal limits with NaN; a binary file is PNG; Axes facecolor's default read as made, None its patch default", () => {
  // (each line matplotlib 3.11.1's output for the same program)
  const out = run("import io, os, numpy as np, matplotlib as mpl, matplotlib.image as mpimg, matplotlib.pyplot as plt\nfrom matplotlib.colors import ListedColormap\nd = \"/tmp/cx_\" + str(os.getpid()); os.makedirs(d, exist_ok=True)\ndef save(a, **kw):\n    p = os.path.join(d, \"o.png\")\n    try:\n        mpimg.imsave(p, a, **kw); r = (mpimg.imread(p) * 255).round().astype(int); return r.reshape(-1, 4).tolist()\n    except Exception as e: return type(e).__name__ + \": \" + str(e).split(\"\\n\")[0]\nprint(1, save(np.array([[[np.nan, 0., 0.], [1.2, 0., 0.]]])))\nprint(2, save(np.array([[[0, 1, 1]]])), save(np.array([[[True, False, True]]])))\nprint(3, save(np.array([[.2, .5, .8]], dtype=np.float32), cmap=ListedColormap(['red', 'blue'])))\nprint(4, save(np.array([[0., 1., np.inf]])))\nprint(5, save(np.array([[0., np.nan]]), vmin=0, vmax=0))\nprint(6, save(np.array([[0., 1.]]), cmap='virids'))\nprint(7, save(np.eye(2), origin='left'))\nprint(8, save(np.zeros((0, 2))))\nb = io.BytesIO(); plt.imsave(b, np.eye(2)); print(10, b.getvalue()[:4])\ntry: mpimg.imsave(os.path.join(d, \"noext\"), np.eye(2)); print(10, \"ok\")\nexcept ValueError as e: print(10, \"ValueError\", e)\nmpl.rcParams['axes.facecolor'] = 'C0'; fig, ax = plt.subplots(); mpl.rcParams['axes.prop_cycle'] = mpl.cycler(color=['red', 'blue']); print(11, [round(float(v), 4) for v in ax.get_fc()])\nmpl.rcdefaults(); mpl.rcParams['patch.facecolor'] = 'red'; fig, ax = plt.subplots(); ax.set_facecolor(None); print(12, [round(float(v), 4) for v in ax.get_fc()])\n");
  assert.equal(out, "1 ValueError: Floating point image RGB values must be in the [0,1] range\n2 ValueError: Image RGB array must be uint8 or floating point; found int64 ValueError: Image RGB array must be uint8 or floating point; found bool\n3 [[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255]]\n4 [[68, 1, 84, 255], [68, 1, 84, 255], [0, 0, 0, 0]]\n5 [[68, 1, 84, 255], [68, 1, 84, 255]]\n6 ValueError: 'virids' is not a valid value for cmap. Did you mean one of: 'viridis', 'viridis_r', 'cividis'?\n7 ValueError: 'left' is not a valid value for origin. Supported values are 'upper', 'lower'\n8 ValueError: cannot write empty image\n10 b'\\x89PNG'\n10 ValueError unknown file extension: \n11 [0.1216, 0.4667, 0.7059, 1.0]\n12 [1.0, 0.0, 0.0, 1.0]\n");
});

test("TESTS fix-check of #13885: a lower limit of -inf (np.log of a 0, or vmin=-inf) makes every pixel transparent, an upper one of +inf the finite values the first color; an empty RGB(A) array matplotlib's ValueError; a binary file named .dat written as PNG", () => {
  // (each line matplotlib 3.11.1's output for the same program)
  const out = run("import os, numpy as np, matplotlib.image as mpimg, matplotlib.pyplot as plt\nd = \"/tmp/cx2_\" + str(os.getpid()); os.makedirs(d, exist_ok=True)\ndef save(a, **kw):\n    p = os.path.join(d, \"o.png\")\n    try:\n        mpimg.imsave(p, a, **kw); r = (mpimg.imread(p) * 255).round().astype(int); return r.reshape(-1, 4).tolist()\n    except Exception as e: return type(e).__name__ + \": \" + str(e).split(\"\\n\")[0]\nwith np.errstate(divide='ignore'):\n    print(1, save(np.log(np.array([[0., 1., 2., 4.]]))))\nprint(2, save(np.array([[0., 1., 2.]]), vmin=-np.inf))\nprint(3, save(np.array([[0., 1., 2.]]), vmax=np.inf))\nprint(4, save(np.zeros((0, 2, 3))), save(np.zeros((0, 2, 4))))\np = os.path.join(d, \"data.dat\")\nwith open(p, \"wb\") as f:\n    plt.imsave(f, np.eye(2))\nprint(5, open(p, \"rb\").read()[:4], mpimg.imread(p, format=\"png\").shape)\n");
  assert.equal(out, "1 [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]\n2 [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]\n3 [[68, 1, 84, 255], [68, 1, 84, 255], [68, 1, 84, 255]]\n4 ValueError: zero-size array to reduction operation maximum which has no identity ValueError: zero-size array to reduction operation maximum which has no identity\n5 b'\\x89PNG' (2, 2, 4)\n");
});

test("TESTS fix-check of #13885: both limits -inf (an all -inf array, vmin=vmax=-inf) are equal limits, every value the first color, as matplotlib's", () => {
  const out = run("import os, numpy as np, matplotlib.image as mpimg\nd = \"/tmp/cx3_\" + str(os.getpid()); os.makedirs(d, exist_ok=True)\ndef save(a, **kw):\n    p = os.path.join(d, \"o.png\"); mpimg.imsave(p, a, **kw); r = (mpimg.imread(p) * 255).round().astype(int); return r.reshape(-1, 4).tolist()\nprint(1, save(np.array([[-np.inf]])))\nprint(2, save(np.full((1, 3), -np.inf)))\nprint(3, save(np.array([[0., 1.]]), vmin=-np.inf, vmax=-np.inf))\n");
  assert.equal(out, "1 [[68, 1, 84, 255]]\n2 [[68, 1, 84, 255], [68, 1, 84, 255], [68, 1, 84, 255]]\n3 [[68, 1, 84, 255], [68, 1, 84, 255]]\n");
});

test("Codex review of #13885 (cff6b37e): matplotlib's Normalize and lookup step for step (float32 data stays float32: ListedColormap and tab10 colors as matplotlib picks them; float64 too); a bad cmap (unknown name, a list, a number) raises before the destination is touched, the existing file unchanged", () => {
  // (each line matplotlib 3.11.1's output for the same program)
  const out = run("import os, numpy as np, matplotlib.image as mpimg\nfrom matplotlib.colors import ListedColormap\nd = \"/tmp/cx4_\" + str(os.getpid()); os.makedirs(d, exist_ok=True)\ndef save(a, **kw):\n    p = os.path.join(d, \"o.png\"); mpimg.imsave(p, a, **kw); r = (mpimg.imread(p) * 255).round().astype(int); return r.reshape(-1, 4).tolist()\nrgb = ListedColormap(['red', 'green', 'blue'])\nprint(1, save(np.array([[.2, .4, .6, .8]], np.float32), cmap=rgb))\nprint(2, save(np.array([[.2, .5, .8]], np.float32), cmap=ListedColormap(['red', 'blue'])))\nprint(3, save(np.array([[.2, .4, .6, .8]]), cmap=rgb))\nprint(4, save(np.array([[0., np.nan, 2., np.inf, -np.inf]]), cmap=rgb, vmin=0, vmax=2))\nkeep = os.path.join(d, \"keep.png\")\nfor cm in ('virids', ['red', 'blue'], 3):\n    open(keep, 'wb').write(b'KEEP')\n    try: mpimg.imsave(keep, np.eye(2), cmap=cm)\n    except Exception as e: print(5, type(e).__name__)\n    print(5, open(keep, 'rb').read())\n");
  assert.equal(out, "1 [[255, 0, 0, 255], [0, 128, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255]]\n2 [[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 255, 255]]\n3 [[255, 0, 0, 255], [0, 128, 0, 255], [0, 128, 0, 255], [0, 0, 255, 255]]\n4 [[255, 0, 0, 255], [0, 0, 0, 0], [0, 0, 255, 255], [0, 0, 255, 255], [255, 0, 0, 255]]\n5 ValueError\n5 b'KEEP'\n5 TypeError\n5 b'KEEP'\n5 ValueError\n5 b'KEEP'\n");
  const rnd = run("import os, numpy as np, matplotlib.image as mpimg\nfrom matplotlib.colors import ListedColormap\nd = \"/tmp/rnd_\" + str(os.getpid()); os.makedirs(d, exist_ok=True)\nrng = np.random.default_rng(7); out = []\nfor i in range(60):\n    dt = (np.float32, np.float64)[i % 2]\n    a = (rng.random((3, 5)) * rng.choice([1, 7.3, 1000])).astype(dt)\n    if i % 5 == 0: a = np.round(a, 1).astype(dt)\n    kw = {}\n    if i % 3 == 0: kw = dict(vmin=float(a.min()) + 0.1, vmax=float(a.max()) - 0.1)\n    cm = [ListedColormap(['red', 'green', 'blue']), 'viridis', 'tab10', 'gray'][i % 4]\n    p = os.path.join(d, \"r.png\"); mpimg.imsave(p, a, cmap=cm, **kw)\n    out.append(int((mpimg.imread(p) * 255).round().astype(np.int64).sum()))\nprint(out)\n");
  assert.equal(rnd, "[7015, 8793, 9092, 9600, 7015, 8725, 9395, 10497, 7269, 9174, 9603, 10626, 7269, 8735, 10124, 8877, 6888, 8783, 9328, 10686, 6761, 8176, 9090, 8733, 7142, 8982, 9671, 9597, 6888, 8748, 10364, 9597, 7142, 8812, 9129, 8412, 7142, 9013, 9548, 10143, 7396, 9069, 8934, 10056, 7015, 8930, 9080, 8559, 7269, 8899, 9409, 10332, 7142, 8922, 9223, 9255, 7269, 8155, 9734, 9903]\n");
});

test("Codex review of #13885 (17d9fcd3): the colormap checked for RGB(A) input too, and reversed limits (vmin > vmax, given or against the data's own) matplotlib's ValueError; each before the destination is touched, the existing file unchanged", () => {
  // (each line matplotlib 3.11.1's output for the same program)
  const out = run("import os, numpy as np, matplotlib.image as mpimg\nd = \"/tmp/cx5_\" + str(os.getpid()); os.makedirs(d, exist_ok=True)\nkeep = os.path.join(d, \"keep.png\")\ncases = [(np.zeros((1, 1, 3), np.uint8), dict(cmap='virids')), (np.zeros((1, 1, 4)), dict(cmap=['red'])),\n         (np.eye(2), dict(vmin=1, vmax=0)), (np.eye(2), dict(vmin=2)), (np.eye(2), dict(vmax=-1))]\nfor a, kw in cases:\n    open(keep, 'wb').write(b'KEEP')\n    try: mpimg.imsave(keep, a, **kw); print('ok')\n    except Exception as e: print(type(e).__name__, str(e).split('\\n')[0][:80])\n    print(open(keep, 'rb').read()[:4])\n");
  assert.equal(out, "ValueError 'virids' is not a valid value for cmap. Did you mean one of: 'viridis', 'viridis\nb'KEEP'\nTypeError cannot use 'list' as a dict key (unhashable type: 'list')\nb'KEEP'\nValueError minvalue must be less than or equal to maxvalue\nb'KEEP'\nValueError minvalue must be less than or equal to maxvalue\nb'KEEP'\nValueError minvalue must be less than or equal to maxvalue\nb'KEEP'\n");
});
