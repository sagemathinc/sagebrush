import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/time_calendar.py: time of calendar durations. The expected values are the times the inputs are made of.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};

test("time: the hours, minutes and seconds alone, as a duration", () => {
  assert.equal(run([
    "t = time(calendarDuration(3, 2, 11, 5, 20, 7.5)); disp(class(t)); disp(t)",
    "disp(seconds(t) == 5*3600 + 20*60 + 7.5)",
    "disp(time(caldays(2) + hours(50)))", // (hours don't carry into days)
    "disp(time(-(caldays(2) + minutes(90))))",
    "z = time(-caldays(3)); disp(hours(z)); disp(1/hours(z))", // (0, not -0)
  ]), "duration\n   05:20:07\n   1\n   50:00:00\n   -01:30:00\n     0\n   Inf\n");
});

test("time: the size of the input", () => {
  assert.equal(run([
    "d = [caldays(1) + hours(1), calmonths(2); calyears(1) + hours(3), caldays(5) + seconds(6)];",
    "disp(hours(time(d(:, 1)))'); disp(seconds(time(d)))",
    "disp(size(time(d(1, :)))); disp(size(time(reshape(caldays(1:8), 2, 2, 2))))",
    "e = time(caldays(zeros(0, 3))); disp(class(e)); disp(size(e))",
    "n = 200000; t = time(caldays(1:n) + seconds(1:n)); disp(isequal(seconds(t), 1:n))",
  ]), "     1     3\n        3600           0\n       10800           6\n     1     2\n     2     2     2\nduration\n     0     3\n   1\n");
});

test("time: refusals", () => {
  const bad = ["caldays([1 NaN])", "caldays(Inf)", "5", "single(5)", "int8(5)", "1i", "hours(5)", "datetime(2021, 3, 4)", "'time'"];
  const out = run([...bad.map((x) => `try, time(${x}), catch e, disp(e.message), end`),
    "try, time(), catch e, disp(e.identifier), end",
    "try, time(caldays(1), 2), catch, disp('two inputs'), end",
    "try, [a, b] = time(caldays(1)), catch, disp('two outputs'), end"]);
  const nan = "time: calendar durations that are NaN or infinite are not supported in Sagebrush yet.\n";
  assert.equal(out, nan.repeat(2) + "time: the input must be a calendarDuration array.\n".repeat(7)
    + "MATLAB:minrhs\ntwo inputs\ntwo outputs\n");
});
