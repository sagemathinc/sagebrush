import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// From the final-round review of #8351. (1) plot()'s generic, plot(x, y, ...), matches its arguments before x is
// forced, so a duplicated y is R's matching error and x never runs (lib/_rill/base.py _preflight_plot;
// rill-tests/graphics/test_1.R#plot-generic-matches-before-forcing). (2) seq.Date by months, quarters or years never
// overflows silently: where R 4.5.3's integer month (or year) field passes the integer range, R gives NA with a
// coercion warning; Rill refuses instead (lib/_rill/dates.py _calendar_seq). Steps just inside the range match R
// (rill-tests/dates/test_1.R#seq-date-large-calendar-steps). Each refused form below is NA with the warning in R 4.5.3.

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

test("plot(x = <effect>, y, y): the generic's matching error, before x is forced", { timeout: 300000 }, () => {
  const [a, b] = run([
    'tryCatch(plot(x = stop("forced x"), y = 4:6, y = 7:9), error = function(e) cat(conditionMessage(e), "\\n"))\n',
    'plot(x = {cat("forced x\\n"); 1:3}, y = 4:6, y = 7:9)\n',
  ]);
  assert.deepEqual(a, ['formal argument "y" matched by multiple actual arguments \n', "", 0]);
  assert.equal(b[0], "");
  assert.equal(b[2], 1);
  assert.match(b[1], /formal argument "y" matched by multiple actual arguments/);
});

test("seq.Date's calendar step past the integer range is refused, never an overflowed date", { timeout: 300000 }, () => {
  const forms = ['seq(as.Date("2020-01-31"), by = "715827883 quarters", length.out = 2)',
    'seq(to = as.Date("2020-01-31"), by = "715827883 quarters", length.out = 2)',
    'seq(as.Date("2020-02-29"), by = "2147483647 months", length.out = 2)',
    'seq(as.Date("2020-01-31"), by = "-2147483647 years", length.out = 3)',
    // (the length set by from and to: the same overflowed field at the endpoint, the reviewer's carry witness)
    'seq(as.Date("2020-01-31"), to = as.Date(65362709681, origin = "1970-01-01"), by = "715827883 quarters")',
    // (past the integer year: from a date whose year is near R's limit, R gives NA, or a wrapped date, for the rest)
    'seq(as.Date(784352270706, origin = "1970-01-01"), by = "quarter", length.out = 3)'];
  for (const [i, [out, err, status]] of run(forms.map((f) => "print(as.numeric(" + f + "))\n")).entries()) {
    assert.equal(out, "", forms[i]);
    assert.equal(status, 1, forms[i]);
    assert.match(err, /doesn't support seq\.Date\(\) with a calendar step past the integer (year )?range/, forms[i]);
  }
});
