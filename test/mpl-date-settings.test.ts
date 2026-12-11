import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Date settings and date coordinates (audit B1457's P1s), against Matplotlib 3.11.1 (CPython 3.14.10, NumPy 2.5.1):
// rcParams of a boolean default read as validate_bool reads them ('false' False, 'x' refused), date.converter and
// date.epoch validated; a date as a plot coordinate never placed by its own float() (Sagebrush has no date axes yet:
// refused, where Matplotlib converts it with date2num).
const run = (args: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { encoding: "utf8" });

test("rcParams: a boolean key's strings as matplotlib's validate_bool reads them; date.converter and date.epoch checked", () => {
  const out = run(["-c", `import matplotlib as mpl
for k, v in (("date.interval_multiples", "false"), ("date.interval_multiples", "YES"), ("date.interval_multiples", 0), ("date.interval_multiples", "x"), ("axes.grid", "on"), ("date.converter", "bogus"), ("date.converter", "concise"), ("date.epoch", 0), ("date.epoch", "2000-02-29T00:00:00"), ("date.epoch", "nope"), ("date.epoch", "2000")):
    try:
        mpl.rcParams[k] = v
        print(k, repr(v), "->", repr(mpl.rcParams[k]))
    except Exception as e:
        print(k, repr(v), "!!", type(e).__name__, e)
    mpl.rcdefaults()`]);
  assert.equal(out, [
    "date.interval_multiples 'false' -> False",
    "date.interval_multiples 'YES' -> True",
    "date.interval_multiples 0 -> False",
    "date.interval_multiples 'x' !! ValueError Key date.interval_multiples: Cannot convert 'x' to bool",
    "axes.grid 'on' -> True",
    "date.converter 'bogus' !! ValueError Key date.converter: 'bogus' is not a valid value for date.converter; supported values are ['auto', 'concise']",
    "date.converter 'concise' -> 'concise'",
    "date.epoch 0 !! ValueError Key date.epoch: 0 should be a string that can be parsed by numpy.datetime64",
    "date.epoch '2000-02-29T00:00:00' -> '2000-02-29T00:00:00'",
    "date.epoch 'nope' !! ValueError Key date.epoch: 'nope' should be a string that can be parsed by numpy.datetime64",
    "date.epoch '2000' -> '2000'",
    "",
  ].join("\n"));
});

test("a date as a plot coordinate is never placed at its own float() (a subclass's __float__): refused, Sagebrush has no date axes yet", () => {
  // (Matplotlib: D(1970, 1, 1) with __float__ 42.0 at x = 0.0, by date2num; Sagebrush placed it at 42.0)
  const out = run(["-c", `import matplotlib.pyplot as plt
from datetime import date, datetime
class D(date):
    def __float__(self):
        return 42.0
for xs in ([D(1970, 1, 1)], [date(1970, 1, 1)], [datetime(1970, 1, 2, 12)]):
    fig, ax = plt.subplots()
    try:
        ax.plot(xs, [0])
        print("plotted")
    except NotImplementedError:
        print("refused")`]);
  assert.equal(out, "refused\nrefused\nrefused\n");
});
