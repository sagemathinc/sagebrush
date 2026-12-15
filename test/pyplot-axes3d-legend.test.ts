import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes3D.legend (#4308, from the course-notebook nightly): a 3-D Axes' legend, as matplotlib's. The expected lines
// of the first test are what CPython 3.14.10's Matplotlib 3.11.1 (NumPy 2.5.1) prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("a 3-D Axes' legend(): its labelled surfaces (a patch of the first face's color, shaded) and wireframes (a line), unlabelled ones left out, title, fontsize, explicit handles, as matplotlib's", () => {
  const out = run("import numpy as np\nimport matplotlib.pyplot as plt\nX, Y = np.meshgrid([0, 1, 2], [0, 1, 2]); Z = X + Y\nax = plt.figure().add_subplot(projection='3d')\nax.plot_surface(*np.meshgrid([0, 1], [0, 1]), np.array([[0, 1], [1, 2]]), label='s0')\nL = ax.legend()\nprint([t.get_text() for t in L.get_texts()], ax.get_legend() is L)\nax = plt.figure().add_subplot(projection='3d')\ns = ax.plot_surface(X, Y, Z, label='s')\nw = ax.plot_wireframe(X, Y, Z + 3, label='w', color='red', linewidth=2)\nc = ax.plot_surface(X, Y, Z + 6, cmap='viridis', label='c')\nax.plot_surface(X, Y, Z - 3)\nL = ax.legend(title='T', fontsize=8)\nprint([t.get_text() for t in L.get_texts()], L.get_title().get_text(), [t.get_fontsize() for t in L.get_texts()])\nfor h in L.legend_handles:\n    print(type(h).__name__, [round(float(v), 4) for v in h.get_facecolor()] if type(h).__name__ == 'Rectangle' else (h.get_color(), h.get_linewidth()))\nL = ax.legend([w, s], ['W', 'S']); print([t.get_text() for t in L.get_texts()], [type(h).__name__ for h in L.legend_handles])\n");
  assert.equal(out, "['s0'] True\n['s', 'w', 'c'] T [8.0, 8.0, 8.0]\nRectangle [0.12, 0.4605, 0.6966, 1.0]\nLine2D (array([1., 0., 0., 1.]), 2.0)\nRectangle [0.1276, 0.5669, 0.5506, 1.0]\n['W', 'S'] ['Line2D', 'Rectangle']\n");
});

test("a 3-D Axes' legend is placed in the Axes' box as matplotlib draws it (ax.bbox once drawn: the square the 3-D box is drawn in): loc and bbox_to_anchor as matplotlib's", () => {
  const out = run([
    "import re, numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1, 2], [0, 1, 2])",
    "def box(figsize=(6.4, 4.8), spec=(1, 1, 1), **kw):",
    "    ax = plt.figure(figsize=figsize).add_subplot(*spec, projection='3d'); ax.plot_surface(X, Y, X + Y, label='s'); ax.legend(**kw)",
    "    m = re.search(r'class=\"sb-legend\"><rect x=\"([-0-9.]+)\" y=\"([-0-9.]+)\" width=\"([0-9.]+)\" height=\"([0-9.]+)\"', ax.figure._svg())",
    "    plt.close('all'); x, y, w, h = map(float, m.groups()); return x, y, x + w, y + h",
    "x0, y0, x1, y1 = box(); print(round(x1, 2), round(y0, 2))",
    "x0, y0, x1, y1 = box(loc='lower left'); print(round(x0, 2), round(y1, 2))",
    "x0, y0, x1, y1 = box(loc='center left', bbox_to_anchor=(1.0, 0.5)); print(round(x0, 2), round((y0 + y1) / 2, 2))",
    "x0, y0, x1, y1 = box(loc='upper left', bbox_to_anchor=(0.1, 0.2, 0.5, 0.5)); print(round(x0, 2), round(y0, 2))",
    "x0, y0, x1, y1 = box(spec=(1, 2, 2)); print(round(x1, 2), round(y0, 2))",
    "x0, y0, x1, y1 = box(figsize=(8, 3)); print(round(x1, 2), round(y0, 2))",
  ].join("\n"));
  // (matplotlib 3.11.1's legend boxes after fig.canvas.draw(), from the figure's top left; the 3-D Axes' box is then
  // the square, (143.2, 52.8, 369.6, 369.6) in a default figure: the default ('best', upper right for surfaces) its
  // right edge at 505.86 and top at 64.54; lower left at 150.14, 420.26; center left anchored at (1, 0.5) its left edge
  // at 519.74 and middle at 242.4; upper left in the box (0.1, 0.2, 0.5, 0.5) at 187.1, 175.42; in subplot(1, 2, 2)
  // the default at 569.06, 136.62; in figsize=(8, 3) at 518.56, 42.94. The width is Sagebrush's text measure)
  assert.equal(out, "505.86 64.54\n150.14 420.26\n519.74 242.4\n187.1 175.42\n569.06 136.62\n518.56 42.94\n");
});

test("a 3-D legend's handles as matplotlib's: a surface's given edge color and width, a wireframe's color, width and dashes, and no label of their own (Codex on #5635)", () => {
  const out = run("import numpy as np\nimport matplotlib.pyplot as plt\nX, Y = np.meshgrid([0, 1, 2], [0, 1, 2]); Z = X + Y\nr = lambda a: [round(float(v), 4) for v in np.asarray(a).ravel()]\nax = plt.figure().add_subplot(projection='3d')\nax.plot_surface(X, Y, Z, label='d')\nax.plot_surface(X, Y, Z + 2, shade=False, color='blue', edgecolor='red', linewidth=3, label='e')\nax.plot_surface(X, Y, Z + 4, cmap='viridis', edgecolor='k', label='c')\nax.plot_wireframe(X, Y, Z + 6, color='red', linestyle='--', linewidth=2, label='w')\nax.plot_wireframe(X, Y, Z + 8, linestyle=':', label='w2')\nL = ax.legend()\nfor h in L.legend_handles:\n    if type(h).__name__ == 'Rectangle':\n        print('R', r(h.get_facecolor()), r(h.get_edgecolor()), h.get_linewidth(), repr(h.get_label()))\n    else:\n        print('L', r(np.asarray(h.get_color(), dtype=float) if not isinstance(h.get_color(), str) else [0]), h.get_linewidth(), h.get_linestyle(), repr(h.get_label()))\n");
  assert.equal(out, "R [0.12, 0.4605, 0.6966, 1.0] [0.0, 0.0, 0.0, 0.0] 1.0 ''\nR [0.0, 0.0, 1.0, 1.0] [1.0, 0.0, 0.0, 1.0] 3.0 ''\nR [0.1276, 0.5669, 0.5506, 1.0] [0.0, 0.0, 0.0, 1.0] 1.0 ''\nL [1.0, 0.0, 0.0, 1.0] 2.0 -- ''\nL [0.1216, 0.4667, 0.7059, 1.0] 1.5 -- ''\n");
});

test("a 3-D legend's surface edge is the first face's as drawn, opaque under the collection's alpha; a wireframe's dashes scale with its width; a legend's own handles show their own empty labels (Codex final round on #5635)", () => {
  const out = run("import numpy as np\nimport matplotlib.pyplot as plt\nX, Y = np.meshgrid([0, 1, 2], [0, 1, 2]); Z = X + Y\nr = lambda a: [round(float(v), 4) for v in np.asarray(a, dtype=float).ravel()]\nax = plt.figure().add_subplot(projection='3d')\nax.plot_surface(X, Y, Z, shade=False, color='blue', edgecolor='red', linewidth=3, alpha=.4, label='a')\nax.plot_surface(X, Y, Z + 3, shade=False, color='blue', edgecolor=['red', 'lime', 'black', 'yellow'], linewidth=[2, 4, 6, 8], label='b')\nL = ax.legend()\nfor h in L.legend_handles:\n    print('R', r(h.get_facecolor()), r(h.get_edgecolor()), h.get_linewidth())\n");
  assert.equal(out, "R [0.0, 0.0, 1.0, 0.4] [1.0, 0.0, 0.0, 1.0] 3.0\nR [0.0, 0.0, 1.0, 1.0] [0.0, 0.0, 0.0, 1.0] 2.0\n");
  // (matplotlib 3.11.1's swatch dashes in its SVG, in points: '--' at width 2 7.4,3.2 and at 4 14.8,6.4; ':' 2,3.3;
  // '-.' 12.8,3.2,2,3.2; (1, (2, 1)) at 2 4,2 offset 2. Sagebrush's SVG is in pixels, 100 to the inch: x 100/72)
  const dashes = run([
    "import re, numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1, 2], [0, 1, 2])",
    "for ls, lw in (('--', 2), ('--', 4), (':', 2), ('-.', 2), ((1, (2, 1)), 2)):",
    "    ax = plt.figure().add_subplot(projection='3d'); ax.plot_wireframe(X, Y, X + Y, linestyle=ls, linewidth=lw, label='w'); ax.legend()",
    "    s = ax.figure._svg(); g = s[s.find('sb-legend'):]",
    "    m = re.search(r'stroke-dasharray=\"([0-9.,]+)\"(?: stroke-dashoffset=\"([0-9.]+)\")?', g)",
    "    print(m.groups()); plt.close('all')",
    "ax = plt.figure().add_subplot(projection='3d'); w = ax.plot_wireframe(X, Y, X + Y, label='wire'); s_ = ax.plot_surface(X, Y, X + Y, label='surface')",
    "L = ax.legend(handles=[w, s_]); print([t.get_text() for t in L.get_texts()], [t.get_text() for t in ax.legend(handles=L.legend_handles).get_texts()])",
  ].join("\n"));
  assert.equal(dashes, "('10.28,4.44', None)\n('20.56,8.89', None)\n('2.78,4.58', None)\n('17.78,4.44,2.78,4.44', None)\n('5.56,2.78', '2.78')\n['wire', 'surface'] ['', '']\n");
});

test("a 3-D legend's surface edge keeps an alpha of its own (a one-row grid's too); empty, odd-length, offset and array dash patterns, and a width of 0, as matplotlib's (Codex narrow checks on #5635)", () => {
  // (matplotlib 3.11.1: an edge (1, 0, 0, .25) under alpha=.25 stays (1, 0, 0, .25); (0, []) saves solid; at width 2
  // (5, (2, 1, 1)) is 4,2,2 points offset 2 (the offset within the pattern's length) and (1, np.array([2, 1])) 4,2
  // offset 2. Sagebrush's SVG is in pixels, 100 to the inch: x 100/72)
  const out = run([
    "import re, numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1, 2], [0, 1, 2])",
    "ax = plt.figure().add_subplot(projection='3d')",
    "ax.plot_surface(X, Y, X + Y, shade=False, color='blue', edgecolor=(1, 0, 0, .25), alpha=.25, linewidth=3, label='a')",
    "print([round(float(v), 4) for v in ax.legend().legend_handles[0].get_edgecolor()])",
    "for ls in ((0, []), (5, (2, 1, 1)), (1, np.array([2, 1]))):",
    "    plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); ax.plot_wireframe(X, Y, X + Y, linestyle=ls, linewidth=2, label='w'); ax.legend()",
    "    s = ax.figure._svg(); g = s[s.find('sb-legend'):]",
    "    m = re.search(r'stroke-dasharray=\"([0-9.,]+)\"(?: stroke-dashoffset=\"([0-9.]+)\")?', g)",
    // (no dashes: a swatch line there all the same, solid, not none at all)
    "    sw = re.search(r'<path d=\"M[-0-9.]+ [-0-9.]+h[0-9.]+\" stroke=', g)",
    "    print(m.groups() if m else ('solid' if sw else 'missing'))",
    // (a width of 0: no dashes to scale, no error; its handle's width 0, as matplotlib's)
    "for ls in ('--', (1, (2, 1))):",
    "    plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); ax.plot_wireframe(X, Y, X + Y, linestyle=ls, linewidth=0, label='w')",
    "    print(ax.legend().legend_handles[0].get_linewidth())",
    // (a one-row grid's surface: no face drawn, its edge as given, (1, 0, 0, .25) as matplotlib's)
    "X1, Y1 = np.meshgrid([0, 1, 2], [0]); plt.close('all'); ax = plt.figure().add_subplot(projection='3d')",
    "ax.plot_surface(X1, Y1, X1 + Y1, shade=False, color='blue', edgecolor=(1, 0, 0, .25), label='s')",
    "print([round(float(v), 4) for v in ax.legend().legend_handles[0].get_edgecolor()])",
  ].join("\n"));
  assert.equal(out, "[1.0, 0.0, 0.0, 0.25]\nsolid\n('5.56,2.78,2.78', '2.78')\n('5.56,2.78', '2.78')\n0.0\n0.0\n[1.0, 0.0, 0.0, 0.25]\n");
});

test("a wireframe's legend handle reads back '--' whatever its style, solid too, and so does a 2-D hlines/vlines one's: matplotlib's LineCollection handler gives its line the collection's dashes (#5708)", () => {
  // (matplotlib 3.11.1, as #5708 reports: '--' for a solid wireframe's handle, its swatch still drawn solid)
  const out = run([
    "import re, numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1, 2], [0, 1, 2])",
    "for kw in ({}, {'linestyle': '-'}, {'linestyle': 'solid'}, {'linestyle': '--'}, {'linestyle': ':'}, {'linestyle': (0, ())}, {'linewidth': 0}):",
    "    plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); ax.plot_wireframe(X, Y, X + Y, label='w', **kw)",
    "    L = ax.legend(); h = L.legend_handles[0]",
    "    print(type(h).__name__, h.get_linestyle(), ax.legend(handles=L.legend_handles, labels=['x']).legend_handles[0].get_linestyle())",
    // (the solid one's swatch still drawn solid)
    "plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); ax.plot_wireframe(X, Y, X + Y, label='w'); ax.legend()",
    "s = ax.figure._svg(); print('stroke-dasharray' in s[s.find('sb-legend'):])",
    "for ls in ('solid', 'dashed', ':'):",
    "    plt.close('all'); f, ax = plt.subplots(); ax.vlines([1, 2], 0, 1, linestyles=ls, label='v'); ax.hlines([1], 0, 1, linestyles=ls, label='h')",
    "    print([h.get_linestyle() for h in ax.legend().legend_handles])",
    // (the collection's own segments keep no such style: a line plotted after reads back its own)
    "plt.close('all'); f, ax = plt.subplots(); ax.vlines([1], 0, 1, label='v'); ln, = ax.plot([0, 1], label='p')",
    "print([h.get_linestyle() for h in ax.legend().legend_handles], ln.get_linestyle())",
  ].join("\n"));
  assert.equal(out, "Line2D -- --\n".repeat(7) + "False\n['--', '--']\n['--', '--']\n['--', '--']\n['--', '-'] -\n");
});

test("a 3-D legend of a wireframe with no color or no width raises matplotlib's IndexError; color='none' is no colors; an unlabelled one left out of the legend raises none (#5653)", () => {
  // (matplotlib 3.11.1's LineCollection handler reads the first width and the first color: colors=[], linewidths=[]
  // and color='none' (to_rgba_array('none') is empty, in any case) leave none, and ax.legend() raises IndexError)
  const out = run([
    "import numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1], [0, 1])",
    "for style in ({'colors': []}, {'linewidths': []}, {'color': 'none'}, {'color': 'None'}, {'colors': np.zeros((0, 4))}):",
    "    plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); w = ax.plot_wireframe(X, Y, X + Y, label='w', **style)",
    "    try: ax.legend(); print('no error')",
    "    except IndexError: print('IndexError', w.get_color().shape, len(w.get_linewidth()))",
    // (set_color('none') and set_linewidth([]) the same; a legend of explicit handles and a figure's legend too)
    "plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); w = ax.plot_wireframe(X, Y, X + Y, label='w')",
    "w.set_color('none'); print(w.get_color().shape)",
    "for f in (lambda: ax.legend(handles=[w]), lambda: ax.figure.legend()):",
    "    try: f(); print('no error')",
    "    except IndexError: print('IndexError')",
    "w.set_color('red'); w.set_linewidth([])",
    "try: ax.legend(); print('no error')",
    "except IndexError: print('IndexError')",
    // (unlabelled, it isn't in the legend: no error, the surface's entry alone; legend(labels) takes it first, and raises)
    "plt.close('all'); ax = plt.figure().add_subplot(projection='3d'); ax.plot_wireframe(X, Y, X + Y, colors=[]); ax.plot_surface(X, Y, X + Y, label='s')",
    "print([t.get_text() for t in ax.legend().get_texts()])",
    "try: ax.legend(['a', 'b']); print('no error')",
    "except IndexError: print('IndexError')",
  ].join("\n"));
  assert.equal(out, "IndexError (0, 4) 1\nIndexError (1, 4) 0\nIndexError (0, 4) 1\nIndexError (0, 4) 1\nIndexError (0, 4) 1\n(0, 4)\nIndexError\nIndexError\nIndexError\n['s']\nIndexError\n");
});

test("a 3-D wireframe's width reset, its style keywords in matplotlib's order, '_nolegend_' left out of a legend of labels, legend()'s own argument errors first, an explicit None label shown (Codex on #8570)", () => {
  // (matplotlib 3.11.1: set_linewidth(None) resets the width (lines.linewidth, 1.5); linewidths= is set first and
  // linewidth= over it, colors= and color= the last given; legend(['a']) skips a '_nolegend_' artist and labels the
  // surface; a bad bbox_to_anchor or fontsize raises its TypeError or ValueError before the handler's IndexError;
  // handles=[w], labels=[None] draws an entry 'None', and so raises)
  const out = run([
    "import numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1], [0, 1]); Z = X + Y",
    "def new():",
    "    plt.close('all'); return plt.figure().add_subplot(projection='3d')",
    "def tryit(f):",
    "    try: return f()",
    "    except Exception as e: return type(e).__name__",
    "ax = new(); w = ax.plot_wireframe(X, Y, Z, label='w'); w.set_linewidth(None); ax.plot_surface(X, Y, Z, label='s')",
    "print(w.get_linewidth(), [t.get_text() for t in ax.legend().get_texts()], ax.legend().legend_handles[0].get_linewidth())",
    "for kw in (dict(colors=[], color='red'), dict(linewidths=[], linewidth=2), dict(linewidth=2, linewidths=[])):",
    "    ax = new(); ax.plot_wireframe(X, Y, Z, label='w', **kw)",
    "    print(tryit(lambda: (lambda h: (h.get_color().tolist(), h.get_linewidth()))(ax.legend().legend_handles[0])))",
    "ax = new(); ax.plot_wireframe(X, Y, Z, colors=[], label='_nolegend_'); ax.plot_surface(X, Y, Z, label='s')",
    "print(tryit(lambda: [(type(h).__name__, t.get_text()) for h, t in zip(*(lambda L: (L.legend_handles, L.get_texts()))(ax.legend(['a'])))]))",
    "print(tryit(lambda: [t.get_text() for t in ax.figure.legend(['a']).get_texts()]))",
    "ax = new(); w = ax.plot_wireframe(X, Y, Z, colors=[], label='w')",
    "print(tryit(lambda: ax.legend(bbox_to_anchor=(0,))), tryit(lambda: ax.legend(fontsize='invalid')), tryit(lambda: ax.legend()))",
    "w.set_label(None); print(tryit(lambda: ax.legend(handles=[w], labels=[None])))",
  ].join("\n"));
  assert.equal(out, "[1.5] ['w', 's'] 1.5\n([1.0, 0.0, 0.0, 1.0], 1.5)\n([0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1.0], 2.0)\n([0.12156862745098039, 0.4666666666666667, 0.7058823529411765, 1.0], 2.0)\n[('Rectangle', 'a')]\n['a']\nTypeError ValueError IndexError\nIndexError\n");
});

test("legend(handles, labels) reads one label per handle, as matplotlib's zip: an iterator of labels keeps the rest, and a wireframe with no color still raises (Codex on #8570)", () => {
  // (matplotlib 3.11.1: ax.legend([w], iter(['a', 'b', 'c'])) and the figure's leave ['b', 'c'] in the iterator, a
  // 2-D legend of two lines and a generator of four leaves two; a labelled wireframe with colors=[] or linewidths=[]
  // raises IndexError with an iterator of labels as with a list)
  const out = run([
    "import numpy as np, matplotlib.pyplot as plt",
    "X, Y = np.meshgrid([0, 1], [0, 1]); Z = X + Y",
    "ax = plt.figure().add_subplot(projection='3d'); w = ax.plot_wireframe(X, Y, Z)",
    "names = iter(['a', 'b', 'c']); L = ax.legend([w], names); print([t.get_text() for t in L.get_texts()], list(names))",
    "names = iter(['a', 'b', 'c']); L = ax.figure.legend([w], names); print([t.get_text() for t in L.get_texts()], list(names))",
    "plt.close('all'); fig, ax = plt.subplots(); l1, = ax.plot([0, 1]); l2, = ax.plot([1, 0])",
    "names = (s for s in ['p', 'q', 'r', 's']); L = ax.legend([l1, l2], names); print([t.get_text() for t in L.get_texts()], list(names))",
    "plt.close('all'); ax = plt.figure().add_subplot(projection='3d')",
    "for kw in ({'colors': []}, {'linewidths': []}):",
    "    w = ax.plot_wireframe(X, Y, Z, label='w', **kw)",
    "    try: ax.legend([w], iter(['x'])); print('no error')",
    "    except IndexError: print('IndexError')",
  ].join("\n"));
  assert.equal(out, "['a'] ['b', 'c']\n['a'] ['b', 'c']\n['p', 'q'] ['r', 's']\nIndexError\nIndexError\n");
});
