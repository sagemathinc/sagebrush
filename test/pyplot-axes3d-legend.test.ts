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
