import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/time_old_dates.py: calendar differences, datetimes as numbers, and the older functions of date numbers.
// Expected values: the rules of the functions' MathWorks pages, worked out by hand or with Python's own datetime.
function run(input: string, args = ["--matlab"]) {
  const r = spawnSync(process.execPath, [__dirname + "/../src/cli.js", ...args], { input, encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
}
function check(cases: [string, string | RegExp][]) {
  const got = run(cases.map(([e]) => `try, x = ${e}; if ~isnumeric(x), x = char(x); x = strjoin(strtrim(cellstr(x))', '|'); else, x = mat2str(x, 17); end, disp(x), catch e, disp(['! ' e.message]), end`).join("\n") + "\n").split("\n");
  cases.forEach(([e, want], k) => typeof want === "string" ? assert.equal(got[k], want, e) : assert.match(got[k], want, e));
}

test("between and caldiff: components, signs, sizes, formats, text and NaT", () => {
  check([
    ["between(datetime(2020,1,15,10,0,0), datetime(2021,3,14,9,30,0))", "1y 1mo 26d 23h 30m 0s"],
    ["between(datetime(2021,3,14), datetime(2020,1,15), {'days','months'})", "-13mo -30d"],
    ["between(datetime(2020,1,1), datetime(2022,6,20), [\"quarters\" \"weeks\"])", "9q 11w"],
    ["between(datetime(2020,1,1), datetime(2022,6,20), 'YEARS')", "2y"],
    ["between(datetime(2020,1,1,20,0,0), datetime(2020,1,3,8,0,0), 'days')", "1d"],
    ["between(datetime(2020,1,1,12,0,0), datetime(2020,1,3), 'time')", "36h 0m 0s"],
    ["between(datetime(2021,2,28), datetime(2021,3,31))", "1mo 3d"], ["between(datetime(2021,3,31), datetime(2021,2,28))", "-1mo"],
    ["between([datetime(2020,1,1) NaT], '2020-01-08')", "7d|NaN"], ["between('2020-01-08', datetime(2020,1,1), 'weeks')", "-1w"],
    ["size(between(datetime(2020,1,1), datetime(2020,1,ones(2,3))))", "[2 3]"], ["size(between(datetime(2020,1,1), NaT(0,3)))", "[0 3]"],
    ["between(datetime(2021,1,31), datetime(2021,2,28))", /^! between: .*shorter month/], ["between(datetime(2021,1,31), datetime(2021,2,28), 'days')", "28d"],
    ["between(datetime(2020,1,[1 2]), datetime(2020,1,[1;2]))", /same size/], ["between('2020-01-01', '2020-01-02')", /at least one/],
    ["between(datetime(2020,1,1), 5)", /not double/], ["between(datetime(2020,1,1), datetime(2020,1,2), 'hours')", /not 'hours'/],
    ["between(datetime(2020,1,1), datetime(2020,1,2), 'days', 'ArithmeticMethod', 'default')", "1d"],
    ["between(datetime(2020,1,1), datetime(2020,2,1), 'months', 'ArithmeticMethod', 'endofmonth')", /ArithmeticMethod/],
    ["caldiff(datetime(2020,1,[1 2;5 9]))", "4d|7d"], ["caldiff(datetime(2020,1,[1 2;5 9]), '', 2)", "1d|4d"],
    ["size(caldiff(datetime(2020,1,ones(2,3,4)), 'days', 3))", "[2 3 3]"], ["size(caldiff(datetime(2020,1,ones(2,3)), 'days', 3))", "[2 3 0]"],
    ["caldiff(datetime(2020,1,1))", /needs the dimension/], ["caldiff(5)", /requires a datetime/], ["caldiff(datetime(2020,1,1:2), 'days', 0)", /positive integer/],
  ]);
});

test("convertTo and yyyymmdd: every type, its class and what is refused", () => {
  check([
    ["convertTo(datetime(1900,[1 2 3],[1 28 1]), 'excel')", "[1 59 61]"], ["convertTo(datetime(1904,1,2,6,0,0), 'excel1904')", "1.25"],
    ["convertTo(datetime(2000,1,1,12,0,0), 'juliandate')", "2451545"], ["convertTo(datetime(2000,1,1,12,0,0), 'modifiedjuliandate')", "51544.5"],
    ["convertTo([datetime(1970,1,1,0,1,0.25) NaT], 'posixtime')", "[60.25 NaN]"], ["convertTo(datetime(2001,2,3), 'datenum') - datenum(2001,2,3)", "0"],
    ["yyyymmdd([datetime(1987,6,5); NaT])", "[19870605;NaN]"], ["size(yyyymmdd(NaT(0,2)))", "[0 2]"], ["yyyymmdd(20200101)", /requires a datetime/],
    ["class(convertTo(datetime(2000,1,1), 'ntp'))", "uint64"], ["double(convertTo(datetime(1900,1,1,0,0,1), 'ntp'))", "4294967296"],
    ["double(convertTo(datetime(1,1,2), '.net'))", "864000000000"], ["double(convertTo(datetime(1601,1,1,0,0,0,1), 'NTFS'))", "10000"],
    ["class(convertTo(datetime(2000,1,1), 'epochtime'))", "int64"],
    ["double(convertTo(datetime(2000,1,[1 3]), 'epochtime', 'TicksPerSecond', 1000, 'Epoch', '2000-01-02'))", "[-86400000 86400000]"],
    ["convertTo(datetime(2000,1,1,0,0,0.5), 'epochtime')", /between two clock ticks/], ["convertTo(NaT, '.net')", /NaT/],
    ["convertTo(datetime(1600,1,1), 'ntfs')", /outside the range/], ["convertTo(datetime(2000,1,1), 'tt2000')", /UTCLeapSeconds/],
    ["convertTo(datetime(2000,1,1), 'mjd')", /the type must be/], ["convertTo(datetime(2000,1,1), 'excel', 'Epoch', 1)", /'epochtime' only/],
  ]);
});

test("eomdate, m2xdate, x2mdate and today", () => {
  check([
    ["datestr(eomdate(1900, 2))", "28-Feb-1900"], ["eomdate([2023 2024], 2) - datenum(2023, [2 14], [28 29])", "[0 0]"],
    ["eomdate('05-Dec-2022') - datenum(2022,12,31)", "0"], ["eomdate(datenum(2022,12,31.75)) - datenum(2022,12,31)", "0"],
    ["eomdate([datetime(2021,4,9) NaT])", "30-Apr-2021|NaT"], ["eomdate(2021, 4, 'datetime')", "30-Apr-2021"],
    ["eomdate([2020 2021], [1;2])", /same size/], ["eomdate(2020, 13)", /from 1 to 12/], ["eomdate(2020.5, 1)", /years/], ["eomdate(NaN)", /finite/],
    ["eomdate(2020, 1, 'x')", /output type/], ["eomdate(int32(738000))", /class double/], ["eomdate(1+2i)", /real/], ["size(eomdate([]))", "[0 0]"],
    ["m2xdate(693961.5)", "1.5"], ["m2xdate([695422 695423], [1 0])", "[0 1463]"], ["m2xdate(datetime(1904,1,1,18,0,0), 1)", "0.75"],
    ["m2xdate(\"Jan 1, 1900\")", "2"], ["m2xdate([NaN Inf])", "[NaN Inf]"], ["m2xdate(1, 2)", /date system/],
    ["x2mdate([1;2], 1)", "[695423;695424]"], ["x2mdate([1 1], logical([0 1]))", "[693961 695423]"], ["x2mdate(61, 0, 'datetime')", "01-Mar-1900"],
    ["x2mdate(61, 'datetime')", "01-Mar-1900"], ["x2mdate(1, [0 1])", /size/], ["x2mdate('a')", /class double/],
    ["today - floor(now)", "0"], ["double(today('datetime') == datetime('today'))", "1"], ["today('x')", /output type/],
  ]);
});

test("weekdays of a month, months and weeks: rules and refusals", () => {
  check([
    ["datestr(nweekdate(1:4, 6, 2021, 6, 2)')", "11-Jun-2021|18-Jun-2021|25-Jun-2021|00-Jan-0000"], ["nweekdate(5, 3, 2023, 2)", "0"],
    ["nweekdate(5, 3, 2023, 2, 0, 'datetime')", /no such weekday/], ["nweekdate(6, 3, 2023, 2)", /from 1 to 5/], ["nweekdate(1, 0, 2023, 2)", /from 1 to 7/],
    ["lweekdate([1 2 3], 2023, 10, 0, 'datetime')", "29-Oct-2023|30-Oct-2023|31-Oct-2023"], ["lweekdate([1 2 3], [2020 2021], 1)", /same size/],
    ["lweekdate(2, 2023, 10, 1)", /Sunday or Monday/],
    ["months('jan 31 2023', 'feb 28 2023')", "1"], ["months('jan 31 2023', 'feb 28 2023', 0)", "0"], ["months('jan 30 2023', 'feb 28 2023')", "0"],
    ["months('jun 15 2023', 'apr 15 2022')", "-14"], ["months('jun 15 2023', 'apr 16 2022')", "-13"], ["months('may 31 2023', 'apr 30 2023')", "-1"],
    ["months([738000;738031], 738062)", "[2;1]"], ["months([738000 738031], 738062)", /column/], ["months('apr 30 2023', 'mar 31 2023')", /backwards/],
    ["months('apr 30 2023', 'mar 31 2023', 0)", "0"], ["months(738000.5, 738031)", /time of day/], ["months(datetime(2020,1,1), 738000)", /datetime/],
    ["weeknum(datetime(2022,1,[1 2;8 9]))", "[1 2;2 3]"], ["weeknum({'01-Jan-2022';'02-Jan-2022'})", "[1;2]"], ["weeknum(datenum(2022,1,2), 1:7)", "[2 1 1 1 1 1 1]"],
    ["weeknum([NaT datetime(2022,12,31)])", "[NaN 53]"], ["weeknum(datetime(2024,12,30), 2, 1)", /December/], ["weeknum(1, 8)", /from 1 to 7/], ["weeknum(1, 1, 2)", /from 0 to 1/],
  ]);
});

test("weeks, weekdays and calendar differences against Python's datetime over many dates", () => {
  assert.equal(run("", ["-c", `
import datetime as D, calendar as C, numpy as np
import _matlab as m, _matlab_datetime as d, _matlab_fn.time_old_dates as f
num = lambda x: float(x.toordinal() + 366)
bad = 0
days = [D.date(1999, 1, 1) + D.timedelta(k) for k in range(0, 9000, 1)]
row = lambda v: np.array([v], dtype=np.float64).T
got = f.weeknum_(row([num(x) for x in days])).reshape(-1)
bad += sum(g != int(x.strftime("%U")) + (D.date(x.year, 1, 1).weekday() != 6) for g, x in zip(got, days))
iso = [x for x in days if x.isocalendar()[0] <= x.year]
got = f.weeknum_(row([num(x) for x in iso]), 2.0, 1.0).reshape(-1)
bad += sum(g != (x.isocalendar()[1] if x.isocalendar()[0] == x.year else 1) for g, x in zip(got, iso))
refused = 0
for y, mo in [(2021, 6), (2023, 2), (2024, 9), (2015, 2)]:
    weeks = {s: [[x for x in w if x.month == mo] for w in C.Calendar(s).monthdatescalendar(y, mo)] for s in (6, 0)}
    for wd in range(1, 8):
        for nx in range(8):
            want = []
            for s in (6, 0):
                want.append([num(x) for w in weeks[s] for x in w if (x.weekday() + 1) % 7 + 1 == wd and (nx == 0 or any((z.weekday() + 1) % 7 + 1 == nx for z in w))])
            def call(g, *a):
                global refused
                try: return g(*a)
                except Exception as e:
                    assert "Sunday or Monday" in str(e), e
                    refused += 1
            r = call(f.lweekdate_, float(wd), float(y), float(mo), float(nx))
            bad += r != (want[0][-1] if want[0][-1] == want[1][-1] else None)
            for n in range(1, 6):
                r = call(f.nweekdate_, float(n), float(wd), float(y), float(mo), float(nx))
                w = [(v + [0.0] * 5)[n - 1] for v in want]
                bad += r != (w[0] if w[0] == w[1] else None)
rng = np.random.RandomState(5)
a = d.Datetime(np.floor(rng.rand(4000) * 1.6e12), (4000, 1)); b = d.Datetime(np.floor(rng.rand(4000) * 1.6e12), (4000, 1))
keep = d._field_array(a, 2) <= 28
a = d.Datetime(a.a[keep], (int(keep.sum()), 1)); b = d.Datetime(b.a[keep], a.shape)
r = f.between_(a, b)
bad += int(np.sum(d.binop("plus", a, r).a != b.a)) + int(np.sum((r.a * np.sign(b.a - a.a)[:, None]) < 0))
bad += int(np.sum(np.abs(r.a[:, 1]) > 30)) + int(np.sum(np.abs(r.a[:, 2]) >= 86400000))
print(int(bad), refused > 0, len(a.a) > 3000)
`]), "0 True True\n");
});
