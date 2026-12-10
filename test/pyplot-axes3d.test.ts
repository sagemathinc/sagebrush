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

test("a 3-D Axes is drawn: its description, the surface's patches, tick and axis labels (turned along their axis); its 2-D plotting methods, polar and unknown projections refused", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nfig = plt.figure()\nax = fig.add_subplot(projection='3d')\nX, Y = np.meshgrid(np.linspace(0, 1, 5), np.linspace(0, 1, 5))\nax.plot_surface(X, Y, X * Y)\nax.plot_wireframe(X, Y, X * Y + 1, rstride=2, cstride=2)\nax.set_xlabel('x'); ax.set_zlabel('height')\nsvg = fig._svg()\nprint(fig.description())\nprint(svg.count('fill=\"#'), '>1.0</text>' in svg, '>height</text>' in svg, 'rotate(' in svg)\nfor name, call in ((\"plot\", lambda: ax.plot([0, 1], [0, 1], [0, 1])), (\"polar\", lambda: plt.figure().add_subplot(projection='polar')),\n                   (\"unknown\", lambda: plt.subplot(projection='bogus'))):\n    try:\n        call()\n    except Exception as e:\n        print(name, type(e).__name__, e)");
  assert.equal(out,
    "Plot: 3-D axes: surface of 16 patches, wireframe of 6 lines; x (x) from -0.07292 to 1.073, y from -0.07292 to 1.073, z (height) from -0.04167 to 2.042\n" +
    "16 True True True\n" +
    "plot NotImplementedError Axes3D.plot: Sagebrush's 3-D Axes draws plot_surface and plot_wireframe so far\n" +
    "polar NotImplementedError add_subplot(projection='polar'): Sagebrush draws rectilinear and 3-D Axes only\n" +
    "unknown ValueError Unknown projection 'bogus'\n");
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

test("axlim_clip leaves out what is past the limits; a label's pad and color; wireframe styles drawn; projection=False is the rectilinear Axes, as before", () => {
  const out = run("import matplotlib.pyplot as plt, numpy as np\nX, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])\nax = plt.figure().add_subplot(projection='3d')\nax.set_zlim(0, 1)\nax.plot_wireframe(X, Y, X * 0 + 1.2, axlim_clip=True, color='#00ff00')\nax.plot_surface(X, Y, X * 0 + 1.5, axlim_clip=True, color='#0000ff', shade=False)\nax.set_zlabel('Height', labelpad=70, color='#ff00ff')\nsvg = ax.figure._svg()\nprint('#00ff00' in svg, '#0000ff' in svg, 'fill=\"#ff00ff\"' in svg)\nw = ax.plot_wireframe(X, Y, X * 0 + 0.5, linestyles=['--', ':'], color='#00ff00')\nsvg = ax.figure._svg()\nprint(svg.count('stroke=\"#00ff00\"'), 'stroke-dasharray' in svg)\nprint(type(plt.axes(projection=False)).__name__)");
  assert.equal(out, "False False True\n6 True\nAxes\n");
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

// (#4367: no Matplotlib on the build machine; each shade is worked by hand from Matplotlib's documented model: the
// face's unit normal (-1, 0, 1)/sqrt(2) dotted with the light's direction s, the color times 0.3 + 0.7 (s + 1) / 2)
test("matplotlib.colors.LightSource (the issue's case): azdeg, altdeg (315, 45 by default), its direction, shading plot_surface and Poly3DCollection; mplot3d's own light is LightSource(225, 19.4712); hillshading refused", () => {
  const out = run("import numpy as np, matplotlib.pyplot as plt\nfrom matplotlib.colors import LightSource\nfrom mpl_toolkits.mplot3d.art3d import Poly3DCollection\nf = lambda t: [round(float(v), 10) for v in np.asarray(t).ravel()]\nls = LightSource(azdeg=0, altdeg=90)\nprint(ls.azdeg, ls.altdeg, f(ls.direction), type(ls.direction).__name__)\nd = LightSource()\nprint(d.azdeg, d.altdeg, d.hsv_min_val, d.hsv_max_val, d.hsv_min_sat, d.hsv_max_sat, f(d.direction))\nX, Y = np.meshgrid([0.0, 1, 2], [0.0, 1, 2])\nax = plt.figure().add_subplot(projection='3d')\nfor light in (LightSource(270, 45), LightSource(90, 45), ls, d, LightSource(azdeg=np.float64(270), altdeg=-45)):\n    s = ax.plot_surface(X, Y, X, color='#ff0000', lightsource=light)\n    print(len(s.get_facecolor()), f(s.get_facecolor()[0]))\ns = ax.plot_surface(X, Y, X, color='#ff0000', lightsource=LightSource(225, 19.4712))\nprint(f(s.get_facecolor()) == f(ax.plot_surface(X, Y, X, color='#ff0000').get_facecolor()))\np = Poly3DCollection([[(0, 0, 0), (1, 0, 1), (1, 1, 1), (0, 1, 0)]], shade=True, lightsource=ls, facecolors='#0000ff', edgecolors='#00ff00')\nprint(f(p.get_facecolor()), f(p.get_edgecolor()))\nfor name in ('hillshade', 'shade', 'shade_rgb', 'shade_normals', 'blend_hsv', 'blend_soft_light', 'blend_overlay'):\n    try:\n        getattr(ls, name)(X, X)\n    except NotImplementedError as e:\n        print(name, type(e).__name__)");
  assert.equal(out,
    "0 90 [0.0, 0.0, 1.0] ndarray\n" +
    "315 45 0 1 1 0 [-0.5, 0.5, 0.7071067812]\n" +
    "4 [1.0, 0.0, 0.0, 1.0]\n" +
    "4 [0.65, 0.0, 0.0, 1.0]\n" +
    "4 [0.8974873734, 0.0, 0.0, 1.0]\n" +
    "4 [0.9487436867, 0.0, 0.0, 1.0]\n" +
    "4 [0.65, 0.0, 0.0, 1.0]\n" +
    "True\n" +
    "[0.0, 0.0, 0.8974873734, 1.0] [0.0, 0.8974873734, 0.0, 1.0]\n" +
    "hillshade NotImplementedError\n" +
    "shade NotImplementedError\n" +
    "shade_rgb NotImplementedError\n" +
    "shade_normals NotImplementedError\n" +
    "blend_hsv NotImplementedError\n" +
    "blend_soft_light NotImplementedError\n" +
    "blend_overlay NotImplementedError\n");
});

// (PR #8433's review: what CPython 3.14.10's Matplotlib 3.11.1 (NumPy 2.5.1) prints, as the rows above)
test("LightSource's angles as Matplotlib's NumPy takes them: float32 kept (its deg2rad rounded in float32), an infinite angle a NaN (the surface unshaded), a 0-d array; arrays not 0-d, a Fraction, a Decimal and a direction not of 3 numbers refused as matplotlib's", () => {
  const out = run("import warnings\nimport numpy as np, matplotlib.pyplot as plt\nfrom fractions import Fraction\nfrom decimal import Decimal\nfrom matplotlib.colors import LightSource\nwarnings.simplefilter('ignore')\nf = lambda t: [round(float(v), 10) for v in np.asarray(t, dtype=float).ravel()]\nX, Y = np.meshgrid([0., 1.], [0., 1.])\nclass L:\n    def __init__(s, d): s.direction = d\nfor az, alt in ((np.float32(13.019), np.float32(-41.124)), (np.int16(-90), 0), (float('inf'), 12), (12, float('-inf')),\n                (np.array(12.0), 3.0), (np.array([12.0]), 3.0), (12.0, np.array([3.0])), (Fraction(63, 5), Fraction(-253, 7)),\n                (Decimal('13.1'), Decimal('-41.5'))):\n    ls = LightSource(az, alt)\n    try:\n        d = ls.direction\n        out = '%s %s %s' % (d.dtype, d.shape, f(d))\n    except Exception as e:\n        out = '%s %s' % (type(e).__name__, e)\n    try:\n        out += ' | %s' % f(plt.figure().add_subplot(projection='3d').plot_surface(X, Y, X, color='#ff0000', lightsource=ls).get_facecolor()[0])\n    except Exception as e:\n        out += ' | %s %s' % (type(e).__name__, e)\n    plt.close('all')\n    print(out)\nfor d in (np.array([[0., 1, 1], [0, 0, 0], [1, 1, 1]]), np.array([0., 0., 1., 0.]), np.float64(1.0), [0, 0, 1]):\n    try:\n        print(f(plt.figure().add_subplot(projection='3d').plot_surface(X, Y, X, color='#ff0000', lightsource=L(d)).get_facecolor()[0]))\n    except Exception as e:\n        print(type(e).__name__, e)");
  assert.equal(out,
    "float32 (3,) [0.1696963161, 0.7339250445, -0.6576908231] | [0.4452321301, 0.0, 0.0, 1.0]\n" +
    "float64 (3,) [-1.0, -8.74e-08, 0.0] | [0.8974873734, 0.0, 0.0, 1.0]\n" +
    "float64 (3,) [nan, nan, 0.2079116908] | [1.0, 0.0, 0.0, 1.0]\n" +
    "float64 (3,) [nan, nan, nan] | [1.0, 0.0, 0.0, 1.0]\n" +
    "float64 (3,) [0.2076267551, 0.9768070834, 0.0523359562] | [0.6115674881, 0.0, 0.0, 1.0]\n" +
    "ValueError setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (3,) + inhomogeneous part. | ValueError setting an array element with a sequence. The requested array has an inhomogeneous shape after 1 dimensions. The detected shape was (3,) + inhomogeneous part.\n" +
    "float64 (3, 1) [0.2076267551, 0.9768070834, 0.0523359562] | IndexError index 3 is out of bounds for axis 1 with size 1\n" +
    "TypeError loop of ufunc does not support argument 0 of type Fraction which has no callable radians method | TypeError loop of ufunc does not support argument 0 of type Fraction which has no callable radians method\n" +
    "TypeError loop of ufunc does not support argument 0 of type decimal.Decimal which has no callable radians method | TypeError loop of ufunc does not support argument 0 of type decimal.Decimal which has no callable radians method\n" +
    "ValueError operands could not be broadcast together with shapes (1,1,3) (1,4) \n" +
    "ValueError matmul: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature (n?,k),(k,m?)->(n?,m?) (size 4 is different from 3)\n" +
    "ValueError matmul: Input operand 1 does not have enough dimensions (has 0, gufunc core with signature (n?,k),(k,m?)->(n?,m?) requires 1)\n" +
    "[0.8974873734, 0.0, 0.0, 1.0]\n");
});
