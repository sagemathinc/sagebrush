import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Sys.Date() (lib/_rill/dates.py clock) returns today in the local time zone, a Date, as R does, with one stderr note
// per session in the refusal form the R corpus counts, and the session goes on; Sys.time() is still refused (a
// POSIXct, which Rill doesn't format yet). No test reads the real clock: dates.CLOCK is set to a fixed instant,
// 2026-03-16 04:00 UTC, and the time zone is set here for each run, never taken from the host.

const CLI = __dirname + "/../src/cli.js";
const FIXED = 1773633600; // 2026-03-16T04:00:00Z
const run = (tz: string, progs: string[]) => {
  const src = `import json, _rill\nimport _rill.dates as d\nd.CLOCK = lambda: ${FIXED}.0\nprogs = json.loads(${JSON.stringify(JSON.stringify(progs))})\n` +
    "print(json.dumps([[r['stdout'], r['stderr'], r['status']] for r in _rill.run_cases([(str(i), p) for i, p in enumerate(progs)])]))\n";
  const r = spawnSync(process.execPath, [CLI, "-c", src], { encoding: "utf8", timeout: 240000, maxBuffer: 16 << 20, env: { ...process.env, TZ: tz } });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout) as [string, string, number][];
};
const NOTE = /^Note: Sys\.Date\(\) reads the real clock.*not implemented in Sagebrush; the session continues\n$/;

test("Sys.Date() is today in the local time zone, a Date; one note per session; the session goes on", { timeout: 300000 }, () => {
  const progs = [
    'd <- Sys.Date(); print(d); print(class(d)); print(d + 1); print(format(d, "%A")); cat("after\\n")\n',
    "a <- Sys.Date(); b <- Sys.Date(); print(a == b); print(as.numeric(a))\n",
  ];
  const utc = run("UTC", progs);
  assert.deepEqual(utc[0][0], '[1] "2026-03-16"\n[1] "Date"\n[1] "2026-03-17"\n[1] "Monday"\nafter\n');
  assert.deepEqual(utc[1][0], "[1] TRUE\n[1] 20528\n");
  for (const [, err, status] of utc) {
    assert.equal(status, 0);
    assert.match(err, NOTE); // (once, though the second program calls it twice)
  }
  // (the same instant is still the 15th in Los Angeles, and the 16th in Tokyo)
  assert.equal(run("America/Los_Angeles", ["print(Sys.Date())\n"])[0][0], '[1] "2026-03-15"\n');
  assert.equal(run("Asia/Tokyo", ["print(Sys.Date())\n"])[0][0], '[1] "2026-03-16"\n');
});

test("Sys.time() is still refused", { timeout: 300000 }, () => {
  const [[out, err, status]] = run("UTC", ["t <- Sys.time()\n"]);
  assert.equal(out, "");
  assert.equal(status, 1);
  assert.match(err, /Sagebrush's R doesn't support Sys\.time\(\) \(a POSIXct, which Rill doesn't format yet\) yet/);
});
