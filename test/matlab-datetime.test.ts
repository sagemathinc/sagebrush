import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's datetime, duration and calendarDuration, construction and display (design/matlab-datetime.md, part 1):
// MathWorks' documented outputs for the constructors, the default and explicit formats, indexing, assignment,
// concatenation and the properties; arithmetic, text input and time zones are refused clearly until their parts.

const CLI = join(__dirname, "..", "src", "cli.js");

function run(code: string, env: Record<string, string> = {}): { status: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(join(tmpdir(), "sb-dt-"));
  try {
    writeFileSync(join(dir, "main.m"), code + "\n");
    return spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000, env: { ...process.env, ...env } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function lines(code: string): string[] {
  const r = run(code);
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split("\n").filter((l) => l.trim() !== "");
}

test("datetime from year, month and day vectors, in the default date format and an explicit one (failing before: datetime was absent)", () => {
  assert.deepEqual(lines("Y = [2014;2013;2012]; M = 01; D = [31;30;31];\nt = datetime(Y,M,D); disp(t)\nt = datetime(Y,M,D,'Format','eeee, MMMM d, y'); disp(t)"), [
    "   31-Jan-2014", "   30-Jan-2013", "   31-Jan-2012",
    "   Friday, January 31, 2014   ", "   Wednesday, January 30, 2013", "   Tuesday, January 31, 2012  ",
  ]);
});

test("datetime's default format shows the time of day only when a value has one; Format and the components can be set", () => {
  assert.deepEqual(lines([
    "disp(datetime(2016,1,1,10,30,0))",
    "t = datetime(2018,6,25,11,23,37.712); disp(t); t.Format = 'MMM dd, yyyy HH:mm:ss.SSS'; disp(t); disp(t.Format)",
    "t.Year = 2020; disp(t); disp([t.Month t.Day t.Hour t.Minute])",
    "disp(datetime([2014 1 31; 2014 2 28]))",
    "disp(datetime(2014,13,32))",
  ].join("\n")), [
    "   01-Jan-2016 10:30:00",
    "   25-Jun-2018 11:23:37", "   Jun 25, 2018 11:23:37.712", "MMM dd, yyyy HH:mm:ss.SSS",
    "   Jun 25, 2020 11:23:37.712", "     6    25    11    23",
    "   31-Jan-2014", "   28-Feb-2014",
    "   01-Feb-2015",
  ]);
});

test("datetime's ConvertFrom: excel, yyyymmdd, datenum (a whole day shows the date alone), posixtime and juliandate", () => {
  assert.deepEqual(lines([
    "t = datetime([39558, 39600; 39700, 39800],'ConvertFrom','excel'); disp(t)",
    "t = datetime([20140628 20140701 20140704],'ConvertFrom','yyyymmdd'); disp(t)",
    "disp(datetime(738000,'ConvertFrom','datenum')); disp(datetime(738000.25,'ConvertFrom','datenum'))",
    "disp(datetime(0,'ConvertFrom','posixtime')); disp(datetime(2451545,'ConvertFrom','juliandate'))",
  ].join("\n")), [
    "   20-Apr-2008   01-Jun-2008", "   09-Sep-2008   18-Dec-2008",
    "   28-Jun-2014   01-Jul-2014   04-Jul-2014",
    "   28-Jul-2020", "   28-Jul-2020 06:00:00",
    "   01-Jan-1970", "   01-Jan-2000 12:00:00",
  ]);
});

test("duration: hh:mm:ss by default, the rows of a matrix, an mm:ss format; unit functions show their unit", () => {
  assert.deepEqual(lines([
    "disp(duration(1,30:33,0))",
    "X = [2 3 16;1 5 59;1 45 0]; disp(duration(X,'Format','mm:ss'))",
    "disp(hours(0:2:6)); disp(days(magic(2)))",
  ].join("\n")), [
    "   01:30:00   01:31:00   01:32:00   01:33:00",
    "   123:16", "    65:59", "   105:00",
    "   0 hr   2 hr   4 hr   6 hr",
    "    1 day   3 days", "   4 days   2 days",
  ]);
});

test("calendarDuration and its unit functions, as their pages show them", () => {
  assert.deepEqual(lines([
    "disp(calendarDuration(1,3,15)); disp(calmonths(0:3))",
    "disp(calmonths(magic(4)))",
    "disp(calquarters(16)); disp(calweeks(16)); disp(caldays([17 24 1]))",
    "disp(calendarDuration(1,1,5:9,'Format','mwdt'))",
  ].join("\n")), [
    "   1y 3mo 15d", "   0mo   1mo   2mo   3mo",
    "   1y 4mo      2mo      3mo   1y 1mo", "      5mo     11mo     10mo      8mo",
    "      9mo      7mo      6mo       1y", "      4mo   1y 2mo   1y 3mo      1mo",
    "   16q", "   16w", "   17d   24d    1d",
    "      13mo 5d      13mo 6d      13mo 1w   13mo 1w 1d   13mo 1w 2d",
  ]);
});

test("indexing, indexed assignment, growth with NaT, deletion and concatenation keep the class and format", () => {
  assert.deepEqual(lines([
    "d = datetime([20140628 20140701 20140704],'ConvertFrom','yyyymmdd');",
    "disp(d(2)); d(5) = datetime(2015,1,1); disp(d); disp(isnat(d))",
    "d(4) = []; disp(size(d)); e = [d(1); d(2)]; disp(e); disp(class(e))",
    "x = [seconds(1:2) NaN]; disp(x); disp(class(x))",
  ].join("\n")), [
    "   01-Jul-2014",
    "   28-Jun-2014   01-Jul-2014   04-Jul-2014   NaT           01-Jan-2015",
    "   0   0   0   1   0",
    "     1     4", "   28-Jun-2014", "   01-Jul-2014", "datetime",
    "     1 sec     2 sec   NaN sec", "duration",
  ]);
});

test("class, isdatetime, isduration, iscalendarduration, isnat and NaT", () => {
  assert.deepEqual(lines([
    "disp(class(datetime(2020,1,1))); disp(class(hours(1))); disp(class(caldays(1)))",
    "disp([isdatetime(NaT) isduration(minutes(1)) iscalendarduration(calyears(1)) isdatetime(1)])",
    "disp(size(NaT(2,3))); disp(isnat(NaT(1,2)))",
  ].join("\n")), [
    "datetime", "duration", "calendarDuration",
    "   1   1   1   0",
    "     2     3", "   1   1",
  ]);
});

test("the Command Window's display and the documentation's: datetime array headers, a scalar's, and a cell holding them", () => {
  const code = "t = datetime(2014,1,31:32)\ns = datetime(2019,1,9)\nC = {1, 2, 3; 'text', datetime(2019,1,9), hours(1)}";
  const cw = run(code + "\nformat compact");
  assert.equal(cw.status, 0, cw.stderr);
  assert.match(cw.stdout, /t = \n\n  1×2 datetime array\n\n   31-Jan-2014   01-Feb-2014\n/);
  assert.match(cw.stdout, /s = \n\n  datetime\n\n   09-Jan-2019\n/);
  const doc = run(code, { SAGEBRUSH_MATLAB_DISPLAY: "doc" });
  assert.equal(doc.status, 0, doc.stderr);
  assert.match(doc.stdout, /t = 1×2 datetime\n   31-Jan-2014   01-Feb-2014\n/);
  assert.match(doc.stdout, /\{'text'\}    \{\[09-Jan-2019\]\}    \{\[1 hr\]\}/);
});

test("dates with slashes are read when a number past 12 shows which is the day", () => {
  assert.deepEqual(lines([
    "disp(datetime('12/25/2024'))",
    "disp(datetime('12/18/2015 08:00:00'))",
    "disp(datetime('25/12/2024 13:05'))",
    "disp(datetime('12/18/2015 08:30:00 PM'))",
    "disp(datetime('1/31/2024'))",
    // (one of several texts shows it for them all)
    "disp(datetime({'01/02/2024','01/31/2024',''}))",
    "disp(datetime([\"01/02/2024\" \"31/01/2024\"]))",
  ].join("\n")), [
    "   25-Dec-2024", "   18-Dec-2015 08:00:00", "   25-Dec-2024 13:05:00", "   18-Dec-2015 20:30:00", "   31-Jan-2024",
    "   02-Jan-2024   31-Jan-2024   NaT        ", "   01-Feb-2024   31-Jan-2024",
  ]);
});

test("what comes in later parts is refused clearly: arithmetic and numeric functions, time zones", () => {
  for (const [code, msg] of [
    ["t = datetime(2020,1,1); y = sum(t)", /Arithmetic, comparisons and numeric functions on datetime values are not supported in Sagebrush yet/],
    ["t = datetime('2014-05-26 10:00Z','InputFormat','yyyy-MM-dd HH:mmX')", /has a time zone offset: give the 'TimeZone'/],
    ["t = datetime('03/04/2020')", /Could not tell the month from the day in '03\/04\/2020'/],
    // (one text with the day first, one with the month first)
    ["t = datetime({'12/25/2024','25/12/2024'})", /Could not tell the month from the day/],
    ["t = datetime('25/25/2024')", /Could not tell the month from the day/],
    ["t = datetime('02/30/2024')", /Could not tell the month from the day/],
    ["t = datetime(2020,1,1,'TimeZone','UTCLeapSeconds')", /'UTCLeapSeconds' is not supported in Sagebrush yet/],
  ] as [string, RegExp][]) {
    const r = run(code);
    assert.notEqual(r.status, 0, code);
    assert.match(r.stderr, msg, code);
  }
});

test("matlab-datetime: _matlab's stubs are exactly the built-ins _matlab_datetime registers", () => {
  const r = spawnSync(process.execPath, [CLI, "-c", [
    "import _matlab as m",
    "fam = set(m._LAZY_FAMILIES['_matlab_datetime'])",
    "live = {k for k, v in m._B.items() if getattr(v.f, '_lazy_module', None) == '_matlab_datetime'}",
    "before = {k: v.f for k, v in m._B.items()}",
    "import _matlab_datetime",
    // (and not the built-ins for numbers that got a version for dates: _matlab_fn.overload)
    "real = {k for k, v in m._B.items() if before.get(k) is not v.f and not hasattr(v.f, '_versions')}",
    "print(sorted(fam ^ live), sorted(fam ^ real), len(real))",
  ].join("\n")], { encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), "[] [] 42");
});

// Codex round 1 on #19783

test("NaT takes size vectors, negative sizes, trailing ones and a Format, and its array is admitted before it is made", () => {
  assert.deepEqual(lines([
    "disp(size(NaT([3 4]))); disp(size(NaT(-2))); disp(ndims(NaT(1,2,1)))",
    "t = NaT(2,3,'Format','dd/MM/yyyy'); disp(size(t)); disp(t.Format)",
    "try, NaT(2^45,1), catch e, disp(e.identifier), end",
  ].join("\n")), ["     3     4", "     0     0", "     2", "     2     3", "dd/MM/yyyy", "MATLAB:pmaxsize"]);
});

test("conversions: Excel's 1900 leap day, the nearest microsecond; infinite datetimes are Inf and -Inf, not NaT", () => {
  assert.deepEqual(lines([
    "disp(datetime([1 59 61],'ConvertFrom','excel'))",
    "disp(datetime(25569+1/86400,'ConvertFrom','excel','Format','ss.SSSSSS'))",
    "t = datetime([Inf -Inf NaN],1,1); disp(isnat(t))",
  ].join("\n")), ["   01-Jan-1900   28-Feb-1900   01-Mar-1900", "   01.000000", "   0   0   1"]);
});

test("fractional seconds show their digits exactly (to the microsecond), in datetimes and durations", () => {
  assert.deepEqual(lines([
    "disp(datetime(2014,4,9,21,41,6.12345,'Format','ss.SSSSS')); disp(datetime(2020,1,1,0,0,1.000001,'Format','ss.SSSSSS'))",
    "disp(duration(0,0,0.999999999,'Format','hh:mm:ss.SSSSSSSSS')); disp(duration(0,0,-1.5,'Format','hh:mm:ss.S'))",
  ].join("\n")), ["   06.12345", "   01.000001", "   00:00:00.999999999", "   -00:00:01.5"]);
});

test("format letters G, QQ, uu and W; Format reset to 'default' and 'defaultdate'; at most nine S", () => {
  assert.deepEqual(lines([
    "disp(datetime(2014,4,9,'Format','G QQ uu W'))",
    "t = datetime(2020,1,1,12,0,0); t.Format = 'defaultdate'; disp(t); t.Format = 'default'; disp(t)",
    "try, datetime(2020,1,1,'Format','SSSSSSSSSS'), catch e, disp(e.message), end",
  ].join("\n")), ["   CE 02 2014 2", "   01-Jan-2020", "   01-Jan-2020 12:00:00",
    "The datetime format 'SSSSSSSSSS' has more than nine digits of fractional seconds (S)."]);
});

test("components and formats are checked: whole years and months, whole calendar hours and minutes, numeric years; calendarDuration formats with m, d and t in order", () => {
  for (const [code, msg] of [
    ["datetime(2020.5,1,1,0,0,0)", /The year and month must be integer values/],
    ["calendarDuration(0,0,0,1.25,0,0)", /hours and minutes of a calendarDuration must be integer values/],
    ["calendarDuration('1',2,3,hours(1))", /must be numeric/],
    ["calendarDuration(0,0,0,1,0,0,'Format','md')", /Invalid calendarDuration format 'md'/],
    ["calendarDuration(0,0,1,'Format','tdm')", /Invalid calendarDuration format 'tdm'/],
  ] as [string, RegExp][]) {
    const r = run(code);
    assert.notEqual(r.status, 0, code);
    assert.match(r.stderr, msg, code);
  }
});

test("empty concatenation keeps the sizes, and isequal and isequaln compare values (NaT equal only for isequaln)", () => {
  assert.deepEqual(lines([
    "disp(size(cat(2,NaT(0,1),NaT(0,2))))",
    "t = datetime(2024,1,1); disp([isequal(t,t) isequal(hours(1),hours(1)) isequaln(NaT,NaT) isequal(NaT,NaT) isequal(t,hours(1))])",
  ].join("\n")), ["     0     3", "   1   1   1   0   0"]);
});

// Codex round 2 on #19783

test("posixtime keeps its own precision; isequal and isequaln read text in a datetime's or duration's format", () => {
  assert.deepEqual(lines([
    "t = datetime(1704067200+1/128,'ConvertFrom','posixtime'); fprintf('%.7f\\n', t.Second)",
    "disp([isequal(datetime(2024,1,1),'01-Jan-2024') isequaln(hours(1),'01:00:00') isequal(datetime(2024,1,1),'02-Jan-2024')])",
    "disp([isequal(datetime(2024,1,1,10,5,3),'01-Jan-2024 10:05:03') isequal('01-Jan-2024',datetime(2024,1,1))])",
  ].join("\n")), ["0.0078125", "   1   1   0", "   1   1"]);
});

// Codex narrow on #19783 (bf59a03f)

test("text equality reads fixed-width fields, string scalars in either order, and fractions exactly", () => {
  assert.deepEqual(lines([
    "a = datetime(2024,1,1,1,2,3,'Format','yyyy-MM-dd HHmmss'); b = datetime(2024,1,5,6,0,3,'Format','yyyy-MM-dd HHmmss');",
    "disp([isequal(a,'2024-01-01 010203') isequal(b,'2024-01-01 010203')])",
    "disp([isequal(datetime(2024,1,1),\"01-Jan-2024\") isequal(\"01-Jan-2024\",datetime(2024,1,1)) isequaln(hours(1),\"01:00:00\") isequaln(\"01:00:00\",hours(1))])",
    "d = duration(0,0,1,1,'Format','hh:mm:ss.SSS'); disp([isequal(d,milliseconds(1001)) isequal(d,'00:00:01.001') isequaln('00:00:01.001',d) isequal(d,'00:00:01.002')])",
  ].join("\n")), ["   1   0", "   1   1   1   1", "   1   1   1   0"]);
});

// Ruling on #19783 (Codex narrow at 9f88270c): text is read only in the format letters parsed exactly; others refused

test("text equality: exact letters only (uu, time-only formats read today, mm:ss.SSS durations); anything else refused, never a guessed answer", () => {
  assert.deepEqual(lines([
    "a = duration(0,1,34,862,'Format','mm:ss.SSS'); disp(isequal(a,\"1:34.862\"))",
    "a = datetime('today','Format','HHmm'); a.Hour = 12; b = datetime(1970,1,1,12,0,0,'Format','HHmm'); disp([isequal(a,'1200') isequaln('1200',b)])",
    "t = datetime(2024,1,1,'Format','uu-MM-dd'); disp([isequal(t,'2024-01-01') isequaln('2024-01-01',t)])",
  ].join("\n")), ["   1", "   1   0", "   1   1"]);
  for (const [code, msg] of [
    ["isequal(datetime(2024,1,1,'Format','yy-MM-dd'),'24-01-01')", /text in the format 'yy-MM-dd' is not supported in Sagebrush yet/],
    ["isequal(datetime(2024,1,1,'Format','yyyy-MM-dd HHmmssSSS'),'2024-01-01 000000000')", /format 'yyyy-MM-dd HHmmssSSS' is not supported/],
    ["isequal(datetime(2024,1,1,'Format','d-MMM-y'),'1-Jan-2024')", /format 'd-MMM-y' is not supported/],
    ["isequal(datetime(2024,1,1,'Format','hh:mm a'),'12:00 AM')", /format 'hh:mm a' is not supported/],
    ["isequal(datetime(2024,1,1,'Format','MM-dd'),'01-01')", /format 'MM-dd' is not supported/],
    ["isequal(datetime(2024,1,1),'2024-1-1')", /Unable to read the text '2024-1-1' as a datetime in the format 'dd-MMM-uuuu'/],
    ["isequaln('1:34.862', duration(1,34,0,862))", /Unable to read the text '1:34.862' as a duration in the format 'hh:mm:ss'/],
    ["isequal(hours(1),'1:00')", /duration in the format 'h' with the text '1:00' is not supported/],
  ] as [string, RegExp][]) {
    const r = run(code);
    assert.notEqual(r.status, 0, code);
    assert.match(r.stderr, msg, code);
  }
});

test("duration text arrays are read element by element by the same exact rules, or refused (Codex narrow at 29972635)", () => {
  assert.deepEqual(lines([
    "d = duration(0,[1 67],[34 7],[862 218],'Format','mm:ss.SSS'); disp([isequal(d,[\"1:34.862\" \"67:07.218\"]) isequal(d,{'1:34.862','67:07.218'}) isequal(d,[\"1:34.862\" \"67:07.219\"])])",
  ].join("\n")), ["   1   1   0"]);
  const r = run("d = duration(0,[1 67],[34 7],[862 218],'Format','mm:ss.SSS'); isequal(d,[\"1:34.862\" \"bad\"])");
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Unable to read the text 'bad' as a duration in the format 'mm:ss.SSS'/);
});
