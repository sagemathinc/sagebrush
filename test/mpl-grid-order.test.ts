// What a grid is drawn over and under: with axes.axisbelow 'line' (the default) the grid is above patches and
// collections and below lines, a line's markers alone (plot's "o", errorbar's) being a line too.  The orders
// are Matplotlib 3.11.1's, read from the colors in its own SVG by the same program.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("plot's and errorbar's markers are drawn over the grid and in turn with the lines, bars and scatters under it", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import io, re
import matplotlib.pyplot as plt
x = [0.0, 1.0, 2.0]
plt.rcParams["grid.color"] = "#1b0000"
def put(ax, k):
    if k == "line": ax.plot(x, x, color="#110000")
    if k == "dots": ax.plot(x, x, "o", color="#120000")
    if k == "both": ax.plot(x, x, "o-", color="#130000")
    if k == "scatter": ax.scatter(x, x, color="#140000")
    if k == "bar": ax.bar(x, x, color="#150000")
    if k == "fill": ax.fill_between(x, x, color="#160000")
    if k == "err": ax.errorbar(x, x, yerr=1, fmt="o", capsize=3, color="#170000")
names = dict(zip(["#110000", "#120000", "#130000", "#140000", "#150000", "#160000", "#170000", "#1b0000"], ["line", "dots", "both", "scatter", "bar", "fill", "err", "GRID"]))
for what in ("line dots", "dots line", "both dots", "line scatter", "dots scatter", "dots bar", "dots fill", "line err", "err line", "err dots", "err scatter", "line dots scatter bar", "scatter err line"):
    fig, ax = plt.subplots()
    for k in what.split():
        put(ax, k)
    ax.grid(True)
    f = io.StringIO()
    fig.savefig(f, format="svg")
    seen = []
    for c in re.findall("#1[1-7b]0000", f.getvalue().lower()):
        if not seen or seen[-1] != names[c]:
            seen.append(names[c])
    print(what, "->", " ".join(seen))
    plt.close(fig)
`], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "line dots -> GRID line dots",
    "dots line -> GRID dots line",
    "both dots -> GRID both dots",
    "line scatter -> scatter GRID line",
    "dots scatter -> scatter GRID dots",
    "dots bar -> bar GRID dots",
    "dots fill -> fill GRID dots",
    "line err -> GRID line err",
    "err line -> GRID err line err",
    "err dots -> GRID err dots err",
    "err scatter -> scatter GRID err",
    "line dots scatter bar -> scatter bar GRID line dots",
    "scatter err line -> scatter GRID err line err",
  ]);
});

test("a zorder given places every kind of artist against the grid and the other artists", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import io, re
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle
x = [0.0, 1.0, 2.0]
K = ["line","dots","both","scatter","bar","barh","fill","err","ebar","hist","step","histstep","histfill","axh","vl","rect","poly","text"]
COL = {k: "#1%02x001" % i for i, k in enumerate(K)}
NAME = {v: k for k, v in COL.items()}; NAME["#1ff002"] = "GRID"
plt.rcParams["grid.color"] = "#1ff002"
def put(ax, k, z):
    c = COL[k]; kw = {} if z is None else {"zorder": z}
    if k == "line": ax.plot(x, x, color=c, **kw)
    if k == "dots": ax.plot(x, x, "o", color=c, **kw)
    if k == "both": ax.plot(x, x, "o-", color=c, **kw)
    if k == "scatter": ax.scatter(x, x, color=c, **kw)
    if k == "bar": ax.bar(x, x, color=c, **kw)
    if k == "barh": ax.barh(x, x, color=c, **kw)
    if k == "fill": ax.fill_between(x, x, color=c, **kw)
    if k == "err": ax.errorbar(x, x, yerr=1, fmt="o", capsize=3, color=c, **kw)
    if k == "ebar": ax.errorbar(x, x, xerr=1, fmt="-", barsabove=True, color=c, **kw)
    if k == "hist": ax.hist(x, bins=2, color=c, **kw)
    if k == "histstep": ax.hist(x, bins=2, color=c, histtype="step", **kw)
    if k == "histfill": ax.hist(x, bins=2, color=c, histtype="stepfilled", **kw)
    if k == "step": ax.step(x, x, color=c, **kw)
    if k == "axh": ax.axhline(1, color=c, **kw)
    if k == "vl": ax.vlines(x, 0, 1, colors=c, **kw)
    if k == "rect": ax.add_patch(Rectangle((0, 0), 1, 1, color=c, **kw))
    if k == "poly": ax.fill([0, 1, 1], [0, 0, 1], color=c, **kw)
    if k == "text": ax.text(1, 1, "word", color=c, **kw)
def show(ks, grid="last", below="line"):
    fig, ax = plt.subplots()
    if grid == "first": ax.grid(True)
    if below != "line": ax.set_axisbelow(below)
    for k, z in ks: put(ax, k, z)
    if grid == "last": ax.grid(True)
    f = io.StringIO(); fig.savefig(f, format="svg"); seen = []
    for c in re.findall("#1[0-9a-f]{2}00[12]", f.getvalue().lower()):
        if c in NAME and (not seen or seen[-1] != NAME[c]): seen.append(NAME[c])
    print(" ".join(k if z is None else "%s:%s" % (k, z) for k, z in ks), grid, below, "->", " ".join(seen)); plt.close(fig)
for k in K:
    for z in (0, 1, 1.5, 2, 3): show([(k, z)])
for ks, grid, below in (
    ([('text', 1), ('vl', 0), ('poly', 1.5)], 'none', 'line'),
    ([('vl', 0), ('hist', None)], 'none', 'line'),
    ([('err', 1.5), ('line', 3)], 'first', 'line'),
    ([('err', None), ('hist', 1.5), ('rect', 2), ('line', 5)], 'none', 'line'),
    ([('ebar', 2), ('step', None), ('err', None), ('text', None)], 'first', 'line'),
    ([('histfill', None), ('both', 1), ('line', 1)], 'last', False),
    ([('histfill', 1), ('axh', 2), ('both', 3)], 'last', True),
    ([('line', 0), ('axh', 1), ('scatter', None)], 'last', 'line'),
    ([('rect', 1.5), ('barh', 1), ('fill', 0)], 'first', False),
    ([('histfill', 1), ('axh', None)], 'first', True),
    ([('fill', 5), ('barh', None)], 'last', 'line'),
    ([('vl', None), ('ebar', 3)], 'first', False),
    ([('both', 1), ('text', 1)], 'last', True),
    ([('vl', 0), ('bar', 5), ('rect', 0)], 'none', 'line'),
    ([('err', 0), ('text', 1), ('fill', 5)], 'first', 'line'),
    ([('dots', None), ('scatter', 2), ('poly', 1)], 'none', False),
    ([('axh', 0), ('rect', None), ('hist', 0)], 'last', False),
    ([('both', 1), ('ebar', None), ('fill', None), ('vl', 2)], 'first', False),
    ([('dots', 0), ('text', 2)], 'first', 'line'),
    ([('histstep', 1.5), ('bar', 3)], 'none', 'line'),
    ([('dots', 3), ('line', 2), ('rect', None), ('vl', None)], 'none', 'line'),
    ([('both', 0), ('hist', None), ('step', None)], 'first', True),
    ([('dots', None), ('bar', 1.5), ('step', None), ('barh', 5)], 'last', False),
    ([('scatter', 3), ('ebar', 5), ('axh', 1.5), ('histstep', 1.5)], 'first', 'line'),
    ([('poly', None), ('line', 1.5), ('hist', None), ('rect', 1)], 'none', 'line'),
    ([('rect', 3), ('ebar', 2), ('line', 0)], 'none', 'line'),
    ([('barh', 1), ('step', 3), ('vl', 5), ('err', 2)], 'last', False),
    ([('fill', 1), ('histfill', 3)], 'last', 'line'),
    ([('barh', 1.5), ('scatter', 2), ('vl', 1)], 'first', False),
    ([('poly', 1.5), ('rect', 3), ('step', None), ('histstep', None)], 'first', 'line'),
    ([('ebar', None), ('histstep', 0), ('hist', 5), ('step', 1.5)], 'last', 'line'),
    ([('err', None), ('bar', 1.5), ('dots', None)], 'none', True),
    ([('fill', 1.5), ('text', 2)], 'last', 'line'),
    ([('text', 1), ('dots', 2), ('barh', 3)], 'none', 'line'),
    ([('err', 5), ('both', 0), ('axh', 1.5)], 'first', 'line'),
    ([('line', 3), ('histfill', 1), ('step', None), ('err', None)], 'last', 'line'),
    ([('both', 2), ('hist', None), ('step', 3)], 'none', 'line'),
    ([('vl', 5), ('step', 2)], 'first', 'line'),
    ([('both', None), ('axh', 0)], 'none', True),
    ([('bar', 1.5), ('rect', 1.5), ('text', None), ('ebar', 1)], 'first', True),
    ([('text', 5), ('barh', 1), ('ebar', 2), ('bar', 0)], 'none', True),
    ([('rect', None), ('fill', None), ('axh', 5), ('ebar', None)], 'none', 'line'),
    ([('histfill', 0), ('scatter', None), ('rect', 1.5), ('dots', 5)], 'first', True),
    ([('rect', 0), ('text', 3)], 'first', False),
    ([('step', None), ('scatter', 2), ('fill', 0), ('rect', None)], 'last', 'line'),
    ([('err', 2), ('line', 3)], 'none', True),
    ([('rect', 1.5), ('scatter', None)], 'none', True),
    ([('fill', 5), ('poly', 5), ('axh', 0), ('line', 1)], 'none', 'line'),
):
    show(ks, grid, below)
# the reviews' own: a point given zorder 5 over error bars, and over a marker plot at 1, added before or after
for ks in ([("err", None), ("both", 5)], [("both", 5), ("err", None)], [("dots", 1), ("scatter", 5)], [("scatter", 5), ("dots", 1)]):
    show(ks)
`], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "line:0 last line -> line GRID",
    "line:1 last line -> line GRID",
    "line:1.5 last line -> line GRID",
    "line:2 last line -> GRID line",
    "line:3 last line -> GRID line",
    "dots:0 last line -> dots GRID",
    "dots:1 last line -> dots GRID",
    "dots:1.5 last line -> dots GRID",
    "dots:2 last line -> GRID dots",
    "dots:3 last line -> GRID dots",
    "both:0 last line -> both GRID",
    "both:1 last line -> both GRID",
    "both:1.5 last line -> both GRID",
    "both:2 last line -> GRID both",
    "both:3 last line -> GRID both",
    "scatter:0 last line -> scatter GRID",
    "scatter:1 last line -> scatter GRID",
    "scatter:1.5 last line -> scatter GRID",
    "scatter:2 last line -> GRID scatter",
    "scatter:3 last line -> GRID scatter",
    "bar:0 last line -> bar GRID",
    "bar:1 last line -> bar GRID",
    "bar:1.5 last line -> bar GRID",
    "bar:2 last line -> GRID bar",
    "bar:3 last line -> GRID bar",
    "barh:0 last line -> barh GRID",
    "barh:1 last line -> barh GRID",
    "barh:1.5 last line -> barh GRID",
    "barh:2 last line -> GRID barh",
    "barh:3 last line -> GRID barh",
    "fill:0 last line -> fill GRID",
    "fill:1 last line -> fill GRID",
    "fill:1.5 last line -> fill GRID",
    "fill:2 last line -> GRID fill",
    "fill:3 last line -> GRID fill",
    "err:0 last line -> err GRID",
    "err:1 last line -> err GRID",
    "err:1.5 last line -> err GRID err",
    "err:2 last line -> GRID err",
    "err:3 last line -> GRID err",
    "ebar:0 last line -> ebar GRID",
    "ebar:1 last line -> ebar GRID",
    "ebar:1.5 last line -> ebar GRID",
    "ebar:2 last line -> GRID ebar",
    "ebar:3 last line -> GRID ebar",
    "hist:0 last line -> hist GRID",
    "hist:1 last line -> hist GRID",
    "hist:1.5 last line -> hist GRID",
    "hist:2 last line -> GRID hist",
    "hist:3 last line -> GRID hist",
    "step:0 last line -> step GRID",
    "step:1 last line -> step GRID",
    "step:1.5 last line -> step GRID",
    "step:2 last line -> GRID step",
    "step:3 last line -> GRID step",
    "histstep:0 last line -> histstep GRID",
    "histstep:1 last line -> histstep GRID",
    "histstep:1.5 last line -> histstep GRID",
    "histstep:2 last line -> GRID histstep",
    "histstep:3 last line -> GRID histstep",
    "histfill:0 last line -> histfill GRID",
    "histfill:1 last line -> histfill GRID",
    "histfill:1.5 last line -> histfill GRID",
    "histfill:2 last line -> GRID histfill",
    "histfill:3 last line -> GRID histfill",
    "axh:0 last line -> axh GRID",
    "axh:1 last line -> axh GRID",
    "axh:1.5 last line -> axh GRID",
    "axh:2 last line -> GRID axh",
    "axh:3 last line -> GRID axh",
    "vl:0 last line -> vl GRID",
    "vl:1 last line -> vl GRID",
    "vl:1.5 last line -> vl GRID",
    "vl:2 last line -> GRID vl",
    "vl:3 last line -> GRID vl",
    "rect:0 last line -> rect GRID",
    "rect:1 last line -> rect GRID",
    "rect:1.5 last line -> rect GRID",
    "rect:2 last line -> GRID rect",
    "rect:3 last line -> GRID rect",
    "poly:0 last line -> poly GRID",
    "poly:1 last line -> poly GRID",
    "poly:1.5 last line -> poly GRID",
    "poly:2 last line -> GRID poly",
    "poly:3 last line -> GRID poly",
    "text:0 last line -> text GRID",
    "text:1 last line -> text GRID",
    "text:1.5 last line -> text GRID",
    "text:2 last line -> GRID text",
    "text:3 last line -> GRID text",
    "text:1 vl:0 poly:1.5 none line -> vl text poly",
    "vl:0 hist none line -> vl hist",
    "err:1.5 line:3 first line -> err GRID err line",
    "err hist:1.5 rect:2 line:5 none line -> hist err rect err line",
    "ebar:2 step err text first line -> GRID ebar step err text",
    "histfill both:1 line:1 last False -> histfill both line GRID",
    "histfill:1 axh:2 both:3 last True -> GRID histfill axh both",
    "line:0 axh:1 scatter last line -> line axh scatter GRID",
    "rect:1.5 barh:1 fill:0 first False -> fill barh rect GRID",
    "histfill:1 axh first True -> GRID histfill axh",
    "fill:5 barh last line -> barh GRID fill",
    "vl ebar:3 first False -> vl GRID ebar",
    "both:1 text:1 last True -> GRID both text",
    "vl:0 bar:5 rect:0 none line -> vl rect bar",
    "err:0 text:1 fill:5 first line -> err text GRID fill",
    "dots scatter:2 poly:1 none False -> poly dots scatter",
    "axh:0 rect hist:0 last False -> axh hist rect GRID",
    "both:1 ebar fill vl:2 first False -> both fill ebar vl GRID",
    "dots:0 text:2 first line -> dots GRID text",
    "histstep:1.5 bar:3 none line -> histstep bar",
    "dots:3 line:2 rect vl none line -> rect line vl dots",
    "both:0 hist step first True -> both GRID hist step",
    "dots bar:1.5 step barh:5 last False -> bar dots step GRID barh",
    "scatter:3 ebar:5 axh:1.5 histstep:1.5 first line -> axh histstep GRID scatter ebar",
    "poly line:1.5 hist rect:1 none line -> poly hist rect line",
    "rect:3 ebar:2 line:0 none line -> line ebar rect",
    "barh:1 step:3 vl:5 err:2 last False -> barh err GRID step vl",
    "fill:1 histfill:3 last line -> fill GRID histfill",
    "barh:1.5 scatter:2 vl:1 first False -> vl barh scatter GRID",
    "poly:1.5 rect:3 step histstep first line -> poly GRID step histstep rect",
    "ebar histstep:0 hist:5 step:1.5 last line -> histstep step GRID ebar hist",
    "err bar:1.5 dots none True -> bar err dots err",
    "fill:1.5 text:2 last line -> fill GRID text",
    "text:1 dots:2 barh:3 none line -> text dots barh",
    "err:5 both:0 axh:1.5 first line -> both axh GRID err",
    "line:3 histfill:1 step err last line -> histfill GRID step err line",
    "both:2 hist step:3 none line -> hist both step",
    "vl:5 step:2 first line -> GRID step vl",
    "both axh:0 none True -> axh both",
    "bar:1.5 rect:1.5 text ebar:1 first True -> GRID ebar bar rect text",
    "text:5 barh:1 ebar:2 bar:0 none True -> bar barh ebar text",
    "rect fill axh:5 ebar none line -> rect fill ebar axh",
    "histfill:0 scatter rect:1.5 dots:5 first True -> histfill GRID scatter rect dots",
    "rect:0 text:3 first False -> rect GRID text",
    "step scatter:2 fill:0 rect last line -> fill rect GRID step scatter",
    "err:2 line:3 none True -> err line",
    "rect:1.5 scatter none True -> scatter rect",
    "fill:5 poly:5 axh:0 line:1 none line -> axh line fill poly",
    "err both:5 last line -> GRID err both",
    "both:5 err last line -> GRID err both",
    "dots:1 scatter:5 last line -> dots GRID scatter",
    "scatter:5 dots:1 last line -> dots GRID scatter",
  ]);
});

test("a MATLAB plot's grid is under everything, and its plots are drawn as they were added", () => {
  const dir = mkdtempSync(join(tmpdir(), "mpl-grid-order-"));
  try {
    writeFileSync(join(dir, "a.m"), `x = [0 1 2]; hold on
bar(x, x, 'FaceColor', [0 0 1]);
plot(x, x, 'Color', [1 0 0]);
plot(x, x, 'o', 'Color', [0 1 0]);
bar(x, x / 2, 'FaceColor', [0 1 1]);
grid on
saveas(gcf, 'a.svg');
`);
    execFileSync(process.execPath, [__dirname + "/../src/cli.js", "a.m"], { cwd: dir, encoding: "utf8" });
    const names: Record<string, string> = { "stroke-opacity=\"0.15\"": "grid", "#0000ff": "bar", "#ff0000": "line", "#00ff00": "dots", "#00ffff": "bar2" };
    const seen = (readFileSync(join(dir, "a.svg"), "utf8").match(/stroke-opacity="0\.15"|#(?:0000ff|ff0000|00ff00|00ffff)/g) ?? []).map((c) => names[c]);
    assert.deepEqual(seen.filter((c, i) => c !== seen[i - 1]), ["grid", "bar", "line", "dots", "bar2"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a histogram of several datasets keeps its zorder in every histtype, stacked or not", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", `import io, re
import matplotlib.pyplot as plt
plt.rcParams["grid.color"] = "#1ff002"
NAME = {"#a10001": "first", "#a20001": "second", "#110001": "line", "#1ff002": "GRID"}
for t in ("bar", "barstacked", "step", "stepfilled"):
    for stacked in (False, True):
        for z, zline in ((0, 1), (1, 5), (1.7, 1.2), (5, None), (None, None)):
            seen = []
            for grid in (True, False):
                fig, ax = plt.subplots()
                ax.hist([[.2, .3, .6, .7], [.1, .8]], bins=[0, .5, 1], histtype=t, stacked=stacked, color=["#a10001", "#a20001"], **({} if z is None else {"zorder": z}))
                ax.plot([.1, .9], [2, 2], color="#110001", **({} if zline is None else {"zorder": zline}))
                if grid: ax.grid(True)
                f = io.StringIO(); fig.savefig(f, format="svg")
                for c in re.findall("#[0-9a-f]{6}", f.getvalue().lower()):
                    if c in NAME and (not seen or seen[-1] != NAME[c]): seen.append(NAME[c])
                seen.append("|"); plt.close(fig)
            print(t, stacked, z, zline, "->", " ".join(seen[:-1]))
`], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "bar False 0 1 -> first second line GRID | first second line",
    "bar False 1 5 -> first second GRID line | first second line",
    "bar False 1.7 1.2 -> line GRID first second | line first second",
    "bar False 5 None -> GRID line first second | line first second",
    "bar False None None -> first second GRID line | first second line",
    "bar True 0 1 -> first second line GRID | first second line",
    "bar True 1 5 -> first second GRID line | first second line",
    "bar True 1.7 1.2 -> line GRID first second | line first second",
    "bar True 5 None -> GRID line first second | line first second",
    "bar True None None -> first second GRID line | first second line",
    "barstacked False 0 1 -> first second line GRID | first second line",
    "barstacked False 1 5 -> first second GRID line | first second line",
    "barstacked False 1.7 1.2 -> line GRID first second | line first second",
    "barstacked False 5 None -> GRID line first second | line first second",
    "barstacked False None None -> first second GRID line | first second line",
    "barstacked True 0 1 -> first second line GRID | first second line",
    "barstacked True 1 5 -> first second GRID line | first second line",
    "barstacked True 1.7 1.2 -> line GRID first second | line first second",
    "barstacked True 5 None -> GRID line first second | line first second",
    "barstacked True None None -> first second GRID line | first second line",
    "step False 0 1 -> second first line GRID | second first line",
    "step False 1 5 -> second first GRID line | second first line",
    "step False 1.7 1.2 -> line GRID second first | line second first",
    "step False 5 None -> GRID line second first | line second first",
    "step False None None -> GRID second first line | second first line",
    "step True 0 1 -> second first line GRID | second first line",
    "step True 1 5 -> second first GRID line | second first line",
    "step True 1.7 1.2 -> line GRID second first | line second first",
    "step True 5 None -> GRID line second first | line second first",
    "step True None None -> GRID second first line | second first line",
    "stepfilled False 0 1 -> second first line GRID | second first line",
    "stepfilled False 1 5 -> second first GRID line | second first line",
    "stepfilled False 1.7 1.2 -> line GRID second first | line second first",
    "stepfilled False 5 None -> GRID line second first | line second first",
    "stepfilled False None None -> second first GRID line | second first line",
    "stepfilled True 0 1 -> second first line GRID | second first line",
    "stepfilled True 1 5 -> second first GRID line | second first line",
    "stepfilled True 1.7 1.2 -> line GRID second first | line second first",
    "stepfilled True 5 None -> GRID line second first | line second first",
    "stepfilled True None None -> second first GRID line | second first line",
  ]);
});
