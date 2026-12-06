import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// matplotlib's ticks (test/mpl_ticks_cases.py, against what CPython with matplotlib printed: test/mpl-oracle.json):
// minor ticks apart from the major ones, labels following their values, label-count and keyword errors, labels on the
// automatic ticks by position, log-axis fixed ticks, tick_params' axis; and the drawn labels and marks agreeing.
const TEST = __dirname + "/../../test/";
const oracle = JSON.parse(readFileSync(TEST + "mpl-oracle.json", "utf8"));
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("ticks as matplotlib's: minor ticks, labels by value, errors, labels by position, log formatting (test/mpl_ticks_cases.py)", () => {
  assert.equal(run([TEST + "mpl_ticks_cases.py"]), oracle["mpl_ticks_cases.py"]);
});

test("the drawn tick labels are matplotlib's: minor ticks don't replace the major ones; labels by value, by position, log", () => {
  // (matplotlib 3.11.2's get_xticklabels() for the same programs, drawn: each major tick's, then the minor ones')
  const out = run(["-c", `import re, warnings
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
def show(f):
    fig, ax = plt.subplots(); f(ax)
    print([re.sub("<[^>]+>", "", t).replace("\\u200b", "") for t in re.findall(r'<text[^>]*text-anchor="middle">(.*?)</text>', fig._svg())])
    plt.close(fig)
show(lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], minor=True)))
show(lambda ax: (ax.set_xlim(0, 1), ax.set_xticks([.25, .75], ["a", "b"], minor=True)))
show(lambda ax: (ax.set_xticks([0, 1], labels=["zero", "one"]), ax.set_xticks([0, .5, 1])))
show(lambda ax: ax.set_xticklabels(["first", "second"]))
show(lambda ax: (ax.set_xscale("log"), ax.set_xticks([1, 2, 10, 100]), ax.set_xlim(1, 100)))
show(lambda ax: (ax.set_xscale("log"), ax.set_xticks([2, 3, 4]), ax.set_xlim(1.5, 5)))
fig, ax = plt.subplots(); ax.set_xlim(0, 1); ax.set_xticks([.25, .75], minor=True)
s = fig._svg(); print(len(re.findall(r"v2\\.3", s)), len(re.findall(r"v4(?![0-9.])", s)))`]);
  assert.equal(out, [
    "['0.0', '0.2', '0.4', '0.6', '0.8', '1.0']",
    "['0.0', '0.2', '0.4', '0.6', '0.8', '1.0', 'a', 'b']",
    "['zero', '', 'one']",
    "['first', 'second', '', '', '', '']",
    "['100', '', '101', '102']",
    "['2×100', '3×100', '4×100']",
    "2 6", ""].join("\n"));
});

test("drawn as matplotlib's: labels by position on a log axis, a minor tick at a major one outside the view, rotated minor labels", () => {
  // (matplotlib 3.11.2 draws custom1, custom10, custom100 (below and above are outside the view); no minorinside; the
  // minor labels at 45 degrees)
  const out = run(["-c", `import re, warnings
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
fig, ax = plt.subplots(); ax.set_xscale("log"); ax.set_xlim(1, 100); ax.set_xticklabels(["below", "custom1", "custom10", "custom100", "above"])
print([re.sub("<[^>]+>", "", t) for t in re.findall(r'<text[^>]*text-anchor="middle"[^>]*>(.*?)</text>', fig._svg())])
fig, ax = plt.subplots(); ax.set_xticks([1.000004]); ax.set_xticks([0.999996], ["minorinside"], minor=True); ax.set_xlim(0, 1)
print("minorinside" in fig._svg())
fig, ax = plt.subplots(); ax.set_xticks([0, 1], ["a", "b"]); ax.set_xticks([0.25, 0.75], ["c", "d"], minor=True, rotation=45)
print(len(re.findall(r"rotate\\(-45 ", fig._svg())))`]);
  assert.equal(out, "['custom1', 'custom10', 'custom100']\nFalse\n2\n");
});

test("drawn as matplotlib's: labels after a refused label count, rotated y minor labels, a minor tick at a decade outside the view, positional minor labels", () => {
  // (matplotlib 3.11.2: only "one" drawn; both y minor labels at 45 degrees; no neardecade; firstminor, not secondminor)
  const out = run(["-c", `import re, warnings
import matplotlib.pyplot as plt
warnings.simplefilter("ignore")
fig, ax = plt.subplots(); ax.set_xticks([0, 1], ["zero", "one"])
try:
    ax.set_xticks([1, 2, 3], ["bad"])
except ValueError:
    pass
print("zero" in fig._svg(), "one" in fig._svg())
fig, ax = plt.subplots(); ax.set_yticks([0, 1]); ax.set_yticks([0.25, 0.75], ["a", "b"], minor=True, rotation=45); print(len(re.findall(r"rotate\\(-45 ", fig._svg())))
fig, ax = plt.subplots(); ax.set_xscale("log"); ax.set_xlim(1.000004, 100); ax.set_xticks([1.000012], ["neardecade"], minor=True); ax.set_xlim(1.000004, 100); print("neardecade" in fig._svg())
fig, ax = plt.subplots(); ax.set_xticks([0, 1]); ax.set_xticklabels(["firstminor", "secondminor"], minor=True); ax.set_xticks([0, 0.5, 1], minor=True); s = fig._svg(); print("firstminor" in s, "secondminor" in s)`]);
  assert.equal(out, "False True\n2\nFalse\nTrue False\n");
});

test("tick_params' which: major labels hidden leave the minor ones drawn, as matplotlib's", () => {
  // (matplotlib 3.11.2: which='major' (the default) hides M0 and M1 only; which='both' hides all four)
  const out = run(["-c", `import matplotlib.pyplot as plt
for which in ("major", None, "both"):
    fig, ax = plt.subplots(); ax.set_yticks([0, 1], ["M0", "M1"]); ax.set_yticks([.25, .75], ["m1", "m2"], minor=True)
    ax.tick_params(axis="y", labelleft=False, **({} if which is None else {"which": which})); s = fig._svg()
    print([w for w in ("M0", "M1", "m1", "m2") if ">%s<" % w in s])`]);
  assert.equal(out, "['m1', 'm2']\n['m1', 'm2']\n[]\n");
});
