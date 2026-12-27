import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// logm and sqrtm beside a double negative eigenvalue (audit B4389, item 4), lsqcurvefit with large data and fminunc from
// a steep start (B4386, items 8 and 9). Expected values: exact arithmetic, as each row says.

const cli = join(__dirname, "..", "src", "cli.js");

function rows(lines: string[]): number[][] {
  const dir = mkdtempSync(join(tmpdir(), "sb-matfit-"));
  writeFileSync(join(dir, "main.m"), "warning('off', 'all')\n" + lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim().split("\n").map((l) => l.trim().split(" ").map(Number));
}
const print = (...e: string[]) => `fprintf('%.17g ', ${e.join(", ")}); fprintf('\\n')`;
const near = (got: number, want: number, tol: number) => assert.ok(Math.abs(got - want) <= tol, `${got} for ${want}`);

test("logm and sqrtm: an eigenvalue apart from a double -1 isn't moved by it", () => {
  const [a, b, c] = rows([
    // (the second index is a part of its own: its eigenvalue -eps is exact, log(eps) the real part of its logarithm)
    "A = [0 0 1; 0 -eps 0; -1 1 -2]; L = logm(A); X = sqrtm(A);",
    print("real(L(2, 2)) - log(eps)", "imag(X(2, 2)) - 2^-26", "norm(expm(L) - A)", "norm(X * X - A)"),
    // (the double -1 stands alone: its square root has the entry i/2, its logarithm pi i)
    "A = [0 0 1; 0 -1-2^(-14)*1i 0; -1 1 -2]; L = logm(A); X = sqrtm(A); " + print("imag(X(1, 1))", "imag(L(1, 1))", "norm(X * X - A)"),
    // (random matrices of two parts, their indices mixed)
    "rng(3); w = zeros(1, 4);",
    "for k = 1:20\n n = 3 + mod(k, 5); a = 1 + mod(k, n - 1); A = zeros(n); A(1:a, 1:a) = randn(a); A(a+1:n, a+1:n) = randn(n - a);",
    " if mod(k, 3), A(1:a, a+1:n) = randn(a, n - a); end",
    " if mod(k, 2), A = A + 1i * randn(n) .* (A ~= 0); end",
    " p = randperm(n); A = A(p, p); L = logm(A); X = sqrtm(A); S = funm(A, @sin); C = funm(A, @cos); c = cond(X) + norm(L);",
    " w = max(w, [norm(expm(L) - A) / norm(A), norm(X * X - A) / norm(A), norm(S * S + C * C - eye(n)) / (norm(S)^2 + norm(C)^2), norm(expm(0.5 * L) - X) / norm(X)] / c);",
    "end", print("w"),
  ]);
  near(a[0], 0, 1e-14); near(a[1], 0, 1e-20); near(a[2], 0, 1e-11); near(a[3], 0, 1e-12);
  near(b[0], 0.5, 1e-6); near(b[1], Math.PI, 1e-6); near(b[2], 0, 1e-6);
  for (const e of c) near(e, 0, 1e-13);
});

test("lsqcurvefit fits a line through large data, whose constant term a small difference step can't see", () => {
  const lines: string[] = [];
  const fits: [t: string, y: string, b: number[]][] = [
    ["[0 1e8 2e8]", "2 * t", [0, 2]], ["[0 1e8 2e8]", "2 * t + 3", [3, 2]], ["[1e9 2e9 3e9]", "2 * t + 3", [3, 2]],
    // (days as datenum counts them)
    ["738000 + (0:5)", "2 * t + 3", [3, 2]], ["738000 + (0:5)", "0.5 * t - 368000", [-368000, 0.5]],
  ];
  for (const [t, y] of fits) {
    lines.push(`t = ${t}; y = ${y}; [b, rn, ~, fl] = lsqcurvefit(@(b, t) b(1) + b(2) * t, [0 0], t, y, [], [], optimoptions('lsqcurvefit', 'Display', 'off'));`);
    lines.push(print("max(abs(b(1) + b(2) * t - y)) / max(abs(y))", "b(2)", "fl"));
  }
  const out = rows(lines);
  fits.forEach(([, , b], k) => { near(out[k][0], 0, 1e-12); near(out[k][1], b[1], 3e-8); assert.ok(out[k][2] > 0); });
});

test("fminunc doesn't call a point a minimum because the start was steep", () => {
  const f = "optimoptions('fminunc', 'Display', 'off', 'MaxFunctionEvaluations', 1000)";
  const out = rows([
    // (minima: x = 0, f = 1; x = 0, f = 1; x = 2, f = 0; exp(x) + exp(-2 x) at log(2)/3)
    ["exp(x) - x", "15"], ["cosh(x)", "20"], ["1e6 * (x - 2)^2", "1e4"], ["exp(x) + exp(-2 * x)", "-8"],
  ].map(([g, x]) => `[x, f, fl] = fminunc(@(x) ${g}, ${x}, ${f}); ` + print("x", "f", "fl")));
  const want = [[0, 1], [0, 1], [2, 0], [Math.log(2) / 3, 2 ** (1 / 3) + 2 ** (-2 / 3)]];
  want.forEach(([x, v], k) => { near(out[k][0], x, 5e-3); near(out[k][1], v, 1e-5); assert.ok(out[k][2] > 0, `flag ${out[k][2]}`); });
});

test("lsqcurvefit and fsolve: values of very different sizes, columns that rounding hides, and the limit of evaluations", () => {
  const quiet = (more = "") => `optimoptions('lsqcurvefit', 'Display', 'off'${more})`;
  const lsq = (f: string, x0: string, t: string, y: string, more = "") =>
    `[b, rn, ~, fl, o] = lsqcurvefit(${f}, ${x0}, ${t}, ${y}, [], [], ${quiet(more)}); ` + print("b(1)", "b(end)", "rn", "fl", "o.funcCount");
  const out = rows([
    // (b - 100 b^2 = 0.002 at (1 - sqrt(0.2)) / 200; a large constant beside it hides nothing of it)
    lsq("@(b, t) [1e8; b - 100 * b^2]", "0", "0", "[1e8; .002]"),
    // (exp(-2000 x) = 1/5)
    "[x, F, fl] = fsolve(@(x) [1e9 * (x(1) - .5); .002 - .01 * exp(-2000 * x(2))], [0; 0], optimoptions('fsolve', 'Display', 'off')); " + print("x", "fl"),
    // (the constant's whole column is lost at the first step)
    lsq("@(b, t) 2 * t + b", "0", "1e8 * (1:3)", "2e8 * (1:3) + 3"),
    // (the exact Jacobian given: small steps beside b(1) = 1e7, but each lowers the sum of squares)
    lsq("@(b, t) deal([b(1), .001 * b(2)^2], [1 0; 0 .002 * b(2)])", "[1e7 10]", "0", "[1e7 .001]", ", 'SpecifyObjectiveGradient', true"),
    // (six hours: the columns differ by 3e-7 of their size)
    lsq("@(b, t) b(1) + b(2) * t", "[0 0]", "738000 + (0:5) / 24", "200 * (738000 + (0:5) / 24) + 3"),
    lsq("@(b, t) [b(1), .001 * b(2)^2]", "[1e7 10]", "0", "[1e7 .001]", ", 'MaxFunctionEvaluations', 8"),
  ]);
  near(out[0][0], (1 - Math.sqrt(0.2)) / 200, 1e-9); near(out[0][2], 0, 1e-15); assert.equal(out[0][3], 1);
  near(out[1][0], 0.5, 1e-9); near(out[1][1], Math.log(5) / 2000, 1e-9); assert.equal(out[1][2], 1);
  near(out[2][0], 3, 1e-6); near(out[2][2], 0, 1e-12); assert.ok(out[2][3] > 0);
  near(out[3][1], 1, 1e-4); near(out[3][2], 0, 1e-12); assert.ok(out[3][3] > 0);
  near(out[4][1], 200, 1e-4); near(out[4][2], 0, 1e-10); assert.ok(out[4][3] > 0);
  assert.ok(out[5][4] <= 8, `${out[5][4]} evaluations`);
});

test("fminunc from steeper starts, and beside a large constant", () => {
  const f = "optimoptions('fminunc', 'Display', 'off')";
  // (minimum at 0: 1, and 1e7 more in the last)
  const out = rows(["exp(x) - x, 34", "exp(x) - x, 38", "exp(x) - x + 1e7, 15"].map((g) => `[x, v, fl] = fminunc(@(x) ${g}, ${f}); ` + print("x", "v", "fl")));
  [1, 1, 1e7 + 1].forEach((v, k) => { near(out[k][0], 0, 1e-3); near(out[k][1], v, 1e-6); assert.equal(out[k][2], 1); });
  // (a second variable whose slope calls for a step 100 times shorter; the last accepted step is the one reported)
  const two = rows([`[x, v, fl] = fminunc(@(x) exp(x(1)) - x(1) + 10*x(2)^2, [15 .1], ${f}); ` + print("x(1)", "x(2)", "v", "fl"),
    `[x, v, fl, u] = fminunc(@(x) exp(x) - x, 15, ${f}); ` + print("x", "u.stepsize")]);
  near(two[0][0], 0, 1e-3); near(two[0][1], 0, 1e-3); near(two[0][2], 1, 1e-6); assert.equal(two[0][3], 1);
  near(two[1][0], 0, 1e-3); near(two[1][1], 4470.234318, 1e-3);
});
