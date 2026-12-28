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
    // (a narrow peak at a waypoint is seen on both sides, with a second waypoint beside it or alone: sqrt(pi)*erf(50000))
    "abs(quadgk(@(x) exp(-((x-.5)/1e-5).^2)/1e-5, 0, 1, 'Waypoints', [.5 .50001]) - 1.772453850905516) < 1e-8",
    "abs(integral(@(x) exp(-((x-.5)/1e-5).^2)/1e-5, 0, 1, 'Waypoints', [.5 .50001]) - 1.772453850905516) < 1e-8",
    "abs(quadgk(@(x) exp(-((x-.5)/1e-5).^2)/1e-5, 0, 1, 'Waypoints', .5) - 1.772453850905516) < 1e-8",
    "abs(integral(@(x) exp(-((x-.5)/1e-5).^2)/1e-5, 0, 1, 'Waypoints', .5) - 1.772453850905516) < 1e-8",
    // (a jump and kinks at 1 or -1 with a waypoint only at 0, exactly 1 each, and a narrow peak at the only waypoint of the whole line, sqrt(pi))
    ...["integral", "quadgk"].flatMap((f) => [
      `abs(${f}(@(x) double(x >= 0 & x < 1), -4, 4, 'Waypoints', 0) - 1) < 1e-6`,
      `abs(${f}(@(x) max(1 - abs(x), 0), -4, 4, 'Waypoints', 0, 'AbsTol', 1e-10, 'RelTol', 0) - 1) < 1e-10`,
      `abs(${f}(@(x) exp(-(x/1e-6).^2)/1e-6, -Inf, Inf, 'Waypoints', 0) - sqrt(pi)) < 1e-6`]),
    // (waypoints whose distance is past the largest double)
    "quadgk(@(x) zeros(size(x)), -Inf, Inf, 'Waypoints', [-1e308 1e308]) == 0",
    // (values and intervals near the largest double)
    "abs(integral(@(x) 0*x + 1e-308/3, -1.5e308, 1.5e308) - 1) < 1e-12", "abs(integral(@(x) realmax*sin(x), 0, 5)/realmax - (1 - cos(5))) < 1e-6"]);
});

test("single limits: the integrand gets double points, the result is single", () => {
  // (720 and 4.4 exactly; single(4.84) is above 4.84 by 1.53e-7, over which the integral is -7.81e-4i. Single points lost
  // both: NaN, and 4.40196 with a warning)
  holds(["f = @(x) x.^6.*exp(-x); g = @(x) 1./sqrt(4.84 - x); s = single(0); t = single(4.84);",
    "lastwarn(''); a = integral(f, s, Inf); b = integral(g, s, t); [c, e] = quadgk(f, s, Inf); d = quad(g, s, t); w = lastwarn;",
    "z = @(x) isa(x, 'double') + 0*x; k = {integral(z, s, 1), quadgk(z, 0, single(1)), quadgk(z, 0, 1, 'Waypoints', single(.5)), quad(z, s, 1), integral2(@(x, y) z(x).*z(y), s, 1, 0, 1), integral(@(x) z(x), s, 1, 'ArrayValued', true), integral(z, s, 1, 'Vectorized', false)};",
    // (tolerances below single's rounding: of double values, reached at once; of single ones, an end with one warning)
    "lastwarn(''); [p, r] = quadgk(@(x) sin(x), s, 1, 'AbsTol', 1e-13, 'RelTol', 0); [u, v] = quadgk(@(x) sin(x), s, 1, 'AbsTol', 0, 'RelTol', 1e-14); y = lastwarn;",
    "[q, h] = quadgk(@(x) single(sin(x)), s, 1, 'AbsTol', 1e-13, 'RelTol', 0);"], [
    "a == 720 && isa(a, 'single') && isempty(w)", "isa(b, 'single') && abs(b - (4.4 - 7.81e-4i)) < 1e-5", "abs(c - 720) <= e && isa(c, 'single') && isa(e, 'single') && e < .08",
    "abs(d - 4.4) < 1e-3", "cellfun(@(v) v == 1 && isa(v, 'single'), k)", "isa(p, 'single') && abs(double(p) - (1 - cos(1))) <= r && r < 1e-7 && isempty(y) && abs(double(u) - (1 - cos(1))) <= v",
    "abs(double(q) - (1 - cos(1))) <= h && h < 1e-5"]);
  // (oscillating integrands: no warning, right to the tolerances and one rounding to single)
  holds(["lastwarn(''); ok = true; for k = [1:12 20 35 60], for b = [1 5 10], v = (1 - cos(k*b))/k; q = integral(@(x) sin(k*x), single(0), single(b)); [r, e] = quadgk(@(x) sin(k*x), single(0), single(b)); ok = ok && isa(q, 'single') && abs(double(q) - v) < 1e-7 && abs(double(r) - v) <= max(1e-5, 1e-4*abs(v)); end, end; w = lastwarn;"], ["ok", "isempty(w)"]);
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
  // (an event in the first step from t = 0 in single)
  for (const s of ["ode45", "ode23"])
    holds([`o = odeset('InitialStep', 1e-7, 'Events', @(t,y) deal(t - 2e-8, 0, 1)); [t, y, te] = ${s}(@(t,y) 1, single([0 1e-6]), 0, o);`], ["numel(te) == 1 && abs(double(te) - 2e-8) < 1e-13"]);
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
    // (a single end and a double one: only the points are rounded, once; and exact points of ends of very different sizes)
    "isequal(linspace(single(-1), 1 + 2^-24, 3), single([-1 2^-25 1]))", "isequal(linspace(single(0), 4e38, 5), single([0 1e38 2e38 3e38 Inf]))",
    "getfield(linspace(1 + eps, -1e-35, 5), {2}) == 0.7500000000000001", "isequal(linspace(1 + 2^-24, single(-1), 3), single([1 2^-25 -1]))",
    "abs(linspace(1+2i, 10+10i, 8) - [1+2i 2.2857+3.1429i 3.5714+4.2857i 4.8571+5.4286i 6.1429+6.5714i 7.4286+7.7143i 8.7143+8.8571i 10+10i]) < 1e-4"]);
});

test("magic, invhilb and few-point splines: the pages' squares, exact inverses", () => {
  holds(["X = magic(6); C = magic(8); s = true; for n = [3:40 255 256 258], M = magic(n); t = n*(n^2+1)/2; s = s && isequal(sort(M(:))', 1:n^2) && all(sum(M) == t) && all(sum(M, 2) == t) && trace(M) == t && trace(fliplr(M)) == t; end"], [
    "s", "magic(4) == [16 2 3 13; 5 11 10 8; 9 7 6 12; 4 14 15 1]", "X(2:2:6, :) == [3 32 7 21 23 25; 8 28 33 17 10 15; 4 36 29 13 18 11]",
    "C(1, 1:6) == [64 2 3 61 60 6]", "isempty(magic(0)) && magic(1) == 1", "invhilb(4) == [16 -120 240 -140; -120 1200 -2700 1680; 240 -2700 6480 -4200; -140 1680 -4200 2800]",
    // (the integers of invhilb(12) are exact in double: their product with the scaled Hilbert matrix is too)
    "sum(sum(invhilb(12))) == 144", "abs(spline([0 1 3], [0 1 9], [.5 2]) - [.25 4]) < 1e-14", "abs(spline([1 3], [2 6], 2) - 4) < 1e-14",
    "abs(spline([0 1], [0 0 1 3], .5) - .125) < 1e-14"]);
  refuses([["spline(1, 2, 3)", /^spline: at least two/], ["spline([1 2], [2 Inf], 3)", /^spline: .*finite/], ["magic(-1)", /negative/], ["invhilb(2.5)", /integer/]]);
});

test("corrcoef: data on a line give exactly 1 or -1, data beside it keep their distance", () => {
  const out = run([
    "R = corrcoef([0 3; 2 1; 4 -1]); disp(R(2) == -1)",
    "x = (1:40)' * 0.5; bad = 0; for k = [-7 -3 -0.5 0.75 3 11], R = corrcoef(x, k * x + 2); bad = bad + (R(1,2) ~= sign(k)) + (R(2,1) ~= sign(k)); end, disp(bad)",
    "R = corrcoef([1 2;2 4;3 6;4 8;7 14], 'Rows', 'pairwise'); disp(R(2) == 1)",
    // (1 - r of 1:4 beside [1 2 3 4+h] is 3 h^2 / 100 but for terms in h^3)
    "h = 2^-20; R = corrcoef([1 2 3 4], [1 2 3 4+h]); disp(abs((1 - R(2)) / (3 * h^2 / 100) - 1) < 0.01)",
  ]);
  assert.deepEqual(out.map((l) => l.trim()).filter(Boolean), ["1", "0", "1", "1"]);
});

test("del2, corrcoef and normest: the pages' numbers and exact values", () => {
  holds(["[X, Y] = meshgrid((0:5)*.5, 0:4); A = [.5377 -1.3077 NaN; 1.8339 -.4336 3.0349; -2.2588 NaN .7254; .8622 3.5784 -.0631; .3188 2.7694 .7147];",
    "R = corrcoef(A, 'Rows', 'complete'); S = corrcoef(A, 'Rows', 'pairwise'); [T, P, L, U] = corrcoef([1 2 3 4 5 6]', [2 1 4 3 6 5]');", "k = 1:6; c = sqrt(k.*fliplr(k)); [e, n] = normest(diag(c, 1) + diag(c, -1));"], [
    "4*del2([1 3 6 10 16 18 29]) == [1 1 1 2 -4 9 22]", "4*del2(2^52 + [0 0 1 3 6]) == [1 1 1 1 1]",
    // (S'*S = [4 4 0; 4 4 0; 0 0 4], whose largest eigenvalue is 8)
    "abs(normest([1 1 1; -1 -1 1; -1 -1 1; 1 1 1])/sqrt(8) - 1) < 1e-6", "abs(normest(sparse([1 1 1; -1 -1 1; -1 -1 1; 1 1 1]))/sqrt(8) - 1) < 1e-6",
    "abs(normest([3 -1; -1 3; -1 3; 3 -1]) - 5.65685424949238) < 1e-13", "abs(normest(sparse([3 -1; -1 3; -1 3; 3 -1])) - 5.65685424949238) < 1e-13", "abs(del2(X.^3 + 2*Y.^3, .5, 1) - (6*X + 12*Y)/4) < 1e-12", "abs(4*del2([0 1 16], [0 1 4]) - 2) < 1e-14",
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
  // (columns that only differ far below their size, and a column near the largest double: exact solutions)
  holds(["C = [1 -1; 0 2^-47]; [x, r, s, f] = lsqnonneg(C, [1; 10]);"], ["isequal(x, [10*2^47 + 1; 10*2^47]) && r == 0 && isequal(s, [0; 0]) && f == 1",
    "lsqnonneg(1e308*[1; 1], [1; 1]) == 1e-308", "abs(lsqnonneg([1 0; 0 1e-20], [1; 1])'./[1 1e20] - 1) < 1e-14"]);
  refuses([["lsqnonneg(eye(2), [1; 2], optimset('TolX', 0))", /positive|TolX/]]);
});
