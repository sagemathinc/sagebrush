import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Time zones of datetimes (lib/_matlab_fn/_zones.py, lib/_matlab_datetime.py) and isdst, tzoffset, posixtime and juliandate
// (lib/_matlab_fn/time_zones.py). The zones are read from the pinned tzdata/, as in a browser; the expected values follow from
// the zones' offsets (IANA) by the documentation's rules, counted by hand, or from CPython's zoneinfo.
const ROOT = join(__dirname, "..", "..");
const CLI = join(__dirname, "..", "src", "cli.js");
const env = { ...process.env, SAGEBRUSH_TIME_PINNED_DIR: join(ROOT, "tzdata", "zoneinfo") };

function lines(code: string[], extra: Record<string, string> = {}): string[] {
  const dir = mkdtempSync(join(tmpdir(), "sb-tz-"));
  try {
    writeFileSync(join(dir, "main.m"), code.join("\n") + "\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "main.m"], { cwd: dir, encoding: "utf8", timeout: 120000, env: { ...env, ...extra } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const refused = (code: string) => `try, ${code}; disp('not refused'), catch e, disp(e.message), end`;

test("a zone given to datetimes keeps the clock time, another zone the instant, and '' the clock time again", () => {
  assert.deepEqual(lines([
    "t = datetime(2018,2,3,20,15,0); t.TimeZone = 'Asia/Tokyo'; disp(t), disp(t.TimeZone)",
    "t.TimeZone = 'Europe/Paris'; disp(t), t.TimeZone = ''; disp(t), disp(isempty(t.TimeZone))",
    "u = datetime(datetime(2018,2,3,'TimeZone','UTC'),'TimeZone','-03:30'); disp(u), disp([u.Day u.Hour u.Minute])",
    "v = datetime(2018,2,3,'TimeZone',hours(5.5)); disp(v.TimeZone)",
  ]), ["03-Feb-2018 20:15:00", "Asia/Tokyo", "03-Feb-2018 12:15:00", "03-Feb-2018 12:15:00", "1", "02-Feb-2018 20:30:00", "2    20    30", "+05:30"]);
});

test("a clock time that is skipped moves on, one that occurs twice is the second; calendar days keep the clock time", () => {
  assert.deepEqual(lines([
    "f = 'dd HH:mm Z'; z = 'Europe/Paris';",
    "disp(datetime(2019,3,31,2,20,0,'TimeZone',z,'Format',f)), disp(datetime(2019,10,27,2,20,0,'TimeZone',z,'Format',f))",
    "t = datetime(2019,3,30,12,0,0,'TimeZone',z,'Format',f); disp(t + caldays(1)), disp(t + days(1)), disp(t + 1)",
    "disp(hours((t + calmonths(1)) - t)), disp(numel(t:caldays(1):t+caldays(3)))",
    "t.Day = 31; t.Hour = 2; disp(t)",
    "d = datetime(2019,3,31,5,0,0,'TimeZone',z); disp(timeofday(d)), disp(d.Hour)",
    // (clocks changed by half an hour here, and a whole day was left out there)
    "disp(datetime(2019,10,6,2,10,0,'TimeZone','Australia/Lord_Howe','Format',f)), disp(datetime(2011,12,30,8,0,0,'TimeZone','Pacific/Apia','Format',f))",
  ]), ["31 03:20 +0200", "27 02:20 +0100", "31 12:00 +0200", "31 13:00 +0200", "31 13:00 +0200", "743", "4", "31 03:00 +0200",
    "04:00:00", "5", "06 02:40 +1100", "31 08:00 +1400"]);
});

test("each of two equal hours is shifted and shown as itself", () => {
  assert.deepEqual(lines([
    "t = datetime(2019,10,27,0:2,40,0,'TimeZone','UTC','Format','dd HH:mm xxx'); t.TimeZone = 'Europe/Paris';",
    "disp(t), disp(dateshift(t,'start','hour')), disp(dateshift(t,'end','day')), disp(timeofday(t))",
  ]), ["27 02:40 +02:00   27 02:40 +01:00   27 03:40 +01:00", "27 02:00 +02:00   27 02:00 +01:00   27 03:00 +01:00",
    "28 00:00 +01:00   28 00:00 +01:00   28 00:00 +01:00", "02:40:00   03:40:00   04:40:00"]);
});

test("datetimes of two zones compare, subtract and join by instant; with and without a zone they don't", () => {
  assert.deepEqual(lines([
    "a = datetime(2018,7,1,9,0,0,'TimeZone','Asia/Tokyo'); b = datetime(2018,7,1,2,0,0,'TimeZone','Europe/Paris'); n = datetime(2018,7,1);",
    "disp([a == b, a < b, isequal(a, b), isbetween(a, b, b)]), disp(b - a), disp([a b]), c = [b a]; disp(c.TimeZone)",
    "a(2) = b + hours(1); disp(a), disp(a(1) == '2018-07-01 09:00:00')",
    refused("a == n"), refused("a - n"), refused("[a n]"), refused("isequal(n, a)"), refused("a(1) = n"), refused("isbetween(a, n, n)"),
  ]), ["1   0   1   1", "00:00:00", "01-Jul-2018 09:00:00   01-Jul-2018 09:00:00", "Europe/Paris",
    "01-Jul-2018 09:00:00   01-Jul-2018 10:00:00", "1",
    ...Array(6).fill("Cannot combine or compare a datetime array that has a time zone with one that has none: set the TimeZone of one of them.")]);
});

test("offsets in text and in the display", () => {
  assert.deepEqual(lines([
    "disp(datetime({'2018-07-01 09:00+09:00','2018-07-01 00:30Z'},'InputFormat','yyyy-MM-dd HH:mmXXX','TimeZone','UTC'))",
    "t = datetime('2018-07-01 09:00 -0345','InputFormat','yyyy-MM-dd HH:mm Z','TimeZone','Asia/Kolkata'); disp(t)",
    "t.Format = 'Z|ZZZZ|ZZZZZ|x|xx|xxx|X|XXX'; disp(t), t.TimeZone = 'UTC'; t.Format = 'z|Z|ZZZZZ|x|xx|xxx|X|XXX'; disp(t)",
    "t.TimeZone = 'America/Denver'; t.Format = 'z|x'; disp(t), t.TimeZone = '-04:00'; disp(t)",
    "disp(datetime(1850,1,1,'TimeZone','America/New_York','Format','Z xx xxxxx'))",
    "disp(datetime([1961 9999],7,1,'TimeZone','America/New_York','Format','uuuu Z'))",
  ]), ["01-Jul-2018 00:00:00   01-Jul-2018 00:30:00", "01-Jul-2018 18:15:00",
    "+0530|UTC+05:30|+05:30|+0530|+0530|+05:30|+0530|+05:30", "UTC|+0000|Z|+00|+0000|+00:00|Z|Z", "MDT|-06", "UTC-4|-04",
    "-045602 -0456 -04:56:02", "1961 -0400   9999 -0400"]);
});

test("isdst, tzoffset, posixtime and juliandate", () => {
  assert.deepEqual(lines([
    "t = datetime(2019,[1 7],1,'TimeZone','Australia/Lord_Howe'); [a, b] = tzoffset(t); disp(a), disp(b), disp(isdst(t)), disp(class(isdst(t)))",
    // (double summer time: two hours)
    "[a, b] = tzoffset(datetime(1943,7,1,'TimeZone','Europe/London')); disp([a b])",
    "disp(isdst([datetime(2019,7,1) NaT])), disp(isnan(hours(tzoffset(NaT('TimeZone','UTC'))))), disp(size(tzoffset(NaT(0,3,'TimeZone','UTC'))))",
    "disp(posixtime(datetime(1970,1,1,5,30,0.25,'TimeZone','+05:30'))), disp(posixtime([datetime(1970,1,1,0,1,0); NaT]))",
    "disp(juliandate(datetime(1858,11,17)) == 2400000.5), disp(juliandate(datetime(1858,11,18,3,0,0,'TimeZone','+03:00'),'modifiedjuliandate'))",
    refused("tzoffset(datetime(2019,1,1))"), refused("juliandate(datetime(2019,1,1),'gps')"), refused("posixtime(3)"),
    refused("isdst(datetime(2019,7,1,'TimeZone','Europe/Dublin'))"), "try, isdst(), catch e, disp(e.identifier), end",
  ]), ["11:00   10:30", "00:30   00:00", "1   0", "logical", "02:00   02:00", "0   0", "1", "0     3", "0.2500", "60", "NaN", "1", "1",
    "tzoffset: datetimes without a time zone have no offset; set their TimeZone.", "juliandate: the kind must be 'juliandate' or 'modifiedjuliandate'.",
    "posixtime: the input must be a datetime array.",
    "Sagebrush can't tell the daylight saving time of the time zone 'Europe/Dublin' at one of these times: the time zone database describes it as time taken off in winter, or not at all.",
    "MATLAB:minrhs"]);
});

test("date numbers and weekdays are the clock time's; today and 'local'; NaT with a zone", () => {
  assert.deepEqual(lines([
    "t = datetime(2018,7,1,1,0,0,'TimeZone','Asia/Tokyo'); disp(datenum(t) == datenum(2018,7,1,1,0,0)), disp(weekday(t)), disp(datestr(t)), disp(week(t))",
    "x = datetime('today','TimeZone','Pacific/Kiritimati'); disp([x.Hour x.Minute]), n = datetime('now','TimeZone','UTC'); disp(abs(seconds(n - datetime('now','TimeZone','Asia/Tokyo'))) < 60)",
    "l = datetime('now','TimeZone','local'); disp(l.TimeZone), z = NaT(1,2,'TimeZone','Asia/Tokyo'); disp(z.TimeZone), disp(isnat(z))",
  ], { TZ: "America/Lima" }), ["1", "1", "01-Jul-2018 01:00:00", "27", "0     0", "1", "America/Lima", "Asia/Tokyo", "1   1"]);
});

test("what the documentation leaves open, and names that are no zones, are refused", () => {
  const out = lines([
    refused("datetime(2018,1,1,'TimeZone','Mars/Base')"), refused("datetime(2018,1,1,'TimeZone','../UTC')"), refused("datetime(2018,1,1,'TimeZone','+24:00')"),
    refused("datetime(2018,1,1,'TimeZone',3)"), refused("datetime(0,'ConvertFrom','posixtime','TimeZone','Asia/Tokyo')"),
    "disp(datetime(0,'ConvertFrom','posixtime','TimeZone','UTC'))",
    "t = datetime(2019,3,30,'TimeZone','Europe/Paris');", refused("t:t+caldays(2)"),
    refused("string(datetime(2018,1,1,'TimeZone','Asia/Tokyo','Format','z'))"), refused("timeofday(datetime(2019,11,3,5,0,0,'TimeZone','America/Havana'))"),
  ]);
  const want = [/^Unknown time zone 'Mars\/Base'/, /^Unknown time zone '\.\.\/UTC'/, /out of range/, /must be a character vector/, /convert with 'TimeZone','UTC'/,
    /^01-Jan-1970$/, /needs its step in words/, /abbreviated name/, /Midnight occurs twice/];
  assert.equal(out.length, want.length, out.join("\n"));
  want.forEach((w, i) => assert.match(out[i], w));
});

const NY = "z = 'America/New_York'; a = datetime(2024,3,9,12,0,0,'TimeZone',z); b = datetime(2024,3,10,12,0,0,'TimeZone',z);";

test("between and caldiff count days by the clock and the time by what elapses", () => {
  assert.deepEqual(lines([
    NY, "disp(between(a,b)), disp(between(b,a)), disp(between(a,b,'time')), disp(caldiff([a b])), disp(between(a,b + calmonths(1)))",
    "disp(between(a,'2024-03-10 12:00:00')), disp(between(a,{'2024-03-10 13:00:00'}))",
    // (01:30 occurs twice on 3 November; a day after 01:30 is the second one)
    "g = datetime(2024,11,3,[5 6],30,0,'TimeZone','UTC'); g.TimeZone = z; f = datetime(2024,11,2,1,30,0,'TimeZone',z);",
    "disp(between(f,g(1))), disp(between(f,g(2))), disp(between(g(1),g(2)))",
    // (a day that Apia left out)
    "p = datetime(2011,12,[29 31],12,0,0,'TimeZone','Pacific/Apia'); disp(caldiff(p)), disp(hours(diff(p)))",
    "bad = 0; for r = {'America/New_York','Australia/Lord_Howe','America/Sao_Paulo','Pacific/Apia'}",
    "  s = datetime(2011,1:40,15,0:39,30,0,'TimeZone','UTC'); s.TimeZone = r{1}; e = s + hours((-19.5:19.5)*53);",
    "  for c = {{'years','months','days','time'},{'weeks','time'},{'quarters','days','time'}}, bad = bad + sum(s + between(s,e,c{1}) ~= e); end, end, disp(bad)",
  ]), ["1d", "-1d", "23h 0m 0s", "1d", "1mo 1d", "1d", "1d 1h 0m 0s", "24h 0m 0s", "1d", "1h 0m 0s", "2d", "24", "0"]);
});

test("day numbers of convertTo, m2xdate, weeknum and a spreadsheet are the clock time's; an epoch's text is in the datetimes' zone", () => {
  assert.deepEqual(lines([
    NY, "n = datetime(2024,3,9,12,0,0); for k = {'excel','excel1904','datenum'}, disp(convertTo(a,k{1}) == convertTo(n,k{1})), end",
    "disp([convertTo(a,'datenum') == datenum(a), m2xdate(a) == m2xdate(n), weeknum(datetime(2024,3,9,22,0,0,'TimeZone',z))])",
    "D = datetime(2019,10:12,1,12,0,0,'TimeZone','Asia/Tokyo'); disp(convertTo(D,'epochtime','Epoch','2001-01-01','TicksPerSecond',1000))",
    refused("convertTo(D,'epochtime','Epoch',datetime(2001,1,1))"),
    "writecell({a},'c.xlsx'); c = readcell('c.xlsx'); disp(c{1})",
    "w = datetime(2024,3,9,22,10,0,'TimeZone',z,'Format','d. MMMM uuuu HH:mm xxx eeee'); writetable(table(w),'o.csv','DateLocale','de_DE'); type o.csv",
    "d = dictionary(n,1); disp(isKey(d,datetime(n,'TimeZone','UTC'))), disp(createArray(1,1,Like=a,FillValue=\"2024-06-01\"))",
    refused("categorical(a,n,{'x'})"), refused("createArray(1,1,Like=a,FillValue=n)"),
  ]), ["1", "1", "1", "1     1    10", "591624000000   594302400000   596894400000",
    "convertTo: an epoch without a time zone for datetimes with one is not supported in Sagebrush: set its TimeZone.", "09-Mar-2024 12:00:00",
    "w", "9. M\u00e4rz 2024 22:10 -05:00 Samstag", "0", "01-Jun-2024 00:00:00",
    ...Array(2).fill("Cannot combine or compare a datetime array that has a time zone with one that has none: set the TimeZone of one of them.")]);
});

test("bins of a time unit are the clock's", () => {
  assert.deepEqual(lines([
    "t = datetime(2024,3,[9;10;11],[22;4;1],10,0,'TimeZone','America/New_York');",
    "for u = {'day','hour'}, [g, n] = groupcounts(t,u{1}); disp(string(n)'), disp(g'), end",
    "h = datetime(2024,11,3,[4 5 6 7]',30,0,'TimeZone','UTC'); h.TimeZone = 'America/New_York';", refused("groupsummary(table(h),'h','hour')"),
    "k = datetime(2024,6,1,[0;1],[10;20],0,'TimeZone','Asia/Kolkata'); [g, n] = groupcounts(k,'hour'); disp(string(n)')",
  ]), ['"09-Mar-2024"    "10-Mar-2024"    "11-Mar-2024"', "1     1     1", '"09-Mar-2024 22:00:00"    "10-Mar-2024 04:00:00"    "11-Mar-2024 01:00:00"', "1     1     1",
    "groupsummary: two bins would have the same name.", '"01-Jun-2024 00:00:00"    "01-Jun-2024 01:00:00"']);
});

test("timetables: text for row times is in their zone", () => {
  assert.deepEqual(lines([
    "z = 'America/New_York'; t = datetime(2024,6,1,[21;23;25;47],0,0,'TimeZone',z); TT = timetable(t,(1:4)','VariableNames',{'v'}); s = @(r) disp(TT(r,:).v');",
    "s('2024-06-01 23:00:00'), s(timerange('2024-06-01','2024-06-02')), s(timerange('2024-06-02','days')), s(withtol('2024-06-01 22:50:00',minutes(15)))",
    "s(timerange('2024-06-02',datetime(2024,6,3,'TimeZone','UTC'))), s(timerange('2024','years')), s(timerange('2024-06-02 02:00',inf)), disp(containsrange(TT,'2024-06-02 01:00:00'))",
    "TT{'2024-06-05',1} = 9; disp(TT.t(end))",
    ...["TT(timerange(datetime(2024,6,1),datetime(2024,6,2)),:)", "TT(datetime(2024,6,1),:)", "TT(withtol(datetime(2024,6,1),hours(1)),:)", "[TT; timetable(datetime(2024,6,1),1,'VariableNames',{'v'})]",
      "synchronize(TT,timetable(datetime(2024,6,1),1))", "retime(TT,datetime(2024,6,1:3)')", "timerange(datetime(2024,6,1),t(1))"].map(refused),
    refused("TT(timerange('today','tomorrow'),:)"),
  ]), ["2", "1     2", "3     4", "2", "3", "1     2     3     4", "4", "1", "05-Jun-2024 00:00:00",
    ...Array(7).fill("Cannot combine or compare a datetime array that has a time zone with one that has none: set the TimeZone of one of them."),
    "'now', 'today', 'tomorrow' and 'yesterday' for row times with a time zone are not supported in Sagebrush here: give datetime('now','TimeZone',...)."]);
});

test("retime, synchronize, TimeStep and isregular go by the clock, over daylight saving changes too", () => {
  const all = "@(R) disp(strjoin([string(R.q,'MMM-dd HH:mm')'; string(R.v)'],' '))";
  assert.deepEqual(lines([
    NY, `q = datetime(2024,3,[9;10;11],[22;4;1],10,0,'TimeZone',z); Q = timetable(q,[1;2;3],'VariableNames',{'v'}); show = ${all};`,
    "for u = {'daily','weekly','monthly','quarterly','yearly'}, show(retime(Q,u{1},'sum')), end",
    "R = retime(Q,'hourly','count'); disp([height(R) sum(R.v)]), show(R(4:6,:)), R = retime(Q,'daily','sum'); disp(R.Properties.TimeStep), show(retime(Q,'regular','sum','TimeStep',caldays(1)))",
    "S = synchronize(Q,timetable(q + hours(23),[5;6;7],'VariableNames',{'w'}),'daily','sum'); disp([S.v S.w]')",
    "k = datetime(2024,6,1,[0;1],[10;20],0,'TimeZone','Asia/Kolkata'); K = retime(timetable(k,[1;2]),'hourly','sum'); disp(K.k')",
    // (midnight skipped in Sao Paulo, a day left out in Apia, a change of half an hour on Lord Howe)
    "for p = {{2018,11,[3;5],'America/Sao_Paulo'},{2011,12,[29;31],'Pacific/Apia'},{2019,10,[5;7],'Australia/Lord_Howe'}}, c = p{1}; q = datetime(c{1:3},12,0,0,'TimeZone',c{4});",
    "  P = timetable(q,[1;2],'VariableNames',{'v'}); show(retime(P,'daily','sum')), end",
    refused("retime(P,'hourly','sum')"), refused("retime(Q,'regular','sum','TimeStep',hours(6))"), "disp(height(retime(Q,'regular','sum','TimeStep',minutes(30))))",
    "G = timetable([1;2;3],'TimeStep',caldays(1),'StartTime',a); disp(isequal(G.Time,a + caldays(0:2)')), H = timetable(G.Time,[1;2;3]); disp(H.Properties.TimeStep), disp([isregular(H,'days') isregular(H)]), disp(lag(H,1).Var1')",
  ]), ["Mar-09 00:00 1 Mar-10 00:00 2 Mar-11 00:00 3", "Mar-03 00:00 1 Mar-10 00:00 5", "Mar-01 00:00 6", "Jan-01 00:00 6", "Jan-01 00:00 6",
    "27     3", "Mar-10 01:00 0 Mar-10 03:00 0 Mar-10 04:00 1", "1d", "Mar-09 00:00 1 Mar-10 00:00 2 Mar-11 00:00 3",
    "1     2     3     0", "0     5     6     7", "01-Jun-2024 00:00:00   01-Jun-2024 01:00:00",
    "Nov-03 00:00 1 Nov-04 01:00 0 Nov-05 00:00 2", "Dec-29 00:00 1 Dec-31 00:00 2", "Oct-05 00:00 1 Oct-06 00:00 0 Oct-07 00:00 2",
    ...Array(2).fill("retime: a time step across a change of the clock that isn't a whole number of steps is not supported in Sagebrush: give the new row times, or a step of calendar days."),
    "53", "1", "1d", "1   0", "NaN     1     2"]);
});

/** [program, what it prints], all in one program */
const check = (cases: [string, string][]) =>
  assert.deepEqual(lines(cases.map((c) => c[0])), cases.flatMap((c) => c[1].trimEnd().split("\n").map((l) => l.trim())));

test("retime over a change of the clock inside its last bin, or before its first time, is refused where the bins would differ", () => {
  // (from 01:30 to 06:30 on 10 March 2024 are 4 hours: 06:30 is in the first six hours of the day, and in the second by the clock)
  const at = (h: string, more: string) => `retime(timetable(datetime(2024,3,10,${h},30,0,TimeZone='America/New_York'),[1;2]),'regular','sum',${more}).Var1'`;
  const no = "retime: a time step across a change of the clock that isn't a whole number of steps is not supported in Sagebrush: give the new row times, or a step of calendar days.";
  check([
    [refused(at("[1;6]", "TimeStep=hours(6)")), no + "\n"], [refused(at("[1;6]", "TimeStep=hours(6),IncludedEdge='right'")), no + "\n"], [refused(at("[1;7]", "TimeStep=hours(6)")), no + "\n"],
    [refused(at("[6;8]", "TimeStep=hours(6)")), no + "\n"],
    ["a = timetable(datetime(2024,3,10,1,30,0,TimeZone='America/New_York'),1,VariableNames=\"a\"); b = timetable(datetime(2024,3,10,6,30,0,TimeZone='America/New_York'),2,VariableNames=\"b\"); " + refused("synchronize(a,b,'regular','sum',TimeStep=hours(6))"), no.replace("retime", "synchronize") + "\n"],
    // (the same bins either way)
    [`disp(${at("[0;1]", "TimeStep=hours(6)")})`, "     3\n"], [`disp(${at("[1;4]", "TimeStep=hours(6)")})`, "     3\n"], [`disp(${at("[1;6]", "TimeStep=hours(1)")})`, "     1     0     0     0     2\n"],
  ]);
});

test("bins of hours that occur twice are refused by every grouped calculation, whatever it is asked for", () => {
  const t = "t = datetime(2024,11,3,[5;6],30,0,TimeZone='UTC'); t.TimeZone = 'America/New_York'; ";
  const no = (f: string) => `${f}: two bins would have the same name.\n`;
  check([
    [t + refused("groupcounts(t,'hour')"), no("groupcounts")], [t + refused("[b,g] = groupcounts(t,'hour')"), no("groupcounts")], [t + refused("groupcounts(t,'minute')"), no("groupcounts")],
    [t + refused("groupsummary([1;2],t,'hour','sum')"), no("groupsummary")], [t + refused("grouptransform([1;2],t,'hour','meancenter')"), no("grouptransform")], [t + refused("groupfilter([1;2],t,'hour',@(x) x>0)"), no("groupfilter")],
    [t + "disp(groupcounts(t,'day')); disp(groupcounts(t,'hourofday')); disp(groupcounts(t-hours(2),'hour')')", "     2\n     2\n     1     1\n"],
    ["disp(groupcounts(datetime(2024,3,10,[1;3],30,0,TimeZone='America/New_York'),'hour')')", "     1     1\n"],
  ]);
});
