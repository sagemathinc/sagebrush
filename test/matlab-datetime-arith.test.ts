import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's datetime, duration and calendarDuration, part 2 (design/matlab-datetime.md): arithmetic, comparisons,
// ranges, the component functions, isbetween and dateshift, against MathWorks' documented outputs.

const CLI = join(__dirname, "..", "src", "cli.js");

function lines(code: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sb-dt2-"));
  try {
    writeFileSync(join(dir, "main.m"), code + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").filter((l) => l.trim() !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function refused(code: string, msg: RegExp) {
  const dir = mkdtempSync(join(tmpdir(), "sb-dt2-"));
  try {
    writeFileSync(join(dir, "main.m"), code + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.notEqual(r.status, 0, code);
    assert.match(r.stderr, msg, code);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("datetime plus durations and calendar durations (month-end clamped), datetime minus datetime, duration arithmetic", () => {
  assert.deepEqual(lines([
    "disp(datetime(2016,1,1,0,0,0) + hours(0:2))",
    "disp(datetime(2014,1,31) + calmonths(1)); disp(datetime(2014,3,10) - datetime(2014,1,1))",
    "disp(hours(23:25) + minutes(8) + seconds(1.2345))",
    "disp(calmonths(15:17) + caldays(8) + hours(1.2345))",
    "t = datetime(2024,1,1); disp([hours((t+(caldays(1)+0.5))-t) hours((t+(caldays(1)-0.5))-t)])",
    "disp(hours(3)/hours(1)); disp(hours([1 2])*[3;4]); disp(-hours(1))",
  ].join("\n")), [
    "   01-Jan-2016 00:00:00   01-Jan-2016 01:00:00   01-Jan-2016 02:00:00",
    "   28-Feb-2014", "   1632:00:00",
    "   23.134 hr   24.134 hr   25.134 hr",
    "   1y 3mo 8d 1h 14m 4.2s   1y 4mo 8d 1h 14m 4.2s   1y 5mo 8d 1h 14m 4.2s",
    "    36    12",
    "     3", "   11 hr", "   -1 hr",
  ]);
});

test("comparisons: datetimes, durations with numbers as days, datetimes with text in their format; calendarDuration refuses", () => {
  assert.deepEqual(lines([
    "t1 = datetime(2014,1,1); t2 = datetime(2014,1,3); disp([t1 < t2, t1 == t1, hours(1) > minutes(30)])",
    "disp(duration(0:2:6,30,0) < 1/24)",
    "disp(datetime(2022,2:4:10,15,12,0,0) >= \"01-Jun-2022 00:00:00\")",
  ].join("\n")), ["   1   1   1", "   1   0   0   0", "   0   1   1"]);
  refused("calmonths(1) == calmonths(1)", /Comparison is not defined for calendarDuration values/);
});

test("ranges: by days, by a duration, by a calendar step; no overshoot; NaT and mixed steps handled promptly", () => {
  assert.deepEqual(lines([
    "t1 = datetime(2014,1,1); t2 = datetime(2014,1,3); disp(t1:t2); disp(t1:hours(12):t2)",
    "t = datetime(2024,1,1); disp([numel(t:days(30):(t+days(30)-milliseconds(1))) numel(t:caldays(1):NaT) numel(t:caldays(1):t+30)])",
    "disp(datetime(2014,1,31):calmonths(1):datetime(2014,4,30))",
  ].join("\n")), [
    "   01-Jan-2014   02-Jan-2014   03-Jan-2014",
    "   01-Jan-2014 00:00:00   01-Jan-2014 12:00:00   02-Jan-2014 00:00:00   02-Jan-2014 12:00:00   03-Jan-2014 00:00:00",
    "     1     0    31",
    "   31-Jan-2014   28-Feb-2014   31-Mar-2014   30-Apr-2014",
  ]);
  refused("t = datetime(2024,1,1); x = t:(calmonths(1)-caldays(31)):t+1", /calendar step of a datetime range must be nonzero/);
});

test("components: year (iso and gregorian), month, day kinds, week kinds, hour, minute, second (of the day), ymd, hms, timeofday", () => {
  assert.deepEqual(lines([
    "t = [datetime(2014,8,3) datetime(2014,4,15)]; disp([year(t); month(t); day(t); week(t)])",
    "disp([year(datetime(0,1,1),'gregorian') day(datetime(2024,1,1),'iso-dayofweek') week(datetime(2024,1,1),'iso-weekofyear')])",
    "disp(second(datetime(2024,1,1,1,2,3),'secondofday')); [y,m,d] = ymd(datetime(2020,2,29)); disp([y m d])",
    "disp(timeofday(datetime(2020,1,1,13,30,15))); disp(month(datetime(2020,3,1),'name'))",
  ].join("\n")), [
    "        2014        2014", "           8           4", "           3          15", "          32          16",
    "     1     1     1",
    "        3723", "        2020           2          29",
    "   13:30:15", "    {'March'}",
  ]);
});

test("dateshift: start and end of units (end of a day is the next day's start), rule arrays, days of the week with every rule; bad days and rules refused", () => {
  assert.deepEqual(lines([
    "disp(dateshift(datetime(2013,1,1),'end','month',0:2))",
    "disp(dateshift(datetime(2021,6,27,9,14,0),'end','day'))",
    "disp(dateshift(datetime(2024,1,[1 2]),'start','month',[0 1]))",
    "w = datetime(2024,1,3); disp([dateshift(w,'dayofweek','Monday',0) dateshift(w,'dayofweek','Monday','nearest') dateshift(w,'dayofweek','Monday','previous') dateshift(w,'dayofweek','Friday')])",
  ].join("\n")), [
    "   31-Jan-2013   28-Feb-2013   31-Mar-2013",
    "   28-Jun-2021 00:00:00",
    "   01-Jan-2024   01-Feb-2024",
    "   01-Jan-2024   01-Jan-2024   01-Jan-2024   05-Jan-2024",
  ]);
  refused("dateshift(datetime(2024,1,3),'dayofweek',8)", /integer between 1 and 7/);
  refused("dateshift(datetime(2024,1,3),'dayofweek',2,0.5)", /the rule must be an integer/);
});

test("isbetween for datetimes, durations and numbers, with interval types", () => {
  assert.deepEqual(lines([
    "disp(isbetween(hours(1:3),hours(1),hours(3),'openright')); disp(isbetween([1 3 5 7 9],2,7))",
    "t = datetime(2024,1,1:5); disp(isbetween(t, datetime(2024,1,2), datetime(2024,1,4)))",
  ].join("\n")), ["   1   1   0", "   0   1   1   1   0", "   0   1   1   1   0"]);
});

// Codex round 1 on #20595

test("ranges keep their exact count and end; iso-weekofmonth by the week's Thursday; dateshift nearest, rule arrays, integer rules, direct weekday search", () => {
  assert.deepEqual(lines([
    "s = milliseconds(2e12); x = milliseconds(0):s:s-milliseconds(1); disp(numel(x))",
    "t = datetime(2024,1,1); d = milliseconds(.1); x = t:d:t+2*d; disp([numel(x), x(end) == t+2*d])",
    "disp(week(datetime(2021,1,[4 11 18 25]),'iso-weekofmonth')); disp(week(datetime(2024,9,30),'iso-weekofmonth'))",
    "disp(dateshift(datetime(2024,1,3,19,0,0),'start','day','nearest'))",
    "disp(dateshift(datetime(2024,1,[3 4]),'dayofweek','Friday',[1 2])); disp(size(dateshift(datetime(2024,1,3),'dayofweek','Friday',[1;2])))",
    "t = datetime(2024,1,1); fprintf('%d\\n', days(dateshift(t,'dayofweek','Monday',1e9)-t))",
    "disp(datetime(2024,1,1) + (caldays(1) - uint8(1)))",
  ].join("\n")), [
    "     1", "     3     1", "     1     2     3     4", "     1",
    "   04-Jan-2024 00:00:00", "   05-Jan-2024   12-Jan-2024", "     2     1",
    "6999999993", "   01-Jan-2024",
  ]);
});

test("refused: non-integer and mismatched dateshift rules, N-D and integer matrix products, datetimes with numeric bounds, extra arguments", () => {
  for (const [code, msg] of [
    ["dateshift(datetime(2024,1,3),'start','day',0.5)", /the rule must be an integer/],
    ["dateshift(datetime(2024,1,[3;4]),'start','day',[1 2])", /the same size, or one of them a scalar/],
    ["v = hours(ones(2,2,2))*eye(2)", /Arguments must be 2-D/],
    ["hours([1 2])*uint8([3;4])", /Integers can only be combined/],
    ["isbetween(datetime(1970,1,1,0,0,0,1),0,1)", /can't be compared with numbers/],
    ["year(datetime(2024,1,1),'iso','extra')", /Too many input arguments/],
    ["dateshift(datetime(2024,1,1),'start','day',1,2)", /Too many input arguments/],
  ] as [string, RegExp][]) refused(code, msg);
});

test("Codex round 2 on #20595: an infinite datetime plus a calendar duration stays infinite; a non-scalar weekday is refused", () => {
  assert.deepEqual(lines("t = datetime(Inf,1,1) + caldays(0); disp(isnat(t)); disp(t)\nt = datetime(2024,1,1); disp(hours((t+(caldays(3)-uint8(1)))-t))"), ["   0", "   Inf", "    48"]);
  refused("dateshift(datetime(2024,1,1),'dayofweek',[2 3])", /the day of the week must be a scalar/);
});

test("Codex narrow on #20595: a range never passes its end (24 hours up to a microsecond before midnight)", () => {
  assert.deepEqual(lines("t = datetime(2024,1,1); z = datetime(2024,1,1,23,59,59.999999); x = t:hours(1):z; disp(numel(x)); disp(x(end))\nt = datetime(2024,1,1); d = milliseconds(.1); x = t:d:t+2*d; disp([numel(x), x(end) == t+2*d])\ns = milliseconds(2e12); disp(numel(milliseconds(0):s:s-milliseconds(1)))"), ["    24", "   01-Jan-2024 23:00:00", "     3     1", "     1"]);
});

test("a range of datetimes past 2038 never passes its end, and one reaching its end keeps it (#20725)", () => {
  assert.deepEqual(lines([
    "t = datetime(2040,1,1); z = datetime(2040,1,1,23,59,59.999999); x = t:hours(1):z; disp([numel(x) hour(x(end)) numel(z:-hours(1):t)])",
    "bad = 0; for y = [1970 2024 2040 2200 9999], for s = [.1 .001 1/3 7.7], for n = [3 10 57]",
    "  t = datetime(y,3,5,1,2,3.456); d = seconds(s); if numel(t:d:t+n*d) ~= n+1, bad = bad + 1; end",
    "end, end, end, disp(bad)",
  ].join("\n")), ["    24    23    24", "     0"]);
});

test("datetime, duration and calendarDuration are objects with properties (#19871)", () => {
  assert.deepEqual(lines([
    "t = datetime(2024,1,1); disp([isobject(t) isobject(hours(1)) isobject(caldays(1)) isobject(5) isobject('a')])",
    "disp([isprop(t,'Year') isprop(t,'Format') isprop(t,'Nope') isprop(hours(1),'Format') isprop(5,'Year')]), disp(isprop([t t],'Year'))",
  ].join("\n")), ["   1   1   1   0   0", "   1   1   0   1   0", "   1   1"]);
});
