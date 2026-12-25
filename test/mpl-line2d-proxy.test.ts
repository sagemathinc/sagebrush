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
    "['<path stroke=\"#1f77b4\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-dasharray=\"6,4\"/']",
    "['proxy', 'pts', 'sq']",
    "['<rect fill=\"orange\"/', '<path stroke=\"#ffffff\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#000000\" stroke-width=\"1.38889\"/', '<rect fill=\"#0000ff\" stroke=\"#0000ff\" stroke-width=\"1.38889\"/']",
    "['p2']",
    "['<rect fill=\"orange\" stroke=\"#000000\" stroke-width=\"1.39\"/']",
    "",
  ].join("\n"));
});

test("review of #7437: getters on plot's lines, matplotlib's property checks, marker sizes, faces, edges and alpha in swatches, rcParams' defaults and the color cycle, handle types", () => {
  const out = run([
    "import re, matplotlib as mpl, matplotlib.pyplot as plt",
    "from matplotlib import cycler",
    "from matplotlib.lines import Line2D",
    "from matplotlib.patches import Patch",
    "def t(**k):",
    "    try:",
    "        l = Line2D([0], [0], **k); return (l.get_color(), l.get_linewidth(), l.get_markersize(), l.get_mfc(), l.get_mec(), l.get_mew())",
    "    except Exception as e: return (type(e).__name__, str(e))",
    "for k in [dict(ls=1), dict(alpha=2), dict(alpha='.25'), dict(marker='bad-marker'), dict(c='g', color='r'), dict(color='r', c='g'),",
    "          dict(lw='2.5', ms='10'), dict(mfc='auto', mec='auto', color='r'), dict(mew=4), dict(marker='p'), dict(antialiased=False)]:",
    "    print(t(**k))",
    "for a in ((0, 0), ([0], 0)):",
    "    try: Line2D(*a)",
    "    except RuntimeError as e: print(e)",
    "print(Line2D([0, 1], [0, 1]).get_xdata())",
    // (plot's lines: the marker colors as given, matplotlib's ('g', 'b'), TESTS and Codex on #7437)
    "l = plt.plot([0], [0], c='r', marker='o', mfc='g', mec='b', mew=3)[0]; print(l.get_mfc(), l.get_mec(), l.get_mew())",
    "def sw(fig):",
    // (a marker's alpha group closed in place, so the legend's own </g> ends the match)
    "    s = re.sub(r'(<g opacity=\"[^\"]*\">)(<[^>]*/>)</g>', r'\\1\\2', fig._svg()); out = []",
    "    for g in re.findall(r'class=\"sb-legend\">(.*?)</g>', s):",
    "        out += [re.sub(r' (x|y|cx|cy|d|width|height)=\"[^\"]*\"', '', e) for e in re.findall(r'<(?:rect|path|circle|g)[^>]*', g)[1:]]",
    "    return out",
    "plt.close('all'); fig, ax = plt.subplots()",
    "L = ax.legend(handles=[Line2D([], [], linestyle='None', marker='o', markersize=n) for n in (2, 12, 0)] + [Line2D([], [], ls='None', label='none')])",
    "print(sw(fig)); print([type(h).__name__ for h in L.legend_handles])",
    "plt.close('all'); fig, ax = plt.subplots()",
    "ax.legend(handles=[Line2D([], [], marker='o', mfc='g', mec='r', alpha=.25), Line2D([], [], marker='o', color='r', mfc='none', mew=4), Line2D([], [], marker='+', mfc='g', mec='b', mew=4)]); print(sw(fig))",
    "plt.close('all'); fig, ax = plt.subplots()",
    "with mpl.rc_context({'patch.facecolor': 'gold', 'patch.edgecolor': 'red', 'patch.force_edgecolor': True, 'lines.markerfacecolor': 'lime', 'lines.markeredgecolor': 'purple'}):",
    "    l = Line2D([], [], marker='o'); print(l.get_mfc(), l.get_mec())",
    "    ax.legend(handles=[Patch(), l]); print(sw(fig))",
    "with mpl.rc_context({'axes.prop_cycle': cycler(color=['r', 'g'])}):",
    "    plt.close('all'); fig, ax = plt.subplots(); ax.legend(handles=[Line2D([], [], color='C0', marker='o', mfc='C1', mec='C1')]); print(sw(fig))",
    // (plot's markers drawn with the face and edge given: hollow with mfc='none')
    "plt.close('all'); fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1], 'o-', c='r', mfc='none', mec='b')",
    "print([re.sub(r' (cx|cy)=\"[^\"]*\"', '', e) for e in re.findall(r'<circle[^>]*', fig._svg())[:1]])",
  ].join("\n"));
  assert.equal(out, [
    "('ValueError', 'Unrecognized linestyle: 1')",
    "('ValueError', 'alpha (2) is outside 0-1 range')",
    "('TypeError', \"alpha must be numeric or None, not <class 'str'>\")",
    "('ValueError', \"Unrecognized marker style 'bad-marker'\")",
    "('g', 1.5, 6.0, 'g', 'g', 1.0)",
    "('g', 1.5, 6.0, 'g', 'g', 1.0)",
    "('C0', 2.5, 10.0, 'C0', 'C0', 1.0)",
    "('r', 1.5, 6.0, 'r', 'r', 1.0)",
    "('C0', 1.5, 6.0, 'C0', 'C0', 4)",
    "('NotImplementedError', \"Line2D(marker='p') is not supported by sagebrush's matplotlib\")",
    "('NotImplementedError', \"Line2D(antialiased=...) is not supported by sagebrush's matplotlib\")",
    "xdata must be a sequence",
    "ydata must be a sequence",
    "[0, 1]",
    "g b 3",
    "['<circle r=\"1.39\" fill=\"#1f77b4\" stroke=\"#1f77b4\" stroke-width=\"1.38889\"/', '<circle r=\"8.33\" fill=\"#1f77b4\" stroke=\"#1f77b4\" stroke-width=\"1.38889\"/']",
    "['Line2D', 'Line2D', 'Line2D', 'Line2D']",
    "['<path stroke=\"#1f77b4\" stroke-width=\"2.08\" stroke-opacity=\"0.25\" stroke-linecap=\"square\"/', '<g opacity=\"0.25\"', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#ff0000\" stroke-width=\"1.38889\"/', '<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"none\" stroke=\"#ff0000\" stroke-width=\"5.55556\"/', '<path stroke=\"#1f77b4\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<path stroke=\"#0000ff\" stroke-width=\"5.55556\" fill=\"none\"/']",
    "lime purple",
    "['<rect fill=\"gold\" stroke=\"red\" stroke-width=\"1.39\"/', '<path stroke=\"#1f77b4\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"lime\" stroke=\"purple\" stroke-width=\"1.38889\"/']",
    "['<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#008000\" stroke-width=\"1.38889\"/']",
    "['<circle r=\"4.17\" fill=\"none\" stroke=\"#0000ff\" stroke-width=\"1.38889\"/']",
    "",
  ].join("\n"));
});

test("final review of #7437: plot's line markers in their edge color and width, swatch edge widths, alpha replacing the colors' own, 'auto' colors read when drawn, rcParams' marker defaults, cycle colors read when the legend is made, a Patch's defaults as made, get_xdata as given", () => {
  // (each line the value matplotlib 3.11.1 gives or draws, the Codex final review's items 1-8 in turn)
  const out = run("import re, numpy as np, matplotlib as mpl, matplotlib.pyplot as plt\nfrom matplotlib import cycler\nfrom matplotlib.lines import Line2D\nfrom matplotlib.patches import Patch\ndef sw(fig):\n    s = re.sub(r'(<g opacity=\"[^\"]*\">)(<[^>]*/>)</g>', r'\\1\\2', fig._svg()); out = []\n    for g in re.findall(r'class=\"sb-legend\">(.*?)</g>', s):\n        out += [re.sub(r' (x|y|cx|cy|d|width|height)=\"[^\"]*\"', '', e) for e in re.findall(r'<(?:rect|path|circle|g)[^>]*', g)[1:]]\n    return out\n# 1: plot '+' with mfc none, mec b, mew 4: blue plus markers, 4 wide\nplt.close('all'); fig, ax = plt.subplots(); ax.plot([0, 1], [0, 1], c='r', marker='+', mfc='none', mec='b', mew=4)\nprint(sorted(set(re.findall(r'<path d=\"M[^\"]*H[^\"]*V[^\"]*\" stroke=\"([^\"]*)\" stroke-width=\"([^\"]*)\"', fig._svg()))))\n# 2: plus swatches of mew 4 and 0\nplt.close('all'); fig, ax = plt.subplots(); ax.legend(handles=[Line2D([], [], ls='None', marker='+', mec='b', mew=n) for n in (4, 0)]); print(sw(fig))\n# 3: alpha replaces the colors' own\nplt.close('all'); fig, ax = plt.subplots(); ax.legend(handles=[Line2D([], [], ls='None', marker='o', mfc=(0, 1, 0, .2), mec=(1, 0, 0, .2), alpha=.5)]); print(sw(fig))\n# 4: auto marker colors follow set_color\nh = Line2D([], [], marker='o', color='r'); h.set_color('b'); print(h.get_mfc(), h.get_mec())\nplt.close('all'); fig, ax = plt.subplots(); ax.legend(handles=[h]); print(sw(fig))\n# 5: rcParams' marker colors on plot's lines; markeredgewidth kept\nwith mpl.rc_context({'lines.markerfacecolor': 'lime', 'lines.markeredgecolor': 'purple', 'lines.markeredgewidth': 3}):\n    plt.close('all'); fig, ax = plt.subplots(); l = ax.plot([0, 1], [0, 1], c='r', marker='o')[0]; d = Line2D([0], [0])\nprint(l.get_mfc(), l.get_mec(), d.get_mew(), sorted(set(re.findall(r'<circle[^>]* fill=\"([^\"]*)\" stroke=\"([^\"]*)\"', fig._svg()))))\n# 6: a proxy's cycle colors read when the legend is made\nwith mpl.rc_context({'axes.prop_cycle': cycler(color=['r', 'g'])}):\n    h6 = Line2D([], [], color='C0', marker='o', mfc='C1', mec='C1')\nplt.close('all'); fig, ax = plt.subplots(); ax.legend(handles=[h6]); print(sw(fig))\n# 7: a Patch's rc defaults as made\nwith mpl.rc_context({'patch.facecolor': 'gold', 'patch.edgecolor': 'red', 'patch.force_edgecolor': True, 'patch.linewidth': 4}):\n    p7 = Patch()\nplt.close('all'); fig, ax = plt.subplots(); L = ax.legend(handles=[p7]); print(sw(fig), L.legend_handles[0].get_linewidth())\n# 8: get_xdata as given\nh8 = Line2D(np.array([0, 1]), [0, 1]); print((h8.get_xdata() + 1).tolist(), h8.get_ydata())\n");
  assert.equal(out, "[('#0000ff', '5.55556')]\n['<path stroke=\"#0000ff\" stroke-width=\"5.55556\" fill=\"none\"/']\n['<g opacity=\"0.5\"', '<circle r=\"4.17\" fill=\"#00ff00\" stroke=\"#ff0000\" stroke-width=\"1.38889\"/']\nb b\n['<path stroke=\"#0000ff\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#0000ff\" stroke=\"#0000ff\" stroke-width=\"1.38889\"/']\nlime purple 3.0 [('lime', 'purple')]\n['<path stroke=\"#1f77b4\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#ff7f0e\" stroke=\"#ff7f0e\" stroke-width=\"1.38889\"/']\n['<rect fill=\"gold\" stroke=\"red\" stroke-width=\"5.56\"/'] 4.0\n[1, 2] [0, 1]\n");
});

test("narrow check of #7437: a Line2D copies its data when made, and its 'C<n>' colors are read when the legend is drawn", () => {
  // (matplotlib 3.11.1's: set_xdata copies; colors resolved at draw time, so a legend made inside a color-cycle context
  // and drawn after it takes the default cycle, and drawn again inside one, that cycle)
  const out = run("import re, numpy as np, matplotlib as mpl, matplotlib.pyplot as plt\nfrom matplotlib import cycler\nfrom matplotlib.lines import Line2D\ndef sw(fig):\n    s = re.sub(r'(<g opacity=\"[^\"]*\">)(<[^>]*/>)</g>', r'\\1\\2', fig._svg()); out = []\n    for g in re.findall(r'class=\"sb-legend\">(.*?)</g>', s):\n        out += [re.sub(r' (x|y|cx|cy|d|width|height)=\"[^\"]*\"', '', e) for e in re.findall(r'<(?:rect|path|circle|g)[^>]*', g)[1:]]\n    return out\n# (1) the data copied when the line is made: the caller's array or list changed later doesn't change it\na, b = np.array([0, 1]), [0, 1]; h = Line2D(a, b); a[0] = 5; b[0] = 7; print(h.get_xdata().tolist(), h.get_ydata())\n# (2) 'C<n>' read when the legend is drawn: a legend made inside a red/green cycle, drawn after it\nplt.close('all'); fig, ax = plt.subplots()\nwith mpl.rc_context({'axes.prop_cycle': cycler(color=['r', 'g'])}):\n    ax.legend(handles=[Line2D([], [], color='C0', marker='o', mfc='C1', mec='C1')])\nprint(sw(fig))\nwith mpl.rc_context({'axes.prop_cycle': cycler(color=['r', 'g'])}):\n    print(sw(fig))\n");
  assert.equal(out, "[0, 1] [0, 1]\n['<path stroke=\"#1f77b4\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#ff7f0e\" stroke=\"#ff7f0e\" stroke-width=\"1.38889\"/']\n['<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#008000\" stroke-width=\"1.38889\"/']\n");
});

test("narrow re-checks of #7437: a legend's handle is its own artist, a copy of the proxy as the legend is made (ax.legend and fig.legend): the proxy's set_color after it doesn't recolor the swatch, the handle's own does; only 'C<n>' is resolved when drawn", () => {
  // (matplotlib 3.11.1's legend copies its handles: a set_color on the proxy after it leaves the legend red; one on
  // L.legend_handles[0] makes it green, face and edge too; a 'C0' it copied drawn under a red/green cycle is red)
  const out = run("import re, matplotlib as mpl, matplotlib.pyplot as plt\nfrom matplotlib import cycler\nfrom matplotlib.lines import Line2D\ndef sw(fig):\n    s = re.sub(r'(<g opacity=\"[^\"]*\">)(<[^>]*/>)</g>', r'\\1\\2', fig._svg()); out = []\n    for g in re.findall(r'class=\"sb-legend\">(.*?)</g>', s):\n        out += [re.sub(r' (x|y|cx|cy|d|width|height)=\"[^\"]*\"', '', e) for e in re.findall(r'<(?:rect|path|circle|g)[^>]*', g)[1:]]\n    return out\n# (a set_color after the legend is made doesn't recolor it: ax.legend, then fig.legend)\nfor which in (\"ax\", \"fig\"):\n    plt.close('all'); fig, ax = plt.subplots(); h = Line2D([], [], color='r', marker='o', label='h')\n    (ax if which == \"ax\" else fig).legend(handles=[h]); h.set_color('b'); print(which, sw(fig))\n# (only 'C<n>' resolves when drawn: a snapshot 'C0' drawn under a red/green cycle)\nplt.close('all'); fig, ax = plt.subplots(); h = Line2D([], [], color='C0'); fig.legend(handles=[h]); h.set_color('k')\nwith mpl.rc_context({'axes.prop_cycle': cycler(color=['r', 'g'])}):\n    print(sw(fig))\n# (the legend's own handle is its own artist: its set_color recolors the swatch; the line's doesn't)\nfor which in (\"ax\", \"fig\"):\n    plt.close('all'); fig, ax = plt.subplots(); h = Line2D([], [], color='r', marker='o', label='h')\n    L = (ax if which == \"ax\" else fig).legend(handles=[h]); L.legend_handles[0].set_color('g'); h.set_color('b')\n    print(which, L.legend_handles[0].get_color(), h.get_color(), sw(fig))\n");
  assert.equal(out, "ax ['<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#ff0000\" stroke=\"#ff0000\" stroke-width=\"1.38889\"/']\nfig ['<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#ff0000\" stroke=\"#ff0000\" stroke-width=\"1.38889\"/']\n['<path stroke=\"#ff0000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/']\nax g b ['<path stroke=\"#008000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#008000\" stroke-width=\"1.38889\"/']\nfig g b ['<path stroke=\"#008000\" stroke-width=\"2.08\" stroke-linecap=\"square\"/', '<circle r=\"4.17\" fill=\"#008000\" stroke=\"#008000\" stroke-width=\"1.38889\"/']\n");
});
