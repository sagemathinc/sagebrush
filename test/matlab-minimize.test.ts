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

test("fminbnd: the published steps, minima at an end, limits and NaN", () => {
  const s = run(["fminbnd(@sin, 0, 2*pi, optimset('Display', 'iter'));"]);
  assert.deepEqual(steps(s, 1), ["2.39996 initial", "3.88322 golden", "4.79993 golden", "5.08984 parabolic", "4.70582 parabolic", "4.7118 parabolic",
    "4.71239 parabolic", "4.71236 parabolic", "4.71242 parabolic"]);
  holds(["[a, f, g] = fminbnd(@(x) x, 1, 2); [b, f2, g2] = fminbnd(@sin, 2, 1, optimset('Display', 'off')); [c, f3, g3, o] = fminbnd(@sin, 0, 6, optimset('MaxIter', 3, 'Display', 'off'));"], [
    "a > 1 && a - 1 <= 2*(1e-4 + 3*a*sqrt(eps)) && g == 1", "isnan(b) && g2 == -2", "g3 == 0 && o.iterations == 3",
    // (a NaN is worse than any number unless FunValCheck asks for an error)
    "abs(fminbnd(@(x) (x-1)^2 + 0/(x < 3), 0, 4) - 1) < 1e-4"]);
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
});

test("the output function: init, iter and done, and a stop", () => {
  assert.deepEqual(run(["stop = @(x, v, s) strcmp(s, 'iter') && v.iteration == 2;",
    "for c = {@() fzero(@(x) x^3 - 2, [0 9], optimset('OutputFcn', stop, 'Display', 'off')), @() fminbnd(@sin, 0, 6, optimset('OutputFcn', stop, 'Display', 'off')), @() fminsearch(@(x) x^2, 1, optimset('OutputFcn', stop, 'Display', 'off'))}",
    "[x, f, g, o] = c{1}(); fprintf('%d %d\\n', g, o.iterations); end"]), ["-1 2", "-1 2", "-1 2"]);
});
