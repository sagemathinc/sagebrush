import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Bar and hist edges as matplotlib 3.11.1 draws them (#5217): a NumPy array of edge colors (RGBA rows or names) is
// one color per bar and a single RGB row one color; a list of widths is broadcast with the bars (one for all, one
// each, or matplotlib's shape-mismatch error; an empty list with one bar draws none); hist's edge colors and widths
// are one per dataset, cycled (one dataset's bins all the first, from a list or an array), and an empty width list is
// refused; barh's empty list with one bar draws none, as bar's. Widths from an iterator are read once and drawn,
// cycled, as before, an empty one as
// no width given (matplotlib refuses them). Every other line was checked against matplotlib's
// patches (get_edgecolor, get_linewidth) and errors; widths print in points, the SVG stroke width times 72/100.
// An empty array of edge colors draws both bars unoutlined (#5280): that case prints each bar's
// (fill, opacity, stroke, positive area), so bars that are missing, outlined, see-through or zero-sized all fail.
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("bar and hist edges from arrays and lists as matplotlib's: NumPy colors, broadcast widths, one per dataset", () => {
  const out = run(["-c", `
import io, re
import matplotlib.pyplot as plt, numpy as np
def strokes(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); s = b.getvalue()
    return [(c, round(float(w) * 72 / 100, 3)) for c, w in re.findall(r'<rect[^>]*?stroke="([^"]+)" stroke-width="([^"]+)"/>', s) if c != "currentColor"]
def bars(fig):
    b = io.StringIO(); fig.savefig(b, format="svg"); s = b.getvalue()
    a = lambda r, k: (re.findall(r' %s="([^"]+)"' % k, r) or [None])[0]
    return [(f, a(r, "fill-opacity") or a(r, "opacity"), a(r, "stroke"), float(a(r, "width")) > 0 and float(a(r, "height")) > 0)
            for r, f in re.findall(r'(<rect[^>]*? fill="([^"]+)"[^>]*/>)', s) if f != "none"]
def run(label, f, show=strokes):
    fig, ax = plt.subplots()
    try:
        f(ax); print(label, "->", show(fig))
    except Exception as e:
        print(label, "-> %s: %s" % (type(e).__name__, e))
    plt.close("all")
run("rgba rows", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor=np.array([[1,0,0,1],[0,0,1,1],[0,0.5,0,1]]), linewidth=8))
run("name array", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor=np.array(["r","b","g"]), linewidth=8))
run("one rgb array", lambda ax: ax.bar([0,1], [1,1], edgecolor=np.array([1,0,0]), linewidth=8))
run("width len 2 of 3", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor="b", linewidth=[3,6]))
run("width [5] of 3", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor="b", linewidth=[5]))
run("empty widths one bar", lambda ax: ax.bar([0], [1], edgecolor="b", linewidth=[]))
run("empty widths two bars", lambda ax: ax.bar([0, 1], [1, 1], edgecolor="b", linewidth=[]))
run("barh width 2 of 3", lambda ax: ax.barh([0,1,2], [1,1,1], edgecolor="b", linewidth=[3,6]))
run("empty widths hist", lambda ax: ax.hist([0.3,0.7], bins=2, edgecolor="b", linewidth=[]))
D3 = [[0.3,0.7],[0.2,0.8],[0.4,0.6]]
run("hist 2 sets colors", lambda ax: ax.hist(D3[:2], bins=2, edgecolor=["r","b"]))
run("hist 3 sets, 2 colors", lambda ax: ax.hist(D3, bins=2, edgecolor=["r","b"]))
run("hist 3 sets, 2 widths", lambda ax: ax.hist(D3, bins=2, edgecolor="k", linewidth=[2,6]))
run("hist 2 sets stacked", lambda ax: ax.hist(D3[:2], bins=2, edgecolor=["r","b"], stacked=True))
run("hist 2 sets rgba rows", lambda ax: ax.hist(D3[:2], bins=2, edgecolor=[(1,0,0,1),(0,0,1,1)]))
run("hist 2 sets one rgb", lambda ax: ax.hist(D3[:2], bins=2, edgecolor=(1,0,0)))
run("hist 2 sets empty widths", lambda ax: ax.hist(D3[:2], bins=2, edgecolor="k", linewidth=[]))
run("hist 1 set, name array", lambda ax: ax.hist([0.1, 0.5, 0.9], bins=3, edgecolor=np.array(["r", "b"])))
run("hist 1 set, rgba rows", lambda ax: ax.hist([0.1, 0.5, 0.9], bins=3, edgecolor=np.array([[1,0,0,1],[0,0,1,1]])))
run("hist 1 set, 3 names", lambda ax: ax.hist([0.1, 0.5, 0.9], bins=3, edgecolor=np.array(["r", "g", "b"])))
run("barh empty widths one bar", lambda ax: ax.barh([0], [1], edgecolor="b", linewidth=[]))
D2 = [[.3, .7], [.2, .8]]
run("widths from an iterator, read once", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor="r", linewidth=iter([2,4,6])))
run("barh widths from an iterator", lambda ax: ax.barh([0,1,2], [1,1,1], edgecolor="r", linewidth=iter([2,4,6])))
run("hist, an unused invalid color", lambda ax: ax.hist(D2, bins=2, edgecolor=["r","b","bogus"]))
run("hist, bins=0 before an empty width list", lambda ax: ax.hist([.1,.5,.9], bins=0, linewidth=[]))
run("hist, ec= one per dataset", lambda ax: ax.hist(D2, bins=2, ec=["r","b"]))
run("barh, an empty width list with two bars", lambda ax: ax.barh([0,1], [1,1], edgecolor="r", linewidth=[]))
run("barh, a scalar width and two widths", lambda ax: ax.barh([0,1,2], 1, edgecolor="r", linewidth=[2,6]))
run("bar, an empty array of colors", lambda ax: ax.bar([0,1], [1,1], edgecolor=np.empty((0,4))), bars)
run("hist, a non-number width", lambda ax: ax.hist(D2, bins=2, edgecolor="r", linewidth=[3,"bogus"]))
run("hist, nested widths", lambda ax: ax.hist(D2, bins=2, edgecolor="r", linewidth=[[2],[6]]))
run("short widths iterator, cycled as before", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor="r", lw=iter([2,4])))
run("hist one dataset, an unused invalid width", lambda ax: ax.hist([.1,.5,.9], bins=3, edgecolor="r", linewidth=[3,"bogus"]))
run("hist one dataset, an invalid color in an array", lambda ax: ax.hist([.1,.5,.9], bins=3, edgecolor=np.array(["r","bogus"])))
run("hist, an empty array of colors", lambda ax: ax.hist([.1,.5,.9], bins=3, edgecolor=np.empty((0,4))))
run("hist, an empty list of colors", lambda ax: ax.hist([.1,.5,.9], bins=3, edgecolor=[]))
run("bar, an empty widths iterator", lambda ax: ax.bar([0,1,2], [1,1,1], edgecolor="r", linewidth=iter([])))
run("barh, an empty widths iterator", lambda ax: ax.barh([0,1,2], [1,1,1], edgecolor="r", linewidth=iter([])))
run("hist, an empty widths iterator", lambda ax: ax.hist([.1,.5,.9], bins=3, edgecolor="r", linewidth=iter([])))
`]);
  assert.equal(out, "rgba rows -> [('#ff0000', 8.0), ('#0000ff', 8.0), ('#008000', 8.0)]\nname array -> [('#ff0000', 8.0), ('#0000ff', 8.0), ('#008000', 8.0)]\none rgb array -> [('#ff0000', 8.0), ('#ff0000', 8.0)]\nwidth len 2 of 3 -> ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between 'x' with shape (3,) and 'linewidth' with shape (2,).\nwidth [5] of 3 -> [('#0000ff', 5.0), ('#0000ff', 5.0), ('#0000ff', 5.0)]\nempty widths one bar -> []\nempty widths two bars -> ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between 'x' with shape (2,) and 'linewidth' with shape (0,).\nbarh width 2 of 3 -> ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between 'width' with shape (3,) and 'linewidth' with shape (2,).\nempty widths hist -> TypeError: linewidth must not be an empty sequence\nhist 2 sets colors -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#0000ff', 1.0), ('#0000ff', 1.0)]\nhist 3 sets, 2 colors -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#0000ff', 1.0), ('#0000ff', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nhist 3 sets, 2 widths -> [('#000000', 2.0), ('#000000', 2.0), ('#000000', 6.0), ('#000000', 6.0), ('#000000', 2.0), ('#000000', 2.0)]\nhist 2 sets stacked -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#0000ff', 1.0), ('#0000ff', 1.0)]\nhist 2 sets rgba rows -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#0000ff', 1.0), ('#0000ff', 1.0)]\nhist 2 sets one rgb -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nhist 2 sets empty widths -> TypeError: linewidth must not be an empty sequence\nhist 1 set, name array -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nhist 1 set, rgba rows -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nhist 1 set, 3 names -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nbarh empty widths one bar -> []\nwidths from an iterator, read once -> [('#ff0000', 2.0), ('#ff0000', 4.0), ('#ff0000', 6.0)]\nbarh widths from an iterator -> [('#ff0000', 2.0), ('#ff0000', 4.0), ('#ff0000', 6.0)]\nhist, an unused invalid color -> ValueError: Invalid RGBA argument: 'bogus'\nhist, bins=0 before an empty width list -> ValueError: `bins` must be positive, when an integer\nhist, ec= one per dataset -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#0000ff', 1.0), ('#0000ff', 1.0)]\nbarh, an empty width list with two bars -> ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between 'width' with shape (2,) and 'linewidth' with shape (0,).\nbarh, a scalar width and two widths -> ValueError: shape mismatch: objects cannot be broadcast to a single shape.  Mismatch is between 'y' with shape (3,) and 'linewidth' with shape (2,).\nbar, an empty array of colors -> [('#1f77b4', None, None, True), ('#1f77b4', None, None, True)]\nhist, a non-number width -> ValueError: could not convert string to float: np.str_('bogus')\nhist, nested widths -> TypeError: only 0-dimensional arrays can be converted to Python scalars\nshort widths iterator, cycled as before -> [('#ff0000', 2.0), ('#ff0000', 4.0), ('#ff0000', 2.0)]\nhist one dataset, an unused invalid width -> [('#ff0000', 3.0), ('#ff0000', 3.0), ('#ff0000', 3.0)]\nhist one dataset, an invalid color in an array -> ValueError: Invalid RGBA argument: 'bogus'\nhist, an empty array of colors -> TypeError: edgecolor must not be an empty sequence\nhist, an empty list of colors -> TypeError: edgecolor must not be an empty sequence\nbar, an empty widths iterator -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nbarh, an empty widths iterator -> [('#ff0000', 1.0), ('#ff0000', 1.0), ('#ff0000', 1.0)]\nhist, an empty widths iterator -> TypeError: float() argument must be a string or a real number, not 'list_iterator'\n");
});
