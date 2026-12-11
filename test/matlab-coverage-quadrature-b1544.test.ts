import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B1544: integral, integral2 and quadgk against the R2026b pages' contracts and exact
// integrals (a waypoint near a limit, limits near realmax, a Gaussian tail beyond the
// waypoints of the full line, integral2's iterated inner errors, and option checks).

const run = (code: string, env: Record<string, string> = {}) => {
  const d = mkdtempSync(join(tmpdir(), "sb-cov-"));
  try {
    return execFileSync(process.execPath, [__dirname + "/../src/cli.js", "--matlab", "-c", code],
      { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};
// (the CLI's notes of the figures it draws are not MATLAB's output)
const lines = (s: string) => s.split("\n").map((l) => l.trimEnd()).filter((l) => l.trim() !== "" && !/^(Plot: |Saved |\(figures are removed )/.test(l.trim()));

const num = (s: string) => Number(s);

test("quadgk and integral: a waypoint within 1e-18 of a limit keeps its interval's integral (B1544 P1 1)", () => {
  const out = lines(run([
    "[q, e] = quadgk(@(x)((x>0)&(x<1e-18))./1e-18, 0, 1, Waypoints=1e-18); fprintf('%.15g %d\\n', q, e < 1e-6);",
    "q = integral(@(x)[((x>0)&(x<1e-18))./1e-18, x], 0, 1, Waypoints=1e-18, ArrayValued=true); fprintf('%.15g ', q); fprintf('\\n');",
    "fprintf('%.15g\\n', integral(@(x)abs(x-0.3), 1, 0, Waypoints=0.3));",
  ].join("\n")));
  assert.equal(out.length, 3, out.join("\n"));
  assert.ok(Math.abs(num(out[0].split(" ")[0]) - 1) < 1e-9, out[0]);
  assert.equal(out[0].split(" ")[1], "1");
  const [c1, c2] = out[1].split(" ").map(num);
  assert.ok(Math.abs(c1 - 1) < 1e-9 && Math.abs(c2 - 0.5) < 1e-12, out[1]);
  assert.ok(Math.abs(num(out[2]) + 0.29) < 1e-12, out[2]);
});

test("quadgk: limits near realmax do not overflow the interval's midpoint (B1544 P1 2)", () => {
  const out = lines(run("[q, e] = quadgk(@(x)(x<1.3e308)./1e308, 1e308, 1.2e308); fprintf('%.15g %.3g\\n', q, e);"));
  assert.ok(Math.abs(num(out[0].split(" ")[0]) - 0.2) < 1e-9, out.join("\n"));
});

test("quadgk on (-Inf, Inf) with waypoints: the Gaussian's tails beyond them are integrated, the bound honest (B1544 P1 3)", () => {
  const out = lines(run([
    "[q, e] = quadgk(@(x)exp(-(x-100).^2), -Inf, Inf, Waypoints=[97 100 103]); fprintf('%.16g %.3g\\n', q, e);",
    "[q, e] = quadgk(@(x)exp(-(x+100).^2), -Inf, Inf, Waypoints=[-103 -100 -97]); fprintf('%.16g %.3g\\n', q, e);",
    "fprintf('%.16g\\n', integral(@(x)exp(-x), 0, Inf, Waypoints=[1 5]), integral(@(x)exp(x), -Inf, 0, Waypoints=[-3 -1]));",
  ].join("\n")));
  for (const l of out.slice(0, 2)) {
    const [q, e] = l.split(" ").map(num);
    const err = Math.abs(q - Math.sqrt(Math.PI));
    assert.ok(err < 1e-9 && err <= Math.max(e, 1e-12) * 10, l);
  }
  assert.ok(Math.abs(num(out[2]) - 1) < 1e-9 && Math.abs(num(out[3]) - 1) < 1e-9, out.join("\n"));
});

test("integral2 'iterated': the inner integrals' errors, over the outer range, stay within AbsoluteTolerance (B1544 P1 4)", () => {
  const out = lines(run(
    "fprintf('%.16g\\n', integral2(@(x,y)(abs(y-.32)+0*x)./1e4, 0, 1e4, 0, 1, Method=\"iterated\", AbsoluteTolerance=1e-10, RelativeTolerance=0));"));
  assert.ok(Math.abs(num(out[0]) - 0.2824) <= 1e-10, out.join("\n"));
});

test("integral, quadgk and integral2: a waypoint matrix, a flag of 2 and an int8 limit are refused; an empty array value is integrated (B1544 P2 7-10)", () => {
  const out = lines(run([
    "try, integral(@(x)x, 0, 1, Waypoints=[.25 .5; .75 .9]), catch e, disp(e.message), end",
    "try, quadgk(@(x)x, 0, 1, Waypoints=[.25 .5; .75 .9]), catch e, disp(e.message), end",
    "try, integral(@(x)x, 0, 1, ArrayValued=2), catch e, disp(e.message), end",
    "try, integral(@(x)x, 0, 1, Vectorized=2), catch e, disp(e.message), end",
    "try, integral2(@(x,y)x.*y, int8(0), 1, 0, 1), catch e, disp(e.message), end",
    "q = integral(@(x)zeros(0,2), 0, 1, ArrayValued=true); fprintf('%d %d %s\\n', size(q), class(q));",
    "fprintf('%.15g ', integral(@(x)x, 0, 1, Waypoints=[.25; .5]), integral(@(x)x, 0, 1, Waypoints=[]), integral(@(x)x, 0, 1, ArrayValued=true, Vectorized=false)); fprintf('\\n');",
  ].join("\n")));
  assert.deepEqual(out, [
    "integral: Waypoints must be a vector of numbers.",
    "quadgk: Waypoints must be a vector of numbers.",
    "integral: ArrayValued must be true or false (1 or 0).",
    "integral: Vectorized must be true or false (1 or 0).",
    "integral2: the bounds of integration must be of class double or single.",
    "0 2 double",
    "0.5 0.5 0.5",
  ]);
});
