import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Date numbers, date vectors and their text (issue #2902), as their MathWorks pages describe them: most cases are the
// pages' own examples.
function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-datenum-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.replace(/\n$/, "").split("\n");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function check(cases: [string, string][]) {
  const got = run(cases.map(([e]) => `try, disp(mat2str(${e}, 15)), catch e, disp(['! ' e.message]), end`));
  cases.forEach(([e, want], k) => assert.equal(got[k], want, e));
}

test("datenum: components, vectors, text, pivot years and datetimes", () => {
  check([
    ["datenum(2001, 12, 19)", "731204"], ["datenum('19-May-2001', 'dd-mmm-yyyy')", "730990"],
    ["datenum({'09/16/2007';'05/14/1996';'11/29/2010'}, 'mm/dd/yyyy')", "[733301;729159;734471]"],
    ["datenum('12-jun-17', 'dd-mmm-yy', 1950)", "736858"], ["datenum('12-jun-17', 'dd-mmm-yy', 1400)", "517712"],
    ["datenum(2013, [1 3; 2 4], ones(2, 2))", "[735235 735294;735266 735325]"], ["datenum([2009 4 2 11 7 18])", "733865.463402778"],
    ["datenum(2013, [0 13], 1)", "[735235 735600]"], ["datenum([2000 1 1 0 70 0]) - datenum([2000 1 1 1 10 0])", "0"],
    ["datenum(\"2022-01-01\")", "738522"], ["datenum('13/04/05')", "735329"], ["datenum(datetime(2022, 1, 1, 12, 0, 0))", "738522.5"],
    ["datenum([NaN Inf 1], 1, 1)", "[NaN Inf 367]"], ["datenum('2020-13-01')", "! datenum: the text '2020-13-01' is not in a date format known without one; give its format."],
  ]);
});

test("datevec and datestr", () => {
  check([
    ["datevec('28.03.2005', 'dd.mm.yyyy')", "[2005 3 28 0 0 0]"], ["datevec({'09/16/2007';'05/14/1996'}, 'mm/dd/yyyy')", "[2007 9 16 0 0 0;1996 5 14 0 0 0]"],
    ["datevec('2020 11:21:02.647', 'yyyy HH:MM:SS.FFF')", "[2020 1 1 11 21 2.647]"], ["datevec('12-jun-17', 'dd-mmm-yy', 1800)", "[1817 6 12 0 0 0]"],
    ["datevec('25122015', 'ddmmyyyy', 2000)", "[2020 12 25 0 0 0]"], ["datevec(0.5)", "[0 0 0 12 0 0]"], ["datevec(datenum(2009, 4, 2, 11, 7, 18))", "[2009 4 2 11 7 18]"],
    ["datevec(datetime(2022, 1, 1, 12, 0, 1.25))", "[2022 1 1 12 0 1.25]"], ["datevec(hours(30))", "[0 0 1 6 0 0]"],
    ["datestr([2009 4 2 11 7 18])", "'02-Apr-2009 11:07:18'"], ["datestr('05:32 PM', 'HH:MM')", "'17:32'"], ["datestr('05:32', 'HH:MM PM')", "' 5:32 AM'"],
    ["datestr(datenum('16-04-55', 'dd-mm-yy', 1900), 'dd mmm yyyy')", "'16 Apr 1955'"], ["datestr(datenum('13/24/88', 'mm/dd/yy', 1950))", "'24-Jan-1989'"],
    ["datestr('4/16/55', 1, 1900)", "'16-Apr-1955'"], ["datestr('4/16/55', 1, 2000)", "'16-Apr-2055'"], ["datestr(725935, 'mmmm-dd-yyyy')", "'July-17-1987'"],
    ["datestr([datetime(2020, 1, 1, 10, 0, 0); datetime(2020, 1, 2)])", "['01-Jan-2020 10:00:00';'02-Jan-2020 00:00:00']"],
    ["datestr(1, 'HH:MM:HH')", "! The date format 'HH:MM:HH' has its hour more than once."],
  ]);
  // (the page's table of numbered formats, 0 to 31, for its own date)
  const want = ["01-Mar-2000 15:45:17", "01-Mar-2000", "03/01/00", "Mar", "M", "03", "03/01", "01", "Wed", "W", "2000", "00", "Mar00", "15:45:17",
    " 3:45:17 PM", "15:45", " 3:45 PM", "Q1-00", "Q1", "01/03", "01/03/00", "Mar.01,2000 15:45:17", "Mar.01,2000", "03/01/2000", "01/03/2000",
    "00/03/01", "2000/03/01", "Q1-2000", "Mar2000", "2000-03-01", "20000301T154517", "2000-03-01 15:45:17"];
  assert.deepEqual(run(["for k = 0:31, disp(['<' datestr(datenum(2000, 3, 1, 15, 45, 17), k) '>']), end"]), want.map((w) => `<${w}>`));
});

test("weekday, eomday, addtodate, calendar, now and etime", () => {
  check([
    ["weekday([734999 735015])", "[5 7]"], ["weekday({'21-Dec-2012', '2012-12-23'})", "! weekday: the texts are not all in one date format; give each its format."],
    ["weekday(datenum('Dec.21.2012', 'mmmm.dd.yyyy'))", "6"], ["eomday(2020, 2)", "29"], ["eomday(2022, 1:12)", "[31 28 31 30 31 30 31 31 30 31 30 31]"],
    ["eomday([1900; 2000], 2)", "[28;29]"], ["addtodate(738522, 14, \"day\")", "738536"], ["addtodate(738536, -12, \"hour\")", "738535.5"],
    ["datestr(addtodate(datenum(2020, 1, 31), 1, 'month'))", "'29-Feb-2020'"], ["datestr(addtodate(datenum(2020, 1, 15, 6, 0, 0), -13, 'month'))", "'15-Dec-2018 06:00:00'"],
    ["calendar(\"2022-01-01\") - [zeros(1, 6) 1; reshape(2:29, 7, 4)'; 30 31 zeros(1, 5)]", "[0 0 0 0 0 0 0;0 0 0 0 0 0 0;0 0 0 0 0 0 0;0 0 0 0 0 0 0;0 0 0 0 0 0 0;0 0 0 0 0 0 0]"],
    ["etime([2012 3 27 11 50 1], [2012 3 26 11 50 0.5])", "86400.5"], ["abs(now - datenum(datetime('now'))) < 1e-3", "true"],
  ]);
  assert.deepEqual(run(["[n, s] = weekday([734999;735015], 'long'); disp(s), disp(n')", "calendar(1999, 12)"]), [
    "Thursday", "Saturday", "     5     7", "                   Dec 1999", "     S     M    Tu     W    Th     F     S", "     0     0     0     1     2     3     4",
    "     5     6     7     8     9    10    11", "    12    13    14    15    16    17    18", "    19    20    21    22    23    24    25",
    "    26    27    28    29    30    31     0", "     0     0     0     0     0     0     0"]);
});

test("datetime and duration read text, with an input format or in unambiguous ones", () => {
  const show = (e: string) => `try, t = ${e}; disp(strjoin(string(t(:)'), ' | ')), catch e, disp(['! ' e.message]), end`;
  const cases: [string, string][] = [
    ["datetime({'2014-05-26';'2014-08-03'}, 'InputFormat', 'yyyy-MM-dd')", "26-May-2014 | 03-Aug-2014"], ["datetime([\"2016-03-24\" \"2016-04-19\"])", "24-Mar-2016 | 19-Apr-2016"],
    ["datetime('2018-06-25 11:23:37.712', 'InputFormat', 'yyyy-MM-dd HH:mm:ss.SSS')", "25-Jun-2018 11:23:37"],
    ["datetime('2018-06-25 11:23:37.712', 'Format', 'MMM dd, yyyy HH:mm:ss.SSS')", "Jun 25, 2018 11:23:37.712"],
    ["datetime('2018-06-25 11:23', 'InputFormat', 'yyyy-MM-dd HH:mm', 'Format', 'preserveinput')", "2018-06-25 11:23"],
    ["datetime('24-Oct-2014 12:45:07')", "24-Oct-2014 12:45:07"], ["datetime('2014-05-26T13:30:15')", "26-May-2014 13:30:15"],
    ["datetime('03/04/2020', 'Format', 'dd/MM/uuuu')", "03/04/2020"], ["month(datetime('03/04/2020', 'Format', 'dd/MM/uuuu'))", "4"],
    ["datetime('3/4/20 5:07 PM', 'InputFormat', 'MM/dd/yy h:mm a')", "04-Mar-2020 17:07:00"], ["datetime('3/4/80', 'InputFormat', 'M/d/yy', 'PivotYear', 1900)", "04-Mar-1980"],
    ["datetime('3/4/80', 'InputFormat', 'M/d/yy', 'PivotYear', 2000)", "04-Mar-2080"], ["datetime('26052014', 'InputFormat', 'ddMMyyyy')", "26-May-2014"],
    ["datetime('Monday, May 26, 2014', 'InputFormat', 'eeee, MMMM d, yyyy')", "26-May-2014"], ["isnat(datetime({'2014-05-26', 'junk', ''}, 'InputFormat', 'yyyy-MM-dd'))", "false | true | true"],
    ["datetime('junk', 'InputFormat', 'yyyy-MM-dd')", "! Unable to convert 'junk' to datetime using the format 'yyyy-MM-dd'."],
    ["datetime('2014-02-30')", "! Could not recognize the date/time format of '2014-02-30': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'."],
    ["duration({'12:54:37', '8:03:12'})", "12:54:37 | 08:03:12"], ["duration('1:00:54:21')", "24:54:21"], ["duration('78:34', 'InputFormat', 'mm:ss')", "01:18:34"],
    ["duration({'1:34.862' '67:07.218'}, 'InputFormat', 'mm:ss.SSS', 'Format', 'hh:mm:ss.SSS')", "00:01:34.862 | 01:07:07.218"], ["duration('-04:23:45')", "-04:23:45"],
    ["duration('5:30')", "! The text '5:30' is not read as a duration: give it as hh:mm:ss or dd:hh:mm:ss, or give its 'InputFormat'."],
  ];
  const got = run(cases.map(([e]) => show(e)));
  cases.forEach(([e, want], k) => assert.equal(got[k], want, e));
});
