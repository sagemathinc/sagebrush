import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Legend proxies (#5618, the #4202 course track): matplotlib.lines.Line2D made directly and a plain
// matplotlib.patches.Patch as legend(handles=[...]) entries, as matplotlib 3.11.1 takes them.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("Line2D(xdata, ydata, **props): matplotlib's defaults and getters, its errors, plot's lines its instances", () => {
  const out = run([
    "import matplotlib.pyplot as plt",
    "from matplotlib.lines import Line2D",
    "l = Line2D([0], [0]); print(repr(l.get_label()), l.get_color(), l.get_linestyle(), l.get_marker(), l.get_linewidth(), l.get_markersize(), l.get_markerfacecolor(), l.get_markeredgecolor(), l.get_alpha())",
    "l = Line2D([0], [0], marker='o', color='w', label='Scatter', markerfacecolor='g', markersize=15)",
    "print(l.get_label(), l.get_color(), l.get_linestyle(), l.get_marker(), l.get_markerfacecolor(), l.get_markeredgecolor(), l.get_markersize())",
    "l = Line2D([0, 1], [0, 1], ls='--', lw=3, c='r', alpha=0.5); print(l.get_linestyle(), l.get_linewidth(), l.get_color(), l.get_alpha())",
    "for bad in (dict(foo=1), dict(ls='zz')):",
    "    try: Line2D([0], [0], **bad)",
    "    except Exception as e: print(type(e).__name__, e)",
    "try: Line2D([0])",
    "except TypeError as e: print(e)",
    // (a property not modelled: refused by name, never ignored)
    "try: Line2D([0], [0], drawstyle='steps')",
    "except NotImplementedError as e: print('NotImplementedError')",
    "h = plt.plot([1], [1])[0]; print(isinstance(h, Line2D), type(h).__module__)",
  ].join("\n"));
  assert.equal(out, [
    "'' C0 - None 1.5 6.0 C0 C0 None",
    "Scatter w - o g w 15.0",
    "-- 3.0 r 0.5",
    "AttributeError Line2D.set() got an unexpected keyword argument 'foo'",
    "ValueError 'zz' is not a valid value for ls.",
    "Line2D.__init__() missing 1 required positional argument: 'ydata'",
    "NotImplementedError",
    "True matplotlib.lines",
    "",
  ].join("\n"));
});

test("legend(handles=...) of Line2D and Patch proxies: their labels ('' for none) and swatches (line, dash, marker face and edge, a patch's face)", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "from matplotlib.lines import Line2D",
    "from matplotlib.patches import Patch",
    "def swatches(fig):",
    "    s = fig._svg(); out = []",
    "    for g in re.findall(r'class=\"sb-legend\">(.*?)</g>', s):",
    "        out += [re.sub(r' (x|y|cx|cy|d|width|height)=\"[^\"]*\"', '', e) for e in re.findall(r'<(?:rect|path|circle)[^>]*', g)[1:]]",
    "    return out",
    "fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1], color='C0')",
    "L = ax.legend(handles=[Line2D([0], [0], color='C0', label='model'), Line2D([0], [0], ls='--', color='r')])",
    "print([t.get_text() for t in L.get_texts()]); print(swatches(fig))",
    "L = ax.legend(handles=[Patch(facecolor='orange', label='proxy'), Line2D([0], [0], marker='o', color='w', markerfacecolor='g', markeredgecolor='k', label='pts'), Line2D([0], [0], marker='s', ls='None', color='b', label='sq')])",
    "print([t.get_text() for t in L.get_texts()]); print(swatches(fig))",
    "plt.close('all'); fig, ax = plt.subplots(); ax.plot([0, 1], [1, 0])",
    "L = fig.legend(handles=[Patch(facecolor='orange', edgecolor='k', label='p2')]); print([t.get_text() for t in L.get_texts()]); print(swatches(fig))",
  ].join("\n"));
  assert.equal(out, [
    "['model', '']",
    "['<path stroke=\"#1f77b4\" stroke-width=\"2.08\"/', '<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-dasharray=\"6,4\"/']",
    "['proxy', 'pts', 'sq']",
    "['<rect fill=\"orange\"/', '<path stroke=\"#ffffff\" stroke-width=\"2.08\"/', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#000000\" stroke-width=\"1\"/', '<rect fill=\"#0000ff\"/']",
    "['p2']",
    "['<rect fill=\"orange\" stroke=\"#000000\" stroke-width=\"1\"/']",
    "",
  ].join("\n"));
});
