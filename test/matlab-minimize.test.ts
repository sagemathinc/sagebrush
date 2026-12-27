import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_minimize.py: fzero, fminbnd and fminsearch. The rows of steps are those the documentation prints: fzero's and
// fminbnd's pages, "Roots of Scalar Functions" and fminsearch's iterative display; the rest are known zeros and minima.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: lines.join("\n") + "\n", encoding: "utf8", timeout: 120000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout.split("\n").filter((l) => l.trim() !== "" && !/^(Plot: |Figure |Saved |\(figures are )/.test(l));
};
/** each line of MATLAB code is true */
const holds = (setup: string[], conditions: string[]) =>
  assert.deepEqual(run([...setup, ...conditions.map((c) => `disp(all(${c}, 'all'))`)]).map((l, i) => (l === "   1" ? "" : `${conditions[i]}: ${l}`)), conditions.map(() => ""));
/** each call is an error whose message matches */
const refuses = (cases: [string, RegExp][]) => {
  const out = run(cases.map(([c]) => `try, ${c}; disp('no error'), catch e, disp(e.message), end`));
  assert.equal(out.length, cases.length, out.join("\n"));
  cases.forEach(([c, re], i) => assert.match(out[i], re, c));
};

/** the rows of an iterative display: the numbers of the given columns and the step's name */
const steps = (lines: string[], ...columns: number[]) =>
  lines.map((l) => /^ +(\d.*?)  +([a-z][a-z ]*)$/.exec(l)).filter((m) => m).map((m) => [...columns.map((c) => m![1].split(/ +/)[c]), m![2]].join(" "));

test("fzero: the published steps from an interval", () => {
  const h = run(["h = @(x) 1./((x-.3).^2+.01) + 1./((x-.9).^2+.04) - 6;", "[x, fv, fl, o] = fzero(h, [-1 1], optimset('Display', 'iter'));", "fprintf('%.6g %d %d\\n', x, fl, o.funcCount)"]);
  assert.deepEqual(steps(h, 0, 1).slice(1, 9), ["3 -0.513876 interpolation", "4 -0.513876 bisection", "5 -0.473635 interpolation", "6 -0.115287 bisection",
    "7 -0.115287 interpolation", "8 -0.132562 interpolation", "9 -0.131666 interpolation", "10 -0.131618 interpolation"]);
  assert.equal(h[h.length - 1], "-0.131618 1 13");
});

test("fzero: from one start; flags, single values, and what is refused", () => {
  holds([], [
    "abs(fzero(@sin, 3) - pi) < 1e-15", "abs(fzero(@(x) x^3 - 2*x - 5, 2) - 2.0945514815423265) < 1e-14", "fzero(@(x) x, 0) == 0",
    "abs(fzero(@(x) atan(x - 1e10), 1) - 1e10) < 1e-4", "abs(fzero(@log, 4) - 1) < 1e-15", "isa(fzero(@(x) x^2 - 2, single(1)), 'single')",
    "abs(fzero(@(x) x^2 - 2, single(1)) - sqrt(single(2))) < 5e-7", "abs(fzero(@cos, [2 1]) - pi/2) < 1e-15"]);
  assert.deepEqual(run(["for c = {@(x) 1/(x-3), @(x) atan(x)^2 + 1, @(x) sqrt(x) + 1, @(x) x^2 + 1}, [x, ~, f] = fzero(c{1}, 2.5, optimset('Display', 'off')); fprintf('%.4f %d\\n', x, f); end"]),
    ["3.0000 -5", "NaN -6", "NaN -4", "NaN -3"]);
  refuses([["fzero(@cos, [0 1])", /must differ in sign/], ["fzero(@cos, NaN)", /finite/], ["fzero(@(x) NaN, 1)", /real and finite/],
    ["fzero(@cos, [1 2], optimset('TolX', 0))", /positive/]]);
});

test("fzero: a 0 that is only an underflow, close zeros, short intervals and infinite ends", () => {
  assert.deepEqual(run(["o = optimset('Display', 'off');",
    // (none of these has a zero: exp and exp(-x) die out to 0, 1/(1+|x|) isn't 0 at any single number)
    "for c = {@() fzero(@exp, -1, o), @() fzero(@(x) exp(-x), 0, o), @() fzero(@(x) 1/(1+abs(x)), single(1), o), @() fzero(@(x) single(1/(1+abs(x))), 1, o)}",
    "[x, f, g] = c{1}(); fprintf('%d %d %d\\n', isnan(x), isnan(f), g); end"]), ["1 1 -3", "1 1 -3", "1 1 -6", "1 1 -6"]);
  holds(["[a, ~, fa, oa] = fzero(@(x) x^2-2, [1.41415 1.41430], optimset('TolX', 1e-4)); [b, ~, fb] = fzero(@(x) (x-.01)*(x-.02), 0);",
    "[c, vc, fc] = fzero(@(x) max(x-1, 0), 2); [d, vd, fd, od] = fzero(@(x) round(x)-2, [0 2]); [e, ve, fe, oe] = fzero(@(x) x-3, 3);",
    "[t, ~, ft] = fzero(@(x) x/1e-310 - 1, [0 1e-309], optimset('TolX', 1e-320)); h = @(x) single(x-.1); [s, vs, fs] = fzero(h, .1);",
    "n = 0; [p, ~, fp, op] = fzero(@(x) 1/(x-3), [2 4.5], optimset('Display', 'off')); [q, ~, ~, oq] = fzero(@cos, [1 2]);"], [
    // (a last look for a pole can take up to 4 evaluations, which aren't iterations)
    "fa == 1 && abs(a - sqrt(2)) < 1e-4 && oa.funcCount <= oa.iterations + 6", "fb == 1 && min(abs(b - [.01 .02])) < 1e-15",
    "c == 1 && vc == 0 && fc == 1", "d == 2 && vd == 0 && fd == 1 && od.funcCount == 2 && od.iterations == 0",
    "e == 3 && ve == 0 && fe == 1 && oe.funcCount == 1", "ft == 1 && abs(t - 1e-310) <= 1e-320",
    // (single values: a point of x0 comes back as it was given)
    "s == .1 && vs == 0 && fs == 1 && isa(s, 'double')", "fp == -5 && abs(p - 3) < 1e-14", "oq.funcCount == oq.iterations + 2"]);
  refuses([["fzero(@(x) 1/x, [-1 0])", /^fzero: the function is infinite at the interval end 0/], ["fzero(@(x) 1/x, [0 -1])", /^fzero: the function is infinite at the interval end 0/],
    ["fzero(@(x) 1/x, [0 1])", /^fzero: the function is infinite at the interval end 0/]]);
});

test("fzero: funcCount is the number of calls, and the display's interval is the one found", () => {
  assert.deepEqual(run(["global n", "for c = {{@(x) single(x)^2 - 2, 1}, {@(x) max(x-1, 0), 2}, {@(x) (x-.01)*(x-.02), 0}, {@tan, [1 2]}, {@(x) x - 3, 3}}",
    "n = 0; [~, ~, ~, o] = fzero(@(x) counted(c{1}{1}, x), c{1}{2}, optimset('Display', 'off')); fprintf('%d ', n == o.funcCount); end, fprintf('\\n');",
    "function y = counted(f, x), global n, n = n + 1; y = f(x); end"]), ["1 1 1 1 1 "]);
  const s = run(["fzero(@(x) (x-.01)*(x-.02), 0, optimset('Display', 'iter'));"]);
  assert.ok(s.includes("Search for a zero in the interval [0, 0.0125]:"), s.join("\n"));
  assert.deepEqual(steps(s, 0).slice(0, 5), ["1 initial interval", "3 search", "4 search", "4 initial", "5 interpolation"]);
  assert.equal(s[s.length - 1], "Zero found in the interval [0, 0.0125]");
});

test("fminbnd: the published steps, minima at an end, limits and NaN", () => {
  const s = run(["fminbnd(@sin, 0, 2*pi, optimset('Display', 'iter'));"]);
  assert.deepEqual(steps(s, 1), ["2.39996 initial", "3.88322 golden", "4.79993 golden", "5.08984 parabolic", "4.70582 parabolic", "4.7118 parabolic",
    "4.71239 parabolic", "4.71236 parabolic", "4.71242 parabolic"]);
  holds(["[a, f, g] = fminbnd(@(x) x, 1, 2); [b, f2, g2] = fminbnd(@sin, 2, 1, optimset('Display', 'off')); [c, f3, g3, o] = fminbnd(@sin, 0, 6, optimset('MaxIter', 3, 'Display', 'off'));"], [
    "a > 1 && a - 1 <= 2*(1e-4 + 3*a*sqrt(eps)) && g == 1", "isnan(b) && g2 == -2", "g3 == 0 && o.iterations == 3",
    // (a NaN is worse than any number unless FunValCheck asks for an error)
    "abs(fminbnd(@(x) (x-1)^2 + 0/(x < 3), 0, 4) - 1) < 1e-4"]);
  holds(["[a, f, g] = fminbnd(@(x) (x<.5)*(x-.1)^2/max(.3-x, 0), 0, 1); o = optimset('Display', 'off'); [b, f2, g2, o2] = fminbnd(@(x) NaN, 0, 1, o);",
    "[c, f3, g3] = fminbnd(@(x) Inf, 0, 1, o); [d, ~, g4] = fminbnd(@(x) abs(x - 1e-310)/1e-310, 0, 1e-309, optimset('TolX', 1e-320));"], [
    "abs(a - .1) < 1e-4 && isfinite(f) && g == 1", "isnan(f2) && g2 == 0 && contains(o2.message, 'NaN or Inf at every point')", "f3 == Inf && g3 == 0",
    "g4 == 1 && abs(d - 1e-310) < 1e-317"]);
  // (the search for a finite value ends at the caller's limits alone: this one is finite on a stretch that 100 points miss)
  holds(["f = @(x) (x-.70005)^2/(x > .7 && x < .7001); [a, v, g, o] = fminbnd(f, 0, 1, optimset('MaxFunEvals', 1e5, 'MaxIter', 1e5, 'TolX', 1e-8));",
    "[~, ~, h, p] = fminbnd(@(x) NaN, 0, 1, optimset('Display', 'off', 'MaxFunEvals', 700, 'MaxIter', 1e4)); [~, ~, k, q] = fminbnd(@(x) NaN, 0, 1, optimset('Display', 'off'));"], [
    "g == 1 && abs(a - .70005) < 1e-6 && v < 1e-12 && o.funcCount > 100", "h == 0 && p.funcCount == 700", "k == 0 && q.funcCount == 500"]);
  refuses([["fminbnd(@(x) NaN, 0, 1, optimset('FunValCheck', 'on'))", /NaN/], ["fminbnd(@(x) 1i*x, 0, 1)", /complex/]]);
});

test("fminsearch: the published display's 35 steps, and known minima", () => {
  const s = run(["f = @(x) 21*exp(-(x(1)-x(2))^2 - 2*x(1)^2)*cos(x(2))*sin(2*x(2));", "x = fminsearch(f, [.25 -.25], optimset('Display', 'iter')); fprintf('%.4f %.4f\\n', x)"]);
  assert.deepEqual(steps(s, 0, 1).filter((l) => !l.startsWith("0 ")).join("|"), ["1 3 initial simplex", "2 5 expand", "3 7 expand", "4 9 expand", "5 11 expand", "6 13 expand",
    "7 15 reflect", "8 17 contract outside", "9 19 contract inside", "10 21 expand", "11 23 contract inside", "12 25 reflect", "13 27 reflect", "14 28 reflect",
    "15 29 reflect", "16 31 contract outside", "17 33 contract inside", "18 35 contract inside", "19 37 contract inside", "20 39 contract inside", "21 41 reflect",
    "22 43 contract inside", "23 45 contract inside", "24 47 contract inside", "25 49 reflect", "26 51 contract inside", "27 53 contract inside", "28 55 contract inside",
    "29 57 contract outside", "30 59 contract inside", "31 61 contract inside", "32 63 contract inside", "33 65 contract outside", "34 67 contract inside",
    "35 69 contract inside"].join("|"));
  assert.equal(s[s.length - 1], "-0.1696 -0.5086");
  holds(["r = @(x) 100*(x(2)-x(1)^2)^2 + (1-x(1))^2; [x, f, g] = fminsearch(r, [-1.2 1]);",
    "y = fminsearch(@(x) sum(sum((x - [1 2; 3 4]).^2)), zeros(2), optimset('TolX', 1e-8, 'TolFun', 1e-8));"], [
    "abs(x - 1) < 1e-4", "strcmp(sprintf('%.6g', f), '8.17766e-10') && g == 1", "abs(y - [1 2; 3 4]) < 1e-7"]);
  // (fval is what the function returned at x, and no finite value is no success)
  holds(["[x, f, g] = fminsearch(@(x) (x<=1)/max(1-x, 0), 1, optimset('MaxIter', 1, 'Display', 'off')); [y, f2, g2, o2] = fminsearch(@(x) NaN, 1, optimset('Display', 'off'));"], [
    "x == 1 && f == Inf && g == 0", "y == 1 && isnan(f2) && g2 == 0 && contains(o2.message, 'no finite function value')"]);
});

test("the output function: init, iter and done, and a stop", () => {
  assert.deepEqual(run(["stop = @(x, v, s) strcmp(s, 'iter') && v.iteration == 2;",
    "for c = {@() fzero(@(x) x^3 - 2, [0 9], optimset('OutputFcn', stop, 'Display', 'off')), @() fminbnd(@sin, 0, 6, optimset('OutputFcn', stop, 'Display', 'off')), @() fminsearch(@(x) x^2, 1, optimset('OutputFcn', stop, 'Display', 'off'))}",
    "[x, f, g, o] = c{1}(); fprintf('%d %d\\n', g, o.iterations); end"]), ["-1 2", "-1 2", "-1 2"]);
});
