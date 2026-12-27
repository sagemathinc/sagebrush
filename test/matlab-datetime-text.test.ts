import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's datetime, duration and calendarDuration, part 3 (design/matlab-datetime.md): text. Comparisons read the
// default text formats (ISO yyyy-MM-dd) as well as the value's own; string, char and cellstr of the three classes;
// split of a calendarDuration. Against MathWorks' documented outputs.

const CLI = join(__dirname, "..", "src", "cli.js");

function lines(code: string, env: Record<string, string> = {}): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sb-dt3-"));
  try {
    writeFileSync(join(dir, "main.m"), code + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000, env: { ...process.env, ...env } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("comparisons and isbetween read ISO date text as well as the value's own format", () => {
  assert.deepEqual(lines([
    "A = datetime([2014,05,01;2014,05,31]);",
    "disp(A(A > '2014-05-10')), disp(A(A < '2014-05-10'))",
    "A = datetime(2024,5,16:2:26); disp(isbetween(A,datetime(2024,01,01),\"2024-05-22\"))",
    "t = datetime(2014,5,9); disp([t < '2014-05-10', t == \"2014-05-09 00:00:00\", t == '09-May-2014'])",
  ].join("\n")), ["31-May-2014", "01-May-2014", "1   1   1   1   0   0", "1   1   1"]);
});

test("text in neither the value's format nor a default format is still refused, never guessed", () => {
  assert.deepEqual(lines([
    "try, datetime(2014,5,9) < '05/10/2014', catch e, disp(e.message), end",
  ].join("\n")), ["Unable to read the text '05/10/2014' as a datetime in the format 'dd-MMM-uuuu'."]);
});

test("split of a calendarDuration array (the Split Calendar Duration Array example)", () => {
  assert.deepEqual(lines([
    "T = calmonths(15:17) + caldays(8) + hours(1.2345);",
    "[m,d,t] = split(T,{'months','days','time'}); disp(m), disp(d), disp(t)",
    "[y,m,d,t] = split(T,{'years','months','days','time'}); disp(y), disp(m), disp(t)",
    "[w,d] = split(caldays(17),[\"weeks\" \"days\"]); disp([w d])",
    "try, split(calmonths(1),{'months','years'}), catch e, disp(e.message), end",
    "try, split(seconds(5),'hours'), catch e, disp(e.message), end",
  ].join("\n")), [
    "15    16    17", "8     8     8", "01:14:04   01:14:04   01:14:04",
    "1     1     1", "3     4     5", "01:14:04   01:14:04   01:14:04",
    "2     3",
    "Specify the date and time units from largest to smallest, each once.",
    "split of a duration array is not supported: split takes a calendarDuration array, or text.",
  ]);
});

test("string, char and cellstr of datetimes, durations and calendar durations, in their format or one given", () => {
  assert.deepEqual(lines([
    "D = hours(23:25) + minutes(8) + seconds(1.2345);",
    "disp(string(D)), disp(string(D,'hh:mm'))",
    "C = cellstr(calmonths(15:17) + caldays(8) + hours(1.2345)); disp(C{2}), disp(class(C))",
    "disp(char(datetime(2020,6,[1 2]))), disp(size(char(datetime(2020,6,[1 2]))))",
    "c = cellstr(datetime(2020,6,1),'yyyy-MM-dd'); disp(c{1})",
    "disp(string(datetime(2020,1,1),[],\"en_US\"))",
    "c = cellstr([datetime(2020,6,1) NaT]); disp(c{2})",
  ].join("\n")), [
    "\"23.134 hr\"    \"24.134 hr\"    \"25.134 hr\"", "\"23:08\"    \"24:08\"    \"25:08\"",
    "1y 4mo 8d 1h 14m 4.2s", "cell",
    "01-Jun-2020", "02-Jun-2020", "2    11",
    "2020-06-01", "01-Jan-2020", "NaT",
  ]);
});

test("string of NaT is a missing string, and non-English locales are refused with a clear error", () => {
  assert.deepEqual(lines([
    "s = string([datetime(2020,6,1) NaT]); disp(s), disp(s == s)",
    "try, string(datetime(2020,1,1),'dd MMM',\"fr_FR\"), catch e, disp(e.message), end",
  ].join("\n")), [
    "\"01-Jun-2020\"    <missing>", "1   0",
    "Locale 'fr_FR' is not supported in Sagebrush: only English locales ('en_US', 'system').",
  ]);
});

test("text conversion follows the display's zero unit, the Format checks and named formats, and argument shapes", () => {
  assert.deepEqual(lines([
    "disp(string(calmonths(0:3))), c = cellstr(calmonths(0:3)); disp(c{1})",
    "t = datetime(2024,2,29,13,14,15,123); disp(string(t,'defaultdate')), disp(string(t,'default'))",
    "try, string(t,'ss.SSSSSSSSSS'), catch e, disp(e.message), end",
    "try, string(datetime(2024,1,1),['yy';'MM']), catch e, disp(e.message), end",
    "try, split(calmonths(15),['mon';'ths']), catch e, disp(e.message), end",
    "try, string(datetime(2024,1,1),'yyyy','enough'), catch e, disp(e.message), end",
    "disp(string(datetime(2024,1,1),'yyyy','en_GB'))",
    "try, string(calmonths(15),'ym'), catch e, disp(e.message), end",
  ].join("\n")), [
    "\"0mo\"    \"1mo\"    \"2mo\"    \"3mo\"", "0mo",
    "29-Feb-2024", "29-Feb-2024 13:14:15",
    "The datetime format 'ss.SSSSSSSSSS' has more than nine digits of fractional seconds (S).",
    "The format must be a character vector or a string scalar.",
    "The units must be a character vector, a cell array of character vectors or a string array.",
    "The locale must be 'system' or a locale code such as 'en_US'.",
    "2024",
    "A calendarDuration format without m, d and t ('ym') is not supported in Sagebrush yet.",
  ]);
});

test("texts compared together are read in one format, never day-first and month-first in one array", () => {
  assert.deepEqual(lines([
    "t = datetime(2014,5,31,'Format','yyyy-dd-MM');",
    "try, t == {'2014-05-10','2014-05-31'}, catch e, disp(e.message), end",
    "try, t == '2014-05-31', catch e, disp(e.message), end",
    "t = datetime(2014,5,9); disp(t == {'2014-05-09','2014-05-10'})",
    "try, t == {'2014-05-09','09-May-2014'}, catch e, disp(e.message), end",
    "try, t == ['2014-';'05-09'], catch e, disp(e.message), end",
    "disp([isequal(t,\"2014-05-09\",'09-May-2014'), isequal(\"2014-05-09\",t,'09-May-2014'), isequal('2014-05-10',t,t)])",
  ].join("\n")), [
    "Unable to read the text '2014-05-31' as a datetime in the format 'yyyy-dd-MM'.",
    "Unable to read the text '2014-05-31' as a datetime in the format 'yyyy-dd-MM'.",
    "1   0",
    "Unable to read the text '2014-05-09' as a datetime in the format 'dd-MMM-uuuu'.",
    "Text compared with a datetime must be a character vector, a string array or a cell array of character vectors.",
    "1   1   0",
  ]);
});

test("split refuses a remainder that no unit asked for holds", () => {
  assert.deepEqual(lines([
    "t = calmonths([24 12]) + caldays(14);",
    "[y,w] = split(t,{'years','weeks'}); disp([y w]), disp(split(t,'months'))",
    "try, split(calmonths(15),'years'), catch e, disp(e.message), end",
    "try, split(caldays([7 8]),'weeks'), catch e, disp(e.message), end",
    "disp(split(calmonths([24 NaN]),'years'))",
  ].join("\n")), [
    "2     1     2     2",
    "24    12",
    "split: the calendar durations have months left over that the units asked for don't hold; Sagebrush does not drop them. Ask for 'months' too.",
    "split: the calendar durations have days left over that the units asked for don't hold; Sagebrush does not drop them. Ask for 'days' too.",
    "2   NaN",
  ]);
});

test("date text joined with datetimes, or assigned into them, is read as datetime reads it (horzcat's, vertcat's and cat's pages)", () => {
  assert.deepEqual(lines([
    "c = '2016-03-24'; s = \"2016-04-19\"; t = datetime('2016-05-10','InputFormat','yyyy-MM-dd');",
    "disp([c,s,t]), disp(horzcat(c,s,t)), disp(size(vertcat(c,s,t))), disp(size(cat(3,t,c)))",
    "disp([t; \"2016-05-11\"; \"NaT\"])",
    "disp([t, [\"2016-05-11\" \"2016-05-12\"]])",
    "t.Format = 'dd/MM/yyyy'; disp([t, '11/05/2016'])",
    "t = datetime(2016,1,1:3); t(2) = '2016-05-10'; t(5) = \"2016-05-11\"; disp(t)",
    "try, [t, 'no date'], catch e, disp(e.message), end",
    "try, [t, 5], catch e, disp(e.message), end",
  ].join("\n")), [
    "24-Mar-2016   19-Apr-2016   10-May-2016", "24-Mar-2016   19-Apr-2016   10-May-2016", "3     1", "1     1     2",
    "10-May-2016", "11-May-2016", "NaT",
    "10-May-2016   11-May-2016   12-May-2016",
    "10/05/2016   11/05/2016",
    "01-Jan-2016   10-May-2016   03-Jan-2016   NaT           11-May-2016",
    "Could not recognize the date/time format of 'no date': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.",
    "All inputs must be datetimes or date/time character vectors or date/time strings.",
  ]);
});

test("a string array shows a tab as an arrow (compose's page)", () => {
  const code = "s = compose([\"Name\\tBorn\"; \"Jones\\t2015\"])\nx = \"a\" + char(9) + \"b\"; disp(double(char(x)))";
  assert.deepEqual(lines(code, { SAGEBRUSH_MATLAB_DISPLAY: "doc" }), ["s = 2×1 string", "\"Name→Born\"", "\"Jones→2015\"", "97     9    98"]);
  assert.deepEqual(lines(code).slice(0, 3), ["s =", "2×1 string array", "\"Name→Born\""]);
});

test("text joined with datetimes: weekdays alone are refused, fractions kept, relative days read", () => {
  assert.deepEqual(lines([
    "t = datetime(2016,5,10,'Format','eeee');",
    "try, [t,'Monday','Friday'], catch e, disp(e.message), end",
    "try, t(2) = 'Monday', catch e, disp(e.message), end",
    "try, datetime('Monday 12:30','InputFormat','eeee HH:mm'), catch e, disp(e.message), end",
    "disp(datetime('Tuesday, 10 May 2016','InputFormat','eeee, d MMMM yyyy'))",
    "t = datetime(2016,5,10,'Format','uuuu-MM-dd HH:mm:ss'); s = \"2016-05-11 12:34:56.123\"; x = [t,s]; disp(x), disp(second(x(2)))",
    "t(3) = char(s); disp(second(t(3)))",
    "t = datetime(2016,5,10); x = [t,'today',\"tomorrow\",'yesterday']; disp(isequal(x(2:4), datetime('today') + caldays([0 1 -1])))",
    "t(2) = \"tomorrow\"; disp(t(2) == datetime('tomorrow'))",
    "x = [t(1),'now']; disp(abs(seconds(x(2) - datetime('now'))) < 60)",
    "try, datetime([\"2016-05-11\",\"bad\"]), catch e, disp(e.message), end",
    "z = cat(3,t(1),t(1)); disp(size(z(:,:,2))), disp(z(:,:,2))",
  ].join("\n")), [
    "Could not recognize the date/time format of 'Monday': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.",
    "Could not recognize the date/time format of 'Monday': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.",
    "The input format 'eeee HH:mm' has a day of the week but no date.",
    "10-May-2016",
    "2016-05-10 00:00:00   2016-05-11 12:34:56", "56.1230", "56.1230",
    "1", "1", "1",
    "Could not recognize the date/time format of 'bad': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.",
    "1     1", "10-May-2016",
  ]);
});

test("text with a fraction of a second that the display format lacks: the ordinary error, joined, assigned or converted", () => {
  const setup = "t = datetime(2025,12,30,'Format','dd.MM.yyyy HH:mm:ss'); s = '31.12.2025 13:20:45.125';";
  const error = "Could not recognize the date/time format of '31.12.2025 13:20:45.125': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.";
  assert.deepEqual(lines([
    setup,
    "try, x = [t,s], catch e, disp(e.message), disp(e.identifier), end",
    "try, t(2) = s, catch e, disp(e.message), end",
    "try, x = datetime(s,'Format','dd.MM.yyyy HH:mm:ss'), catch e, disp(e.message), end",
    "try, x = [t,[\"31.12.2025 13:20:45\",string(s)]], catch e, disp(e.message), end",
    "x = [t,'31.12.2025 13:20:45']; disp(x(2))",
    "x = datetime(s,'InputFormat','dd.MM.yyyy HH:mm:ss.SSS'); disp(second(x))",
    "try, x = datetime('bad','Format','yyyy-MM-dd HH:mm:ss.SSS'), catch e, disp(e.message), end",
    "try, x = datetime([\"11/05/2016\",\"bad\"],'Format','dd/MM/yyyy'), catch e, disp(e.message), end",
    "try, x = datetime([\"11/05/2016\",\"bad\"]), catch e, disp(e.message), end",
  ].join("\n")), [
    error, "MATLAB:datetime:UnrecognizedDateStringSuggestLocale", error, error, error,
    "31.12.2025 13:20:45", "45.1250",
    "Could not recognize the date/time format of 'bad': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.",
    "Could not recognize the date/time format of 'bad': give it, as in 'InputFormat','dd.MM.uuuu HH:mm'.",
    "Could not tell the month from the day in '11/05/2016': give the format, as in 'InputFormat','MM/dd/uuuu'.",
  ]);
});

test("the pages of an N-D string array show tabs as arrows, a page of one string too", () => {
  const code = "a = reshape(compose([\"a\\tb\" \"c\\td\"]),1,1,2)\nb = reshape(compose([\"a\\tb\" \"c\" \"d\" \"e\"]),1,2,2)";
  assert.deepEqual(lines(code, { SAGEBRUSH_MATLAB_DISPLAY: "doc" }), [
    "a = 1×1×2 string", "a(:,:,1) =", "\"a→b\"", "a(:,:,2) =", "\"c→d\"",
    "b = 1×2×2 string", "b(:,:,1) =", "\"a→b\"    \"c\"", "b(:,:,2) =", "\"d\"    \"e\"",
  ]);
  assert.deepEqual(lines(code).slice(0, 4), ["a =", "1×1×2 string array", "a(:,:,1) =", "\"a→b\""]);
});

test("split of negative and NaN calendar durations", () => {
  const out = lines([
    "t = [calmonths(-14)+caldays(-3), calmonths(NaN), calmonths(14)+caldays(3)+hours(-1.5)];",
    "[m,d,h] = split(t,{'months','days','time'}); disp(m), disp(d), disp(hours(h))",
    "[y,m] = split(calmonths(-14),{'years','months'}); disp([y m]), [w,d] = split(caldays(-17),{'weeks','days'}); disp([w d])",
  ].join("\n"));
  assert.deepEqual(out.map((l) => l.split(/\s+/).map(Number)), [[-14, NaN, 14], [-3, NaN, 3], [0, NaN, -1.5], [-1, -2], [-2, -3]]);
});

test("a fraction of a second is read and kept before AM or PM, and beside a display format without one", () => {
  assert.deepEqual(lines([
    "t = datetime('12/25/2024 01:30:15.5 PM','Format','preserveinput'); disp(t), disp(t.Format), disp(isequal(t,datetime(char(t))))",
    "t = datetime('25/12/2024 12:00:01.250 am','Format','preserveinput'); disp(t), disp([hour(t) second(t)])",
    "t = datetime({'12/25/2024 01:30:15 PM','12/26/2024 01:30:15.25 PM'},'Format','preserveinput'); disp(char(t(1))), disp(char(t(2)))",
    "t = datetime('12/25/2024 01:30:15 PM','Format','preserveinput'); disp(t.Format)",
    "t = datetime('2024-12-25 13:30:15.5','Format','uuuu-MM-dd HH:mm:ss'); disp(t), disp(second(t))",
    "t = datetime('12/25/2024 13:30:15.5','Format','MM/dd/uuuu HH:mm:ss'); disp(t), disp(second(t))",
  ].join("\n")), [
    "12/25/2024 01:30:15.5 PM", "MM/dd/uuuu hh:mm:ss.S a", "1",
    "25/12/2024 12:00:01.250 AM", "0    1.2500",
    "12/25/2024 01:30:15.00 PM", "12/26/2024 01:30:15.25 PM",
    "MM/dd/uuuu hh:mm:ss a",
    "2024-12-25 13:30:15", "15.5000",
    "12/25/2024 13:30:15", "15.5000",
  ]);
});
