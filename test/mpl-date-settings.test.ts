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

test("rcParams date.epoch as numpy.datetime64 parses it, booleans as validate_bool reads them (messages too), the date keys not drawn", () => {
  // (Matplotlib 3.11.1: ISO 8601 forms with a time zone, NaT, today, now, an empty string, leading whitespace, None,
  // bytes and dates kept; a day not in its month (10001-02-29, 1900-02-29), 24:00, :60, a one-digit month, trailing
  // whitespace and numbers refused; 't', 'y', 'no', 'off' and 1.0 read, other values refused with the value as
  // compared; the date keys warned about by style.use, as keys Sagebrush doesn't draw)
  const out = run(["-c", `exec(open(${JSON.stringify(__dirname + "/../../test/mpl_date_settings_cases.py")}).read())`]);
  assert.equal(out, "epoch '2000-02-29T00:00:00' ok\nepoch '1970-01-01T00:00:00Z' ok\nepoch '2000-01-01T00:00+01:30' ok\nepoch 'NaT' ok\nepoch 'today' ok\nepoch 'now' ok\nepoch '42' ok\nepoch '' ok\nepoch ' 2000' ok\nepoch None ok\nepoch b'2000' ok\nepoch '10001-02-29' !! ValueError Key date.epoch: '10001-02-29' should be a string that can be parsed by numpy.datetime64\nepoch '2001-01-01\\n' !! ValueError Key date.epoch: '2001-01-01\\n' should be a string that can be parsed by numpy.datetime64\nepoch 'nope' !! ValueError Key date.epoch: 'nope' should be a string that can be parsed by numpy.datetime64\nepoch 0 !! ValueError Key date.epoch: 0 should be a string that can be parsed by numpy.datetime64\nepoch '2000-13-01' !! ValueError Key date.epoch: '2000-13-01' should be a string that can be parsed by numpy.datetime64\nepoch '2000-02-30' !! ValueError Key date.epoch: '2000-02-30' should be a string that can be parsed by numpy.datetime64\nepoch '2001-02-29' !! ValueError Key date.epoch: '2001-02-29' should be a string that can be parsed by numpy.datetime64\nepoch '1970-01-01T25:00' !! ValueError Key date.epoch: '1970-01-01T25:00' should be a string that can be parsed by numpy.datetime64\nepoch '2000-01-01 12:00' ok\nepoch '2000-01-01T12' ok\nepoch '2000-01-01T12:30:15.123456789' ok\nepoch '-0042-01-01' ok\nepoch '+2000-01-01' ok\nepoch '2000-01-01T24:00' !! ValueError Key date.epoch: '2000-01-01T24:00' should be a string that can be parsed by numpy.datetime64\nepoch '2000-01-01T23:59:60' !! ValueError Key date.epoch: '2000-01-01T23:59:60' should be a string that can be parsed by numpy.datetime64\nepoch '2000-01-01T00:00-0130' ok\nepoch '2000-01-01T00:00+01' ok\nepoch 'TODAY' ok\nepoch 'nat' ok\nepoch '2000-1-1' !! ValueError Key date.epoch: '2000-1-1' should be a string that can be parsed by numpy.datetime64\nepoch '20000101' ok\nepoch '2000-01-01 ' !! ValueError Key date.epoch: '2000-01-01 ' should be a string that can be parsed by numpy.datetime64\nepoch '\\t2000' ok\nepoch '2000-01-01T00:00:00.5Z' ok\nepoch datetime.date(2000, 1, 1) ok\nepoch 2000.0 !! ValueError Key date.epoch: 2000.0 should be a string that can be parsed by numpy.datetime64\nepoch '1900-02-29' !! ValueError Key date.epoch: '1900-02-29' should be a string that can be parsed by numpy.datetime64\nepoch '2000-02-29' ok\nbool 'BAD' !! ValueError Key axes.grid: Cannot convert 'bad' to bool\nbool 'None' !! ValueError Key axes.grid: Cannot convert 'none' to bool\nbool array([1, 2]) !! ValueError Key axes.grid: The truth value of an array with more than one element is ambiguous. Use a.any() or a.all()\nbool [1] !! ValueError Key axes.grid: Cannot convert [1] to bool\nbool 'T' -> True\nbool 'Y' -> True\nbool 'No' -> False\nbool 'OFF' -> False\nbool 1.0 -> True\nbool 2 !! ValueError Key axes.grid: Cannot convert 2 to bool\nbool 1.5 !! ValueError Key axes.grid: Cannot convert 1.5 to bool\nbool np.True_ -> True\nbool 't' -> True\nbool 'y' -> True\nbool 'no' -> False\nbool 'off' -> False\nbool 'yes' -> True\nbool 'on' -> True\n");
  const warned = run(["-c", `import warnings, matplotlib.pyplot as plt
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    plt.style.use({"date.converter": "concise", "date.epoch": "2000-01-01"})
print(sorted(k for k in ("date.converter", "date.epoch") if any(k in str(x.message) for x in w)))`]);
  assert.equal(warned, "['date.converter', 'date.epoch']\n");
});
