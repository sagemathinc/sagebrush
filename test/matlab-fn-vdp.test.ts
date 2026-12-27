import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_fn/numeric_vdp.py: the van der Pol equation y'' - mu (1 - y^2) y' + y = 0 as a system, mu = 1 and 1000.
// The expected numbers are the equation's, worked out by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};

test("vdp1, vdp1000: the system's right-hand side, a column whatever y's shape, in y's class", () => {
  // (1 - 9)*5 - 3 = -43; 1000*(1 - 9)*5 - 3 = -40003; 1000*(1 - 1/4)*(-2) - 1/2 = -1500.5
  // (1 - (1+2i)^2)*3 - (1+2i) = (4 - 4i)*3 - 1 - 2i = 11 - 14i
  assert.equal(run([
    "disp(isequal(vdp1(0, [3; 5]), [5; -43])); disp(isequal(vdp1([], [3 5]), [5; -43]))",
    "disp(isequal(vdp1000(9, [3; 5]), [5; -40003])); disp(isequal(vdp1000(0, [0.5 -2]), [-2; -1500.5]))",
    "disp(class(vdp1(0, single([3 5])))); disp(class(vdp1000(0, single([3 5]))))",
    "disp(isequal(vdp1(0, [1+2i 3]), [3; 11-14i]))",
    "disp(isequaln(vdp1(0, [NaN 1]), [1; NaN])); disp(isequaln(vdp1(0, [Inf 0]), [0; NaN])); disp(isequal(vdp1000(0, [1e200 1]), [1; -Inf]))",
  ]), "   1\n   1\n   1\n   1\nsingle\nsingle\n   1\n   1\n   1\n   1\n");
});

test("vdp1: other arguments are refused", () => {
  const size = "vdp1: y must have two elements, the solution and its derivative.\n", kind = "vdp1: y must be a full vector of class double or single.\n";
  const bad = (y: string) => `try, vdp1(0, ${y}), catch e, disp(e.message), end`;
  assert.equal(run([...["1", "[]", "[1 2 3]"].map(bad), ...["int8([1 2])", "[true false]", "'ab'", "{1, 2}", "sparse([1 2])"].map(bad),
    "try, vdp1(0), catch e, disp(e.identifier), end"]), size.repeat(3) + kind.repeat(5) + "MATLAB:minrhs\n");
});

test("vdp1, vdp1000 with the solvers", () => {
  // (the energy balance of the equation: (y1^2 + y2^2)/2 changes by the integral of mu (1 - y1^2) y2^2)
  assert.equal(run([
    "o = odeset('RelTol', 1e-9, 'AbsTol', 1e-11);",
    "s = ode45(@vdp1, [0 7], [1; 1], o); E = @(t) sum(deval(s, t).^2)/2;",
    "w = integral(@(t) (1 - deval(s, t, 1).^2).*deval(s, t, 2).^2, 0, 7, 'RelTol', 1e-8);",
    "disp(abs(E(7) - E(0) - w) < 1e-5)",
    // (on the slow branch y1' is near y1/(1000 (1 - y1^2)), so log(y1) - y1^2/2 grows by nearly t/1000)
    "[t, y] = ode15s(@vdp1000, [0 300], [2 0]); h = @(x) log(x) - x^2/2;",
    "disp(abs(h(y(end, 1)) - h(2) - 0.3) < 1e-2)",
  ]), "   1\n   1\n");
});
