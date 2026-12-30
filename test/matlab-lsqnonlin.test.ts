import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB's lsqnonlin (lib/_matlab_optim.py), written from MathWorks' public documentation page.  No MATLAB run was observed:
// the rows are problems whose solution is plain.

const cli = join(__dirname, "..", "src", "cli.js");

function run(name: string, src: string, flag: string, warning = "") {
  const dir = mkdtempSync(join(tmpdir(), "sb-lsq-"));
  writeFileSync(join(dir, name), src);
  const r = spawnSync(process.execPath, [cli, flag, name], { cwd: dir, encoding: "utf8" });
  assert.equal(r.stderr, warning);
  assert.equal(r.status, 0);
  return r.stdout;
}

// (by hand: 3*2 = 6 and 3 - 2 = 1; with x(1) at its bound 3/2, x(2) = 38/13)
const MATLAB = `3.000000 2.000000 1 1 [2 1] [2 2]
1.500000 2.923077 8.480769 14.2899
3.00000 0.70000 0.50000 [3 1] [3 3]
     1     2
     3     4
1.000000 0.000000
1 -2
lsqnonlin: linear and nonlinear constraints are not supported in Sagebrush (fmincon takes them).
FUN must return a numeric value.
`;
const EDGES = `1: 1 0 4 1 0 4\x20
2: refused: lsqnonlin: fun returns Inf or NaN at the initial point, so there is nothing to start from. Choose another x0.
3: refused: lsqnonlin: fun returns Inf or NaN at the initial point, so there is nothing to start from. Choose another x0.
4: refused: lsqcurvefit: fun - ydata is Inf or NaN at the initial point (x0, moved within the bounds), so there is nothing to start from. Choose another x0.
5: refused: lsqcurvefit: fun - ydata is Inf or NaN at the initial point, so there is nothing to start from. Choose another x0.
6: 1.000000 2.000000
7: 1e-10 2.000000
8: 1.000000 2.000000
9: 3.000000 [2 2 2]
10: 4.0000 10.0000 [2 2 2]
11: 0 2 lsqnonlin stopped because the Jacobian at x is undefined: a derivative there is Inf or NaN.
12: [NaN 1;NaN 1;NaN 0]
`;
const FIXED = `Warning: lsqnonlin: x(1) can't move, as its bounds are equal, so no difference can be taken: its column of the Jacobian and its multipliers are NaN. With SpecifyObjectiveGradient, fun gives them itself.
`;

test("MATLAB's lsqnonlin: the residuals' own minimum, bounds, multipliers, a given Jacobian, and what it refuses", () => {
  assert.equal(run("main.m", `
off = optimoptions('lsqnonlin', 'Display', 'off');
r = @(x) [x(1)*x(2) - 6; x(1) - x(2) - 1];
[x, rn, res, flag, out, lam, J] = lsqnonlin(r, [1 4], [], [], off);
fprintf('%.6f %.6f %d %d %s %s\\n', x, rn < 1e-12, flag, mat2str(size(res)), mat2str(size(J)));
[x, rn, ~, flag, ~, lam] = lsqnonlin(r, [1 4], [0 0], [1.5 9], off);
fprintf('%.6f %.6f %.6f %.4f\\n', x, rn, lam.upper(1));
t = (0:0.5:4)'; y = 3*exp(-0.7*t) + 0.5;
[x, rn, res] = lsqnonlin(@(c) reshape(c(1)*exp(-c(2)*t) + c(3) - y, 3, 3), [1; 1; 0], [], [], off);
fprintf('%.5f %.5f %.5f %s %s\\n', x, mat2str(size(x)), mat2str(size(res)));
x = lsqnonlin(@(c) c - [1 2; 3 4], zeros(2), [], [], [], [], [], [], [], off); disp(x)
g = optimoptions('lsqnonlin', 'Display', 'off', 'SpecifyObjectiveGradient', true);
x = lsqnonlin(@(x) deal([x(1) - 1; 2*x(2)], [1 0; 0 2]), [5 5], [], [], g); fprintf('%.6f %.6f\\n', x);
[x, ~, ~, flag] = lsqnonlin(@(x) x, 1, 2, 0, off); fprintf('%g %g\\n', x, flag);
try, lsqnonlin(r, [0 0], [], [], [1 1], 1, [], [], [], off); catch err, disp(err.message), end
try, lsqnonlin(@(x) 'a', 0, [], [], off); catch err, disp(err.message), end
`, "--matlab"), MATLAB);
});

test("lsqnonlin and lsqcurvefit: optimality at a bound, Inf and NaN, no call outside the bounds, residuals of three dimensions", () => {
  // (1: firstorderopt is max |v.*g|, v the distance to the bound; 2-5: no answer from a start that is Inf or NaN; 6-8, 12: differences
  // stay within the bounds, where they are close or equal too; 9, 10: sizes; 11: a derivative that isn't finite)
  assert.equal(run("main.m", `o = optimoptions('lsqnonlin', 'Display', 'off'); p = optimoptions('lsqcurvefit', 'Display', 'off');
show(1, @() at_bound(o, p))
show(2, @() lsqnonlin(@(x) log(x), 0, 0, 2, o))
show(3, @() lsqnonlin(@(x) x./x, 0, [], [], o))
show(4, @() lsqcurvefit(@(x, t) log(x*t), -1, 1, 3, 0, 2, p))
show(5, @() lsqcurvefit(@(x, t) x*t, 0, [1 2], [3 NaN], [], [], p))
show(6, @() sprintf('%.6f %.6f', lsqnonlin(@(x) [sqrt(1 - x(1)); x(2) - 2], [1 0], [1 -5], [1 5], o)))
show(7, @() sprintf('%.4g %.6f', lsqnonlin(@(x) [sqrt(1e-10 - x(1)); x(2) - 2], [0 0], [0 -5], [1e-10 5], o)))
show(8, @() sprintf('%.6f %.6f', lsqcurvefit(@(x, t) [sqrt(1 - x(1)); x(2)*t], [1 0], 1, [0; 2], [1 -5], [1 5], p)))
show(9, @() cube(o))
show(10, @() cube2(p))
show(11, @() undefined())
show(12, @() fixed(o))
function show(k, f)
  try, fprintf('%d: %s\\n', k, num2str(f())); catch e, fprintf('%d: refused: %s\\n', k, e.message); end
end
function s = at_bound(o, p)
  [~, ~, ~, k, out, l] = lsqnonlin(@(x) x - 3, 0, 0, 1, o); [~, ~, ~, k2, out2, l2] = lsqcurvefit(@(x, t) x*t, 0, 1, 3, 0, 1, p);
  s = sprintf('%g ', k, out.firstorderopt, l.upper, k2, out2.firstorderopt, l2.upper);
end
function s = cube(o)
  [x, ~, r] = lsqnonlin(@(x) reshape((1:8)*(x - 3), [2 2 2]), 0, [], [], o); s = sprintf('%.6f %s', x, mat2str(size(r)));
end
function s = cube2(p)
  t = reshape(1:8, [2 2 2]); [x, ~, r] = lsqcurvefit(@(x, t) x + t, zeros(2, 2, 2), t, 3*t, [], [], p); s = sprintf('%.4f %.4f %s', x(2, 1, 1), x(1, 1, 2), mat2str(size(r)));
end
function s = undefined()
  g = optimoptions('lsqnonlin', 'SpecifyObjectiveGradient', true, 'Display', 'off');
  [x, ~, ~, k, out] = lsqnonlin(@(x) deal(x - 1, Inf), 0, [], [], g); s = sprintf('%g %d %s', x, k, strtrim(out.message));
end
function s = fixed(o)
  [~, ~, ~, ~, ~, l, J] = lsqnonlin(@(x) [x(1) + x(2) - 3; x(2) - 5], [1 0], [1 -5], [1 5], o); s = mat2str([J; l.upper'], 4);
end
`, "--matlab", FIXED), EDGES);
});

const STARTS = `0.2500 1 1
0.2500 1 1
3.000 0.250 1 1
4.0000 -1.5000 1
2.000 0.600 0.250 1
lsqnonlin: FUN must return at least one residual.
lsqnonlin: a problem structure is not supported in Sagebrush: give fun, x0, lb, ub and options one by one.
Not enough input arguments.
`;

test("lsqnonlin: starts that are far too large, functions whose values are single, no residuals, and a problem structure", () => {
  // (the data are values of the models themselves, so the coefficients are known and the least sum of squares is 0)
  assert.equal(run("main.m", `
off = optimoptions('lsqnonlin', 'Display', 'off'); t = (0:9)'; y = exp(0.25*t);
for s = [1.8 3.5]
  [c, rn, ~, flag] = lsqnonlin(@(c) exp(c*t) - y, s, [], [], off); fprintf('%.4f %d %d\\n', c, rn < 1e-8, flag);
end
[c, rn, ~, flag] = lsqnonlin(@(c) c(1)*exp(c(2)*t) - 3*y, [1; 2.2], [], [], off); fprintf('%.3f %.3f %d %d\\n', c, rn < 1e-8, flag);
[x, ~, ~, flag] = lsqnonlin(@(x) single([x(1) - 4; 2*x(2) + 3]), [9 7], [], [], off); fprintf('%.4f %.4f %d\\n', x, flag > 0);
u = (0:0.5:5)'; z = single(2*exp(-0.6*u) + 0.25);
[c, ~, ~, flag] = lsqnonlin(@(c) c(1)*exp(-c(2)*u) + c(3) - z, [1 1 0], [], [], off); fprintf('%.3f %.3f %.3f %d\\n', c, flag > 0);
C = {{@(x) [], 1, [], [], off}, {struct('objective', @(x) x - 1, 'x0', 0, 'solver', 'lsqnonlin', 'options', off)}, {@(x) x}};
for k = 1:numel(C), try, lsqnonlin(C{k}{:}); disp('taken'), catch err, disp(err.message), end, end
`, "--matlab"), STARTS);
});
