import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.axis and pyplot.axis (test/mpl_axis_limits_cases.py), against what Matplotlib 3.11.1 printed for the same
// program (CPython 3.14.10, NumPy 2.5.1): the limits (xmin, xmax, ymin, ymax) returned with no argument, a list of
// four, the keyword form, a bool, 'on'/'off' and the string options ('tight' keeping the margins, each option
// autoscaling again first), the limits after, and the errors for a list of another length, an unknown string or keyword; shared x
// limits left autoscaling by a query, 'on' after a pie or after 'off'.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "no argument (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntuple (-1.0, 3.0, 0.5, 2.5) (-1.0, 3.0, 0.5, 2.5)\nkeywords (-1.0, 2.1, -0.2, 10.0) (-1.0, 2.1, -0.2, 10.0)\nkeyword xmax only (-0.1, 5.0, -0.2, 4.2) (-0.1, 5.0, -0.2, 4.2)\noff (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\non (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nFalse (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nTrue (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nOFF uppercase (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nauto after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\ntight after set_xlim (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nequal (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nscaled (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nsquare (-0.1, 4.3, -0.2, 4.2) (-0.1, 4.3, -0.2, 4.2)\nimage (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist of three 'TypeError: The first argument to axis() must be an iterable of the form [xmin, xmax, ymin, ymax]' (-0.1, 2.1, -0.2, 4.2)\nunknown string \"ValueError: Unrecognized string 'middle' to axis; try 'on' or 'off'\" (-0.1, 2.1, -0.2, 4.2)\nunknown keyword \"TypeError: axis() got an unexpected keyword argument 'zmin'\" (-0.1, 2.1, -0.2, 4.2)\nlist and keyword \"TypeError: axis() got an unexpected keyword argument 'xmin'\" (0.0, 1.0, 0.0, 1.0)\ntight then more data (-0.1, 2.1, -0.2, 4.2) (-0.1, 2.1, -0.2, 4.2)\nlist then more data (0.0, 1.0, 0.0, 1.0) (0.0, 1.0, 0.0, 1.0)\ntypes ('float64', 'float64', 'float64', 'float64') ('float64', 'float64', 'float64', 'float64')\noverridden getters (3.0, 4.0, 15.0, 18.0)\npyplot (0.9, 3.1, 1.8, 6.2) (0.0, 4.0, 0.0, 8.0) (0.9, 3.1, 1.8, 6.2)\nshared query after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared ymin after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared all None after autoscale off ((-0.5, 10.5), (-0.5, 10.5))\nshared autoscale off read first ((0.0, 1.0), (0.0, 1.0))\nstale drawn ((), (0.8, 5.2), (0.8, 5.2))\nstale sharex after data ((0.8, 5.2), (0.8, 5.2))\nstale xticks set ((), (-0.25, 5.25), (-0.25, 5.25))\nstale image ((), (1.0, 5.0), (1.0, 5.0))\nstale ticklabels ((), (0.8, 5.2), (0.8, 5.2))\nstale ticks through the first ((0.0, 2.0, 4.0, 6.0, 8.0, 10.0, 12.0), (0.55, 10.45), (0.55, 10.45))\nstale ticks then data (None, (0.8, 5.2), (0.8, 5.2))\nstale svg then data (None, (0.8, 5.2), (0.8, 5.2))\nstale both off ((), (0.0, 1.0), (0.0, 1.0))\nstale both off, read between ((), (0.0, 1.0), (0.0, 1.0))\nstale y off then x ((), (0.0, 1.0), (0.0, 1.0))\nstale cleared ((), (0.0, 1.0), (0.0, 1.0))\nstale empty on the other (((0.0, 1.0), (0.0, 1.0)), (0.0, 1.0), (0.0, 1.0))\nstale NaN on the other (((0.0, 1.0), (0.0, 1.0)), (0.0, 1.0), (0.0, 1.0))\nstale other off, drawn ((), (0.8, 5.2), (0.8, 5.2))\nstale other off, minor ticks ([], (0.8, 5.2), (0.8, 5.2))\nstale other off, y ticks ((), (0.0, 1.0), (0.0, 1.0))\nstale other off, y tick labels ((), (0.0, 1.0), (0.0, 1.0))\npie then on 0\npie then True 0\noff then on True 0\nshared scaled read first ((-0.25, 5.25), (-0.25, 5.25))\nshared scaled emit False read first ((-0.25, 5.25), (-0.25, 5.25))\nshared scaled drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared tight drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared image drawn ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25)) ((-0.25, 5.25, -0.2, 4.2), (-0.25, 5.25))\nshared tight read first ((-0.25, 5.25), (-0.25, 5.25))\nshared image read first ((-0.25, 5.25), (-0.25, 5.25))\nkept after sharex a.invert_yaxis() ((0.8, 5.2), (0.8, 5.2))\nkept after sharex a.set_yscale('log') ((0.8, 5.2), (0.8, 5.2))\nkept after sharey a.invert_xaxis() ((0.8, 5.2), (0.8, 5.2))\nkept after sharey a.set_xscale('log') ((0.8, 5.2), (0.8, 5.2))\nkept after sharex a.set_yticklabels([]) ((0.8, 5.2), (0.8, 5.2))\nkept after sharex a.set_xticklabels([]) ((0.8, 5.2), (0.8, 5.2))\nkept after sharey b.set_yticklabels([]) ((0.8, 5.2), (0.8, 5.2))\nkept after sharex a.get_xlim(); a.axvline(10) ((0.8, 5.2), (0.8, 5.2))\nkept after sharex b.get_xlim(); b.axvline(10) ((0.8, 5.2), (0.8, 5.2))\nkept after sharey a.get_ylim(); a.axhline(10) ((0.8, 5.2), (0.8, 5.2))\nlabels after True b.set_yticks([0, 1]) b.set_yticklabels(['off', 'on']) ((0.55, 10.45), (0.55, 10.45))\nlabels after True None b.set_yticklabels(['off', 'on']) ((0.0, 1.0), (0.0, 1.0))\nlabels after True b.set_xticks([2, 4]) b.set_xticklabels(['p', 'q']) ((0.55, 10.45), (0.55, 10.45))\nlabels after True None b.set_xticklabels([]) ((0.55, 10.45), (0.55, 10.45))\nlabels after True b.set_yticks([0.5], minor=True) b.set_yticklabels(['m'], minor=True) ((0.8, 5.2), (0.8, 5.2))\nlabels after False b.set_yticks([0, 1]) b.set_yticklabels(['off', 'on']) ((1.6, 10.4), (1.6, 10.4))\nlabels after False None b.set_yticklabels(['off', 'on']) ((0.0, 1.0), (0.0, 1.0))\nlabels after False b.set_xticks([2, 4]) b.set_xticklabels(['p', 'q']) ((1.6, 10.4), (1.6, 10.4))\nlabels after False None b.set_xticklabels([]) ((1.6, 10.4), (1.6, 10.4))\nlabels after False b.set_yticks([0.5], minor=True) b.set_yticklabels(['m'], minor=True) ((0.0, 1.0), (0.0, 1.0))\nboth shared apart x b.get_yticks() ((1.0, 2.0), (0.8, 5.2))\nboth shared apart x b.get_yticks(minor=True) ((1.0, 2.0), (0.8, 5.2))\nboth shared apart x b.get_yticklabels() ((1.0, 2.0), (0.8, 5.2))\nboth shared apart x b.get_yticklabels(minor=True) ((1.0, 2.0), (0.8, 5.2))\nboth shared apart x None ((1.0, 2.0), (0.8, 5.2))\nboth shared apart y b.get_xticks() ((1.0, 2.0), (0.8, 5.2))\nboth shared apart y b.get_xticks(minor=True) ((1.0, 2.0), (0.8, 5.2))\nboth shared apart y b.get_xticklabels() ((1.0, 2.0), (0.8, 5.2))\nboth shared apart y b.get_xticklabels(minor=True) ((1.0, 2.0), (0.8, 5.2))\nboth shared off x b.get_yticks() ((1.6, 10.4), (1.6, 10.4))\nboth shared off x b.get_yticklabels() ((1.6, 10.4), (1.6, 10.4))\nboth shared off x b.get_yticks(minor=True) ((1.6, 10.4), (1.6, 10.4))\nboth shared off y b.get_xticks() ((1.6, 10.4), (1.6, 10.4))\nno data kept sharey True ((4.0, 12.0), (4.0, 12.0))\nno data kept sharey False ((4.0, 12.0), (4.0, 12.0))\nno data kept sharex True ((4.0, 12.0), (4.0, 12.0))\nno data kept sharex False ((4.0, 12.0), (4.0, 12.0))\nfixed ticks read y b.set_Aticks([0, 1], labels=['off', 'on']) b.get_Aticklabels() ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read y b.set_Aticks([0, 1], labels=['off', 'on']) b.get_Aticks(minor=True) ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read y b.set_Aticks([0, 1], labels=['off', 'on']) b.get_Aticklabels(minor=True) ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read y b.set_Aticks([0, 1]) b.get_Aticklabels() ((0.8, 5.2), (0.8, 5.2))\nfixed ticks read y b.set_Aticks([0, 1]) b.get_Aticks(minor=True) ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read y b.set_Aticks([0, 1]) b.get_Aticklabels(minor=True) ((0.8, 5.2), (0.8, 5.2))\nfixed ticks read y None b.get_Aticklabels() ((0.0, 1.0), (0.0, 1.0))\nfixed ticks read y None b.get_Aticks(minor=True) ((0.0, 1.0), (0.0, 1.0))\nfixed ticks read y None b.get_Aticklabels(minor=True) ((0.0, 1.0), (0.0, 1.0))\nfixed ticks read x b.set_Aticks([0, 1], labels=['off', 'on']) b.get_Aticklabels() ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read x b.set_Aticks([0, 1], labels=['off', 'on']) b.get_Aticks(minor=True) ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read x b.set_Aticks([0, 1], labels=['off', 'on']) b.get_Aticklabels(minor=True) ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read x b.set_Aticks([0, 1]) b.get_Aticklabels() ((0.8, 5.2), (0.8, 5.2))\nfixed ticks read x b.set_Aticks([0, 1]) b.get_Aticks(minor=True) ((0.55, 10.45), (0.55, 10.45))\nfixed ticks read x b.set_Aticks([0, 1]) b.get_Aticklabels(minor=True) ((0.8, 5.2), (0.8, 5.2))\nfixed ticks read x None b.get_Aticklabels() ((0.0, 1.0), (0.0, 1.0))\nfixed ticks read x None b.get_Aticks(minor=True) ((0.0, 1.0), (0.0, 1.0))\nfixed ticks read x None b.get_Aticklabels(minor=True) ((0.0, 1.0), (0.0, 1.0))\nno data never set sharex True ((-0.055, 0.055), (-0.055, 0.055))\nno data never set sharex False ((-0.055, 0.055), (-0.055, 0.055))\nno data never set sharey True ((-0.055, 0.055), (-0.055, 0.055))\nno data never set sharey False ((-0.055, 0.055), (-0.055, 0.055))\nempty configured sharey ('a.invert_Aaxis()',) True ((10.4, 1.6), (10.4, 1.6), 'saved')\nempty configured sharey ('a.invert_Aaxis()',) False ((1.0, 0.0), (1.0, 0.0), 'saved')\nempty configured sharey (\"a.set_Ascale('log')\",) True ((1.845362, 10.837984), (1.845362, 10.837984), 'saved')\nempty configured sharey (\"a.set_Ascale('log')\",) False ((0.891251, 11.220185), (0.891251, 11.220185), 'saved')\nempty configured sharey (\"a.set_Ascale('symlog')\",) False ((-0.055, 0.055), (-0.055, 0.055), 'saved')\nempty configured sharey (\"a.set_Ascale('logit')\",) False ((0.0, 1.0), (0.0, 1.0), 'saved')\nempty configured sharey ('a.invert_Aaxis()', \"a.set_Ascale('log')\") False ((1.0, 0.0), (1.0, 0.0), None)\nempty configured sharey (\"a.set_Ascale('log')\", 'a.invert_Aaxis()') False ((11.220185, 0.891251), (11.220185, 0.891251), 'saved')\nempty configured sharex ('a.invert_Aaxis()',) True ((10.4, 1.6), (10.4, 1.6), 'saved')\nempty configured sharex ('a.invert_Aaxis()',) False ((1.0, 0.0), (1.0, 0.0), 'saved')\nempty configured sharex (\"a.set_Ascale('log')\",) True ((1.845362, 10.837984), (1.845362, 10.837984), 'saved')\nempty configured sharex (\"a.set_Ascale('log')\",) False ((0.891251, 11.220185), (0.891251, 11.220185), 'saved')\nempty configured sharex (\"a.set_Ascale('symlog')\",) False ((-0.055, 0.055), (-0.055, 0.055), 'saved')\nempty configured sharex (\"a.set_Ascale('logit')\",) False ((0.0, 1.0), (0.0, 1.0), 'saved')\nempty configured sharex ('a.invert_Aaxis()', \"a.set_Ascale('log')\") False ((1.0, 0.0), (1.0, 0.0), None)\nempty configured sharex (\"a.set_Ascale('log')\", 'a.invert_Aaxis()') False ((11.220185, 0.891251), (11.220185, 0.891251), 'saved')\n";

test("Axes.axis returns the limits as Matplotlib's: no argument, a list, keywords, the string options, errors", () => {
  assert.equal(run([TEST + "mpl_axis_limits_cases.py"]), expected);
});

// A string limit: Matplotlib converts it through the axis's units (a category's position: set_xlim("1", "10") gives
// (0.0, 1.0)), never parsing it as a number. Sagebrush has no category units on an axis, so it refuses the limit
// rather than read "10" as 10.0, and leaves the limits as they were (#4137).
test("a string limit to set_xlim, set_ylim or axis is refused, not parsed as a number", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
for label, f in [("axis", lambda ax: ax.axis(["1", "10", "2", "20"])),
                 ("set_xlim", lambda ax: ax.set_xlim("1", "10")),
                 ("set_xlim pair", lambda ax: ax.set_xlim(("1", 10))),
                 ("set_ylim top", lambda ax: ax.set_ylim(top="20")),
                 ("set_ylim bytes", lambda ax: ax.set_ylim(0, b"20")),
                 ("set_xlim numpy str", lambda ax: ax.set_xlim(0, np.str_("10"))),
                 ("pyplot xlim", lambda ax: plt.xlim(xmax="10"))]:
    fig, ax = plt.subplots()
    ax.plot([0, 2], [0, 4])
    try:
        out = f(ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, out, tuple(round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim()))
    plt.close(fig)
`], { encoding: "utf8" });
  const lims = "(-0.1, 2.1, -0.2, 4.2)";
  const refused = (a: string, t: string) =>
    `NotImplementedError: set_${a}lim: a limit of ${t} (matplotlib's unit conversion: categories) is not supported by Sagebrush's matplotlib ${lims}`;
  assert.equal(out, [
    "axis " + refused("x", "str"),
    "set_xlim " + refused("x", "str"),
    "set_xlim pair " + refused("x", "str"),
    "set_ylim top " + refused("y", "str"),
    "set_ylim bytes " + refused("y", "bytes"),
    "set_xlim numpy str " + refused("x", "str_"),
    "pyplot xlim " + refused("x", "str"),
    "",
  ].join("\n"));
});

// Numeric x limits with text y limits given to axis(): refused before either axis changes, so the x limits, both
// autoscale flags and an Axes sharing x stay as they were (review of #7077: x had been set before y was refused).
test("axis() with numeric x and text y limits changes neither axis", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
for label, f in [("list", lambda ax: ax.axis([1, 10, "2", "20"])),
                 ("keywords", lambda ax: ax.axis(xmin=1, xmax=10, ymax="20")),
                 ("pyplot", lambda ax: plt.axis([1, 10, 2, b"20"]))]:
    fig, (ax, other) = plt.subplots(2, sharex=True)
    ax.plot([0, 2], [0, 4])
    other.plot([0, 2], [0, 4])
    plt.sca(ax)
    try:
        out = f(ax)
    except Exception as e:
        out = type(e).__name__
    print(label, out, tuple(round(float(v), 6) for v in ax.get_xlim() + ax.get_ylim()),
          ax.get_autoscalex_on(), ax.get_autoscaley_on(), tuple(round(float(v), 6) for v in other.get_xlim()),
          other.get_autoscalex_on())
    plt.close(fig)
`], { encoding: "utf8" });
  const kept = "NotImplementedError (-0.1, 2.1, -0.2, 4.2) True True (-0.1, 2.1) True";
  assert.equal(out, ["list " + kept, "keywords " + kept, "pyplot " + kept, ""].join("\n"));
});

// axis() calls set_xlim and set_ylim themselves, so a subclass's own may convert text limits; a refusal after x was
// set (a text pair given as ymin, alone in a list or from a generator) puts both axes and an Axes sharing x back as
// they were (review round 2 of #7077).
test("axis() keeps a subclass's set_ylim and puts the limits back when set_ylim refuses", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
r = lambda v: tuple(round(float(x), 6) for x in v)


class Named(plt.Axes):
    def set_ylim(self, bottom=None, top=None, **kw):
        names = {"low": 2, "high": 20}
        return super().set_ylim(names.get(bottom, bottom), names.get(top, top), **kw)


fig, ax = plt.subplots()
ax.__class__ = Named
ax.plot([0, 2], [0, 4])
print("subclass", r(ax.axis([1, 10, "low", "high"])))
for label, f in [("ymin pair", lambda ax: ax.axis(xmin=1, xmax=10, ymin=("2", "20"))),
                 ("ymin generator", lambda ax: ax.axis(xmin=1, xmax=10, ymin=(v for v in ("2", "20")))),
                 ("nan x, text y", lambda ax: ax.axis([float("nan"), 10, "2", "20"]))]:
    fig, (ax, other) = plt.subplots(2, sharex=True)
    ax.plot([0, 2], [0, 4])
    other.plot([0, 2], [0, 4])
    try:
        out = f(ax)
    except Exception as e:
        out = type(e).__name__
    print(label, out, r(ax.get_xlim() + ax.get_ylim()), ax.get_autoscalex_on(), ax.get_autoscaley_on(),
          r(other.get_xlim()), other.get_autoscalex_on())
    plt.close(fig)
`], { encoding: "utf8" });
  const kept = "(-0.1, 2.1, -0.2, 4.2) True True (-0.1, 2.1) True";
  assert.equal(out, [
    "subclass (1.0, 10.0, 2.0, 20.0)",
    "ymin pair NotImplementedError " + kept,
    "ymin generator NotImplementedError " + kept,
    "nan x, text y ValueError " + kept,
    "",
  ].join("\n"));
});
