import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { assertNodeSees } from "./node-env";

// time (lib/_pytime.py over the _time builtin) and datetime (CPython 3.14's
// datetime.py, and _pydatetime.py with the C module's messages and reprs),
// compared with CPython 3.14 on glibc (S2 of the stdlib the curated PyPI
// packages need). Each case file runs under the same TZ on both sides; on a
// zone other than UTC or GMT, what is not known here is refused, checked
// apart from CPython.
const TEST = __dirname + "/../../test/";
const run = (cmd: string, args: string[], tz: string, more: Record<string, string> = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TZ: tz, ...more }, maxBuffer: 64 << 20, timeout: 120000 }).split("\n");
const sagebrush = (file: string, tz: string, more: Record<string, string> = {}) => run(process.execPath, [__dirname + "/../src/cli.js", TEST + file], tz, more);
const cpython = (file: string, tz: string, more: Record<string, string> = {}) => run("python3", [TEST + file], tz, more);
function same(file: string, tz: string) {
  const want = cpython(file, tz), got = sagebrush(file, tz);
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `${file} under TZ=${tz}, line ${i + 1}`);
}

for (const file of ["time_cases.py", "datetime_cases.py", "datetime_c_cases.py", "time_payload_cases.py"])
  test(`${file}: CPython's output under TZ=UTC`, () => same(file, "UTC"));

// (strftime_cases.py against its recorded output, not the host's python3: CPython's strftime is the host C
//  library's, so the host's glibc version changed the reference (a pretest worker's differed from GitHub's runner
//  while Sagebrush's output was the same). test/strftime_cases.golden holds each date's line with the crc32 of all
//  its 6,840 formats' results, as CPython 3.14 writes them on glibc 2.39 and 2.43 in the C locale (identical; the + rows,
//  copied as written, checked on 2.39 only); every result line is covered by its date's crc.
//  Regenerate with: TZ=UTC LC_ALL=C python3 test/strftime_cases.py | grep '^('
//  on CPython 3.14 with glibc 2.39 or later, and check the change by hand)
test("strftime_cases.py: CPython's recorded output under TZ=UTC", () => {
  const want = readFileSync(TEST + "strftime_cases.golden", "utf8").split(/\r?\n/).filter((l) => l !== "");
  const got = sagebrush("strftime_cases.py", "UTC", { LC_ALL: "C" }).filter((l) => l.startsWith("("));
  assert.equal(got.length, want.length, "one crc line per date");
  for (let i = 0; i < want.length; i++) assert.equal(got[i], want[i], `strftime_cases.py, date ${i + 1}`);
});

// (on any host zone, as glibc reads it (lib/_tzrules.py): the local times,
// tm_isdst and tm_zone, tzname, timezone, altzone and daylight, mktime with
// its kept offset, %Z of a tuple with no zone; zones with daylight saving
// north and south, Dublin's negative daylight saving, Lord_Howe's half hour,
// Kolkata's none, Troll's two hours, Apia's skipped day, Casablanca's
// Ramadan, TZ rules)
const ZONES = ["UTC", "Etc/GMT", "America/New_York", "Europe/Berlin", "Europe/Dublin", "Australia/Lord_Howe", "Asia/Kolkata", "Australia/Sydney"];
for (const tz of ZONES)
  test(`time_zone_cases.py: CPython's output under TZ=${tz}`, () => same("time_zone_cases.py", tz));
for (const tz of ["UTC", "Europe/Berlin", "America/New_York", "Europe/Dublin", "Australia/Lord_Howe"])
  test(`time_local_cases.py under TZ=${tz}: CPython's output, but strptime refuses`, () => {
    const want = cpython("time_local_cases.py", tz), got = sagebrush("time_local_cases.py", tz);
    const refused = /^(strptime|datetime strptime) /;
    assert.deepEqual(got.filter((l) => !refused.test(l)), want.filter((l) => !refused.test(l)));
    const lines = got.filter((l) => refused.test(l));
    assert.deepEqual(lines.map((l) => l.replace(/ raises NotImplementedError .*/, "")), ["strptime", "datetime strptime"]);
  });

// (tzset(): the zone read again from os.environ's TZ and TZDIR, as glibc's
// tzset reads them, not again where TZ is the one last read; then timezone,
// altzone, daylight and tzname, in time's dict too (#3991))
for (const tz of ["UTC", "", "America/New_York", "Australia/Lord_Howe", "EST5EDT,M3.2.0,M11.1.0", ":Europe/Dublin"])
  test(`time_tzset_cases.py: CPython's output under TZ=${JSON.stringify(tz)}`, () => same("time_tzset_cases.py", tz));
// (a TZ refused here, after tzset(): refused as at import, naming it, until
// a tzset() of one that is not)
test("tzset() to a TZ refused here: local times and timezone refuse, naming it; a later tzset() undoes it; nothing of the zone before is left", () => {
  const dir = mkdtempSync(tmpdir() + "/sagebrush-tzset-");
  try {
    const file = dir + "/case.py";
    writeFileSync(file, [
      "import os, time",
      "def show(label, f):",
      "    try:",
      "        print(label, '->', f())",
      "    except Exception as e:",
      "        print(label, 'raises', type(e).__name__, e)",
      "os.environ['TZ'] = 'ABC5DEF'",
      "time.tzset()",
      "show('localtime', lambda: time.localtime(0))",
      "show('timezone', lambda: time.timezone)",
      "show('in dir', lambda: 'tzname' in dir(time))",
      "os.environ['TZ'] = 'GMT+5'",
      "time.tzset()",
      "show('again', lambda: (time.localtime(0).tm_hour, time.timezone, time.tzname))",
      // (a rule read, but its local time now refused: refused whole, nothing left of the zone before)
      "os.environ['TZ'] = 'AAA0BBB,M3.2.0/2,M3.2.0/3'",
      "show('same instant tzset', time.tzset)",
      "show('same instant localtime', lambda: time.localtime(0))",
      "show('same instant timezone', lambda: time.timezone)",
      "show('same instant tzname', lambda: time.tzname)",
      "show('same instant in dir', lambda: 'tzname' in dir(time))",
    ].join("\n") + "\n");
    const same = "time: a TZ rule whose daylight saving starts and ends at the same instant";
    const why = "time: the host's time zone (TZ='ABC5DEF') is not available in Sagebrush: a TZ rule with daylight saving but without both of its rules";
    assert.deepEqual(run(process.execPath, [__dirname + "/../src/cli.js", file], "UTC"), [
      "localtime raises NotImplementedError " + why,
      "timezone raises NotImplementedError " + why,
      "in dir -> False",
      "again -> (19, 18000, ('GMT', 'GMT'))",
      "same instant tzset -> None",
      "same instant localtime raises NotImplementedError " + same,
      "same instant timezone raises NotImplementedError " + same,
      "same instant tzname raises NotImplementedError " + same,
      "same instant in dir -> False",
      "",
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
for (const tz of ["America/New_York", "Europe/Dublin", "Australia/Lord_Howe", "Antarctica/Troll", "Pacific/Apia", "Africa/Casablanca", "Asia/Kolkata",
  "EST5EDT,M3.2.0,M11.1.0", "IST-1GMT0,M10.5.0,M3.5.0/1", "<+1030>-10:30<+11>-11,M10.1.0,M4.1.0", "CEX0<-0330>-2,48/+25,M1.1.2/-1", "MCN-5JRKA,M11.3.1,M11.3.2"])
  test(`time_zone_sweep_cases.py: CPython's output under TZ=${tz}`, () => same("time_zone_sweep_cases.py", tz));

const LOCAL = /^(localtime|ctime|fromtimestamp|date\.fromtimestamp|timezone|altzone|daylight|mktime|timestamp|now type|localtime type) /;

// (in a browser, which has no zone files: the zone Intl names, from the
// pinned zone data (tzdata/), checked against Date's offset now; run under
// Node as a browser (SAGEBRUSH_TIME_NO_ZONE_FILES=1, its Intl following TZ),
// the pinned files read from the repository (SAGEBRUSH_TIME_PINNED_DIR, as the
// worker's fetch would give them), and compared with CPython reading the same
// files (TZDIR): glibc reads the pinned data as it reads its own)
const PINNED = __dirname + "/../../tzdata/zoneinfo";
const BROWSER = { SAGEBRUSH_TIME_NO_ZONE_FILES: "1", SAGEBRUSH_TIME_PINNED_DIR: PINNED };
for (const tz of ["America/New_York", "Europe/Dublin", "Australia/Lord_Howe", "Asia/Kolkata", "Pacific/Apia"])
  for (const file of ["time_zone_cases.py", "time_zone_sweep_cases.py"])
    test(`as a browser, ${file} under ${tz}: CPython's output with the pinned zone data`, () => {
      assert.deepEqual(sagebrush(file, tz, BROWSER), cpython(file, tz, { TZDIR: PINNED }));
    });
test("as a browser, in UTC: CPython's output, no zone data fetched", () => {
  assert.deepEqual(sagebrush("time_zone_cases.py", "UTC", { SAGEBRUSH_TIME_NO_ZONE_FILES: "1" }), cpython("time_zone_cases.py", "UTC"));
});
// (tzset() as a browser: a TZ set in os.environ read with the pinned zone
// data as glibc's zone files, as CPython reads them with TZDIR; TZ unset
// again, the zone Intl names, as at import)
for (const tz of ["America/New_York", "Australia/Lord_Howe"])
  test(`as a browser, time_tzset_browser_cases.py under ${tz}: CPython's output with the pinned zone data, TZ unset Intl's zone`, () => {
    const unset = /^TZ unset: /;
    const got = sagebrush("time_tzset_browser_cases.py", tz, BROWSER), want = cpython("time_tzset_browser_cases.py", tz, { TZDIR: PINNED });
    assert.deepEqual(got.filter((l) => !unset.test(l)), want.filter((l) => !unset.test(l)));
    assert.deepEqual(got.filter((l) => unset.test(l)), ["TZ unset: the zone at import: True"]);
  });
// (refused, naming the zone: no pinned data to be had, and pinned data whose
// offset now is not the browser's Date's (New York's name with UTC's file))
test("as a browser, with no pinned data or pinned data Date disagrees with: local times refuse, naming the zone", () => {
  const dir = mkdtempSync(tmpdir() + "/sagebrush-pinned-");
  try {
    mkdirSync(dir + "/America");
    copyFileSync(PINNED + "/Etc/UTC", dir + "/America/New_York");
    for (const [more, why] of [[{ SAGEBRUSH_TIME_NO_ZONE_FILES: "1" }, "the pinned zone data cannot be had here"], [{ SAGEBRUSH_TIME_NO_ZONE_FILES: "1", SAGEBRUSH_TIME_PINNED_DIR: dir }, "the pinned zone data gives it UTC offset 0 s now, the browser's Date -1"]] as const) {
      const got = sagebrush("time_tz_forms_cases.py", "America/New_York", more);
      const local = got.filter((l) => LOCAL.test(l));
      assert.equal(local.length, 19);
      for (const l of local) assert.ok(l.includes(" raises NotImplementedError time: the browser's time zone America/New_York is not available in Sagebrush: " + why), l);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// (the correctness review's CORR-09B-3: a TZ rule, or a zone file's footer, evaluated as glibc
// does from year -5,000,000 to 5,000,000 (matched to 5,880,000, where glibc's
// day count overflows); past that refused, naming the years)
for (const tz of ["EST5EDT,M3.2.0,M11.1.0", "Australia/Sydney", "<+1030>-10:30<+11>-11,M10.1.0,M4.1.0"])
  test(`time_far_cases.py under TZ=${tz}: CPython's output to year 5,000,000, refused past it`, () => {
    const want = cpython("time_far_cases.py", tz), got = sagebrush("time_far_cases.py", tz);
    const beyond = /^beyond /;
    assert.deepEqual(got.filter((l) => !beyond.test(l)), want.filter((l) => !beyond.test(l)));
    // (past the years: refused where the rule decides; a time before a zone
    // file's first transition has no rule, and is CPython's)
    const refusal = /raises NotImplementedError time: a TZ rule's daylight saving in year -?\d+, past the years matched here \(-5000000 to 5000000\)/;
    const wantFar = want.filter((l) => beyond.test(l)), far = got.filter((l) => beyond.test(l));
    assert.equal(far.length, 4);
    far.forEach((l, i) => assert.ok(l === wantFar[i] || refusal.test(l), l));
    assert.ok(refusal.test(far[0]) && refusal.test(far[1]), "year 10,000,000 refused");
  });

// (glibc's tzname after a failed mktime: refused in Sagebrush until a local
// time sets it again; the failure itself and the rest as CPython's)
test("time_tzname_after_failure_case.py under TZ=Australia/Lord_Howe: %Z refuses right after the failed mktime", () => {
  const want = cpython("time_tzname_after_failure_case.py", "Australia/Lord_Howe"), got = sagebrush("time_tzname_after_failure_case.py", "Australia/Lord_Howe");
  assert.equal(got[0], want[0]);
  assert.equal(want[0], "mktime OverflowError mktime argument out of range");
  assert.match(got[1], /^right after raises NotImplementedError time\.strftime\(\): %Z of a time tuple with no zone/);
  assert.equal(got[2], want[2]);
});

// (TZ in its forms, glibc's readings of odd ones included: a rule, a path,
// with and without ":", a name with no file (read as a rule: "Foo"), an empty
// TZ, a TZDIR, which holds anything (the correctness review's files: New York's name with
// UTC's data, UTC's name with New York's), written out as the system's or not)
for (const tz of [":America/New_York", "America/New_York", "EST5EDT,M3.2.0/2,M11.1.0/2", "/usr/share/zoneinfo/America/New_York",
  ":/usr/share/zoneinfo/America/New_York", "UTC+05", "", "Foo/Bar", ":", "XYZ", "<+05>-5", "ABC25",
  // (the correctness review's CORR-09B-1/2: an offset's digits as glibc reads them, past 9 of
  // them and past 16 bits; a quoted name ASCII only)
  "ABC0000000005", "ABC4294967301", "ABC65541", "ABC18446744073709551621", "ABC5:0000000003", "<ÉÉÉ>5", "<A_B>5", "<AB1>5"])
  test(`time_tz_forms_cases.py: CPython's output under TZ=${JSON.stringify(tz)}`, () => same("time_tz_forms_cases.py", tz));
test("time_tz_forms_cases.py under a TZDIR of its own: CPython's output", () => {
  assertNodeSees("TZDIR");
  const dir = mkdtempSync(tmpdir() + "/sagebrush-tzdir-");
  try {
    mkdirSync(dir + "/America");
    copyFileSync("/usr/share/zoneinfo/Etc/UTC", dir + "/America/New_York");
    copyFileSync("/usr/share/zoneinfo/America/New_York", dir + "/UTC");
    for (const tz of ["America/New_York", "UTC", "Etc/GMT", "", "Missing/Zone"])
      assert.deepEqual(sagebrush("time_tz_forms_cases.py", tz, { TZDIR: dir }), cpython("time_tz_forms_cases.py", tz, { TZDIR: dir }), tz);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
// (a TZ naming a special file: glibc's open or read of a FIFO would block
// (CPython's import hangs), /dev/zero reads without end; here the zone file
// is opened without blocking, fstat'ed, and anything but a regular file or a
// directory is refused at once, naming it: the hardening review's HARD-CA7-1. Only
// Sagebrush runs, with a deadline. A directory reads as glibc reads one, as
// no file: CPython's output)
test("time_tz_forms_cases.py under TZ naming a FIFO or /dev/zero: refused at once, never blocking", () => {
  const dir = mkdtempSync(tmpdir() + "/sagebrush-fifo-");
  try {
    execFileSync("mkfifo", [dir + "/zone"]);
    for (const tz of [dir + "/zone", ":" + dir + "/zone", "/dev/zero"]) {
      const got = sagebrush("time_tz_forms_cases.py", tz);
      const local = got.filter((l) => LOCAL.test(l));
      assert.equal(local.length, 19, tz);
      for (const l of local) assert.ok(l.includes(" raises NotImplementedError time: the host's time zone (TZ='" + tz + "') is not available in Sagebrush: ") && l.includes("not a regular file"), l);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("time_tz_forms_cases.py under TZ naming a directory: CPython's output", () => {
  const dir = mkdtempSync(tmpdir() + "/sagebrush-tzdir-");
  try {
    assert.deepEqual(sagebrush("time_tz_forms_cases.py", dir), cpython("time_tz_forms_cases.py", dir));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
for (const tzdir of ["/usr/share/zoneinfo", "/usr/share/zoneinfo/", ""])
  test(`time_tz_forms_cases.py under TZ=America/New_York, TZDIR=${JSON.stringify(tzdir)}: CPython's output`, () => {
    assert.deepEqual(sagebrush("time_tz_forms_cases.py", "America/New_York", { TZDIR: tzdir }), cpython("time_tz_forms_cases.py", "America/New_York", { TZDIR: tzdir }));
  });

// (TZ values glibc reads in ways not matched here: refused, naming them,
// every local time; UTC and the rest as CPython's)
for (const tz of ["ABC5DEF", "ABC5DEF,M3.2.0", "EST5EDT,M13.1.0,M11.1.0", "ABC5 ", "ABC5DEF,M3.2.0,M11.1.0x"])
  test(`time_tz_forms_cases.py under TZ=${JSON.stringify(tz)}: local times refuse, naming TZ; the rest as CPython's`, () => {
    const want = cpython("time_tz_forms_cases.py", tz), got = sagebrush("time_tz_forms_cases.py", tz);
    assert.deepEqual(got.filter((l) => !LOCAL.test(l)), want.filter((l) => !LOCAL.test(l)));
    const local = got.filter((l) => LOCAL.test(l));
    assert.equal(local.length, 19);
    for (const l of local) assert.ok(l.includes(" raises NotImplementedError time: the host's time zone (TZ=" + JSON.stringify(tz).replace(/"/g, "'") + ")"), l);
  });

// (the B2013 audit: %s with a 0 flag, struct_time's dict, mktime's C-int
// month, %z's C-int offset and the ISO year past 2**31 - 1 under UTC; a TZ
// rule whose 1970 start falls before 1970; a TZif file's time before its
// first transition and a file with no transitions but a footer)
test("time_b2013_cases.py: CPython's output under TZ=UTC", () => same("time_b2013_cases.py", "UTC"));
for (const tz of ["XST0XDT,0/-1,1/0", "XST0XDT,0/-25,1/0", "XST0XDT,0/-100,0/100", "XST0XDT,M1.1.4/-5,M1.1.4/5",
                  "XST0XDT,M1.1.3/-145,1/0", "XST3XDT,M12.5.0/30,M1.1.0", "XST-2XDT,M1.2.1/-40,J3/-10"])
  test(`time_b2013_zone_cases.py: CPython's output under TZ=${tz}`, () => same("time_b2013_zone_cases.py", tz));
test("time_b2013_zone_cases.py under TZif files it writes: CPython's output", () => {
  const dir = mkdtempSync(tmpdir() + "/sb-b2013-");
  try {
    run("python3", [TEST + "time_b2013_zone_cases.py", "--write", dir], "UTC");
    for (const name of ["before-first", "before-first-order", "all-dst", "footer-only", "footer-only-order", "footer-only-name"])
      same("time_b2013_zone_cases.py", dir + "/" + name);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
