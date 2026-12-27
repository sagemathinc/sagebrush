import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// lib/_matlab_dates_num.py (numeric functions of datetimes and durations), the calendar durations' ArithmeticMethod
// (lib/_matlab_datetime.py) and the moving statistics' SamplePoints (lib/_matlab_data.py).  The expected values are worked
// out by hand from the rules on the functions' documentation pages.

const CLI = join(__dirname, "..", "src", "cli.js");

function run(code: string): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), "sb-dnum-"));
  try {
    writeFileSync(join(dir, "main.m"), code + "\n");
    return spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function check(rows: [string, string[]][]) {
  const r = run(rows.map(([code]) => `disp('#')\n${code}`).join("\n"));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = r.stdout.split("#\n").slice(1).map((t) => t.split("\n").filter((l) => l.trim() !== "").map((l) => l.trim()));
  rows.forEach(([code, want], k) => assert.deepEqual(got[k], want, code));
}

/** each statement stops with its message (all in one run) */
function refused(rows: [string, RegExp][]) {
  const r = run(rows.map(([code]) => `disp('#')\ntry\n${code}\ndisp('no error')\ncatch e, disp(e.message), end`).join("\n"));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const got = r.stdout.split("#\n").slice(1);
  rows.forEach(([code, msg], k) => assert.match(got[k], msg, code));
}

test("round, floor and ceil of durations: to seconds or a unit, halves away from zero, exact just below a unit", () => {
  check([
    ["disp(round(seconds([2.5 -2.5 -0.3 7.49])))", ["3 sec   -3 sec    0 sec    7 sec"]],
    ["disp(floor(minutes([95 60; -5 0]), 'hours'))", ["60 min    60 min", "-60 min     0 min"]],
    ["disp(ceil(minutes([95 60 -5]), \"hours\"))", ["120 min    60 min     0 min"]],
    ["disp(round(hours([36 35 NaN -Inf]), 'days'))", ["48 hr     24 hr    NaN hr   -Inf hr"]],
    ["disp(days(ceil(days(1), 'years')))", ["365.2425"]],
    ["disp(seconds(floor(milliseconds(3600000*(1 - eps/2)), 'hours')))", ["0"]],
    ["d = ceil(duration(3, 4, 5.2, 'Format', 'hh:mm:ss.S')), n = size(floor(hours(zeros(0, 3))));", ["d =", "duration", "03:04:06.0"]],
  ]);
  refused([
    ["round(hours(1), 2)", /the unit of a duration must be/], ["floor(hours(1), 'months')", /the unit of a duration must be/],
    ["ceil(hours(1), 'hours', 1)", /Too many input arguments/], ["floor(datetime(2021, 5, 6))", /datetime values are not supported/],
    ["fix(hours(1))", /duration values are not supported/],
  ]);
});

test("sort, min and max: NaT and NaN, dimensions, indices, two arrays, numbers as days", () => {
  check([
    ["[b, i] = sort(datetime(2021, 5, [9 2 4])); disp(b); disp(i)", ["02-May-2021   04-May-2021   09-May-2021", "2     3     1"]],
    ["disp(sort(hours([4 1; 2 8]), 2, 'descend'))", ["4 hr   1 hr", "8 hr   2 hr"]],
    ["disp(sort([datetime(2021, 5, 9) NaT datetime(2021, 5, 2)]))", ["02-May-2021   09-May-2021   NaT"]],
    ["disp(sort([hours(3) NaN hours(1)], 'descend'))", ["NaN hr     3 hr     1 hr"]],
    ["[m, i] = max(datetime(2021, 5, [9 2; 4 7])); disp(m); disp(i)", ["09-May-2021   07-May-2021", "1     2"]],
    ["[m, i] = min(minutes([9 2; 4 7]), [], 'all'); disp(m); disp(i)", ["2 min", "3"]],
    ["t = [datetime(2021, 5, 2) NaT]; disp(max(t)); disp(max(t, [], 'includenat')); disp(max(t, [], 'includemissing'))", ["02-May-2021", "NaT", "NaT"]],
    ["disp(min(datetime(2021, 5, 1:3), datetime(2021, 5, 2)))", ["01-May-2021   02-May-2021   02-May-2021"]],
    ["disp(max(hours([10 50]), 2)); disp(max(2, hours([10; 50])))", ["48 hr   50 hr", "48 hr", "50 hr"]],
  ]);
  refused([
    ["max(datetime(2021, 5, 2), hours(1))", /can't be compared/], ["max([datetime(2021, 5, 2) NaT], [], 'includenan')", /not for datetime arrays/],
    ["sort(hours(1:2), 'ComparisonMethod', 'abs')", /for numeric input/], ["sort(calmonths(1:2))", /calendarDuration values are not supported/],
    ["min(hours(1), [], hours(1))", /not a dimension/],
  ]);
});

test("sums, means, medians, modes, deviations and differences", () => {
  check([
    ["disp(sum(hours([1 2; 3 5]))); disp(sum(hours([1 2; 3 5]), 'all')); disp(cumsum(hours([1 2; 3 5]), 2))", ["4 hr   7 hr", "11 hr", "1 hr   3 hr", "3 hr   8 hr"]],
    ["disp(sum([hours(4) NaN])); disp(sum([hours(4) NaN], 'omitnan')); disp(sum(hours([])))", ["NaN hr", "4 hr", "0 hr"]],
    ["disp(mean(datetime(2021, 5, [1 4]))); disp(median(datetime(2021, 5, [1 30 3 5]))); disp(mean(NaT(0, 1)))", ["02-May-2021 12:00:00", "04-May-2021", "NaT"]],
    ["disp(mean([datetime(2021, 5, 1) NaT datetime(2021, 5, 3)], 'omitnat'))", ["02-May-2021"]],
    // (100001 times a millisecond apart: the mean is the middle one, with no digit lost to the size of the sum)
    ["t = datetime(2021, 5, 1); disp(milliseconds(mean(t + milliseconds(0:100000)) - t))", ["50000"]],
    ["[m, f, c] = mode(datetime(2021, 5, [7 3 7 3 1])); disp(m); disp(f); disp(c{1}')", ["03-May-2021", "2", "03-May-2021   07-May-2021"]],
    ["[s, m] = std(datetime(2021, 5, [1 3 5])); disp(s); disp(m); disp(std(minutes([1 3 5])))", ["48:00:00", "03-May-2021", "2 min"]],
    ["disp(diff(datetime(2021, 5, [1 4 9]))); disp(diff(datetime(2021, 5, [1 4 9]), 2)); disp(diff(hours([1; 4])))", ["72:00:00   120:00:00", "48:00:00", "3 hr"]],
    ["disp(cummax(hours([2 5 3]))); disp(cummin(hours([2 5 1])))", ["2 hr   5 hr   5 hr", "2 hr   2 hr   1 hr"]],
  ]);
  refused([
    ["sum(datetime(2021, 5, 1:2))", /datetime values are not supported/], ["sum(hours(1:2), 'double')", /'double' is not supported/],
    ["mean(datetime(2021, 5, 1:2), 'omitnan')", /not for datetime arrays/], ["mean(calmonths(1:2))", /calendarDuration values are not supported/],
  ]);
});

test("abs, sign, mod, rem and linspace; numbers are 24-hour days", () => {
  check([
    ["disp(abs(hours([-3 2]))); disp(sign(hours([-3 0 2 NaN])))", ["3 hr   2 hr", "-1     0     1   NaN"]],
    ["disp(mod(hours([50 -1]), 1)); disp(rem(hours(-50), 1)); disp(mod(2, hours(9))); disp(mod(minutes(70), hours(1)))", ["2 hr   23 hr", "-2 hr", "3 hr", "10 min"]],
    ["disp(linspace(datetime(2021, 5, 1), datetime(2021, 5, 2), 3)); disp(linspace(hours(1), hours(4), 4))",
      ["01-May-2021 00:00:00   01-May-2021 12:00:00   02-May-2021 00:00:00", "1 hr   2 hr   3 hr   4 hr"]],
    ["disp(hours(4) .\\ hours(1)); disp(numel(linspace(hours(1), hours(4))))", ["0.2500", "100"]],
  ]);
  refused([["linspace(datetime(2021, 5, 1), 3, 4)", /both be datetimes or both durations/], ["mod(hours(1), datetime(2021, 5, 1))", /not supported/]]);
});

test("numbers keep their own functions once a duration exists, in loops too", () => {
  check([
    ["d = hours(1); s = 0; for k = 1:4, s = s + floor(k/2) + max(k, 2) + abs(-k); end, disp(s)", ["25"]],
    ["disp(sort([3 1 2], 'descend')); disp(round(2.345, 1)); disp(mean([1 2])); disp(sum(sparse([1 0 2])))", ["3     2     1", "2.3000", "1.5000", "(1,1)        3"]],
  ]);
});

test("ArithmeticMethod: month ends and quarter ends kept, other days as by default", () => {
  check([
    ["m = calmonths(0:2, ArithmeticMethod=\"endofmonth\")", ["m =", "calendarDuration (ArithmeticMethod=\"endofmonth\")", "0mo   1mo   2mo"]],
    ["q = calendarDuration(1, 6, 0, 'ArithmeticMethod', 'endofquarter')", ["q =", "calendarDuration (ArithmeticMethod=\"endofquarter\")", "6q"]],
    ["disp(datetime(2023, 4, [29 30]) + calmonths(1, 'ArithmeticMethod', 'endofmonth'))", ["29-May-2023   31-May-2023"]],
    ["disp(datetime(2023, 4, 30, 6, 0, 0) - calmonths([1 2], 'ArithmeticMethod', 'endofmonth'))", ["31-Mar-2023 06:00:00   28-Feb-2023 06:00:00"]],
    // (the end of April isn't the end of a quarter)
    ["disp(datetime(2023, [4 6 9], [30 30 29]) + calquarters(1, 'ArithmeticMethod', 'endofquarter'))", ["30-Jul-2023   30-Sep-2023   29-Dec-2023"]],
    ["disp(datetime(2024, 2, 29) + calmonths(12, 'ArithmeticMethod', 'endofmonth'))", ["28-Feb-2025"]],
    ["m = calmonths(1, 'ArithmeticMethod', 'endofmonth'); disp(datetime(2023, 4, 30) + 3*m); disp(datetime(2023, 4, 30) - (-m)); x = [m m+m]; disp(datetime(2023, 4, 30) + x(2))",
      ["31-Jul-2023", "31-May-2023", "30-Jun-2023"]],
    ["disp(datetime(2023, 2, 28):calmonths(1, 'ArithmeticMethod', 'endofmonth'):datetime(2023, 5, 1))", ["28-Feb-2023   31-Mar-2023   30-Apr-2023"]],
    ["disp(datetime(2023, 4, 30) + calmonths(1, 'ArithmeticMethod', 'default'))", ["30-May-2023"]],
  ]);
  refused([
    ["calendarDuration(0, 1, 2, 'ArithmeticMethod', 'endofmonth')", /the days and the time of a calendar duration must be zero/],
    ["calendarDuration(0, 4, 0, 'ArithmeticMethod', 'endofquarter')", /a whole number of quarters/],
    ["calmonths(1, 'ArithmeticMethod', 'endofquarter')", /must be 'default' or 'endofmonth'/],
    ["calmonths(1, 'ArithmeticMethod', 'endofmonth') + calmonths(1)", /different ArithmeticMethod values/],
    ["[calmonths(1, 'ArithmeticMethod', 'endofmonth') calmonths(1)]", /different ArithmeticMethod values/],
    ["calmonths(1, 'ArithmeticMethod', 'endofmonth') + hours(1)", /has no days or time/],
    ["c = calmonths(1); c.ArithmeticMethod = 'endofmonth';", /read-only/],
    ["calmonths(calmonths(1), 'ArithmeticMethod', 'endofmonth')", /must be numeric/],
  ]);
});

test("moving statistics with SamplePoints: windows of time, which of their ends count, and Endpoints", () => {
  check([
    // (the points 1, 2, 3, ... are the default)
    ["x = [3 1 4 1 5 9]; disp(isequal(movsum(x, 4, 'SamplePoints', 1:6), movsum(x, 4))); disp(isequal(movmedian(x, [2 1], 'SamplePoints', 1:6), movmedian(x, [2 1])))", ["1", "1"]],
    // (6.5's window, from 5 to 8, has the point 5 at its start; 5's, from 3.5 to 6.5, ends before the point 6.5)
    ["disp(movsum([1 2 4 8], 3, 'SamplePoints', [0 1 5 6.5]))", ["3     3     4    12"]],
    ["t = datetime(2021, 5, 1) + hours([0 1 2 6]); disp(movmean([2 4 9 7], hours(3), 'SamplePoints', t))", ["3.0000    5.0000    6.5000    7.0000"]],
    ["disp(movmax([1 5 2; 7 0 3], minutes([1 0]), 2, 'SamplePoints', minutes(1:3)))", ["1     5     5", "7     7     3"]],
    ["disp(movmin([4 NaN 2], 3, 'SamplePoints', [1 2 9])); disp(movprod([4 NaN 2], 3, 'omitnan', 'SamplePoints', [1 2 9]))", ["4     4     2", "4     4     2"]],
    ["[s, m] = movstd([1 3 9], 3, 'SamplePoints', [1 2 9]); disp(s.^2); disp(m); disp(movvar([1 3 9], 3, 1, 'SamplePoints', [1 2 9]))", ["2.0000    2.0000         0", "2     2     9", "1     1     0"]],
    ["disp(movsum(1:4, hours(3), 'SamplePoints', hours(2:2:8), 'Endpoints', 10)); disp(movsum(1:4, hours(6), 'SamplePoints', hours(2:2:8), 'Endpoints', 'discard'))", ["1     2     3     4", "6     9"]],
  ]);
  refused([
    ["movsum(1:3, 3, 'SamplePoints', [1 2 4], 'Endpoints', 'fill')", /must be 'shrink'/], ["movsum(1:3, 3, 'SamplePoints', [1 1 2])", /sorted, unique/],
    ["movsum(1:3, 3, 'SamplePoints', hours(1:3))", /must be a duration/], ["movsum(1:3, hours(3))", /needs datetime or duration SamplePoints/],
    ["movsum(1:3, 3, 'SamplePoints', 1:4)", /one element for each entry/], ["movsum(1:3, 2.5)", /positive integer scalar/],
  ]);
});
