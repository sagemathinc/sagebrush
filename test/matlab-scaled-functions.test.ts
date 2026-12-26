import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// expm and funm of matrices with entries of very different sizes, or whose results overflow; gradient and del2 of data and
// steps next to the largest double; and optimset's older names of the Optimization Toolbox solvers' options.  The values of
// expm are from its Taylor series in 120 digits.
const cli = join(__dirname, "..", "src", "cli.js");

/** rows of statements and a condition that is true after them; the functions stand at the file's end */
function checks(rows: [string, string][], functions = "") {
  const dir = mkdtempSync(join(tmpdir(), "sb-scaled-"));
  try {
    writeFileSync(join(dir, "main.m"), "near = @(A, B, t) all(all((A == B) | abs(A - B) <= t * abs(B)));\n" + rows.map(([s, c], i) =>
      `try, ${s}\nr = ${c}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('row ${i}: ${(s + c).replace(/'/g, "''")}'), end`).join("\n") + "\n" + functions);
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, "", ""]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("expm of a matrix with entries of very different sizes", () => {
  checks([
    ["E = expm([1 1e16;1e-16 2]);", "near(E, [4.8492054642475107 54754968830116925; 5.4754968830116924e-16 10.324702347259203], 1e-12)"],
    ["E = expm([1i 1e12;1e-12 2]);", "near(E, [1.5377073517276107+1.4420672201188328i 3379673170184.1311+1234580425858.5194i; 3.3796731701841311e-12+1.2345804258585194e-12i 9.5316341179543922+0.53155490165174042i], 1e-12)"],
    // (the same matrix in other units: D A inv(D), whose exponential is D expm(A) inv(D), D diagonal)
    ["A = [1 2 0;-1 0 3;2 1 1]; d = 2 .^ [0 30 -25]; Q = d' * (1 ./ d); E = expm(Q .* A);", "near(E, Q .* expm(A), 1e-11)"],
    // (nothing leads back from the large block)
    ["A = [1 2 1e13;2 1 -1e14;0 0 1]; E = expm(A);", "near(E(1:2, 1:2), expm([1 2;2 1]), 1e-12) && abs(E(3, 3) - exp(1)) < 1e-13"],
    // (well scaled: as before)
    ["E = expm([1 2;3 4]);", "near(E, [51.968956198705 74.736564567003; 112.104846850505 164.073803049210], 1e-12)"],
  ]);
});

test("the zeros of expm and funm stay zeros where the diagonal overflows", () => {
  checks([
    ["", "isequal(expm([1000 1;0 1]), [Inf Inf;0 exp(1)])"],
    ["", "isequal(expm([1 0;1 1000]), [exp(1) 0;Inf Inf])"],
    ["E = expm([1000 1 0;1 1000 0;0 0 1]);", "isequal(E(1:2, :), [Inf Inf 0;Inf Inf 0]) && isequal(E(3, 1:2), [0 0]) && abs(E(3, 3) - exp(1)) < 1e-11"],
    ["", "isequal(funm([1e200 0;0 1], @exp), [Inf 0;0 exp(1)])"],
    ["", "isequal(funm([1000 0;0 1], @cosh), [Inf 0;0 cosh(1)])"],
    ["", "isequal(funm([1000 0;0 1], @(x) exp(x)), [Inf 0;0 exp(1)])"],
    ["F = funm([-1 0;0 4], @log);", "isequal(F, [log(-1) 0;0 log(4)])"],
    ["F = funm(single([2 0;0 4]), @sin);", "isa(F, 'single') && isequal(F, single([sin(2) 0;0 sin(4)]))"],
    ["F = funm([3 0;0 2], @(x) 1i * x);", "isequal(F, [3i 0;0 2i])"],
    ["[F, flag] = funm(zeros(2), @cos);", "isequal(F, eye(2)) && flag == 0"],
  ]);
});

test("gradient and del2 where a difference of the data passes the largest double", () => {
  checks([
    ["x = [-1e308 1e308];", "isequal(gradient(x, x), [1 1])"],
    ["", "isequal(gradient([-1.5e308 1.5e308], 2), [1.5e308 1.5e308])"],
    ["", "isequal(gradient([-1.5e308; 1.5e308], 2), [1.5e308; 1.5e308])"],
    ["x = [-1e308 1e308 0];", "isequal(del2(x, x), [0 0 0])"],
    ["d = del2([-1e308 1e308 -1e308 1e308], 4);", "near(d, [-1.875e307 -6.25e306 6.25e306 1.875e307], 1e-14)"],
    // (a slope that is itself past it, and data with an Inf, as before)
    ["", "isequal(gradient([-1e308 1e308]), [Inf Inf])"],
    ["", "isequal(gradient([1 Inf 3 4]), [Inf 1 -Inf 1])"],
  ]);
});

test("optimset takes GradObj, Jacobian, TolCon and Algorithm for the Optimization Toolbox solvers", () => {
  const off = "'Display', 'off'";
  checks([
    [`[x, f, flag] = fminunc(@slope, [1; 1], optimset('GradObj', 'on', ${off}));`, "norm(x - [3; -1]) < 1e-6 && f < 1e-10 && flag == 1"],
    [`x = fsolve(@jac, 1, optimset('Jacobian', 'on', ${off}));`, "abs(x - sqrt(2)) < 1e-9"],
    [`x = fsolve(@(x) x^2 - 2, 1, optimset('Jacobian', 'off', ${off}));`, "abs(x - sqrt(2)) < 1e-9"],
    [`x = lsqcurvefit(@line, [1; 1], (0:3)', [2; 3; 4; 5], [], [], optimset('Jacobian', 'on', ${off}));`, "norm(x - [1; 2]) < 1e-6"],
    [`x = linprog([-1 -1], [1 2;3 1], [4; 6], [], [], [0 0], [], optimset('TolCon', 1e-8, 'Algorithm', 'interior-point', ${off}));`, "norm(x - [1.6; 1.2]) < 1e-9"],
    // (a solver that has no use for one, a solution as without it)
    [`x = fminsearch(@(x) (x - 1)^2, 0, optimset('GradObj', 'on', 'TolX', 1e-8, 'TolFun', 1e-8));`, "abs(x - 1) < 1e-7"],
    ["o = optimset('gradobj', 'ON');", "isequal(optimget(o, 'GradObj'), 'on') && isequal(optimget(o, 'Jacobian', 7), 7)"],
    ["o = optimset(optimset('GradObj', 'on'), optimset('TolX', 1));", "isequal(o.GradObj, 'on') && o.TolX == 1"],
    ["", "numel(fieldnames(optimset())) == 8 && ~isfield(optimset('TolX', 1), 'GradObj')"],
    ["m = ''; try, optimset('GradObj', 'yes'); catch e, m = e.message; end", "contains(m, 'must be ''on'' or ''off''')"],
    ["m = ''; try, optimset('Hessian', 'on'); catch e, m = e.identifier; end", "isequal(m, 'MATLAB:optimset:InvalidParamNameWithLink')"],
  ], `function [f, g] = slope(x)
f = (x(1) - 3)^2 + 2 * (x(2) + 1)^2; g = [2 * (x(1) - 3); 4 * (x(2) + 1)];
if nargout < 2, error('called for the value alone'), end
end
function [f, J] = jac(x)
f = x^2 - 2; J = 2 * x;
if nargout < 2, error('called for the value alone'), end
end
function [f, J] = line(p, t)
f = p(1) * t + p(2); J = [t ones(size(t))];
end
`);
});
