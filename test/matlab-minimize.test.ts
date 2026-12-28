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
  refuses([["fzero(@cos, [0 1])", /must differ in sign/], ["fzero(@cos, NaN)", /finite/], ["fzero(@(x) NaN, 1)", /real and finite/]]);
});

test("a tolerance of 0 leaves only rounding; negative, NaN and complex ones are refused", () => {
  // (Sagebrush's own rule: the solvers' pages say "positive scalar", optimset's page "nonnegative scalar", none says what 0 does)
  const s = run(["t = struct('TolX', 0, 'TolFun', 0, 'Display', 'final');", "[x, f, g] = fzero(@cos, [1 2], t); fprintf('%d %d\\n', abs(x - pi/2) < 1e-15, g);",
    "[x, f, g, o] = fminbnd(@(x) (x-1)^2, 0, 3, t); fprintf('%d %d\\n', abs(x - 1) < 1e-7, g);", "[x, f, g, o] = fminsearch(@(x) (x-1)^2 + 3, 0, t); fprintf('%d %d\\n', abs(x - 1) < 1e-7, g);"]);
  assert.deepEqual(s.map((l) => l.trim()), ["Zero found in the interval [1, 2]", "1 1", "Optimization terminated:", "with OPTIONS.TolX of 0, the current x is as exact as rounding allows", "1 1",
    "Optimization terminated:", "with OPTIONS.TolX of 0, the current x is as exact as rounding allows",
    "and, with OPTIONS.TolFun of 0, the last points or their values are as close together as rounding allows", "1 1"]);
  refuses(["-1", "NaN", "1i"].flatMap((t): [string, RegExp][] => [["fzero(@cos, [1 2], struct('TolX', T))", /^fzero: TolX must be a nonneg/], ["fminbnd(@cos, 1, 2, struct('TolX', T))", /^fminbnd: TolX must be a nonneg/],
    ["fminsearch(@cos, 1, struct('TolX', T))", /^fminsearch: TolX must be a nonneg/], ["fminsearch(@cos, 1, struct('TolFun', T))", /^fminsearch: TolFun must be a nonneg/]].map(([c, r]) => [(c as string).replace("T))", t + "))"), r as RegExp])));
});

test("fzero from one start: the zero near x0 on either side, also behind an overflow or a pole", () => {
  const cases = [
    ["x+exp(x)", ".1", "-0.56714329040978384"], ["exp(-x)-x", "-.2", "0.56714329040978384"], ["sinh(x)-10", "[-1 -5:.5:-.5]", "asinh(10)"], ["exp(-x)-.5", "-.2", "log(2)"],
    ["log(1+x)-.1", "-.2", "exp(.1)-1"], ["exp(x)-2", "100", "log(2)"], ["tan(x)", ".5", "0"], ["tan(x)-1", "-.2", "pi/4"], ["exp(x)-.1", ".5:.5:5", "log(.1)"],
    ["exp(-x)-.1", "-5:.5:-.5", "log(10)"], ["sqrt(x)-20", "1", "400"], ["exp(x)-1e-3", "3", "log(1e-3)"], ["1/x-1", ".1", "1"]];
  assert.deepEqual(run([...cases.map(([f, x0, z]) => `k = 0; for s = ${x0}, [x, ~, g] = fzero(@(x) ${f}, s); k = k + (g == 1 && abs(x - (${z})) <= 1e-13*max(1, abs(x))); end, fprintf('%d of %d\\n', k, numel(${x0}));`)]),
    cases.map(([, x0]) => (x0 === ".5:.5:5" || x0 === "-5:.5:-.5" ? "10 of 10" : x0[0] === "[" ? "11 of 11" : "1 of 1")));
});

test("fzero from one start: a jump is not a zero, and the zero beside it is found from both sides", () => {
  // (x is a zero only where the function's value is 0 up to rounding: mod, floor and sign change their sign at jumps too)
  const near = [["mod(x,24)-12", "[2 6 11 13 20 23 -2 -11 25]"], ["mod(x,1)-.5", "[.1 .3 .45 .6 .9 1.1 -.1 7.7 20]"],
    ["mod(x,2*pi)-pi", "[1 2 3 4 6 -1]"]];
  assert.deepEqual(run(near.map(([f, x0]) => `k = 0; for s = ${x0}, [x, v, g] = fzero(@(x) ${f}, s); k = k + (g == 1 && abs(v) <= 1e-13 && abs(${f}) <= 1e-13); end, fprintf('%d of %d\\n', k, numel(${x0}));`)),
    ["9 of 9", "9 of 9", "6 of 6"]);
  // (only jumps, and only poles near: never exit flag 1 with a value that isn't 0)
  assert.deepEqual(run(["o = optimset('Display', 'off');", "for f = {@(x) sign(x-1)+.5, @(x) floor(x)+.5, @(x) (x>2)-.5, @(x) tan(x)-tan(1.6069)}, k = 0;",
    "for s = [-1 0 .5 1.5 3], [x, v, g] = fzero(f{1}, s, o); k = k + (g ~= 1 || abs(v) < 1e-9); end, fprintf('%d ', k); end, fprintf('\\n');"]), ["5 5 5 5 "]);
  // (without a zero the message says why x is none)
  assert.deepEqual(run(["[x, v, g] = fzero(@(x) sign(x-1)+.5, 3); fprintf('%d %d\\n', abs(x - 1) < 1e-14, g);"]).map((l) => l.replace(/^.*(, but .*)$/, "$1")),
    [", but the function jumps over 0 there.", "1 -5"]);
});

test("fzero from an interval: a jump is not a zero", () => {
  // (each interval holds one change of sign, a jump at p; the last ones hold a zero, round's on a stretch and at the end)
  const jumps = [["mod(t,24)-12", "13 30", "24"], ["mod(t,24)-12", "23.9 24.05", "24"], ["mod(t,1)-.5", ".7 1.4", "1"], ["mod(t,2*pi)-pi", "4 9", "2*pi"], ["sign(t-1)+.5", "0 3", "1"],
    ["floor(t)+.5", "-.7 .8", "0"], ["(t>2)-.5", "3 0", "2"]];
  assert.deepEqual(run(["for tol = [eps 1e-3 0], o = optimset('Display', 'off', 'TolX', tol);",
    ...jumps.map(([f, ab, p]) => `[x, v, g] = fzero(@(t) ${f}, [${ab}], o); fprintf('%d', g == -5 && abs(x - ${p}) < 2e-3 && abs(v) > .4);`), "fprintf('\\n'); end"]), ["1111111", "1111111", "1111111"]);
  holds(["[a, va, fa] = fzero(@(t) mod(t,24)-12, [2 20]); [b, vb, fb] = fzero(@(x) round(x)-2, [0 2]); [c, ~, fc] = fzero(@(x) x^3-2*x-5, [2 3], optimset('TolX', 1e-3)); [d, vd, fd] = fzero(@(x) nthroot(x-1, 3), [0 5]);"],
    ["fa == 1 && a == 12 && va == 0", "fb == 1 && b == 2 && vb == 0", "fc == 1 && abs(c - 2.0945514815423265) < 1e-3", "fd == 1 && abs(d - 1) < 1e-14"]);
  // (sign(0) is 0: a zero that stands alone at the jump)
  assert.deepEqual(run(["o = optimset('Display', 'off');", ...["sign(x), [-1 2]", "sign(x), 3", "sign(x)*(x^2+1), [-1 3]", "sign(x), [-3 .7]"].map((c) =>
    `[x, v, g] = fzero(@(x) ${c}, o); fprintf('%g %g %d\\n', x, v, g);`)]), ["0 0 1", "0 0 1", "0 0 1", "0 0 1"]);
});

test("fzero from an interval that is short beside its numbers, as dates and clock times", () => {
  // (jumps get -5; a continuous function rounded to cents, or computed in single, keeps its zero)
  assert.deepEqual(run(["o = optimset('Display', 'off'); d = 739000; t = 1735689600;",
    ...[["mod(x,1)-.5", "[d-1/24 d+1/24]", "d"], ["mod(x,60)-30", "[t-10 t+10]", "t"], ["mod(x,3600)-1800", "[t-500 t+900]", "t"], ["mod(x,24)-12", "[1e8+7 1e8+9]", "1e8+8"]].map(([f, ab, p]) =>
      `[x, v, g] = fzero(@(x) ${f}, ${ab}, o); fprintf('%d', g == -5 && abs(x - (${p})) < 1e-4 && abs(v) > .4);`), "fprintf('\\n');",
    ...[["round(100*(1000+200*(x-739000.01)))/100-1000", "[d-1/24 d+1/24]", "d+.01", "3e-5"], ["round(100*(3*(x-1735689603)))/100", "[t-10 t+10]", "t+3", "2e-3"],
      ["double(single(5+(x-739000.01)*2))-5", "[d-1/24 d+1/24]", "d+.01", "1e-6"], ["double(single(100+(x-1735689603)/7))-100", "[t-10 t+10]", "t+3", "1e-4"], ["single(x)-(t+1)", "[t-100 t+90]", "t", "100"],
      ["double(single(x))-(d+.01)", "[d-1/24 d+1/24]", "d", ".05"]].map(([f, ab, z, e]) =>
      `[x, ~, g] = fzero(@(x) ${f}, ${ab}, o); fprintf('%d', g == 1 && abs(x - (${z})) < ${e});`)]), ["1111", "111111"]);
});

test("fzero: a function rounded to cents, or computed in single, has its zero", () => {
  // (the rate of a loan and its payment, the balance or only the interest rounded; from one start and from an interval)
  assert.deepEqual(run(["o = optimset('Display', 'off');", "for c = {{@bal, 200000, 360, 1200, 0.0600699}, {@bali, 200000, 360, 1200, 0.0600699}, {@bali, 20000, 60, 400, 0.0742004920}, {@bali, 300000, 300, 1800, 0.0526274601}}",
    "[h, b, n, p, r] = c{1}{:}; k = 0; for x0 = {.01, .03, .05, .1, [.01 .2], [0 1]}, [x, ~, g] = fzero(@(i) h(i, b, n, p), x0{1}, o); k = k + (g == 1 && abs(x - r) < 5e-7); end, fprintf('%d ', k); end",
    "k = 0; for x0 = [500 1000 2000], [x, ~, g] = fzero(@(p) bal(.05, 200000, 360, p), x0, o); k = k + (g == 1 && abs(x - 1073.643208) < 1e-4); end",
    "[x, ~, g] = fzero(@(x) double(single(x)^2-2), 1, o); fprintf('%d %d\\n', k, g == 1 && abs(x - sqrt(2)) < 1e-6);",
    "function r = bal(i, b, n, p), for j = 1:n, b = round((b*(1+i/12)-p)*100)/100; end, r = b; end",
    "function r = bali(i, b, n, p), for j = 1:n, t = round(b*i/12*100)/100; b = b+t-p; end, r = b; end"]), ["6 6 6 6 3 1 "].map((l) => l.trim()));
});

test("fzero: a function computed only roughly keeps its zero", () => {
  // (rounded results and steps, an integral, an ODE's end, another fzero and a table inside; the zeros are known)
  const rough = [["round(x^2-2,4)", "1", "sqrt(2)", "1e-4"], ["round(1000*exp(-x),1)-250", "3", "log(4)", "1e-3"], ["double(single(exp(x))-3)", "0", "log(3)", "1e-6"],
    ["quad(@(t) exp(-t.^2),0,x,1e-4)-.5", "1", "0.5510394", "1e-3"], ["integral(@(t) cos(t),0,x)-.5", ".2", "pi/6", "1e-9"], ["shoot(x)", "1", "exp(1)", "1e-2"],
    ["fzero(@(y) y^3-x,[0 9])-1.5", "2", "3.375", "1e-8"], ["interp1(0:.5:10,(0:.5:10).^2,x)-7", "3", "2.5+.75/5.5", "1e-9"], ["fminbnd(@(y) (y-x)^2,0,5)-2", "1", "2", "1e-3"],
    ...["1", "[0 5]"].map((x0) => ["sqrt(x^2+1e10)-1e5-1e-5", x0, "sqrt(2)", "1e-5"]), ...["1", "[0 1]"].map((x0) => ["(x+1e8)-1e8-.3", x0, ".3", "3e-8"]),
    ...["1", "[1 2]"].map((x0) => ["double(single(x)^2)-2", x0, "sqrt(2)", "2e-7"])];
  assert.deepEqual(run(["o = optimset('Display', 'off');", ...rough.map(([f, x0, z, tol]) => `[x, ~, g] = fzero(@(x) ${f}, ${x0}, o); fprintf('%d %d\\n', g, abs(x - (${z})) < ${tol});`),
    "function r = shoot(x), [~, y] = ode45(@(t, y) -y, [0 1], x); r = y(end) - 1; end"]), rough.map(() => "1 1"));
});

test("fzero from one start: poles, close zeros and undefined sides", () => {
  holds(["o = optimset('Display', 'off'); [a, ~, fa] = fzero(@(x) tan(x/100-1), 0, o); [b, ~, fb] = fzero(@(x) 1/sin(x)^3-.8, 1.4, o); [c, ~, fc] = fzero(@(x) exp(x^2)+sqrt(1-x), .5, o);",
    "[d, vd, fd] = fzero(@(x) 1/sin(x)+10*x, 3, o); [e, ~, fe] = fzero(@(x) (x-1.7)*(x-2.5), 1000, o); [h, ~, fh, oh] = fzero(@(x) 1/sin(x/100-2), 0, o);"], [
    // (a pole at 100-50*pi is no zero; 1/sin(x)^3 is never between -1 and 1, also not far out; the first undefined value met is complex)
    "fa == 1 && abs(a - 100) < 1e-11", "fb == -5 && abs(b - pi) < 1e-14", "fc == -4 && isnan(c)",
    // (a zero just behind the pole at pi, and two zeros seen from far away)
    "fd == 1 && abs(d - 3.173112669067783) < 1e-13 && abs(vd) < 1e-11", "fe == 1 && e == 2.5",
    // (a pole where the last few numbers all give the same value is still told as a pole, not as a jump)
    "fh == -5 && abs(h - 200 + 100*pi) < 1e-12 && contains(oh.message, 'singular point')"]);
});

test("fzero: calls, the interval named, states and the display after a pole", () => {
  // (tan(x)-1 from -.2 and 1/x-1 from .1 meet a pole before their zero; pos raises an error across 0 from the start)
  assert.deepEqual(run(["global n", "o = optimset('Display', 'off');", "for c = {{@(x) 1/x-1, .1}, {@(x) tan(x)-1, -.2}, {@(x) exp(x)-2, 100}, {@(x) 1/(x-1)+2, 2.2}, {@(x) pos(x)-100, 1}}",
    "f = c{1}{1}; n = 0; [x, ~, g, q] = fzero(@(x) counted(f, x), c{1}{2}, o); w = sscanf(regexprep(q.message, '^.*\\[|\\].*$', ''), '%g, %g');",
    // (the interval named holds the zero, and the function has two signs at its ends)
    "fprintf('%d%d%d%d ', g == 1, n == q.funcCount, w(1) <= x && x <= w(2), f(w(1))*f(w(2)) < 0); end, fprintf('\\n');",
    "function y = counted(f, x), global n, n = n + 1; y = f(x); end", "function y = pos(x), if x <= 0, error('only x > 0'); end, y = x + 1; end"]), ["1111 1111 1111 1111 1111 "]);
  const s = run(["fzero(@(x) 1/x - 1, .1, optimset('Display', 'iter'));"]);
  const heads = s.map((l) => (/^(Search for a zero|The sign changes|Search for an|Zero found| Func-count +[ax])/.exec(l) ?? [""])[0].trim().replace(/  +/, " ")).filter((l) => l);
  assert.deepEqual(heads, ["Search for an", "Func-count a", "Search for a zero", "Func-count x", "The sign changes", "Func-count a", "Search for a zero", "Func-count x", "Zero found"]);
  assert.equal(s[s.length - 1].replace("Zero found", "Search for a zero") + ":", s.filter((l) => l.startsWith("Search for a zero")).pop());
  const counts = steps(s, 0).map((l) => Number(l.split(" ")[0]));
  assert.ok(counts.every((c, i) => !i || c >= counts[i - 1]), counts.join(" "));
  // (one init, one done, and iterations that go on through both phases)
  assert.deepEqual(run(["global S", "S = {}; [~, ~, ~, q] = fzero(@(x) 1/x - 1, .1, optimset('OutputFcn', @rec)); k = cellfun(@(s) s{1}, S, 'UniformOutput', false); t = cellfun(@(s) s{2}, S);",
    "fprintf('%d', [sum(strcmp(k, 'init')) strcmp(k{1}, 'init') sum(strcmp(k, 'done')) strcmp(k{end}, 'done') all(ismember(diff(t(2:end)), [0 1])) t(end) == q.iterations + q.intervaliterations]); fprintf('\\n');",
    "function s = rec(x, v, st), global S; S{end+1} = {st, v.iteration}; s = false; end"]), ["111111"]);
});

test("fzero: an error of the function, FunValCheck's, and the messages without a zero", () => {
  assert.deepEqual(run(["o = optimset('Display', 'off');", "try, fzero(@pos, 1, o); catch e, disp(e.message), end", "try, fzero(@far, 1, o); catch e, disp(e.message), end",
    // (fzero's page: 'on' "displays an error when the objective function returns a value that is complex, Inf, or NaN")
    "try, fzero(@(x) sqrt(x)-20, 1, optimset('FunValCheck', 'on')); catch e, disp(e.message), end",
    // (the point named is the first where the function has no finite real value)
    "for c = {@(x) sqrt(x) + 1, @(x) exp(x), @(x) exp(-x^2)}, [x, ~, g, q] = fzero(c{1}, 1, o); w = sscanf(regexprep(q.message, '^.* x = ', ''), '%g');",
    "if isempty(w), w = 0; end, fprintf('%d %d %d\\n', isnan(x), g, isfinite(c{1}(w(1))) && isreal(c{1}(w(1)))); end",
    "function y = pos(x), if x <= 0, error('only x > 0'); end, y = x + 1; end", "function y = far(x), if x > 3, error('too far'); end, y = x^2 + 1; end"]),
    ["only x > 0", "too far", "fzero: the function returned a complex value at x = -0.0625 (FunValCheck is on).", "1 -4 0", "1 -3 0", "1 -6 1"]);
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

test("fminsearch: the first simplex from 0 and the shrink, by the points asked for", () => {
  // (fminsearch's algorithm in "Optimizing Nonlinear Functions": 0.00025 for a component that is 0; a shrink takes v(i) to
  // x(1) + (x(i) - x(1))/2. The function is 0 at [1 1] and 1 elsewhere: the simplex [1 1], [1.05 1], [1 1.05] reflects its last
  // point to [1.05 .95], contracts it to [1.0125 1.025], and gains nothing)
  const asked = (x0: string, n: number) => run([`fminsearch(@say, ${x0}, optimset('MaxIter', ${n}, 'Display', 'off'));`, "function y = say(x), fprintf('%.10g %.10g\\n', x); y = 1 - isequal(x, [1 1]); end"]).slice(0, 7);
  assert.deepEqual(asked("[0 0]", 1).slice(0, 3), ["0 0", "0.00025 0", "0 0.00025"]);
  assert.deepEqual(asked("[1 1]", 2), ["1 1", "1.05 1", "1 1.05", "1.05 0.95", "1.0125 1.025", "1.025 1", "1 1.025"]);
});

test("the output function: init, iter and done, and a stop", () => {
  assert.deepEqual(run(["stop = @(x, v, s) strcmp(s, 'iter') && v.iteration == 2;",
    "for c = {@() fzero(@(x) x^3 - 2, [0 9], optimset('OutputFcn', stop, 'Display', 'off')), @() fminbnd(@sin, 0, 6, optimset('OutputFcn', stop, 'Display', 'off')), @() fminsearch(@(x) x^2, 1, optimset('OutputFcn', stop, 'Display', 'off'))}",
    "[x, f, g, o] = c{1}(); fprintf('%d %d\\n', g, o.iterations); end"]), ["-1 2", "-1 2", "-1 2"]);
});
