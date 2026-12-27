import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// datetime's 'TimeStandard' (TAI and TT, TT = TAI + 32.184 s) and 'Locale' (full month and day names), from its
// documentation page (design/matlab-datetime.md).

const CLI = join(__dirname, "..", "src", "cli.js");

function lines(code: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sb-dt4-"));
  try {
    writeFileSync(join(dir, "main.m"), code.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const caught = (code: string) => `try, ${code}, disp('no error'), catch e, disp(e.message), end`;

test("TAI and TT: the format letter B, conversion by the property and back, over midnight, for arrays with NaT", () => {
  assert.deepEqual(lines([
    "f = 'uuuu-MM-dd HH:mm:ss.SSS B';",
    "t = datetime(2019,12,31,23,59,[30 NaN 10.5],'TimeStandard','TAI','Format',f); disp(size(t))",
    "disp(t(1)), t.TimeStandard = 'TT'; disp(t(1)), disp(isnat(t)), disp(t(3)), disp(t.TimeStandard), disp(t.TimeZone)",
    "t.TimeStandard = \"TAI\"; disp(t(1)), disp(t(3) + hours(1)), disp(class(t.TimeStandard))",
    "u = datetime(2021,3,4,'TimeStandard','TT','TimeZone','none'); u.TimeStandard = 'TAI'; disp(string(u,f))",
    "v = datetime(\"2021-03-04 05:06:07\",TimeStandard=\"TT\",Format=f); disp(v), v.Hour = 9; disp(v)",
    "w = datetime([2021 3 4; 2022 5 6],'TimeStandard','TAI','Format','yyyy B'); disp(w), x = datetime(w); disp(x(2)')",
    "e = datetime(zeros(0,3),'TimeStandard','TAI'); e.TimeStandard = 'TT'; disp(size(e))",
    "n = datetime(2021,3,4,'Format','dd B'); disp(n), disp(n.TimeStandard), disp(isempty(n.TimeZone))",
    "n.TimeStandard = 'none'; disp(n)",
  ]), [
    "1     3", "2019-12-31 23:59:30.000 TAI", "2020-01-01 00:00:02.184 TT", "0   1   0", "2019-12-31 23:59:42.684 TT", "TT", "none",
    "2019-12-31 23:59:30.000 TAI", "2020-01-01 00:59:10.500 TAI", "char",
    "2021-03-03 23:59:27.816 TAI",
    "2021-03-04 05:06:07.000 TT", "2021-03-04 09:06:07.000 TT",
    "2021 TAI", "2022 TAI", "2022 TAI", "0     1",
    "04 none", "none", "1", "04 none",
  ]);
});

test("datetimes in one standard compare and combine; different standards, and text, are refused", () => {
  const mixed = "Comparing or combining datetimes with different time standards (TAI, TT) is not supported in Sagebrush: set their TimeStandard to the same one first.";
  const text = "Text compared or combined with a datetime in the time standard TAI is not supported in Sagebrush: make a datetime of it with that TimeStandard first.";
  assert.deepEqual(lines([
    "a = datetime(2021,3,4,'TimeStandard','TAI'); b = a; b.TimeStandard = 'TT'; c = a + days(1);",
    "disp([a < c, a == a, isequal(a,a), isequal(a,c), isequal(a,5), isbetween(a,a,c)]), disp(c - a), disp(numel(a:c)), r = [a c]; disp(r.TimeStandard)",
    ...["a == b", "a - b", "[a b]", "isequal(a,b)", "isbetween(a,a,b)", "a:b", "a(2) = b", "datetime(a,'TimeStandard','TT')"].map(caught),
    ...["a == '2021-03-04'", "[a '2021-03-04']", "isequal(a,'2021-03-04')"].map(caught),
    "p = datetime(2021,3,4); disp([isequal(p,NaT), isequaln([p NaT],[p NaT]), isequal([p NaT],[p NaT]), isequal(p,'2021-03-04'), isequal(p,[p p])])",
  ]), ["1   1   1   0   0   1", "24:00:00", "2", "TAI", ...Array(8).fill(mixed), ...Array(3).fill(text), "0   1   0   1   0"]);
});

test("the standards and combinations that are refused", () => {
  const out = lines([
    "t = datetime(2021,3,4); a = datetime(2021,3,4,'TimeStandard','TAI');",
    ...["datetime(2021,3,4,'TimeStandard','UTC')", "t.TimeStandard = 'simplifiedUTC'", "datetime(2021,3,4,'TimeStandard','GPS')",
      "datetime(2021,3,4,'TimeStandard',1)", "t.TimeStandard = 'TAI'", "a.TimeStandard = 'none'", "a.TimeZone = ''",
      "datetime(2021,3,4,'TimeStandard','TT','TimeZone','UTC')", "datetime('now','TimeStandard','TAI')", "datetime('TimeStandard','TAI')",
      "datetime(0,'ConvertFrom','posixtime','TimeStandard','TAI')", "t.Format = 'uuuu BB'"].map(caught),
  ]);
  assert.equal(out.length, 12);
  [/'UTC' is not supported/, /'simplifiedUTC' is not supported/, /must be 'none'/, /must be 'none'/, /from 'none' to 'TAI'/, /from 'TAI' to 'none'/,
    /has the TimeZone 'none'/, /TimeZone 'none' only/, /current time/, /current time/, /ConvertFrom/, /one B/].forEach((re, k) => assert.match(out[k], re));
});

// (every month's and day's full name; 2023 began on a Sunday)
const NAMES: Record<string, [string, string]> = {
  de_DE: ["Januar Februar März April Mai Juni Juli August September Oktober November Dezember", "Sonntag Montag Dienstag Mittwoch Donnerstag Freitag Samstag"],
  es_ES: ["enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre", "domingo lunes martes miércoles jueves viernes sábado"],
  fr_FR: ["janvier février mars avril mai juin juillet août septembre octobre novembre décembre", "dimanche lundi mardi mercredi jeudi vendredi samedi"],
  it_IT: ["gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre", "domenica lunedì martedì mercoledì giovedì venerdì sabato"],
  nl_NL: ["januari februari maart april mei juni juli augustus september oktober november december", "zondag maandag dinsdag woensdag donderdag vrijdag zaterdag"],
  ja_JP: ["1月 2月 3月 4月 5月 6月 7月 8月 9月 10月 11月 12月", "日曜日 月曜日 火曜日 水曜日 木曜日 金曜日 土曜日"],
  ko_KR: ["1월 2월 3월 4월 5월 6월 7월 8월 9월 10월 11월 12월", "일요일 월요일 화요일 수요일 목요일 금요일 토요일"],
};

test("'Locale' reads every full month and day name, in either case, and displays in English", () => {
  const code: string[] = [];
  for (const [loc, [months, days]] of Object.entries(NAMES)) {
    const m = months.split(" ").map((x) => `'17 ${x} 2023'`).join(",");
    const M = months.split(" ").map((x) => `"17 ${x.toUpperCase()} 2023"`).join(",");
    const d = days.split(" ").map((x, k) => `'${x} ${k + 1}/1/2023'`).join(";");
    code.push(`t = datetime({${m}},'InputFormat','d MMMM yyyy','Locale','${loc}'); disp(isequal(t,datetime(2023,1:12,17)))`);
    code.push(`t = datetime([${M}],'InputFormat','d MMMM yyyy','Locale',"${loc}"); disp(isequal(t,datetime(2023,1:12,17)))`);
    code.push(`t = datetime({${d}},'InputFormat','eeee d/M/yyyy','Locale','${loc}'); disp(isequal(t,datetime(2023,1,(1:7)')))`);
  }
  code.push("disp(datetime('3. März 2022 14:05','InputFormat','d. MMMM uuuu HH:mm','Locale','de_DE'))");
  code.push("disp(datetime('2022年11月9日','InputFormat','uuuu年MMMMd日','Locale','ja_JP'))");
  code.push("disp(datetime('2022-11-09','Locale','zh_CN'))");
  code.push("disp(datetime({'5 juin 2022','5 June 2022'},'InputFormat','d MMMM yyyy','Locale','fr_FR'))");
  assert.deepEqual(lines(code), [...Array(21).fill("1"), "03-Mar-2022 14:05:00", "09-Nov-2022", "09-Nov-2022", "05-Jun-2022   NaT"]);
});

test("abbreviations, AM and PM, Chinese months and unlisted locales are refused; English names are not French ones", () => {
  const out = lines([
    "datetime('5 juin 2022','InputFormat','d MMM yyyy','Locale','fr_FR')",
    "datetime('5/6/2022 3 PM','InputFormat','d/M/yyyy h a','Locale','fr_FR')",
    "datetime('5 6月 2022','InputFormat','d MMMM yyyy','Locale','zh_CN')",
    "datetime('5 juin 2022','InputFormat','d MMMM yyyy','Locale','fr_XX')",
    "datetime('5 June 2022','InputFormat','d MMMM yyyy','Locale','fr_FR')",
    "datetime('05-Jun-2022','Locale','fr_FR')",
    "datetime(2022,6,5,'Locale','fr_FR')",
  ].map(caught));
  assert.equal(out.length, 7);
  [/'MMM' in the locale 'fr_FR'/, /'a' in the locale/, /'MMMM' in the locale 'zh_CN'/, /Locale 'fr_XX' is not supported/, /Unable to convert/,
    /Could not recognize/, /go with text/].forEach((re, k) => assert.match(out[k], re));
});

test("standards beside time zones: a zoned datetime has simplifiedUTC, and neither turns into the other", () => {
  assert.deepEqual(lines([
    "z = datetime(2021,3,4,'TimeZone','Asia/Tokyo','TimeStandard','simplifiedUTC','Format','HH:mm B'); disp(z), disp(z.TimeStandard), disp(z.TimeZone)",
    "z.TimeStandard = 'simplifiedUTC'; z.TimeZone = 'UTC'; disp(z)",
    "a = datetime(2021,3,4,5,6,7,'TimeStandard','TAI'); a.TimeZone = 'none'; disp(a), disp(isdst(a)), disp(timeofday(a)), disp(datenum(a) == datenum(2021,3,4,5,6,7)), disp(ismissing([a a],NaT))",
    "b = [dateshift(a,'start','hour'), a + calmonths(1), sort(a), max(a, a - hours(1)), mean([a a]), linspace(a,a,1)]; disp(b.TimeStandard), disp(b(1)), disp(b(2))",
    "disp(datetime('4. März 2021 10:00 +0100','InputFormat','d. MMMM yyyy HH:mm Z','Locale','de_DE','TimeZone','UTC'))",
    "disp(datetime('4 mars 2021','InputFormat','d MMMM yyyy','Locale','fr_FR','TimeStandard','TT','Format','dd-MMM-uuuu B'))",
  ]), ["00:00 simplifiedUTC", "simplifiedUTC", "Asia/Tokyo", "15:00 simplifiedUTC", "04-Mar-2021 05:06:07", "0", "05:06:07", "1", "0   0",
    "TAI", "04-Mar-2021 05:00:00", "04-Apr-2021 05:06:07", "04-Mar-2021 09:00:00", "04-Mar-2021 TT"]);
  const out = lines([
    "u = datetime(2021,3,4); z = datetime(2021,3,4,'TimeZone','UTC'); a = datetime(2021,3,4,'TimeStandard','TAI'); t = a; t.TimeStandard = 'TT';",
    ...["a == z", "[z a]", "a - u", "max(a,t)", "linspace(a,t,3)", "between(a,t)", "ismissing(a,t)", "innerjoin(table(a,'VariableNames',{'k'}),table(t,'VariableNames',{'k'}))", "[a NaT]", "a.TimeZone = 'UTC'",
      "datetime(a,'TimeZone','UTC')", "z.TimeStandard = 'TAI'", "z.TimeStandard = 'none'", "datetime(2021,3,4,'TimeZone','UTC','TimeStandard','none')",
      "datetime(2021,3,4,'TimeStandard','simplifiedUTC')", "posixtime(a)", "juliandate(a)", "tzoffset(a)", "convertTo(a,'posixtime')",
      "timetable(a,1)", "a.Format = 'HH:mm Z'; disp(a)", "dictionary(a,1)"].map(caught),
  ]);
  assert.equal(out.length, 22);
  [/\(TAI, simplifiedUTC\)/, /\(TAI, simplifiedUTC\)/, /\(TAI, none\)/, /\(TAI, TT\)/, /\(TAI, TT\)/, /\(TAI, TT\)/, /\(TAI, TT\)/, /\(TAI, TT\)/, /\(TAI, none\)/,
    /has the TimeZone 'none'/, /has the TimeZone 'none'/, /leap seconds/, /from 'simplifiedUTC' to 'none'/, /goes with no time zone/, /without a 'TimeZone'/,
    /^posixtime of/, /^juliandate of/, /^tzoffset of/, /^convertTo of/, /^A timetable/, /format letters for a time zone/, /A key of type datetime/,
  ].forEach((re, k) => assert.match(out[k], re));
});
