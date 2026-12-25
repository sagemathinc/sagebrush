import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// mpl_toolkits.mplot3d's Axes3D (projection='3d') against matplotlib itself: each expected line is what CPython
// 3.14.10's Matplotlib 3.11.1 (NumPy 2.5.1) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("plot_surface on add_subplot(projection='3d') (the issue's case): an Axes3D, its limits, ticks, shaded colors far to near, and projection, as matplotlib's; plot_wireframe's limits", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nr = lambda a: [[round(float(v), 10) for v in row] for row in np.asarray(a)]\nf = lambda t: [round(float(v), 12) for v in t]\nax = plt.figure().add_subplot(projection='3d')\nX, Y = np.meshgrid(np.linspace(0, 1, 5), np.linspace(0, 1, 5))\ns = ax.plot_surface(X, Y, X * Y)\nprint(type(ax).__name__, ax.name, type(s).__name__)\nprint(f(ax.get_xlim()), f(ax.get_ylim()), f(ax.get_zlim()))\nprint(f(ax.get_xticks()), f(ax.get_zticks()))\nfc = s.get_facecolor()\nprint(len(fc), r(fc[:4]), r(fc[-2:]))\nprint(r(ax.get_proj()))\nw = ax.plot_wireframe(X, Y, X + Y, color='k')\nprint(type(w).__name__, f(ax.get_zlim()), f(ax.get_xlim()))");
  assert.equal(out,
    "Axes3D 3d Poly3DCollection\n" +
    "[-0.072916666667, 1.072916666667] [-0.072916666667, 1.072916666667] [-0.020833333333, 1.020833333333]\n" +
    "[-0.2, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2] [-0.2, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2]\n" +
    "16 [[0.1123977965, 0.431462509, 0.6526323665, 1.0], [0.1099694552, 0.422140812, 0.6385323207, 1.0], [0.1158916552, 0.4448744183, 0.6729192882, 1.0], [0.113760728, 0.4366944076, 0.6605461627, 1.0]] [[0.1135848244, 0.4360191645, 0.6595247867, 1.0], [0.1091063005, 0.4188274115, 0.6335204544, 1.0]]\n" +
    "[[0.8997666554, 0.5194805207, 0.0, -0.7096235881], [-0.2597402604, 0.4498833277, 0.7423074907, -0.466225279], [0.0, 0.0, 0.0, -10.0], [-0.4498833277, 0.7792207811, -0.4285714296, 10.0496169881]]\n" +
    "Line3DCollection [-0.041666666667, 2.041666666667] [-0.072916666667, 1.072916666667]\n");
});

test("the ways to make a 3-D Axes (subplots(subplot_kw=), plt.axes, add_subplot(111, ...), plt.subplot) give an Axes3D; a colormapped surface (vmin) and view_init's projection, set_zlim, ticks, labels as matplotlib's", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nfrom mpl_toolkits.mplot3d import Axes3D\nr = lambda a: [[round(float(v), 10) for v in row] for row in np.asarray(a)]\nf = lambda t: [round(float(v), 12) for v in t]\nfig, ax = plt.subplots(subplot_kw={\"projection\": \"3d\"})\nprint(type(ax).__name__, isinstance(ax, Axes3D), type(plt.axes(projection='3d')).__name__,\n      type(plt.figure().add_subplot(111, projection='3d')).__name__, type(plt.subplot(projection='3d')).__name__)\nfig, axs = plt.subplots(1, 2, subplot_kw={\"projection\": \"3d\"})\nprint([type(a).__name__ for a in axs])\nX, Y = np.meshgrid(np.linspace(-2, 2, 9), np.linspace(-1, 3, 7))\nZ = np.exp(-(X ** 2 + Y ** 2) / 3)\ns = ax.plot_surface(X, Y, Z, cmap='viridis', vmin=0.1)\nprint(len(s.get_facecolor()), f(s.get_clim()), r(s.get_facecolor()[::12]))\nax.view_init(45, 30)\nprint(r(ax.get_proj()))\nax.set_zlim(-1, 2)\nprint(f(ax.get_zlim()), f(ax.get_zticks()), f(ax.get_xlim()), f(ax.get_yticks()))\nprint(ax.elev, ax.azim, ax.roll)\nax.set_xlabel('x'); ax.set_zlabel('height')\nprint(repr(ax.get_xlabel()), repr(ax.get_zlabel()))");
  assert.equal(out,
    "Axes3D True Axes3D Axes3D Axes3D\n" +
    "['Axes3D', 'Axes3D']\n" +
    "48 [0.1, 0.925116226396] [[0.267004, 0.004874, 0.329415, 1.0], [0.252194, 0.269783, 0.531579, 1.0], [0.278826, 0.17549, 0.483397, 1.0], [0.565498, 0.84243, 0.262877, 1.0]]\n" +
    "[[-0.1298701302, 0.2249416639, 0.0, -0.2249416639], [-0.1590577759, -0.0918320497, 0.6376442605, -0.2195819847], [0.0, 0.0, 0.0, -10.0], [-0.1590577759, -0.0918320497, -0.6376442605, 10.4032460841]]\n" +
    "[-1.0, 2.0] [-1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0] [-2.291666666667, 2.291666666667] [-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5]\n" +
    "45 30 0\n" +
    "'x' 'height'\n");
});

test("plot_surface's strides and counts, a NaN height (its patch kept without the point), facecolors=, and matplotlib's errors", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nf = lambda t: [round(float(v), 12) for v in t]\nr = lambda a: [[round(float(v), 10) for v in row] for row in np.asarray(a)]\nax = plt.figure().add_subplot(projection='3d')\nX, Y = np.meshgrid(np.arange(5.0), np.arange(6.0))\nZ = X * 0.5 - Y\nfor kw in ({\"rstride\": 2, \"cstride\": 2}, {\"rstride\": 3, \"cstride\": 1}, {\"rcount\": 3, \"ccount\": 2}, {}):\n    s = ax.plot_surface(X, Y, Z, **kw)\n    print(sorted(kw.items()), len(s.get_facecolor()))\nZ2 = X * Y / 4 - (Y - 2) ** 2 / 3; Z2[2, 3] = np.nan\ns = ax.plot_surface(X, Y, Z2, color='tab:orange')\nfc = s.get_facecolor()\nprint(len(fc), r(fc[::5]), [round(float(v), 8) for v in fc.sum(axis=0)])\nax2 = plt.figure().add_subplot(projection='3d')\ns = ax2.plot_surface(X, Y, Z, facecolors=np.full(Z.shape, 'r'))\nprint(len(s.get_facecolor()), r(s.get_facecolor()[:2]), f(ax2.get_zlim()), f(ax2.get_ylim()))\nfor bad in (lambda: ax.plot_surface(X[0], Y[0], Z[0]), lambda: ax.plot_surface(X, Y, Z, rstride=1, rcount=2),\n            lambda: ax.plot_wireframe(X, Y, Z, rstride=0, cstride=0)):\n    try:\n        bad()\n    except Exception as e:\n        print(type(e).__name__, e)");
  assert.equal(out,
    "[('cstride', 2), ('rstride', 2)] 6\n" +
    "[('cstride', 1), ('rstride', 3)] 8\n" +
    "[('ccount', 2), ('rcount', 3)] 6\n" +
    "[] 20\n" +
    "20 [[0.6597137282, 0.3285633078, 0.0362195772, 1.0], [0.8407787359, 0.4187407822, 0.0461604012, 1.0], [0.9121246389, 0.4542738398, 0.0500774312, 1.0], [0.9287212133, 0.4625395846, 0.0509886156, 1.0]] [17.03692328, 8.48505591, 0.93536049, 20.0]\n" +
    "20 [[0.6499999109, 0.0, 0.0, 1.0], [0.6499999109, 0.0, 0.0, 1.0]] [-5.145833333333, 2.145833333333] [-0.364583333333, 5.364583333333]\n" +
    "ValueError Argument Z must be 2-dimensional.\n" +
    "ValueError Cannot specify both stride and count arguments\n" +
    "ValueError Either rstride or cstride must be non zero\n");
});

test("a 3-D Axes is drawn: its description, the surface's patches, tick and axis labels (turned along their axis); its 2-D plotting methods and errorbar (matplotlib's 3-D signature, not drawn yet), polar and unknown projections refused", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nfig = plt.figure()\nax = fig.add_subplot(projection='3d')\nX, Y = np.meshgrid(np.linspace(0, 1, 5), np.linspace(0, 1, 5))\nax.plot_surface(X, Y, X * Y)\nax.plot_wireframe(X, Y, X * Y + 1, rstride=2, cstride=2)\nax.set_xlabel('x'); ax.set_zlabel('height')\nsvg = fig._svg()\nprint(fig.description())\nprint(svg.count('fill=\"#'), '>1.0</text>' in svg, '>height</text>' in svg, 'rotate(' in svg)\nfor name, call in ((\"text\", lambda: ax.text(0, 0, 0, 's')), (\"errorbar\", lambda: ax.errorbar([1], [2], [3], 0.5)), (\"polar\", lambda: plt.figure().add_subplot(projection='polar')),\n                   (\"unknown\", lambda: plt.subplot(projection='bogus'))):\n    try:\n        call()\n    except Exception as e:\n        print(name, type(e).__name__, e)");
  assert.equal(out,
    "Plot: 3-D axes: surface of 16 patches, wireframe of 6 lines; x (x) from -0.07292 to 1.073, y from -0.07292 to 1.073, z (height) from -0.04167 to 2.042\n" +
    "16 True True True\n" +
    "text NotImplementedError Axes3D.text: Sagebrush's 3-D Axes draws plot_surface, plot_wireframe, plot and scatter so far\n" +
    "errorbar NotImplementedError Axes3D.errorbar: Sagebrush's 3-D Axes draws plot_surface and plot_wireframe so far\n" +
    "polar NotImplementedError add_subplot(projection='polar'): Sagebrush draws rectilinear and 3-D Axes only\n" +
    "unknown ValueError 'bogus' is not a valid value for projection.\n");
});

test("edge colors cycled; a 3-D add_subplot beside an existing Axes (kept), a new one each time, plt.subplot reselecting it; fixed ticks widening the view, minor ticks apart, fixed labels; shared limits (sharex, sharey, subplots(sharex=)) as matplotlib's", () => {
  const out = run("import io, warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\nf = lambda t: [round(float(v), 12) for v in t]\nr = lambda a: [[round(float(v), 10) for v in row] for row in np.asarray(a)]\nX, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])\n# (1) edgecolors list cycles\nax = plt.figure().add_subplot(projection='3d')\ns = ax.plot_surface(X, Y, X * Y, edgecolors=['red', 'blue'], shade=False)\nax.figure.savefig('f3d.svg')\nprint('edge', r(s.get_edgecolor()))\n# (2) add_subplot(projection='3d') keeps an existing 2-D axes; two 3-D add_subplots are distinct; plt.subplot reselects\nfig = plt.figure(); a2 = fig.add_subplot(111); a2.plot([0, 1]); a3 = fig.add_subplot(111, projection='3d'); a4 = fig.add_subplot(111, projection='3d')\nprint('keep', [type(a).__name__ for a in fig.axes], a3 is a4, a2 in fig.axes)\nplt.figure(); b = plt.subplot(111, projection='3d'); print('reselect', plt.subplot(111) is b, plt.subplot(111, projection='3d') is b)\n# (3) fixed ticks expand limits; minor kept apart\nax = plt.figure().add_subplot(projection='3d')\nax.set_zticks([-2, 2]); print('zt', f(ax.get_zlim()), f(ax.get_zticks()))\nax.set_xticks([.2, .8]); ax.set_xticks([-2, 2], minor=True); print('xt', f(ax.get_xticks()), f(ax.get_xticks(minor=True)), f(ax.get_xlim()))\nax.set_yticks([0.5, 3], ['a', 'b']); print('yt', f(ax.get_ylim()), [t.get_text() for t in ax.get_yticklabels()])\n# (4) shared limits\nfig = plt.figure(); p = fig.add_subplot(121, projection='3d'); q = fig.add_subplot(122, projection='3d', sharex=p, sharey=p)\np.set_xlim(1, 2); q.set_ylim(3, 4); print('share', f(q.get_xlim()), f(p.get_ylim()), f(p.get_zlim()))\np.plot_surface(X + 5, Y, X); print('share-auto', f(q.get_xlim()), f(p.get_xlim()))\nfig, (u, v) = plt.subplots(1, 2, subplot_kw={'projection': '3d'}, sharex=True); u.set_xlim(-1, 1); print('subplots-share', f(v.get_xlim()))");
  assert.equal(out,
    "edge [[1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]]\n" +
    "keep ['Axes', 'Axes3D', 'Axes3D'] False True\n" +
    "reselect True True\n" +
    "zt [-2.0, 2.0] [-2.0, 2.0]\n" +
    "xt [0.2, 0.8] [-2.0, 2.0] [-2.0, 2.0]\n" +
    "yt [-0.020833333333, 3.0] ['a', 'b']\n" +
    "share [1.0, 2.0] [3.0, 4.0] [-0.020833333333, 1.020833333333]\n" +
    "share-auto [1.0, 2.0] [1.0, 2.0]\n" +
    "subplots-share [-1.0, 1.0]\n");
});

test("edges only when given (an edgecolor= unshaded), linewidth lists kept, an empty color list; a colorbar's placement of the 3-D Axes; constructor options (elev, azim, roll, Axes properties) in every constructor; tiny limits widened; a None label clears it, as matplotlib's", () => {
  const out = run("import io, warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\nf = lambda t: [round(float(v), 12) for v in t]\nr = lambda a: [[round(float(v), 10) for v in row] for row in np.asarray(a)]\nX, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])\nax = plt.figure().add_subplot(projection='3d')\ns = ax.plot_surface(X, Y, X * Y, color='#ff00ff', shade=False)\nprint('noshade', r(s.get_edgecolor()), list(s.get_linewidth()), r(s.get_facecolor()[:1]))\ns = ax.plot_surface(X, Y, X * Y, edgecolor='#ff00ff')\nprint('edge1', r(s.get_edgecolor()), r(s.get_facecolor()[:1]))\ns = ax.plot_surface(X, Y, X * Y, linewidths=[2, 4]); w = ax.plot_wireframe(X, Y, X, linewidths=[2, 4], linestyles=['--', ':'])\nprint('lw', [float(v) for v in s.get_linewidth()], [float(v) for v in w.get_linewidth()])\nw = ax.plot_wireframe(X, Y, X, colors=[]); print('nocolor', np.asarray(w.get_color()).shape)\nfig = plt.figure(figsize=(8, 4)); ax = fig.add_subplot(projection='3d'); s = ax.plot_surface(X, Y, X * Y, cmap='viridis'); fig.colorbar(s)\nfig.canvas.draw(); print('cbpos', f(ax.get_position().bounds))\nfor kw in ({}, {'shrink': 0.5}, {'location': 'left'}):\n    fig = plt.figure(); ax = fig.add_subplot(projection='3d'); s = ax.plot_surface(X, Y, X * Y, cmap='viridis'); fig.colorbar(s, **kw); fig.canvas.draw(); print('cbpos', kw, f(ax.get_position().bounds))\nax = plt.figure().add_subplot(projection='3d', title='Surface', zlim=(1, 5), xlabel='distance', elev=12, azim=34, roll=56)\nprint('ctor', ax.get_title(), f(ax.get_zlim()), ax.get_xlabel(), ax.elev, ax.azim, ax.roll); ax.view_init(); print('ctor-view', ax.elev, ax.azim, ax.roll)\nfig, a = plt.subplots(subplot_kw={'projection': '3d', 'elev': 5, 'zlabel': 'zz'}); print('sk', a.elev, a.get_zlabel())\na = plt.axes(projection='3d', azim=10, title='t'); print('axes', a.azim, a.get_title())\na = plt.figure().add_axes([0.1, 0.1, 0.8, 0.8], projection='3d', ylim=(2, 3)); print('add_axes', f(a.get_ylim()))\nax = plt.figure().add_subplot(projection='3d'); print('tiny', f(ax.set_zlim(1e-305, 2e-305)), f(ax.get_zlim())); ax.set_zlabel('q'); ax.set_zlabel(None); print('none', repr(ax.get_zlabel()))");
  assert.equal(out,
    "noshade [] [np.float64(1.0)] [[1.0, 0.0, 1.0, 1.0]]\n" +
    "edge1 [[1.0, 0.0, 1.0, 1.0]] [[0.1199624169, 0.4605008906, 0.696555969, 1.0]]\n" +
    "lw [2.0, 4.0] [2.0, 4.0]\n" +
    "nocolor (0, 4)\n" +
    "cbpos [0.36, 0.11, 0.385, 0.77]\n" +
    "cbpos {} [0.1675, 0.11, 0.5775, 0.77]\n" +
    "cbpos {'shrink': 0.5} [0.1675, 0.11, 0.5775, 0.77]\n" +
    "cbpos {'location': 'left'} [0.31875, 0.11, 0.5775, 0.77]\n" +
    "ctor Surface [1.0, 5.0] distance 12 34 56\n" +
    "ctor-view 12 34 56\n" +
    "sk 5 zz\n" +
    "axes 10 t\n" +
    "add_axes [2.0, 3.0]\n" +
    "tiny [-0.05, 0.05] [-0.05, 0.05]\n" +
    "none ''\n");
});

test("a mapped surface stays mapped after set_facecolor, set_array then set_cmap maps a plain one; wireframe linestyle lists draw; cla releases its artists; a point in the camera's plane draws nothing rather than failing, as matplotlib's", () => {
  const out = run("import io, warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\nf = lambda t: [round(float(v), 12) for v in t]\nr = lambda a: [[round(float(v), 8) for v in row] for row in np.asarray(a)]\nX, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])\nax = plt.figure().add_subplot(projection='3d')\ns = ax.plot_surface(X, Y, X * Y, cmap='viridis'); s.set_facecolor('red'); print('mapped', r(s.get_facecolor()[:2]))\nt = ax.plot_surface(X, Y, X + Y); t.set_array(np.array([0, 1, 2, 3])); t.set_cmap('viridis'); print('setarray', r(t.get_facecolor()))\nw = ax.plot_wireframe(X, Y, X, linestyles=['--', ':']); ax.figure.savefig('f3d.svg'); print('ls ok')\nax.cla(); print('cla', s.axes is None, w.axes is None, ax.has_data())\nprint('tiny', f(ax.set_zlim(1e-305, 2e-305)))\nax.set_zlabel('q'); ax.set_zlabel(None); print('none', repr(ax.get_zlabel()))\nax.set_zlim(0, 1); ax.view_init(0, 0); ax.set_xlim(0, 1); ax.set_ylim(0, 1)\nM = ax.get_proj(); x1 = -M[3, 3] / M[3, 0]\ns = ax.plot_surface(np.array([[0, x1], [0, x1]]), np.array([[0, 0], [1, 1]]), np.zeros((2, 2)))\nax.figure.savefig('f3d.svg'); print('plane ok')");
  assert.equal(out,
    "mapped [[0.229739, 0.322361, 0.545706, 1.0], [0.267004, 0.004874, 0.329415, 1.0]]\n" +
    "setarray [[0.20803, 0.718701, 0.472873, 1.0], [0.267004, 0.004874, 0.329415, 1.0], [0.993248, 0.906157, 0.143936, 1.0], [0.190631, 0.407061, 0.556089, 1.0]]\n" +
    "ls ok\n" +
    "cla True True False\n" +
    "tiny [-0.05, 0.05]\n" +
    "none ''\n" +
    "plane ok\n");
});

test("axlim_clip leaves out what is past the limits; a label's pad and color; wireframe styles drawn; projection=False raises matplotlib's TypeError", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nX, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])\nax = plt.figure().add_subplot(projection='3d')\nax.set_zlim(0, 1)\nax.plot_wireframe(X, Y, X * 0 + 1.2, axlim_clip=True, color='#00ff00')\nax.plot_surface(X, Y, X * 0 + 1.5, axlim_clip=True, color='#0000ff', shade=False)\nax.set_zlabel('Height', labelpad=70, color='#ff00ff')\nsvg = ax.figure._svg()\nprint('#00ff00' in svg, '#0000ff' in svg, 'fill=\"#ff00ff\"' in svg)\nw = ax.plot_wireframe(X, Y, X * 0 + 0.5, linestyles=['--', ':'], color='#00ff00')\nsvg = ax.figure._svg()\nprint(svg.count('stroke=\"#00ff00\"'), 'stroke-dasharray' in svg)\ntry:\n    plt.axes(projection=False)\nexcept TypeError as e:\n    print(e)");
  assert.equal(out, "False False True\n6 True\nprojection must be a string, None or implement a _as_mpl_axes method, not False\n");
});

test("an empty linewidth list draws; set_xlim(emit=False) leaves the Axes sharing it alone, emit=True reaches them; offset tick labels, as matplotlib's", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\nf = lambda t: [round(float(v), 12) for v in t]\nX, Y = np.meshgrid([0.0, 1], [0.0, 1])\nax = plt.figure().add_subplot(projection='3d')\nw = ax.plot_wireframe(X, Y, X, linewidths=[]); ax.figure.savefig('f3d.svg'); print('lw', list(w.get_linewidth()))\nfig = plt.figure(); a = fig.add_subplot(121, projection='3d'); b = fig.add_subplot(122, projection='3d', sharex=a, sharey=a)\na.set_xlim(-3, 7, emit=False); a.set_ylim(2, 4); print('emit', f(a.get_xlim()), f(b.get_xlim()), f(b.get_ylim()))\nb.set_xlim(0, 1); print('emit2', f(a.get_xlim()), f(b.get_xlim()))\nax = plt.figure().add_subplot(projection='3d'); ax.set_xlim(1e12 + 1, 1e12 + 2); ax.set_zlim(5e8, 5e8 + 3)\nax.figure.canvas.draw()\nprint('offset', [t.get_text() for t in ax.get_xticklabels()][:3], [t.get_text() for t in ax.get_zticklabels()][:2])");
  assert.equal(out,
    "lw []\n" +
    "emit [-3.0, 7.0] [-0.020833333333, 1.020833333333] [2.0, 4.0]\n" +
    "emit2 [0.0, 1.0] [0.0, 1.0]\n" +
    "offset ['1.0', '1.2', '1.4'] ['0.0', '0.5']\n");
});

test("axlim_clip draws a face through its vertices within the limits (a triangle here, as matplotlib's); offset texts (+1e12, +5e8) drawn with their tick labels", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nX, Y = np.meshgrid([0.0, 1], [0.0, 1])\nax = plt.figure().add_subplot(projection='3d'); ax.set_zlim(0, 1)\nax.plot_surface(X, Y, np.array([[2.0, 0], [0, 0]]), axlim_clip=True, color='#0000ff', shade=False)\nsvg = ax.figure._svg()\ni = svg.find('fill=\"#0000ff\"'); d = svg[svg.rfind('d=\"', 0, i) + 3:i]\nprint(i > 0, d.count('L') + 1)\nax = plt.figure().add_subplot(projection='3d'); ax.set_xlim(1e12 + 1, 1e12 + 2); ax.set_zlim(5e8, 5e8 + 3)\nsvg = ax.figure._svg()\nprint('>+1e12</text>' in svg, '>+5e8</text>' in svg, '>1.0</text>' in svg)");
  assert.equal(out, "True 3\nTrue True True\n");
});

test("axlim_clip breaks a face's path at each masked vertex, as matplotlib's: a filled area exactly where matplotlib fills pixels (any one corner but the third, none for two or three masked)", () => {
  const out = run("import re\nimport matplotlib.pyplot as plt, numpy as np\nX, Y = np.meshgrid([0.0, 1], [0.0, 1])\ndef filled(s):\n    m = re.search(r'd=\"([^\"]*)\" fill=\"#0000ff\"', s)\n    if not m:\n        return False\n    total = 0.0\n    for sub in m.group(1).split('M')[1:]:\n        pts = [tuple(float(v) for v in q.strip().rstrip('Z').split()) for q in sub.split('L')]\n        total += abs(sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))) / 2\n    return total > 1\nfor name, cs in (('c00', [(0, 0)]), ('c01', [(0, 1)]), ('c11', [(1, 1)]), ('c10', [(1, 0)]), ('adjacent', [(0, 0), (0, 1)]),\n                 ('diagonal', [(0, 0), (1, 1)]), ('three', [(0, 0), (0, 1), (1, 1)]), ('none', [])):\n    Z = np.zeros((2, 2))\n    for r, c in cs:\n        Z[r, c] = 2.0\n    ax = plt.figure().add_subplot(projection='3d'); ax.set_zlim(0, 1)\n    ax.plot_surface(X, Y, Z, axlim_clip=True, color='#0000ff', shade=False)\n    print(name, filled(ax.figure._svg()))\n    plt.close('all')");
  assert.equal(out, "c00 True\nc01 True\nc11 False\nc10 True\nadjacent False\ndiagonal False\nthree False\nnone True\n");
});

test("classic mode samples plot_surface every 10th and plot_wireframe every row and column unless counts are given; a face's mean height is NumPy's (pairwise) mean, as matplotlib's (#4376)", () => {
  const out = run("import warnings\nimport matplotlib.pyplot as plt, numpy as np\nwarnings.simplefilter('ignore')\nX, Y = np.meshgrid(np.arange(3.0), np.arange(3.0))\nB = np.meshgrid(np.arange(21.0), np.arange(21.0))\nW = np.meshgrid(np.arange(101.0), np.arange(101.0))\nfor style in ('classic', 'default'):\n    with plt.style.context(style):\n        ax = plt.figure().add_subplot(projection='3d')\n        print(style, len(ax.plot_surface(X, Y, X + Y).get_facecolor()), len(ax.plot_surface(*B, B[0]).get_facecolor()),\n              len(ax.plot_surface(*B, B[0], rstride=1).get_facecolor()), len(ax.plot_surface(*B, B[0], rcount=3).get_facecolor()))\n        fig = plt.figure(); a = fig.add_subplot(projection='3d'); a.plot_wireframe(*W, W[0]); a.plot_wireframe(*W, W[0], ccount=10)\n        print(style, fig.description().split(': ', 2)[2].split(';')[0])\n    plt.close('all')\nZ = np.ones((3, 3)); Z[0, 0] = 1e16\ns = plt.figure().add_subplot(projection='3d').plot_surface(X, Y, Z, cmap='viridis', rstride=2, cstride=2)\nprint('mean', repr(float(s.get_array()[0])))");
  assert.equal(out,
    "classic 1 4 40 60\n" +
    "classic wireframe of 202 lines, wireframe of 46 lines\n" +
    "default 4 400 40 60\n" +
    "default wireframe of 70 lines, wireframe of 46 lines\n" +
    "mean 1250000000000000.8\n");
});

test("a projection that isn't a string (False, 0) raises matplotlib's TypeError everywhere; set_axis_off and set_axis_on (and axis('off'/'on')) on rectilinear and 3-D Axes, as matplotlib's (#4376)", () => {
  const out = run("import re\nimport matplotlib.pyplot as plt, numpy as np\nfor name, call in (('axes', lambda: plt.axes(projection=False)), ('add_subplot', lambda: plt.figure().add_subplot(projection=False)),\n                   ('add_axes', lambda: plt.figure().add_axes([0, 0, 1, 1], projection=0)), ('subplot', lambda: plt.subplot(projection=False)),\n                   ('subplots', lambda: plt.subplots(subplot_kw={'projection': False})), ('polar', lambda: plt.axes(projection=False, polar=True))):\n    try:\n        call(); print(name, 'no error')\n    except Exception as e:\n        print(name, type(e).__name__, e)\nfig, ax = plt.subplots(); ax.plot([0, 1], [0, 3]); ax.set_xlabel('time'); ax.set_title('T')\nprint('2d', ax.set_axis_off(), '>time</text>' in fig._svg(), '>T</text>' in fig._svg(), '>3.0</text>' in fig._svg())\nprint('2d', ax.set_axis_on(), '>time</text>' in fig._svg(), '>3.0</text>' in fig._svg())\nX, Y = np.meshgrid(np.arange(3.0), np.arange(3.0))\nsvg = lambda: re.sub(r'sbclip\\d+', '', fig._svg())\nfig = plt.figure(); ax = fig.add_subplot(projection='3d'); ax.plot_surface(X, Y, X * Y, color='#0000ff', shade=False); ax.set_zlabel('height'); ax.set_title('T')\non = svg(); print('3d', '>height</text>' in on, '>1.0</text>' in on, 'fill=\"#0000ff\"' in on)\nprint('3d', ax.set_axis_off()); off = svg(); print('3d', '>height</text>' in off, '>1.0</text>' in off, 'fill=\"#0000ff\"' in off, '>T</text>' in off, off.count('<path') < on.count('<path'))\nax.set_axis_on(); print('3d', svg() == on, end=' '); ax.axis('off'); print(svg() == off, end=' '); ax.axis('on'); print(svg() == on)");
  assert.equal(out,
    "axes TypeError projection must be a string, None or implement a _as_mpl_axes method, not False\n" +
    "add_subplot TypeError projection must be a string, None or implement a _as_mpl_axes method, not False\n" +
    "add_axes TypeError projection must be a string, None or implement a _as_mpl_axes method, not 0\n" +
    "subplot TypeError projection must be a string, None or implement a _as_mpl_axes method, not False\n" +
    "subplots TypeError projection must be a string, None or implement a _as_mpl_axes method, not False\n" +
    "polar ValueError polar=True, yet projection=False. Only one of these arguments should be supplied.\n" +
    "2d None False True False\n" +
    "2d None True True\n" +
    "3d True True True\n" +
    "3d None\n" +
    "3d False False True True True\n" +
    "3d True True True\n");
});

test("cla and clear draw a hidden 3-D Axes' decorations again; a rectilinear Axes' set_axis_off and axis('off') leave out its grid and background patch, as matplotlib's (#4376 review)", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nfor how in ('axis', 'set'):\n    for clr in ('cla', 'clear'):\n        fig = plt.figure(); ax = fig.add_subplot(projection='3d')\n        ax.axis('off') if how == 'axis' else ax.set_axis_off()\n        getattr(ax, clr)(); ax.set_zlabel('height'); print('3d', how, clr, '>height</text>' in fig._svg())\nwith plt.rc_context({'axes.facecolor': '#ffee00', 'grid.color': '#00aa11'}):\n    fig, ax = plt.subplots(); ax.plot([0, 1]); ax.grid(True)\ns = lambda: ('#ffee00' in fig._svg(), '#00aa11' in fig._svg())\nprint('2d', s(), end=' '); ax.set_axis_off(); print(s(), end=' '); ax.set_axis_on(); print(s(), end=' '); ax.axis('off'); print(s())");
  assert.equal(out,
    "3d axis cla True\n" +
    "3d axis clear True\n" +
    "3d set cla True\n" +
    "3d set clear True\n" +
    "2d (True, True) (False, False) (True, True) (False, False)\n");
});

test("shared 3-D axes share their ticks and tick labels (sharex(), sharez=, subplots(sharey=)): set on any of them, fixed or minor, taken on sharing, reset by clearing any of them, as matplotlib's shared locator and formatter (#4422)", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nf = lambda t: [round(float(v), 12) for v in t]\nL = lambda ax, a, minor=False: [t.get_text() for t in getattr(ax, 'get_%sticklabels' % a)(minor=minor)]\nfig = plt.figure()\na = fig.add_subplot(121, projection='3d'); b = fig.add_subplot(122, projection='3d')\nb.sharex(a)\na.set_xticks([0, 0.5, 1], labels=['a', 'b', 'c']); fig.canvas.draw()\nprint('x', f(b.get_xticks()), L(b, 'x'), f(b.get_yticks()) == f(a.get_yticks()), f(b.get_yticks()))\nb.set_xticks([0.25, 0.75]); a.set_xticks([0.1, 0.9], minor=True); fig.canvas.draw()\nprint('back', f(a.get_xticks()), f(b.get_xticks(minor=True)), L(b, 'x', True), f(a.get_xlim()))\nfig = plt.figure()\nc = fig.add_subplot(131, projection='3d'); d = fig.add_subplot(132, projection='3d', sharez=c); e = fig.add_subplot(133, projection='3d')\nc.set_zticks([0.2, 0.4], ['p', 'q']); e.set_zticks([0.3, 0.6, 2], ['r', 's', 't']); fig.canvas.draw()\nprint('z', f(d.get_zticks()), L(d, 'z'), f(e.get_zlim()))\ne.sharez(c); fig.canvas.draw()\nprint('takes', f(e.get_zticks()), L(e, 'z'), f(e.get_zlim()), f(c.get_zlim()))\nfig, axs = plt.subplots(1, 3, subplot_kw={'projection': '3d'}, sharey=True)\naxs[2].set_yticks([0, 1], labels=['lo', 'hi']); fig.canvas.draw()\nprint('y', [f(x.get_yticks()) for x in axs], L(axs[0], 'y'))\naxs[1].cla(); fig.canvas.draw()\nprint('cla', [f(x.get_yticks()) for x in axs])");
  assert.equal(out,
    "x [0.0, 0.5, 1.0] ['a', 'b', 'c'] True [-0.2, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2]\n" +
    "back [0.25, 0.75] [0.1, 0.9] ['', ''] [-0.020833333333, 1.020833333333]\n" +
    "z [0.2, 0.4] ['p', 'q'] [-0.020833333333, 2.0]\n" +
    "takes [0.2, 0.4] ['p', 'q'] [-0.020833333333, 1.020833333333] [-0.020833333333, 1.020833333333]\n" +
    "y [[0.0, 1.0], [0.0, 1.0], [0.0, 1.0]] ['lo', 'hi']\n" +
    "cla [[-0.5, 0.0, 0.5, 1.0, 1.5], [-0.5, 0.0, 0.5, 1.0, 1.5], [-0.5, 0.0, 0.5, 1.0, 1.5]]\n");
});

test("shared 3-D axes' tick labels by value, kept by a later set_xticks without labels (major and minor); minor ticks at a major tick dropped; an Axes whose leader joins another axis rejoins it on clearing, its limits joined, as matplotlib's (#4422)", () => {
  const out = run("import matplotlib.pyplot as plt\nf = lambda t: [round(float(v), 12) for v in t]\nL = lambda ax, minor=False: [t.get_text() for t in ax.get_xticklabels(minor=minor)]\ndef two():\n    fig = plt.figure(); a = fig.add_subplot(121, projection='3d'); b = fig.add_subplot(122, projection='3d'); b.sharex(a); return fig, a, b\nfig, a, b = two()\na.set_xticks([.25, .75], ['LEFT', 'RIGHT']); b.set_xticks([.25, .75]); fig.canvas.draw(); print('kept', L(a), L(b))\nb.set_xticks([.25, .5]); a.set_xticks([.1, .2], ['m1', 'm2'], minor=True); b.set_xticks([.1, .2, .3], minor=True); fig.canvas.draw()\nprint('by value', L(a), L(b), L(a, True), L(b, True))\nax = plt.figure().add_subplot(projection='3d'); ax.set_xticks([.25, .25], ['left', 'right']); ax.figure.canvas.draw(); print('twice', L(ax))\nfig, a, b = two()\na.set_xticks([.5]); a.set_xticks([.5], ['minor'], minor=True); fig.canvas.draw()\nprint('overlap', f(a.get_xticks(minor=True)), L(a, True), f(b.get_xticks(minor=True)), L(b, True))\nax = plt.figure().add_subplot(projection='3d'); ax.set_xticks([.5 + 9e-6, .5 + 2e-5, .1, .3], minor=True); ax.set_xticks([.5]); ax.set_xlim(0, 1)\nprint('tol', f(ax.get_xticks(minor=True)))\nax = plt.figure().add_subplot(projection='3d'); ax.set_xticks([.4, .45], minor=True); ax.figure.canvas.draw(); print('auto', f(ax.get_xticks()), f(ax.get_xticks(minor=True)))\nfig = plt.figure(); a, b, c = [fig.add_subplot(131 + i, projection='3d') for i in range(3)]\nb.sharex(a); a.set_xticks([.25]); c.set_xticks([.75]); a.sharex(c); fig.canvas.draw()\nprint('rejoin', [f(x.get_xticks()) for x in (a, b, c)])\nb.cla(); fig.canvas.draw(); print('cla', [f(x.get_xticks()) for x in (a, b, c)])\nc.set_xticks([.5]); c.set_xlim(-3, 3); print('group', [f(x.get_xticks()) for x in (a, b, c)], [f(x.get_xlim()) for x in (a, b, c)])");
  assert.equal(out,
    "kept ['LEFT', 'RIGHT'] ['LEFT', 'RIGHT']\n" +
    "by value ['LEFT', ''] ['LEFT', ''] ['m1', 'm2', ''] ['m1', 'm2', '']\n" +
    "twice ['right', 'right']\n" +
    "overlap [] [] [] []\n" +
    "tol [0.50002, 0.1, 0.3]\n" +
    "auto [-0.2, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2] [0.45]\n" +
    "rejoin [[0.75], [0.25], [0.75]]\n" +
    "cla [[0.75], [0.75], [0.75]]\n" +
    "group [[0.5], [0.5], [0.5]] [[-3.0, 3.0], [-3.0, 3.0], [-3.0, 3.0]]\n");
});

test("a cleared follower shares its leader's current view and ticks again, the group's view kept; sharing again refreshes them; labels keyed by the exact integer locations (#4422)", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nf = lambda t: [round(float(v), 6) for v in t]\nL = lambda ax, minor=False: [t.get_text() for t in ax.get_xticklabels(minor=minor)]\ndef three():\n    fig = plt.figure(); return fig, [fig.add_subplot(131 + i, projection='3d') for i in range(3)]\nfig, (a, b, c) = three()\nb.sharex(a); c.set_xlim(10, 20); c.set_xticks([12, 18], ['TWELVE', 'EIGHTEEN']); a.sharex(c); b.clear(); fig.canvas.draw()\nprint('1', [f(x.get_xlim()) for x in (a, b, c)], [L(x) for x in (a, b, c)])\nfig, (a, b, c) = three()\nb.sharex(a); c.set_xlim(10, 20); c.set_xticks([12, 18]); a.sharex(c); b.sharex(a); fig.canvas.draw()\nprint('2', f(b.get_xlim()), f(b.get_xticks()))\nfig, axs = plt.subplots(1, 2, subplot_kw={'projection': '3d'}, sharex=True)\naxs[0].set_xlim(3, 4); axs[1].cla(); print('2c', [f(x.get_xlim()) for x in axs]); axs[0].cla(); print('2d', [f(x.get_xlim()) for x in axs])\nax = plt.figure().add_subplot(projection='3d'); ax.set_xlim(2**53 - 512, 2**53 + 512)\nfor t in ([2**53, 2**53 + 1], [2.0**53, 2**53 + 1]):\n    ax.set_xticks(t, ['FIRST', 'SECOND']); ax.figure.canvas.draw(); print('3', L(ax))\nax.set_xticks([2**53, 2**53 + 1], ['FIRST', 'SECOND']); ax.set_xticks([2**53 + 1, 2**53]); ax.figure.canvas.draw(); print('3b', L(ax))\nax.set_xticks([2**53 + 1, 2**53], minor=True); ax.set_xticks([1, 2], ['p', 'q']); ax.set_xticks([1.0, 2.0]); ax.figure.canvas.draw(); print('3c', L(ax))\nax = plt.figure().add_subplot(projection='3d'); ax.set_xlim(2**53 - 512, 2**53 + 512); ax.set_xticks([2**53, 2**53 + 2])\nax.set_xticks([2**53 + 5, 2**53 + 6], ['m5', 'm6'], minor=True); ax.set_xticks([2**53 + 6, 2**53 + 2, 2**53 + 300], minor=True); ax.figure.canvas.draw(); print('3m', L(ax, True))");
  assert.equal(out,
    "1 [[10.0, 20.0], [10.0, 20.0], [10.0, 20.0]] [['TWELVE', 'EIGHTEEN'], ['TWELVE', 'EIGHTEEN'], ['TWELVE', 'EIGHTEEN']]\n" +
    "2 [10.0, 20.0] [12.0, 18.0]\n" +
    "2c [[3.0, 4.0], [3.0, 4.0]]\n" +
    "2d [[-0.020833, 1.020833], [-0.020833, 1.020833]]\n" +
    "3 ['FIRST', 'SECOND']\n" +
    "3 ['SECOND', 'SECOND']\n" +
    "3b ['SECOND', 'FIRST']\n" +
    "3c ['p', 'q']\n" +
    "3m ['m6', '']\n");
});

test("a surface's colors read before a draw are the projected ones kept from the first read, as matplotlib's: set_alpha and set_facecolor show once drawn (#4704)", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nax = plt.figure().add_subplot(projection='3d')\nx, y = np.meshgrid([0., 1.], [0., 1.])\ns = ax.plot_surface(x, y, x + y, color='red', shade=False, alpha=.25)\ns.get_facecolor()\ns.set_alpha(.6)\nprint(float(s.get_facecolor()[0][3]))\nax.figure.canvas.draw()\nprint(float(s.get_facecolor()[0][3]))\ns.set_facecolor('blue')\nprint(s.get_facecolor().tolist())\nax.figure.canvas.draw()\nprint(s.get_facecolor().tolist())");
  assert.equal(out, "0.25\n0.6\n[[1.0, 0.0, 0.0, 0.6]]\n[[0.0, 0.0, 1.0, 0.6]]\n");
});

test("a legend keeps no colors of the surfaces it leaves out (a '_' label, or past its labels), and a saved figure's colors read are the ones drawn, and saving again draws them again (the array mapped once, a stateful norm called once), as matplotlib's (#4704)", () => {
  const out = run("import io, re\nimport matplotlib.pyplot as plt, numpy as np\nfrom matplotlib.colors import ListedColormap, Normalize\nx, y = np.meshgrid([0., 1.], [0., 1.])\nax = plt.figure().add_subplot(projection='3d')\ns = ax.plot_surface(x, y, x + y, color='red', shade=False, label='_hidden')\nax.legend()\ns.set_facecolor('blue')\nprint(s.get_facecolor().tolist())\nax = plt.figure().add_subplot(projection='3d')\na = ax.plot_surface(x, y, x + y, color='red', shade=False)\nb = ax.plot_surface(x, y, x - y, color='red', shade=False)\nax.legend(['first'])\nb.set_facecolor('blue')\nprint(b.get_facecolor().tolist())\nclass Flip(Normalize):\n    n = 0\n    def __call__(self, value, clip=None):\n        Flip.n += 1\n        return np.zeros(np.shape(value)) if Flip.n % 2 else np.ones(np.shape(value))\nax = plt.figure().add_subplot(projection='3d')\ns = ax.plot_surface(x, y, x + y, cmap=ListedColormap(['red', 'blue']), norm=Flip())\nfor _ in range(2):\n    buf = io.StringIO(); ax.figure.savefig(buf, format='svg')\n    print(re.findall(r'fill=\"(#[0-9a-f]{6})\"', buf.getvalue())[-1], s.get_facecolor().tolist(), s.get_facecolor().tolist())");
  assert.equal(out, "[[0.0, 0.0, 1.0, 1.0]]\n[[0.0, 0.0, 1.0, 1.0]]\n#ff0000 [[1.0, 0.0, 0.0, 1.0]] [[1.0, 0.0, 0.0, 1.0]]\n#ff0000 [[1.0, 0.0, 0.0, 1.0]] [[1.0, 0.0, 0.0, 1.0]]\n");
});

test("a 3-D Axes' axison is False, as matplotlib 3.11's (its Axes3D turns the 2-D axes off when made); a 2-D Axes' follows set_axis_off", () => {
  assert.equal(run([
    "import matplotlib.pyplot as plt",
    "fig = plt.figure(); ax = fig.add_subplot(projection='3d'); out = [ax.axison]",
    "ax.set_axis_off(); out.append(ax.axison); ax.set_axis_on(); out.append(ax.axison); ax.axis('off'); out.append(ax.axison)",
    "ax.axis('on'); out.append(ax.axison); ax.cla(); out.append(ax.axison)",
    "a2 = plt.axes(projection='3d'); a2.set_axis_off(); out.append(a2.axison)",
    "f, b = plt.subplots(); out.append(b.axison); b.set_axis_off(); out.append(b.axison)",
    "print(out)",
  ].join("\n")), "[False, False, False, False, False, False, False, True, False]\n");
});
