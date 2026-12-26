import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Audit B1544: integral, integral2 and quadgk against the R2026b pages' contracts and exact
// integrals (limits near realmax, waypoints under the one change of variable, integral2's
// iterated inner errors, and option checks).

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

test("quadgk: limits near realmax do not overflow the interval's midpoint (B1544 P1 2)", () => {
  const out = lines(run("[q, e] = quadgk(@(x)(x<1.3e308)./1e308, 1e308, 1.2e308); fprintf('%.15g %.3g\\n', q, e);"));
  assert.ok(Math.abs(num(out[0].split(" ")[0]) - 0.2) < 1e-9, out.join("\n"));
});

test("quadgk: one change of variable over the whole interval, the waypoints its images: a far waypoint, waypoints wide of the mass, many waypoints (Codex round 1 on #16552, items 1, 2, 7)", () => {
  const out = lines(run([
    "fprintf('%.16g\\n', quadgk(@(x)exp(-x.^2), -Inf, Inf, Waypoints=100));",
    "fprintf('%.16g\\n', quadgk(@(x)exp(-x.^2), -Inf, Inf, Waypoints=[-1e4 1e4]));",
    "fprintf('%.16g\\n', quadgk(@(x)exp(-x), 0, Inf, Waypoints=1e8));",
    "tic; q = quadgk(@(x)x, 0, 1, Waypoints=(1:999)./1000); t = toc; fprintf('%.16g %d\\n', q, t < 0.5);",
    "fprintf('%.16g\\n', integral(@(x)exp(-x), 0, Inf, Waypoints=[1 5]), integral(@(x)exp(x), -Inf, 0, Waypoints=[-3 -1]));",
    "fprintf('%.15g\\n', integral(@(x)abs(x-0.3), 1, 0, Waypoints=0.3));",
  ].join("\n")));
  assert.equal(out.length, 7, out.join("\n"));
  for (const l of out.slice(0, 2)) assert.ok(Math.abs(num(l) - Math.sqrt(Math.PI)) < 1e-9, out.join("\n"));
  assert.ok(Math.abs(num(out[2]) - 1) < 1e-12, out.join("\n"));
  const [q, fast] = out[3].split(" ");
  assert.ok(Math.abs(num(q) - 0.5) < 1e-14 && fast === "1", out[3]);
  assert.ok(Math.abs(num(out[4]) - 1) < 1e-9 && Math.abs(num(out[5]) - 1) < 1e-9, out.join("\n"));
  assert.ok(Math.abs(num(out[6]) + 0.29) < 1e-12, out[6]);
});

test("quadgk: wide finite intervals near realmax: the derivative and the weighted sums do not overflow (Codex round 1 on #16552, items 3, 4)", () => {
  const out = lines(run([
    "fprintf('%.17g\\n', quadgk(@(x)ones(size(x))./1e308, 0, 1.4e308));",
    "[q, e] = quadgk(@(x)ones(size(x)), -4e307, 4e307); fprintf('%.17g %d\\n', q, isfinite(e));",
  ].join("\n")));
  assert.equal(out.length, 2, out.join("\n"));
  assert.ok(Math.abs(num(out[0]) - 1.4) < 1e-12, out[0]);
  const [q, fin] = out[1].split(" ");
  assert.ok(Math.abs(num(q) / 8e307 - 1) < 1e-12 && fin === "1", out[1]);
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

test("quad: values at the ends of the double range, the evaluation limit there, and the counts for tol = 0", () => {
  const out = lines(run([
    // (exact: 2^1023/12; 2^-54; (1-cos(7))/7)
    "[q, n] = quad(@(x) 2^1023*(1-x.*(1-x).*(2.5+6*x)), 0, 1); fprintf('%.15g %d\\n', q/2^1019, n);",
    "[q, n] = quad(@(x) 2^(-1074)*((x<2^1019)+(x<=2^1019)), 0, 2^1022, 1e-24); fprintf('%.6f %d\\n', q*2^54, n);",
    "[q, n] = quad(@(x) 2^1023*sin(7*x), 0, 1, 1e300); fprintf('%.10f %d\\n', q/2^1023, n < 5000);",
    // (each part of complex values by itself; a sum of the intervals that overflows only on the way)
    "q = quad(@(x) 2^1016+3e-323i+0*x, 0, 1); fprintf('%d %d\\n', real(q) == 2^1016, imag(q) == 3e-323);",
    "q = quad(@(x) 1+2^-1074*1i*(x==2^998), 0, 2^1000); fprintf('%.12f\\n', imag(q)*2^74*45/16);",
    "q = quad(@(x) realmax*sin(x), 0, 5, 1e300); fprintf('%.6f\\n', q/realmax);",
    "q = quad(@(x) realmax*sin(x)+2.4e-320i, 0, 5, 1e300); fprintf('%.6f %.3g\\n', real(q)/realmax, imag(q));",
    "q = quad(@(x) (0.8*realmax)*(1+1i)+0*x, 0, 1); fprintf('%.6f %.6f\\n', real(q)/realmax, imag(q)/realmax);",
    "lastwarn(''); [q, n] = quad(@(x) 2^1022*(1.9+0.05*sin(1e5*x)), 0, 1, 1); fprintf('%d %d %d\\n', abs(q/2^1022 - 1.9) < 0.05, n, contains(lastwarn, 'evaluations'));",
    "lastwarn(''); [q, n] = quad(@(x) exp(x), 0, 1, 0); fprintf('%.14f %d %d\\n', q, n, isempty(lastwarn));",
    "lastwarn(''); [q, n] = quad(@(x) exp(1.5*x), -0.5, 1, 0); fprintf('%.14f %d %d\\n', q, n, isempty(lastwarn));",
  ].join("\n")));
  assert.deepEqual(out.filter((l) => !l.startsWith("Warning")), [
    // (two evaluations more for the first, where quad looks at two more points of a wide interval before it accepts it;
    // the second, a step at the midpoint of an interval, is halved until each part meets the tolerance, here 2e-8 of q)
    "1.33333333333333 7", "1.000000 307", ((1 - Math.cos(7)) / 7).toFixed(10) + " 1", "1 1", "1.000000000000", (1 - Math.cos(5)).toFixed(6), (1 - Math.cos(5)).toFixed(6) + " 1.2e-319", "0.800000 0.800000", "1 10001 1",
    ((Math.E - 1)).toFixed(14) + " 4097 1", ((Math.exp(1.5) - Math.exp(-0.75)) / 1.5).toFixed(14) + " 8193 1",
  ]);
});
