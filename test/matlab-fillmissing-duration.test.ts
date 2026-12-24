import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// fillmissing with datetime or duration sample points: MaxGap is then a duration (MathWorks' fillmissing page).
const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-fillmissing-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n"));
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("fillmissing reads a duration MaxGap against duration sample points (the Specify Maximum Gap example)", () => {
  assert.equal(run([
    "t = seconds([2 4 8 17 98 134 256 311 1001]);",
    "A = [1 3 23 NaN NaN NaN 100 NaN 233];",
    "F = fillmissing(A,'linear','SamplePoints',t,'MaxGap',seconds(250)); disp(mat2str(F,6))",
    "disp(mat2str(fillmissing([1 NaN 3],'linear','SamplePoints',seconds([0 1 2]),'MaxGap',seconds(5))))",
  ]), "[1 3 23 25.7944 50.9435 62.121 100 NaN 233]\n[1 2 3]\n");
});

test("fillmissing reads a duration MaxGap against datetime sample points", () => {
  assert.equal(run([
    "d = datetime(2026,1,[1 2 5]);",
    "disp(mat2str(fillmissing([1 NaN 5],'linear','SamplePoints',d,'MaxGap',days(2))))",
    "disp(mat2str(fillmissing([1 NaN 5],'linear','SamplePoints',d,'MaxGap',days(5))))",
  ]), "[1 NaN 5]\n[1 2 5]\n");
});

test("fillmissing refuses a MaxGap whose type does not match the sample points", () => {
  const msg = "MaxGap must be a duration when the sample points are datetime or duration values, and numeric otherwise.\n";
  assert.equal(run([
    "try, fillmissing([1 NaN 3],'linear','SamplePoints',[0 1 2],'MaxGap',seconds(5)), catch e, disp(e.message), end",
    "try, fillmissing([1 NaN 3],'linear','SamplePoints',seconds([0 1 2]),'MaxGap',5), catch e, disp(e.message), end",
    "try, fillmissing([1 NaN 3],'linear','MaxGap',seconds(5)), catch e, disp(e.message), end",
    "try, fillmissing([1 NaN 3],'linear','MaxGap',caldays(5)), catch e, disp(e.message), end",
  ]), msg + msg + msg + "fillmissing: a calendarDuration MaxGap is not supported in Sagebrush.\n");
});

test("fillmissing measures a run at either end from the nearest sample points; a single one there is 0", () => {
  assert.equal(run([
    "disp(mat2str(fillmissing([NaN NaN 3 4 NaN NaN],'linear','SamplePoints',seconds(1:6),'MaxGap',seconds(1))))",
    "disp(mat2str(fillmissing([NaN NaN 3 4 NaN NaN],'linear','SamplePoints',1:6,'MaxGap',1)))",
    "disp(mat2str(fillmissing([NaN NaN 3 4 NaN NaN],'linear','SamplePoints',1:6,'MaxGap',2)))",
    "disp(mat2str(fillmissing([NaN 2 3 4 5 NaN],'linear','MaxGap',0.5)))",
    "disp(mat2str(fillmissing([NaN NaN 3 4 5 NaN NaN NaN],'linear','MaxGap',2)))",
  ]), "[NaN NaN 3 4 NaN NaN]\n[NaN NaN 3 4 NaN NaN]\n[1 2 3 4 5 6]\n[1 2 3 4 5 6]\n[1 2 3 4 5 NaN NaN NaN]\n");
});

test("fillmissing requires vector sample points, numeric or timed", () => {
  const msg = "SamplePoints must be a numeric, datetime or duration vector.\n";
  assert.equal(run([
    "try, fillmissing([1 NaN NaN 4],'linear','SamplePoints',seconds([1 3;2 4]),'MaxGap',seconds(3)), catch e, disp(e.message), end",
    "try, fillmissing([1 NaN NaN 4],'linear','SamplePoints',[1 3;2 4],'MaxGap',3), catch e, disp(e.message), end",
    "disp(mat2str(fillmissing([1 NaN NaN 4],'linear','SamplePoints',[1;2;3;4])))",
  ]), msg + msg + "[1 2 3 4]\n");
});
