import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// lib/_matlab_randnum.py: randn, randi and randperm by published methods. The normal quantiles are the paper's test data
// (Wichura, AS 241, p. 480) and Phi's values; the bounds of the statistics are 5 standard deviations and more.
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

test("randn, randi, randperm: a seed gives the numbers again, and pieces make the whole", () => {
  holds(["rng(3); a = randn(1, 9000); rng(3); b = [randn(1, 5) randn(1, 0) randn(1, 8995)];",
    "rng(3); c = randi([-5 5], 1, 9000); rng(3); d = [randi([-5 5], 1, 7) randi([-5 5], 1, 8993)];",
    "rng(3); p = randperm(100); rng(3); q = randperm(100);",
    "rng(3); u = rand(1, 4); rng(3); z = randn(1, 4);"], [
    "isequal(a, b)", "isequal(c, d)", "isequal(p, q)",
    // (each normal number is the quantile of one uniform number)
    "abs(0.5*erfc(-z/sqrt(2)) - u) < 1e-15",
  ]);
});

test("randn: mean, variance, tails; randi and randperm: every value as often as another", () => {
  holds(["rng(1); x = randn(1e6, 1);", "v = randi(6, 6e5, 1); n = accumarray(v, 1);",
    "w = mod(randi(3*2^30, 3e5, 1), 3); m = accumarray(w + 1, 1);",
    "y = randi(3*2^51, 3e4, 1); m2 = accumarray(mod(y, 3) + 1, 1); h2 = accumarray(floor((y - 1)/(3*2^48)) + 1, 1);",
    "s = zeros(1, 8); for k = 1:6000, p = randperm(3); i = 4*(p(1) > p(2)) + 2*(p(1) > p(3)) + (p(2) > p(3)) + 1; s(i) = s(i) + 1; end",
    "t = zeros(4); for k = 1:6000, p = randperm(4, 2); t(p(1), p(2)) = t(p(1), p(2)) + 1; end"], [
    "abs(mean(x)) < 5e-3", "abs(var(x) - 1) < 8e-3", "abs(mean(x.^4) - 3) < 0.05",
    "abs(sum(abs(x) > 3) - 2699.8) < 300", "abs(n - 1e5) < 1500",
    // (without rejection one of the three would come twice as often)
    "abs(m - 1e5) < 1300",
    // (each of the 6 orders of 3, and each of the 12 ordered pairs out of 4, as often as another)
    "nnz(s) == 6 && all(abs(s(s > 0) - 1000) < 145)", "nnz(t) == 12 && all(diag(t) == 0) && all(abs(t(t > 0) - 500) < 107)",
    // (a range of more than 2^32 values takes two words for each number: the low and the high digits are even)
    "abs(m2 - 1e4) < 420", "abs(h2 - 3750) < 300",
    "min(randi([5 10], 1000, 1)) == 5 && max(randi([5 10], 1000, 1)) == 10",
  ]);
});

test("randi and randperm: ends, large ranges, classes and empty sizes", () => {
  holds(["rng(2); b = randi(2^53, 1, 2000); k = randperm(2^40, 5);"], [
    "b >= 1 & b <= 2^53 & b == floor(b)", "max(b) > 2^52", "k >= 1 & k <= 2^40 & k == floor(k)", "numel(unique(k)) == 5",
    "isequal(sort(randperm(1000)), 1:1000)", "numel(unique(randperm(1000, 50))) == 50",
    "isequal(size(randperm(0)), [1 0]) && isequal(size(randperm(5, 0)), [1 0])",
    "isequal(randi([4 4], 2, 3), 4*ones(2, 3))", "isa(randi([-3 3], 2, 'int8'), 'int8') && isa(randn(2, 'single'), 'single')",
    "isequal(size(randn(0, 3)), [0 3])",
  ]);
  // (above 2^32 values: whole-number arithmetic on MT19937's words, worked out by a reviewer apart from this code; the sixth
  // number of the first row is drawn twice)
  holds(["rng(265); a = randi([-2^53 2^53], 1, 6); rng(1); b = randi(3*2^31, 1, 4);"], [
    "isequal(a, [394926760417453 3486301386364398 -6819161838987404 -8646791259051671 5103514381064263 -6448652419569745])",
    "isequal(b, [2686643769 4640655188 736895 1947762738])"]);
  refuses([["randperm(-1)", /nonnegative/], ["randperm(3, 4)", /K must be/], ["randi([2 1])", /imin <= imax/], ["randi(2^60)", /not supported/]]);
});
