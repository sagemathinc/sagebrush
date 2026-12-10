import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Axes.get_xlabel, get_ylabel and get_title (test/mpl_label_getters_cases.py), against what Matplotlib 3.11.1 printed
// for the same program (CPython 3.14.10, NumPy 2.5.1): labels and titles as set, '' for None or none set, the title per
// location read as Matplotlib reads it (case-insensitive, numpy strings), rcParams['axes.titlelocation'] (validated when
// set) the default, titles cleared with the Axes, pyplot and Axes.set, and the errors for an unknown loc.
const TEST = __dirname + "/../../test/";
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });
const expected = "none set ('', '', '', '', '')\nset ('x', 'y', 't', '', '')\nnon-string ('5', '2.5', \"('a', 1)\", '', '')\nNone ('', '', '', '', '')\nnewline 'a\\nb'\nthree titles ('', '', 'C', 'L', 'R')\ntitle replaced 'b'\nleft only ('', '', '', 'L', '')\nbad get_title loc \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nbad set_title loc \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nAxes.set ('X', 'Y', 'T', '', '')\nrc titlelocation ('', '', '', 'Z', '')\npyplot ('px', 'py', 'pt', '', '')\ntwo axes (('first', '', '', '', ''), ('', '', 'second', '', ''))\nloc uppercase ('T', 'T')\nloc numpy str 'T'\nbad loc case \"ValueError: 'middle' is not a valid value for loc. Supported values are 'left', 'center', 'right'\"\nget_title None \"AttributeError: 'NoneType' object has no attribute 'lower'\"\nset_title loc 3 \"AttributeError: 'int' object has no attribute 'lower'\"\nclear ('', '', '', '', '')\ncla ('', '', '', '', '')\nplt.cla ('', '', '', '', '')\nbad rc titlelocation [\"Key axes.titlelocation: 'middle' is not a valid value for axes.titlelocation; supported values are ['left', 'center', 'right']\", \"Key axes.titlelocation: 'LEFT' is not a valid value for axes.titlelocation; supported values are ['left', 'center', 'right']\", ('center', 'T')]\nrc string-like ('str', 'str', ('', '', '', 'T', ''))\nrc str subclass ('str', 'right', ('', '', '', '', 'T'))\n";

test("Axes label and title getters as Matplotlib's: text set, per-location titles, pyplot, Axes.set, bad loc", () => {
  assert.equal(run([TEST + "mpl_label_getters_cases.py"]), expected);
});

test("axes.titlelocation is validated but not drawn: a style setting it still says so", () => {
  // (Sagebrush draws every title centered; Matplotlib places it, so the style warning stays)
  const out = run(["-c", `import warnings, matplotlib, matplotlib.pyplot as plt
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    with matplotlib.style.context({"axes.titlelocation": "right"}):
        fig, ax = plt.subplots(); ax.set_title("OnlyTitle")
print(any("axes.titlelocation" in str(x.message) for x in w), ax.get_title("right"))`]);
  assert.equal(out, "True OnlyTitle\n");
});

test("an unhashable axes.titlelocation is the dict lookup's TypeError, as Matplotlib 3.11.1's (#4074), nothing set", () => {
  // (Matplotlib's validator looks the value up in a dict: a bytearray, list, set or NumPy array fails on its hash; a
  // hashable value equal to a location and hashing as it does (a UserString) is that location)
  const out = run(["-c", `import collections, matplotlib, numpy as np
class S:
    def __hash__(self): return hash("left")
    def __eq__(self, o): return o == "left"
class E:
    def __eq__(self, o): return True
    __hash__ = object.__hash__
with matplotlib.rc_context({"axes.titlelocation": "center"}):
    for v in (bytearray(b"right"), ["right"], {"right"}, np.array("right"), np.array(["right"]), memoryview(b"right"), E()):
        try:
            matplotlib.rcParams["axes.titlelocation"] = v
            print("set", repr(matplotlib.rcParams["axes.titlelocation"]))
        except Exception as e:
            print(type(e).__name__, repr(matplotlib.rcParams["axes.titlelocation"]))
    for v in (collections.UserString("right"), S()):
        matplotlib.rcParams["axes.titlelocation"] = v
        print(repr(matplotlib.rcParams["axes.titlelocation"]))`]);
  assert.equal(out, "TypeError 'center'\nTypeError 'center'\nTypeError 'center'\nTypeError 'center'\nTypeError 'center'\n" +
    "ValueError 'center'\nValueError 'center'\n'right'\n'left'\n");
});

test("axes.titlelocation: a memoryview's hash errors and the hash and == calls are Matplotlib 3.11.1's (PR #8429 review)", () => {
  // (Matplotlib's validator is `v in valid` then `valid[v]`: a found value is hashed and compared twice, a missing one
  // hashed once; a ValueError from the hash (a writable view's) is the key's, as RcParams.__setitem__ words it; a
  // read-only view of a bytearray is unhashable, a TypeError)
  const out = run(["-c", `import collections, matplotlib
log = []
class U(collections.UserString):
    def __hash__(self): log.append("hash"); return hash(self.data)
    def __eq__(self, o): log.append("eq"); return self.data == o
class K(str):
    def __hash__(self): log.append("Khash"); return str.__hash__(self)
    def __eq__(self, o): log.append("Keq"); return str.__eq__(self, o)
with matplotlib.rc_context({"axes.titlelocation": "center"}):
    for v in (U("right"), U("middle"), K("left"), memoryview(bytearray(b"right")).toreadonly(), memoryview(bytearray(b"right"))):
        log.clear()
        try:
            matplotlib.rcParams["axes.titlelocation"] = v
            print("set", repr(matplotlib.rcParams["axes.titlelocation"]), type(matplotlib.rcParams["axes.titlelocation"]).__name__, log)
        except Exception as e:
            print(type(e).__name__, str(e), log, repr(matplotlib.rcParams["axes.titlelocation"]))`]);
  assert.equal(out, "set 'right' str ['hash', 'eq', 'hash', 'eq']\n" +
    "ValueError Key axes.titlelocation: 'middle' is not a valid value for axes.titlelocation; supported values are " +
    "['left', 'center', 'right'] ['hash'] 'right'\n" +
    "set 'left' str ['Khash', 'Keq', 'Khash', 'Keq']\n" +
    "TypeError cannot use 'memoryview' as a dict key (unhashable type: 'bytearray') [] 'left'\n" +
    "ValueError Key axes.titlelocation: cannot hash writable memoryview object [] 'left'\n");
});
