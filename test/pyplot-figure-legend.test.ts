import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Figure.legend (#5594), a legend of the whole figure, as matplotlib's: the expected lines of the first test are what
// CPython 3.14.10's Matplotlib 3.11.1 prints for the same program.
const run = (program: string) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", program], { encoding: "utf8" });

test("fig.legend(): every Axes' labelled artists, labels, handles, options; fig.legends, remove, figlegend, clear; loc='best' and three arguments refused as matplotlib's", () => {
  const out = run("import matplotlib.pyplot as plt\ndef show(leg):\n    return [t.get_text() for t in leg.get_texts()]\nfig, (a, b) = plt.subplots(1, 2)\nla, = a.plot([0, 1], label=\"a\"); lb, = b.plot([1, 0], label=\"b\"); b.plot([0, 0], label=\"_hidden\"); b.plot([1, 1])\nleg = fig.legend()\nprint(type(leg).__name__, show(leg), len(fig.legends), fig.legends[0] is leg)\nprint(show(fig.legend([\"x\", \"y\"])), len(fig.legends))\nprint(show(fig.legend([lb, la], [\"B\", \"A\"])), show(fig.legend(handles=[la])), show(fig.legend(handles=[la], labels=[\"only\"])))\nprint(show(fig.legend(loc=\"lower left\", title=\"T\", fontsize=8)), fig.legends[-1].get_title().get_text(), [t.get_fontsize() for t in fig.legends[-1].get_texts()])\nprint(show(fig.legend(loc=\"center left\", bbox_to_anchor=(1.0, 0.5))))\nfor kw in ({\"loc\": \"best\"}, {\"loc\": 0}):\n    try:\n        fig.legend(**kw); print(\"ok\", kw)\n    except Exception as e:\n        print(type(e).__name__, e)\ntry:\n    fig.legend(1, 2, 3)\nexcept Exception as e:\n    print(type(e).__name__, e)\nn = len(fig.legends); leg.remove(); print(n, len(fig.legends), leg not in fig.legends)\nfig2, ax2 = plt.subplots(); ax2.plot([1, 2], label=\"p\")\nprint(show(plt.figlegend()), len(fig2.legends), len(fig.legends) == n - 1)\nfig2.clear(); print(len(fig2.legends))\n");
  assert.equal(out, "Legend ['a', 'b'] 1 True\n['x', 'y'] 2\n['B', 'A'] ['a'] ['only']\n['a', 'b'] T [8.0, 8.0]\n['a', 'b']\nValueError Automatic legend placement (loc='best') not implemented for figure legend\nValueError Automatic legend placement (loc='best') not implemented for figure legend\nTypeError legend() takes 0-2 positional arguments but 3 were given\n7 6 True\n['p'] 1 True\n0\n");
});

test("a figure's legend is drawn over the plots at the figure's edges (matplotlib's borderaxespad), not as a plot of its own", () => {
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "fig, (a, b) = plt.subplots(1, 2)",
    "a.plot([0, 1], label='a'); b.plot([1, 0], label='b')",
    "def box(svg):",
    "    m = re.search(r'class=\"sb-overlay\">.*?<g class=\"sb-legend\"><rect x=\"([-0-9.]+)\" y=\"([-0-9.]+)\" width=\"([0-9.]+)\" height=\"([0-9.]+)\"', svg)",
    "    x, y, w, h = map(float, m.groups()); return round(x + w, 2), round(y, 2), round(x, 2), round(y + h, 2)",
    "fig.legend(); s = fig._svg(); r, t, _, _ = box(s)",
    "print(r, t, s.count('class=\"sb-panel\"'), s.count('class=\"sb-overlay\"'), 'Figure with 2 plots:' in s)",
    "fig.legends[0].remove(); fig.legend(loc='lower left'); _, _, l, bot = box(fig._svg())",
    "print(l, bot)",
  ].join("\n"));
  // (matplotlib 3.11.1 puts the default one's right edge at 633.06 and its top at 6.94 (0.5 of 10 points from the
  // figure's edges), the lower left one's left at 6.94 and its bottom at 473.06; the width is Sagebrush's text measure)
  assert.equal(out, "633.05 6.94 2 1 True\n6.94 473.06\n");
});

test("a figure's legend draws the legend alone, fig.legends is a live list, and a removed legend leaves nothing drawn (Codex on #5606)", () => {
  // (matplotlib 3.11.1: an axes.facecolor or axes.grid in rcParams stays inside the Axes, and an invisible figure legend
  // draws nothing; fig.legends is the figure's own list, which legend() appends to and Legend.remove() takes from;
  // borderaxespad=None is legend.borderaxespad's 0.5, the right edge at 633.06 and the top at 6.94)
  const out = run([
    "import re, matplotlib.pyplot as plt",
    "plt.rcParams['axes.facecolor'] = 'yellow'; plt.rcParams['axes.grid'] = True",
    "fig, ax = plt.subplots(); ax.plot([0, 1], color='red', label='a'); leg = fig.legend()",
    "s = fig._svg(); print(repr(s[s.find('<g class=\"sb-overlay\"'):s.find('<g class=\"sb-legend\"')]))",
    "leg.set_visible(False); print('sb-overlay' in fig._svg())",
    "plt.rcdefaults()",
    "fig, ax = plt.subplots(); ax.plot([0, 1], label='a')",
    "legends = fig.legends; fig.legend(); print(len(legends), legends is fig.legends)",
    "fig.legends.clear(); print('sb-overlay' in fig._svg())",
    "fig.legend(); fig.legend()",
    "for _ in range(101): fig.legend().remove()",
    "print(len(fig.legends), fig._svg().count('class=\"sb-overlay\"'))",
    "fig, ax = plt.subplots(); ax.plot([0, 1], label='a'); fig.legend(borderaxespad=None)",
    "x, y, w = map(float, re.search(r'class=\"sb-legend\"><rect x=\"([-0-9.]+)\" y=\"([-0-9.]+)\" width=\"([0-9.]+)\"', fig._svg()).groups())",
    "print(round(x + w, 2), round(y, 2))",
  ].join("\n"));
  assert.match(out, /^'<g class="sb-overlay"><clipPath id="sbclip\d+"><rect x="0" y="0" width="640" height="480"\/><\/clipPath><g clip-path="url\(#sbclip\d+\)"><\/g>'\n/);
  assert.equal(out.split("\n").slice(1).join("\n"), "False\n1 True\nFalse\n2 2\n633.05 6.94\n");
});

test("a figure legend's second remove() raises ValueError, as matplotlib's fig.legends.remove; an Axes legend's stays silent (#5632)", () => {
  // (Matplotlib 3.11.1 raises ValueError: list.remove(x): x not in list for a figure legend removed already, or taken
  // out of fig.legends by hand; an Axes legend's second remove() only clears the Axes' legend again)
  const out = run([
    "import matplotlib.pyplot as plt",
    "def rm(leg):",
    "    try:",
    "        leg.remove(); print('ok')",
    "    except Exception as e:",
    "        print(type(e).__name__, e)",
    "fig, ax = plt.subplots(); ax.plot([0, 1], label='a')",
    "leg = fig.legend(); keep = fig.legend(); rm(leg); rm(leg); print(fig.legends == [keep])",
    "l2 = fig.legend(); fig.legends.remove(l2); rm(l2); print(len(fig.legends))",
    "fl = plt.figlegend(); rm(fl); rm(fl)",
    "al = ax.legend(); rm(al); rm(al); print(ax.get_legend())",
    // (a labels iterator that clears the figure: the legend goes in the new fig.legends, and remove() takes it from
    // there, as matplotlib's (Codex on #8568))
    "fig, ax = plt.subplots(); line, = ax.plot([0, 1], label='a')",
    "def labels():",
    "    fig.clear()",
    "    yield 'a'",
    "it = fig.legend([line], labels()); print(fig.legends == [it]); rm(it); print(fig.legends, fig._svg().count('class=\"sb-legend\"'))",
  ].join("\n"));
  assert.equal(out, "ok\nValueError list.remove(x): x not in list\nTrue\nValueError list.remove(x): x not in list\n1\nok\nValueError list.remove(x): x not in list\nok\nok\nNone\nTrue\nok\n[] 0\n");
});

test("a legend's owner: axes, figure, get_figure(), parent and isaxes, for a figure's legend and an Axes' one, and after remove() (#5620)", () => {
  // (matplotlib 3.11.1 prints these lines: a figure's legend has no Axes, its figure is the figure; an Axes' legend
  // has that Axes and its figure; remove() leaves neither, and parent stays.  axes and figure are set once, then only
  // to themselves (axes to None too), with matplotlib's errors)
  const out = run([
    "import matplotlib.pyplot as plt",
    "fig, ax = plt.subplots(); ax.plot([0, 1], label='a'); f2, a2 = plt.subplots()",
    "leg = fig.legend(); al = ax.legend()",
    "print(leg.axes, leg.figure is fig, leg.get_figure() is fig, leg.get_figure(root=True) is fig, leg.parent is fig, leg.isaxes, leg in fig.legends)",
    "print(al.axes is ax, al.figure is fig, al.get_figure() is fig, al.parent is ax, al.isaxes)",
    "for stmt in ['leg.figure = f2', 'leg.figure = fig', 'leg.figure = None', 'al.axes = a2', 'al.axes = ax']:",
    "    try:",
    "        exec(stmt); print(stmt, 'ok', leg.figure is fig, al.axes is ax)",
    "    except Exception as e:",
    "        print(stmt, type(e).__name__, e)",
    "l2 = ax.legend(); print(al.axes is ax, al.figure is fig, l2.axes is ax)",
    "leg.remove(); print(leg.axes, leg.figure, leg.get_figure(), leg.parent is fig)",
    "l2.remove(); print(l2.axes, l2.figure, l2.get_figure(), l2.parent is ax)",
    "l2.figure = f2; print(l2.figure is f2)",
  ].join("\n"));
  assert.equal(out, "None True True True True False True\nTrue True True True True\n" +
    "leg.figure = f2 RuntimeError Can not put single artist in more than one figure\nleg.figure = fig ok True True\n" +
    "leg.figure = None RuntimeError Can not put single artist in more than one figure\n" +
    "al.axes = a2 ValueError Can not reset the Axes. You are probably trying to reuse an artist in more than one Axes which is not supported\n" +
    "al.axes = ax ok True True\nTrue True True\nNone None None True\nNone None None True\nTrue\n");
});

test("Legend(fig, ...) and Legend(ax, ...) made directly: the figure's legend or the Axes', not drawn or listed (Codex on #8567)", () => {
  // (matplotlib 3.11.1 prints these lines: a Legend made on a figure has no Axes and is not in fig.legends; one made
  // on an Axes is not its get_legend())
  const out = run([
    "import matplotlib.pyplot as plt",
    "from matplotlib.legend import Legend",
    "fig, ax = plt.subplots()",
    "leg = Legend(fig, [], []); print((type(leg).__name__, len(leg.get_texts())), leg.axes, leg.figure is fig, leg.get_figure() is fig, leg.parent is fig, leg.isaxes, leg in fig.legends)",
    "la = Legend(ax, [], []); print(la.axes is ax, la.figure is fig, la.parent is ax, la.isaxes, ax.get_legend())",
  ].join("\n"));
  assert.equal(out, "('Legend', 0) None True True True False False\nTrue True True True None\n");
});
