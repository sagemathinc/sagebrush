import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_quadrature.py, _matlab_rk.py, _matlab_linspace.py, _matlab_matrices.py and _matlab_nnls.py, through the
// built-ins that use them. The expected values are exact integrals and solutions, exact arithmetic, or numbers printed on
// the functions' documentation pages (said where so); counts and the like are never taken from a run.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l.trim() !== "");
};
/** each line of MATLAB code is true */
const holds = (setup: string[], conditions: string[]) =>
  assert.deepEqual(run(["warning('off', 'all');", ...setup, ...conditions.map((c) => `disp(all(${c}, 'all'))`)])
    .map((l, i) => (l === "   1" ? "" : `${conditions[i]}: ${l}`)), conditions.map(() => ""));
/** each call is an error whose message matches */
const refuses = (cases: [string, RegExp][]) => {
  const out = run(cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`));
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, re], i) => assert.match(out[i], re, c));
};

test("integral and quadgk: exact integrals, with singular ends, infinite ranges and paths", () => {
  const exact: [string, string, string, string][] = [
    ["sin(x)", "0", "pi", "2"], ["exp(x)", "1", "0", "1 - exp(1)"], ["log(x)", "0", "1", "-1"], ["x.^-.5", "4", "0", "-4"],
    ["1./sqrt(1 - x.^2)", "-1", "1", "pi"], ["exp(-x.^2)", "-Inf", "Inf", "sqrt(pi)"], ["exp(-x.^2)", "Inf", "-Inf", "-sqrt(pi)"],
    ["exp(-x)./sqrt(x)", "0", "Inf", "sqrt(pi)"], ["exp(x)", "-Inf", "1", "exp(1)"], ["1./(1 + x.^2)", "-Inf", "Inf", "pi"],
    ["1./(sqrt(x).*(x + 1))", "0", "Inf", "pi"], ["1./(x.^2 + 1e-6)", "-1", "1", "2e3*atan(1e3)"], ["exp(1i*x)", "0", "pi", "2i"],
    ["double(x > .3)", "0", "1", ".7"], ["exp(x)", "0", "1 + 1i", "exp(1 + 1i) - 1"], ["sin(x)", "2", "2", "0"],
  ];
  holds([], exact.flatMap(([f, a, b, q]) => [
    `abs(integral(@(x) ${f}, ${a}, ${b}) - (${q})) <= max(1e-10, 1e-6*abs(${q}))`,
    `abs(quadgk(@(x) ${f}, ${a}, ${b}, 'AbsTol', 1e-9, 'RelTol', 0) - (${q})) <= 1e-9*max(1, 1e-4*abs(${q}))`]));
  holds([], [
    "abs(integral(@(z) 1./(2*z - 1), 1, 1, 'Waypoints', [1+1i 1i -1i 1-1i]) - pi*1i) < 1e-6",
    "abs(integral(@(x) [sin(x) x; 1 x^-.5], 0, 1, 'ArrayValued', true) - [1-cos(1) .5; 1 2]) < 1e-6",
    "abs(quadgk(@(x) abs(x - sqrt(.5)), 0, 1, 'Waypoints', sqrt(.5), 'AbsTol', 1e-14, 'RelTol', 0) - (.5 + (1-sqrt(.5))^2)/2) < 1e-14",
    // (array values on infinite ranges, and waypoints closer than the spacing of the mapped variable near 0)
    "abs(integral(@(x) [1 2; 3 4]*exp(-x), 0, Inf, 'ArrayValued', true) - [1 2; 3 4]) < 1e-6",
    "abs(integral(@(x) [1 2 3]*exp(-x^2), -Inf, Inf, 'ArrayValued', true) - [1 2 3]*sqrt(pi)) < 1e-5",
    "abs(integral(@(x) (x > 0 & x < 1e-18)*1e18, -Inf, Inf, 'Waypoints', [0 1e-18]) - 1) < 1e-9",
    // (a waypoint far away, or outside the interval, hides nothing)
    "abs(integral(@(x) exp(-x.^2), -Inf, Inf, 'Waypoints', 1e3) - sqrt(pi)) < 2e-6", "abs(integral(@log, 0, 1, 'Waypoints', [-3 .5 7]) + 1) < 1e-6",
    // (values and intervals near the largest double)
    "abs(integral(@(x) 0*x + 1e-308/3, -1.5e308, 1.5e308) - 1) < 1e-12", "abs(integral(@(x) realmax*sin(x), 0, 5)/realmax - (1 - cos(5))) < 1e-6"]);
});

test("quadgk's warnings: an oscillating tail, a pole, NaN; its bound is not below the error of sin(x)/x", () => {
  holds(["[q, e] = quadgk(@(x) sin(x)./x, 0, Inf); m = lastwarn; [r, b] = quadgk(@(x) 1./x, 0, 1); n = lastwarn; [s, c] = quadgk(@(x) x + 0./(x < .5), 0, 1);"], [
    "e > abs(q - pi/2) && contains(m, 'subintervals')", "b > 1 && ~isempty(n)", "isnan(s) && c == Inf"]);
  refuses([["integral(@sin, 0, NaN)", /NaN|limit/], ["integral(@(x) 1, 0, 1)", /size/], ["quadgk(@sin, 0, 1, 'AbsTol', -1)", /nonnegative/],
    ["quadgk(@sin, 0, 1, 'MaxIntervalCount', 1.5)", /positive integer/]]);
});

test("quad: absolute tolerances, a tolerance of 0, singular ends", () => {
  const cases: [string, string, string, string][] = [["sin(x)", "0", "pi", "2"], ["sqrt(x)", "0", "1", "2/3"], ["exp(x)", "1", "0", "1 - exp(1)"],
    ["1./(x.^3 - 2*x - 5)", "0", "2", "-0.4605015338467"], ["x.^-.5", "0", "1", "2"], ["sin(8*pi*x).^2", "0", "1", ".5"], ["exp(1i*x)", "0", "pi", "2i"]];
  holds([], cases.flatMap(([f, a, b, q]) => ["1e-6", "1e-4", "1e-9"].map((t) => `abs(quad(@(x) ${f}, ${a}, ${b}, ${t}) - (${q})) <= 3*${t}`)));
  holds([], ["abs(quad(@exp, 0, 1, 0) - (exp(1) - 1)) < 1e-14", "quad(@sin, 1, 1) == 0", "isa(quad(@sqrt, single(0), 1), 'single')"]);
  refuses([["quad(@sin, 0, Inf)", /finite/], ["quad(@sin, 0, 1, -1)", /tol|positive|negative/]]);
});

test("integral2 and integral3: exact volumes, limits as functions", () => {
  holds([], ["abs(integral2(@(x,y) x.*y, 0, 1, 0, 1) - .25) < 1e-9", "abs(integral2(@(x,y) exp(-x.^2-y.^2), -Inf, Inf, -Inf, Inf) - pi) < 1e-5",
    "abs(integral2(@(x,y) 1./(sqrt(x+y).*(1+x+y).^2), 0, 1, 0, @(x) 1-x) - (pi/4 - 1/2)) < 1e-6",
    "abs(integral3(@(x,y,z) x + y.*z, 0, 1, 0, @(x) x, 0, @(x,y) y) - (1/8 + 1/40)) < 1e-9"]);
});

test("ode45 and ode23: exact solutions within the tolerances, requested times, events, options", () => {
  for (const s of ["ode45", "ode23"])
    holds([`[t, y] = ${s}(@(t,y) [y(2); -y(1)], [0 10], [1 0], odeset('RelTol', 1e-8, 'AbsTol', 1e-10));`, `[u, v] = ${s}(@(t,y) 2*t*(y+1), [2 1 0], 3);`,
      `[p, q, te, ye, ie] = ${s}(@(t,y) [y(2); -9.8], [0 5], [10 0], odeset('Events', @(t,y) deal(y(1), 1, -1)));`,
      `s1 = ${s}(@(t,y) -y, [0 2], 1, odeset('RelTol', 1e-8, 'AbsTol', 1e-10)); [d, dp] = deval(s1, [0 .7 1.3 2]);`,
      `[g, h] = ${s}(@(t,y) -sqrt(max(y, 0)), [0 6], 1, odeset('NonNegative', 1));`], [
      "abs(y - [cos(t) -sin(t)]) < 1e-6", "isequal(u, [2; 1; 0]) && all(abs(v - (4*exp(u.^2 - 4) - 1)) < 1e-2)",
      "abs(te - sqrt(20/9.8)) < 1e-9 && ie == 1 && p(end) == te && abs(ye(1)) < 1e-9", "abs(d - exp(-[0 .7 1.3 2])) < 1e-7", "abs(dp + exp(-[0 .7 1.3 2])) < 1e-4",
      "h >= 0 & abs(h - max(1 - g/2, 0).^2) < 1e-2"]);
  refuses([["ode45(@(t,y) y, [0 1], 1, odeset('RelTol', -1))", /RelTol|positive/], ["ode45(@(t,y) y, [0 0], 1)", /tspan|time/i],
    ["ode45(@(t,y) y, [0 1], 1, odeset('MinStep', 1))", /MinStep/]]);
});

test("linspace: the exact points rounded, many points, symmetry, infinite ends", () => {
  holds(["big = realmax; y = linspace(-1.3, 2.7, 1e5); k = 0:99999;"], [
    "linspace(-big, big, 5) == [-big -big/2 0 big/2 big]", "linspace(0, 1, 11) == (0:10)/10", "isequal(linspace(3, 4, 1), 4) && isequal(size(linspace(3, 4, 0)), [1 0])",
    // (4000 k is a whole number and 99999 too: the quotient is rounded once)
    "abs(y - (4000*k - 1300*99999/1)./(99999*1000)) <= 3*eps(2.7)", "isequal(fliplr(y), linspace(2.7, -1.3, 1e5))", "diff(y) > 0",
    "isequal(linspace(-1, 1, 20001), -fliplr(linspace(-1, 1, 20001))) && any(linspace(-1, 1, 20001) == 0)",
    "isequaln(linspace(0, Inf, 4), [0 Inf Inf Inf]) && isequaln(linspace(Inf, -Inf, 3), [Inf NaN -Inf])", "isa(linspace(single(0), 1, 3), 'single')",
    "abs(linspace(1+2i, 10+10i, 8) - [1+2i 2.2857+3.1429i 3.5714+4.2857i 4.8571+5.4286i 6.1429+6.5714i 7.4286+7.7143i 8.7143+8.8571i 10+10i]) < 1e-4"]);
});

test("magic, invhilb and few-point splines: the pages' squares, exact inverses", () => {
  holds(["X = magic(6); C = magic(8); s = true; for n = [3:40 255 256 258], M = magic(n); t = n*(n^2+1)/2; s = s && isequal(sort(M(:))', 1:n^2) && all(sum(M) == t) && all(sum(M, 2) == t) && trace(M) == t && trace(fliplr(M)) == t; end"], [
    "s", "magic(4) == [16 2 3 13; 5 11 10 8; 9 7 6 12; 4 14 15 1]", "X(2:2:6, :) == [3 32 7 21 23 25; 8 28 33 17 10 15; 4 36 29 13 18 11]",
    "C(1, 1:6) == [64 2 3 61 60 6]", "isempty(magic(0)) && magic(1) == 1", "invhilb(4) == [16 -120 240 -140; -120 1200 -2700 1680; 240 -2700 6480 -4200; -140 1680 -4200 2800]",
    // (the integers of invhilb(12) are exact in double: their product with the scaled Hilbert matrix is too)
    "sum(sum(invhilb(12))) == 144", "abs(spline([0 1 3], [0 1 9], [.5 2]) - [.25 4]) < 1e-14", "abs(spline([1 3], [2 6], 2) - 4) < 1e-14",
    "abs(spline([0 1], [0 0 1 3], .5) - .125) < 1e-14"]);
  refuses([["magic(-1)", /negative/], ["invhilb(2.5)", /integer/]]);
});

test("del2, corrcoef and normest: the pages' numbers and exact values", () => {
  holds(["[X, Y] = meshgrid((0:5)*.5, 0:4); A = [.5377 -1.3077 NaN; 1.8339 -.4336 3.0349; -2.2588 NaN .7254; .8622 3.5784 -.0631; .3188 2.7694 .7147];",
    "R = corrcoef(A, 'Rows', 'complete'); S = corrcoef(A, 'Rows', 'pairwise'); [T, P, L, U] = corrcoef([1 2 3 4 5 6]', [2 1 4 3 6 5]');", "k = 1:6; c = sqrt(k.*fliplr(k)); [e, n] = normest(diag(c, 1) + diag(c, -1));"], [
    "4*del2([1 3 6 10 16 18 29]) == [1 1 1 2 -4 9 22]", "abs(del2(X.^3 + 2*Y.^3, .5, 1) - (6*X + 12*Y)/4) < 1e-12", "abs(4*del2([0 1 16], [0 1 4]) - 2) < 1e-14",
    "abs([R(1,2) R(1,3) R(2,3)] - [-.8506 .8222 -.9987]) < 1e-4", "abs([S(1,2) S(1,3) S(2,3)] - [-.3388 .4649 -.9987]) < 1e-4",
    // (29/35 from the integers; the p-value for 4 degrees of freedom is 1 - (3 r - r^3)/2)
    "abs(T(1,2) - 29/35) < 1e-15 && abs(P(1,2) - (1 - (3*29/35 - (29/35)^3)/2)) < 1e-14 && L(1,2) < T(1,2) && U(1,2) > T(1,2)",
    "isequaln(corrcoef([1 5; 2 5; 4 5]), [1 NaN; NaN NaN])", "abs(e - 6) < 1e-4 && n >= 2", "abs(normest([3 0; 4 0]) - 5) < 1e-14", "normest(zeros(3)) == 0 && normest([1 Inf]) == Inf"]);
  refuses([["del2(ones(5), 1, 1, 1)", /del2/], ["del2([1 2 3], [0 1 1])", /must differ/]]);
});

test("sprand: places, values and singular values", () => {
  holds(["rng(1); S = sprand(500, 1000, .1); T = sprand(50, 100, .2, .25); d = svd(full(T)); W = sprand(30, 20, .3, [1 .5 .25]); w = svd(full(W));"], [
    // (500000 (1 - exp(-0.1)) = 47581 are expected, with a deviation of about 60)
    "abs(nnz(S) - 47581) < 400 && all(nonzeros(S) > 0 & nonzeros(S) < 1)", "abs(d(1)/d(end) - 4) < 1e-10", "abs(w(1:3) - [1; .5; .25]) < 1e-12 & w(4:6) < 1e-12"]);
  refuses([["sprand(3, 3, 1.5)", /density/i]]);
});

test("lsqnonneg: the least squares over x >= 0 by its conditions", () => {
  holds(["C = [0.0372 0.2868; 0.6861 0.7071; 0.6233 0.6245; 0.6344 0.6170]; d = [0.8587; 0.1781; 0.0747; 0.8405]; [x, r, res, f, o, l] = lsqnonneg(C, d);",
    "rng(3); ok = true; for k = 1:30, A = rand(12, 5) - .3; b = rand(12, 1) - .4; z = lsqnonneg(A, b); g = A'*(b - A*z); ok = ok && all(z >= 0) && all(g < 1e-12) && all(abs(g(z > 0)) < 1e-12); end"], [
    // (the page's example: x = [0; 0.6929])
    "all(abs(x - [0; .6929]) < 1e-4) && f == 1 && abs(r - norm(C*x - d)^2) < 1e-14 && isequal(res, d - C*x) && l(1) < 0", "ok",
    "isequal(lsqnonneg(eye(3), [1; -2; 3]), [1; 0; 3])", "abs(lsqnonneg([1 1; 1 1 + 1e-9]*1e10, [1; 1])'*[1; 1] - 1e-10) < 1e-18"]);
  refuses([["lsqnonneg(eye(2), [1; 2], optimset('TolX', 0))", /positive|TolX/]]);
});
