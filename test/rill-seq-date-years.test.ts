import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// seq.Date by years (lib/_rill/dates.py _calendar_seq; issue #9988). R 4.5.3 counts a year sequence from the years
// alone, then drops the dates past `to` (rill-tests/dates/test_1.R#seq-date-years-count-from-year-difference). Its
// date arithmetic holds year + 1900 as an integer: past that range R wraps to a wrong negative date or gives NA with
// a coercion warning, so Rill refuses there, never returning a date. The largest steps inside the range match R
// (#seq-date-years-largest-step).

const CLI = __dirname + "/../src/cli.js";
const run = (progs: string[]) => {
  const src = "import json, _rill\nprogs = json.loads(" + JSON.stringify(JSON.stringify(progs)) + ")\n" +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};

test("seq.Date by years past the integer year range is refused, never a date", { timeout: 300000 }, () => {
  // (in R 4.5.3: the first two wrap to negative dates, the next two end in NA with the coercion warning)
  const forms = ['seq(as.Date("2020-01-31"), by = "2147481628 years", length.out = 2)',
    'seq(as.Date("2020-01-31"), as.Date(784352270402, origin = "1970-01-01"), by = "2147483527 years")',
    'seq(as.Date("2020-01-31"), by = "1000000000 years", length.out = 4)',
    'seq(as.Date("2020-01-31"), by = "-1000000000 years", length.out = 4)'];
  for (const [i, [out, err, status]] of run(forms.map((f) => "print(as.numeric(" + f + "))\n")).entries()) {
    assert.equal(out, "", forms[i]);
    assert.equal(status, 1, forms[i]);
    assert.match(err, /doesn't support seq\.Date\(\) with a calendar step past the integer (year )?range/, forms[i]);
  }
});
