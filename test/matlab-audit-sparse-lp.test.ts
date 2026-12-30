import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Sparse constructors and sums, linprog with coefficients of very different sizes and expm of independent blocks
// (audits B4349 and B4352). The expected values follow from the functions' pages and from arithmetic: each is worked
// out in the row's comment.

const cli = join(__dirname, "..", "src", "cli.js");

function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-audit-"));
  writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return r.stdout.trim().split("\n");
}

test("sprandsym: the condition number, the eigenvalues, positive definiteness and the pattern asked for", () => {
  const out = run([
    "bad = 0;",
    "for n = [1 2 7 40], for rc = [1 .5 1e-3], for kind = 0:2, for d = [0 .1 .5 1]",
    "  rng(n + kind);",
    "  if kind == 0, A = sprandsym(n, d, rc); else, A = sprandsym(n, d, rc, kind); end",
    "  w = eig(full(A)); a = abs(w); want = rc; if n == 1, want = 1; end",
    // (symmetric; the reciprocal condition number; entries within 1; no negative eigenvalue with a kind)
    "  ok = issparse(A) && isequal(A, A') && abs(min(a) / max(a) - want) < 1e-10 && max(abs(A(:))) <= 1 + 1e-12 && (kind == 0 || min(w) > 0);",
    "  bad = bad + ~ok;",
    "end, end, end, end",
    "disp(bad)",
    "rng(1); fprintf('%.10f ', sort(eig(full(sprandsym(5, .8, [1 .2 .3 .9 .5]))))); fprintf('\\n')",
    // (kind 3: S's places, and the diagonal)
    "S = sprandsym(30, .1); T = sprandsym(S, [], .25, 3); fprintf('%d %.8f\\n', nnz(xor(T ~= 0, S ~= 0 | speye(30) ~= 0)), cond(full(T)))",
    "fprintf('%.2f\\n', nnz(sprandsym(200, .05, .1)) / 200^2)",
    "disp(class(sprandsym(4, .5, 'single')))",
    "try, sprandsym(3, .5, 2), catch e, disp(e.message), end",
    "try, sprandsym(3, .5, .5, 4), catch e, disp(e.message), end",
    // (above 500 too, within the 10% that the page's "approximate" is read as here)
    "rng(1); A = sprandsym(501, .05, 1e-2, 2); w = eig(full(A)); r = max(w) / min(w); fprintf('%d %d\\n', min(w) > 0, abs(r / 100 - 1) < .1)",
    // (kind 3 takes a matrix, kinds 1 and 2 a size and a density; rc is a scalar or a vector)
    "f = {@() sprandsym(4, .5, .25, 3), @() sprandsym(speye(4), [], .25, 1), @() sprandsym(4, .5, [.1 .2; .3 .4])};",
    "for k = 1:3, try, f{k}(); fprintf('%d accepted\\n', k); catch, fprintf('.'); end, end, fprintf('\\n')",
  ]);
  assert.deepEqual(out.map((l) => l.trim()), ["0", "0.2000000000 0.3000000000 0.5000000000 0.9000000000 1.0000000000",
    "0 4.00000000", "0.05", "single", "sprandsym: rc must lie between 0 and 1.", "sprandsym: kind must be 1, 2 or 3.", "1 1", "..."]);
});

test("sparse single values: spfun, sum and complex", () => {
  const out = run([
    // (4097^2 = 16785409 lies between the singles 16785408 and 16785410, and rounds to the even one)
    "F = spfun(@(x) x .* x, sparse(single(4097))); fprintf('%s %.0f\\n', class(F), full(F))",
    "disp(class(spfun(@exp, sparse(single(100)))))",
    "disp(class(spfun(@(x) x, sparse(2))))",
    "disp(class(spfun(@uint8, sparse(single([1 2]))))), disp(class(spfun(@isfinite, sparse(single([1 2])))))",
    // (added in double and rounded once: the single nearest to the exact sum, here 0 and .1 + .2 + .9 of singles)
    "fprintf('%g %.10f %s\\n', full(sum(sparse(single([1e8 1 -1e8 -1 0 0 0 0])))), full(sum(sparse(single([.1 .2 .9])))), class(sum(sparse(single(1)))))",
    "Z = complex(sparse(single(0)), sparse(1e-50)); fprintf('%d %d %d %d\\n', nnz(Z), numel(find(Z)), full(any(Z)), isreal(Z))",
  ]);
  assert.deepEqual(out.map((l) => l.trim().replace(/ +/g, " ")), ["single 16785408", "single", "double", "single", "single",
    "0 1.1999999285 single", "0 0 0 0"]);
});

test("sparse: sizes, dimensions and conversions that a full matrix refuses are refused", () => {
  const out = run([
    "f = {@() sparse(1, 1, [2 3]), @() speye(1, [1 2]), @() spalloc([1 2], 1, 1), @() reshape(sparse(7), 1.5, 1), @() reshape(sparse(7), [], []), ...",
    "  @() repmat(sparse(7), 1.5, 1), @() diag(sparse(7), .5), @() tril(sparse(7), .5), @() sum(speye(2), 1 + 1i), @() mean(speye(2), 1i), ...",
    "  @() any(speye(2), 1i), @() reshape(sparse(7), 1 + 1i, 1), @() repmat(sparse(7), 1 + 1i), @() repmat(sparse(7), [1 1i]), @() cast(sparse(1i), 'like', sparse(false)), @() spdiags(NaN, 0, sparse(false))};",
    "for k = 1:numel(f), try, f{k}(); fprintf('%d accepted\\n', k); catch, fprintf('.'); end, end, fprintf('\\n')",
    "disp(full([reshape(sparse(1:4), [], 2), repmat(sparse([1; 2]), 1, 2), cast(sparse([0; 2]), 'like', sparse(true))]))",
  ]);
  assert.equal(out[0], "................");
  assert.deepEqual(out.slice(1).map((l) => l.trim().replace(/ +/g, " ")), ["1 3 1 1 0", "2 4 2 2 1"]);
});

test("condest of values near the ends of the range", () => {
  // (the 1-norm condition number of [1 1;0 1] is 2 * 2)
  const out = run(["for s = [1 1e308 1e-308 1e-200], fprintf('%.6f ', condest(s * sparse([1 1; 0 1]))); end",
    "fprintf('%.6f\\n', condest(sparse(1e-310)))"]);
  assert.equal(out[0], "4.000000 4.000000 4.000000 4.000000 1.000000");
});

test("linprog: rows, columns and costs of very different sizes", () => {
  const out = run([
    "o = optimoptions('linprog', 'Display', 'none');",
    "p = @(x, f, g) fprintf('%g|%g|%d\\n', x, f, g);",
    "[x, f, g] = linprog(1, 1e12, 1e12, [], [], 0, [], o); p(x, f, g)", // min x, x >= 0
    "[x, f, g] = linprog(-1, 1, 1e12, 1e-12, 1e-12, 0, [], o); p(x, f, g)", // 1e-12 x = 1e-12
    "[x, f, g] = linprog(-1, 1e-12, 1, [], [], 0, [], o); p(x, f, g)", // x <= 1e12
    "[x, f, g] = linprog(-1e-11, 1, 1, [], [], 0, [], o); p(x, f, g)", // x <= 1, a small cost
    "[x, f, g] = linprog(-1, 1e-12, -1, [], [], 0, [], o); disp([isempty(x) g])", // 1e-12 x <= -1, x >= 0
    "[x, f, g] = linprog(-1, -1e-12, 1, [], [], 0, [], o); disp([isempty(x) g])", // no upper bound
    // costs and columns of very different sizes whose optimum the plain method finds
    "[x, f, g] = linprog([1; 1], [1 1e-10], 1, [], [], [0; 0], [], o); fprintf('%g %g %g %d\\n', x, f, g)",
    "[x, f, g] = linprog([1e12; -1], [], [], [], [], [0; 0], [], o); disp([isempty(x) g])",
    "[x, f, g] = linprog([1e12; 1], [], [], [], [], [0; 0], [1; 1], o); fprintf('%g %g %g %d\\n', x, f, g)",
    "[x, f, g] = linprog([1; -1e-11], [], [], [], [], [0; 0], [1; 1], o); fprintf('%g %g %g %d\\n', x, f, g)",
    // (x >= 1 and x <= .5)
    "[x, f, g] = linprog(1, -1e-13, -1e-13, [], [], 0, .5, o); disp([isempty(x) g])",
    // the same problem in other units: x = diag(q) z, rows times r, the cost times k
    "c = [-3; -5]; A = [1 0; 0 2; 3 2]; b = [4; 12; 18]; [x0, f0, g0, ~, l0] = linprog(c, A, b, [], [], [0; 0], [], o); fprintf('%g %g %g %d\\n', x0, f0, g0);",
    "r = [1e9; 1e-9; 1e4]; q = [1e-5; 1e6]; k = 1e-8;",
    "[x, f, g, ~, l] = linprog(k * c .* q, A .* r .* q', b .* r, [], [], [0; 0], [], o);",
    "fprintf('%d %d %d %d\\n', g, norm(x .* q - x0) < 1e-9, abs(f / k - f0) < 1e-9, norm(l.ineqlin .* r / k - l0.ineqlin) < 1e-9)",
  ]);
  assert.deepEqual(out.map((l) => l.trim().replace(/ +/g, " ")), ["0|0|1", "1|-1|1", "1e+12|-1e+12|1", "1|-1e-11|1", "1 -2", "1 -3",
    "0 0 0 1", "1 -3", "0 0 0 1", "0 1 -1e-11 1", "1 -2",
    "2 6 -36 1", "1 1 1 1"]);
});

test("linprog: columns that nearly depend on each other, as the powers in a polynomial fit", () => {
  // The least largest error of a polynomial of degree d at the 30 points. f must be the largest error of x's own
  // polynomial, and the multipliers must give the same value (weak duality), which proves that no polynomial is better.
  const out = run([
    "o = optimoptions('linprog', 'Display', 'none'); t = linspace(0, 1, 30)'; y = round(exp(2 * t), 6);",
    "for d = [3 5 7]",
    "  X = t .^ (d:-1:0); A = [X -ones(30, 1); -X -ones(30, 1)]; b = [y; -y];",
    "  [x, f, g, ~, l] = linprog([zeros(d + 1, 1); 1], A, b, [], [], [], [], o);",
    "  fprintf('%d %d %d %.5e\\n', g, abs(max(abs(X * x(1:end-1) - y)) - f) < 1e-12, all(l.ineqlin >= 0) && abs(-b' * l.ineqlin - f) < 1e-12, f)",
    "end",
    // (x1 + 1e-13 x2 <= 10 and 1e-13 x1 + x2 <= 1e-13 with x >= 0: x1 is at most 1)
    "[x, f, g] = linprog([-1; 0], [1e-13 1; 1 1e-13], [1e-13; 10], [], [], [0; 0], [20; 20], o); fprintf('%g %g %g %d\\n', x, f, g)",
    // (a limit on the iterations counts those of every attempt)
    "[~, ~, g, u] = linprog(1, [1e5; -1e5], [1e5; -100000.00005], [], [], 0, [], optimoptions(o, 'MaxIterations', 3)); fprintf('%d %d\\n', g, u.iterations)",
  ]);
  assert.deepEqual(out, ["1 1 1 1.49827e-02", "1 1 1 1.22241e-04", "1 1 1 6.98507e-07", "1 0 -1 1", "0 3"]);
});

test("linprog: constraints that nearly depend on each other, against the exact optimum", () => {
  const fit = (m: number, k: number, y: string, d: number) =>
    `t = 1 + (0:${m - 1})' * 2^-${k}; y = [${y}]'; X = t .^ (${d}:-1:0); e = ones(size(t)); [x, f, g, u] = linprog([zeros(${d + 1}, 1); 1], [X -e; -X -e], [y; -y], [], [], [], [], o); `;
  const out = run([
    "o = optimoptions('linprog', 'Display', 'none');",
    // (the exact optimum of the first is 1/22, and no x in doubles comes near it: -9)
    fit(6, 15, "1 2 3 5 8 13", 4) + "fprintf('%d %d %d %s\\n', g, abs(f - 1/22) < 1e-9, u.constrviolation > 0.1, u.message(1:24))",
    fit(3, 37, "1 2 4", 1) + "fprintf('%d %.6f\\n', g, f)",
    fit(4, 22, "1 2 4 8", 2) + "fprintf('%d %.6f\\n', g, f)",
    "h = 2^-30; [x, f, g] = linprog([0; 1], [], [], [3 1; 3-h 1], [3000002; 3000002-1e6*h], [], [], o); fprintf('%g %g %g %d\\n', x, f, g)",
    "h = 2^-40; [x, f, g] = linprog([0; 1], [], [], [1 1; 1 1+h], [1; 1+h], [], [], o); fprintf('%g %g %g %d\\n', x, f, g)",
    "[x, f, g] = linprog([0; 1], [], [], [1 1; 1 1+h], [1; 1+h], [0; 0], [], o); fprintf('%g %g %g %d\\n', x, f, g)",
    "[x, f, g] = linprog([-1-h; -1], [1 1], 1, [], [], [], [], o); fprintf('%d %d\\n', isempty(x), g)",
    "[x, f, g] = linprog([1; 0], [0 1; 0 -1], [2; -2-1e-6], [1 0], 1, [], [], o); fprintf('%d %d\\n', isempty(x), g)",
    // (every exchange counts as an iteration)
    "h = 2^-36; [~, ~, g, u] = linprog([0; 1], [], [], [1 1; 1 1+h], [1; 1+h], [0; 0], [], optimoptions(o, 'MaxIterations', 5)); fprintf('%d %d\\n', g, u.iterations)",
    // (equations that follow from each other but for the rounding of 0.1 and 0.3, and equations that contradict each other)
    "[x, f, g] = linprog([1; 1], [], [], [0.1 0.2; 0.3 0.6], [0.3; 0.9], [0; 0], [], o); fprintf('%g %g %g %d\\n', x, f, g)",
    "[~, ~, g] = linprog([1; 1], [], [], [0.1 0.2; 0.3 0.6], [0.3; 1], [0; 0], [], o); disp(g)",
    // (a transport problem: supplies and demands are equal but for their rounding, and nothing is delivered to the last place)
    "C = [1.3 8.3 6 4.4; 8.9 4.7 3 4.7; 5.3 3 4.3 5.9]; [~, f, g] = linprog(reshape(C', [], 1), [], [], [kron(eye(3), ones(1, 4)); kron(ones(1, 3), eye(4))], [0.6 0.4 0.8 0.6 0.5 0.7 0]', zeros(12, 1), [], o); fprintf('%.10g %d\\n', f, g)",
  ]);
  assert.deepEqual(out.map((l) => l.trim()), ["-9 1 1 Solver lost feasibility.", "1 0.250000", "1 0.125000", "1e+06 2 2 1", "0 1 1 1", "0 1 1 1", "1 -3", "1 -2",
    "0 5", "0 1.5 1.5 1", "-2", "4.77 1"]);
});

test("linprog: equations that follow from the others but for rounding", () => {
  // (each optimum is that of the program without the repeated equations)
  const out = run([
    "o = optimoptions('linprog', 'Display', 'none'); p = @(x, f, g) fprintf('%s| %.4f %d\\n', sprintf('%.4f ', x + 0), f, g);",
    // (the same equations twice, once in other units: 1.609344 km are a mile)
    "c = [-2 -.5 -2.2 -1.4 -.7]; A = [3.7 2.7 -1.1 0 6.3; 5.8 5.5 14.5 1.3 6.8]; b = [50.56; 188.26];",
    "[x, f, g, ~, l] = linprog(c, [], [], [A; A*1.609344], [b; b*1.609344], zeros(1,5), 50*ones(1,5), o); p(x, f, g)",
    "disp(max(abs(c' + [A; A*1.609344]' * l.eqlin - l.lower + l.upper)) < 1e-12)",
    "[x, f, g] = linprog(c, [], [], A, b, zeros(1,5), 50*ones(1,5), o); p(x, f, g)",
    // (each equation as two inequalities, the second one in other units)
    "[x, f, g] = linprog(c, [A; -A*1.609344], [b; -b*1.609344], [], [], zeros(1,5), 50*ones(1,5), o); p(x, f, g)",
    "A = [2.4 .6 .8 1.8; 1.1 .9 0 .7; .2 .8 2.2 2; 2.7940000000000005 2.286 0 1.7779999999999998]; b = [10; 5.28; 9.9; 13.411200000000001];",
    "[x, f, g] = linprog([.2 1 .7 .4], [], [], A, b, zeros(1,4), 10*ones(1,4), o); p(x, f, g)",
    // (a repeated equation whose right side is another one: no point)
    "b(4) = 13.4113; [x, ~, g] = linprog([.2 1 .7 .4], [], [], A, b, zeros(1,4), 10*ones(1,4), o); fprintf('%d %d\\n', isempty(x), g)",
    // (a chain of equations, each a hundred times the one before: every multiplier is -1)
    "E = eye(10) + 100 * diag(ones(9,1), -1); [~, f, g, ~, l] = linprog(sum(E,1)', [], [], E, [zeros(7,1); 1; 1; 1], [], [], o); fprintf('%g %d %d\\n', f, g, max(abs(l.eqlin + 1)) < 1e-9)",
  ]);
  assert.deepEqual(out.map((l) => l.trim()), ["14.4712 0.0000 2.7122 50.0000 0.0000 | -104.9093 1", "1", "14.4712 0.0000 2.7122 50.0000 0.0000 | -104.9093 1",
    "14.4712 0.0000 2.7122 50.0000 0.0000 | -104.9093 1", "0.5957 1.9377 0.0000 4.1153 | 3.7030 1", "1 -2", "3 1 1"]);
});

test("linprog from 20 variables and constraints on: the kernel's answer counts only where it is proved", () => {
  const out = run([
    "o = optimoptions('linprog', 'Display', 'none');",
    // (chains of equations with one solution, X, and every multiplier -1: the kernel's tolerance allows another x)
    "for r = [3 10 -10 100], for n = [10 12 16], E = eye(n) + r * diag(ones(n-1,1), -1); X = [zeros(n-3,1); 1; 1; 1];",
    "  [x, f, g, ~, l] = linprog(E' * ones(n,1), [], [], E, E * X, [], [], o); fprintf('%d', g == 1 && max(abs(x - X)) < 1e-9 && max(abs(l.eqlin + 1)) < 1e-9); end, end, fprintf('\\n');",
    // (transport problems whose supplies and demands are equal but for rounding, far above 1e-9 in large quantities)
    "C = mod((1:5)' * (3:8) .^ 2, 11) + 1; E = [kron(eye(5), ones(1,6)); kron(ones(1,5), eye(6))]; w = [3 1 4 1 5 9]' / 23; f0 = 0;",
    "for q = [1 1e4 1e7 1e10], s = q * [1.1; 2.3; 3.7; 0.9; 5.3]; [~, f, g] = linprog(reshape(C', [], 1), [], [], E, [s; sum(s) * w], zeros(30,1), [], o);",
    "  if q == 1, f0 = f; end, fprintf('%d %d|', g, abs(f / q - f0) < 1e-9 * f0); end, fprintf('\\n');",
    // (no point, and no least cost: the second also where the point has large numbers)
    "A = E(1:5,:); [x, ~, g] = linprog(ones(30,1), [A; -A(1,:)], [ones(5,1); -2], [], [], zeros(30,1), [], o); fprintf('%d %d|', isempty(x), g);",
    "for q = [1 1e9], [x, ~, g] = linprog(-ones(30,1), [-A; A(1,:)], [-q * ones(5,1); 2 * q], [], [], zeros(30,1), [], o); fprintf('%d %d|', isempty(x), g); end, fprintf('\\n');",
    // (a variable held at two equal bounds has a multiplier of either sign)
    "[x, f, g, ~, l] = linprog([-2 3 ones(1,20)], [], [], [], [], [5 5 zeros(1,20)], [5 5 ones(1,20)], o); fprintf('%d %g %d %d %g %g %g %g\\n', g, f, x(1), x(2), l.lower(1), l.upper(1), l.lower(2), l.upper(2));",
  ]);
  assert.deepEqual(out.map((l) => l.trim()), ["111111111111", "1 1|1 1|1 1|1 1|", "1 -2|1 -3|1 -3|", "1 5 5 5 0 2 3 0"]);
});

test("expm: a large independent block leaves the others' digits alone", () => {
  // (exp([1 1; 1 1]) is [e^2 + 1, e^2 - 1; e^2 - 1, e^2 + 1] / 2)
  const out = run([
    "W = [exp(2) + 1, exp(2) - 1; exp(2) - 1, exp(2) + 1] / 2; bad = 0;",
    "for s = [10 1e4 1e8 1e16 1e20], E = expm([1 1 0; 1 1 0; 0 0 -s]); bad = bad + ~(norm(E(1:2, 1:2) - W) < 1e-13) + ~(abs(E(3, 3) - exp(-s)) < 1e-18); end",
    "p = [3 1 4 2]; A = blkdiag([1 1; 1 1], 1e10 * [-2 1; 1 -2]); E = expm(A(p, p)); q(p) = 1:4; E = E(q, q);",
    "bad = bad + ~(norm(E(1:2, 1:2) - W) < 1e-13) + any(any(E(3:4, :))); disp(bad)",
    // (a triangular one, whose blocks are not next to each other)
    "E = expm([700 0 1e-304; 0 -1e20 0; 0 0 700]); fprintf('%.10f\\n', E(1, 3) / (exp(700) * 1e-304))",
    "disp(isequal(expm(diag([1 -1e5 3])), diag(exp([1 -1e5 3]))))",
  ]);
  assert.deepEqual(out.map((l) => l.trim()), ["0", "1.0000000000", "1"]);
});
