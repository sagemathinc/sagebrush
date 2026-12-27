import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// mean and median with Weights, prctile and quantile of all values or several dimensions, and cov's 'omitrows': the
// rules of their MathWorks pages. The numbers are worked out by hand from those rules.

const CLI = join(__dirname, "..", "src", "cli.js");

/** each expression's class, size and mat2str, or its error, in one process; "statements :: expression" */
function values(cases: [string, string][]): void {
  const code = cases.map(([c]) => {
    const [pre, ex] = c.includes(" :: ") ? c.split(" :: ") : ["", c];
    return `try, ${pre} x = ${ex}; fprintf('@%s %s %s\\n', class(x), strjoin(string(size(x)), 'x'), mat2str(x(:).', 8)); catch e, fprintf('@! %s\\n', e.message); end`;
  });
  const got = execFileSync(process.execPath, [CLI, "--matlab", "-c", code.join("\n")], { encoding: "utf8" })
    .split(/^@/m).slice(1).map(s => s.trim());
  assert.deepEqual(got.map((g, i) => [cases[i][0], g]), cases);
}

test("mean with Weights: sum(W.*A)/sum(W) along one dimension, W a vector or of A's size", () => values([
  ["mean([2 10; 4 20; 9 60], Weights=[1 2 1])", "double 1x2 [4.75 27.5]"],
  ["mean([2 10; 4 20; 9 60], 'Weights', [1; 2; 1])", "double 1x2 [4.75 27.5]"],
  ["mean([2 10; 4 20], 2, Weights=[3 1])", "double 2x1 [4 8]"],
  ["mean([2 10; 4 20], Weights=[3 1; 1 1])", "double 1x2 [2.5 15]"],
  ["mean([2 10; 4 20], 2, Weights=[3 1; 1 1])", "double 2x1 [4 12]"],
  ["mean(reshape(1:8, 2, 2, 2), 3, Weights=[1 3])", "double 2x2 [4 5 6 7]"],
  ["mean(7, Weights=2)", "double 1x1 7"],
  ["mean([2 4], 3, Weights=5)", "double 1x2 [2 4]"],
  // (a value of weight 0 counts for nothing; weights of sum 0: 0/0)
  ["mean([1 2 100], Weights=[1 1 0])", "double 1x1 1.5"],
  ["mean([1 2], Weights=[0 0])", "double 1x1 NaN"],
  ["mean([1 NaN 4], Weights=[1 1 2])", "double 1x1 NaN"],
  ["mean([1 NaN 4], 'omitnan', Weights=[1 1 2])", "double 1x1 3"],
  ["mean([NaN 1; NaN 3], 1, 'omitmissing', Weights=[1 3])", "double 1x2 [NaN 2.5]"],
  ["mean([1 Inf], Weights=[1 1])", "double 1x1 Inf"],
  ["mean([1e308 1.5e308], Weights=[1 1])", "double 1x1 1.25e+308"],
  ["mean([1+2i 3-2i], Weights=[1 3])", "double 1x1 2.5-1i"],
  ["mean(int8([100 120]), Weights=[1 3])", "double 1x1 115"],
  ["mean([true false], Weights=[1 3])", "double 1x1 0.25"],
  ["mean(single([1 2]), Weights=[1 3])", "single 1x1 1.75"],
  ["mean(single([1 2]), 'double', Weights=[1 3])", "double 1x1 1.75"],
  ["mean(zeros(0, 3), Weights=zeros(0, 1))", "double 1x3 [NaN NaN NaN]"],
]));

test("median with Weights: the value at which the weights pass half of their sum", () => values([
  ["median([10 20 30], Weights=[1 1 3])", "double 1x1 30"],
  ["median([30 10 20], Weights=[1 1 1])", "double 1x1 20"],
  ["median([5 1; 3 8; 4 2], Weights=[4 1 2])", "double 1x2 [5 1]"],
  ["median([5 1 4; 3 8 9], 2, Weights=[1 1 3])", "double 2x1 [4 9]"],
  ["median([5 1; 3 8], Weights=[1 5; 2 4])", "double 1x2 [3 1]"],
  // (half exactly, between two equal values)
  ["median([7 7 1 9], Weights=[1 1 1 1])", "double 1x1 7"],
  ["median([1 50 2], Weights=[1 0 3])", "double 1x1 2"],
  ["median([-Inf 2 Inf], Weights=[1 1 5])", "double 1x1 Inf"],
  ["median([1 NaN 3], Weights=[1 1 3])", "double 1x1 NaN"],
  ["median([1 NaN 3], 'omitnan', Weights=[1 9 3])", "double 1x1 3"],
  ["median([NaN 1; NaN 2], 'omitnan', Weights=[1 3])", "double 1x2 [NaN 2]"],
  ["median(int8([1 2 3]), Weights=[1 1 5])", "int8 1x1 3"],
  ["median(single([1 2 3]), Weights=[5 1 1])", "single 1x1 1"],
  ["median([true false], Weights=[3 1])", "logical 1x1 true"],
]));

test("Weights: what the pages exclude or leave open is refused", () => {
  const half = "! median: weights of which half lie on each side, between two different values, are not supported in Sagebrush: median's page doesn't say whether the median is one of the two or their mean.";
  values([
    ["median([1 2], Weights=[1 1])", half],
    // (0.1 + 0.2 and 0.3 are not the same double: still half and half)
    ["median([1 2 3], Weights=[0.1 0.2 0.3])", half],
    ["median([1 2], Weights=[0 0])", "! median: weights whose sum is 0 are not supported in Sagebrush: median's page doesn't say what their median is."],
    ["median([1 2], Weights=[1 NaN])", "! median: a weight that is NaN is not supported in Sagebrush: median's page doesn't say what it does."],
    ["mean([1 2], 'omitnan', Weights=[1 NaN])", "! mean: a weight that is NaN is not supported in Sagebrush: mean's page doesn't say what it does."],
    ["median([1i 2 3], Weights=[1 1 1])", "! median: Weights is not supported for complex input in Sagebrush: median's page doesn't cover it."],
    ["mean([1 2; 3 4], 'all', Weights=[1 1])", "! mean: Weights goes with one dimension, not with several or 'all'."],
    ["median([1 2; 3 4], [1 2], Weights=[1 1])", "! median: Weights goes with one dimension, not with several or 'all'."],
    ["mean([1 2; 3 4], Weights=[1 1 1])", "! mean: the weights must be a vector of 2, the elements along the dimension, or an array of A's size."],
    ["mean([1 2; 3 4], Weights=[1 1 1; 1 1 1])", "! mean: the weights must be a vector of 2, the elements along the dimension, or an array of A's size."],
    // ("If W is a vector, it must have the same length as the operating dimension")
    ["mean([2 4], 1, Weights=[2 2])", "! mean: a vector of weights must have as many elements as the dimension it goes along, here 1; mean's page takes weights of A's size only where they are no vector."],
    ["median([2; 4], 2, Weights=[1; 2])", "! median: a vector of weights must have as many elements as the dimension it goes along, here 1; median's page takes weights of A's size only where they are no vector."],
    ["mean([1 2], Weights=[-1 2])", "! mean: the weights must be nonnegative and finite."],
    ["mean([1 2], Weights=[1 Inf])", "! mean: the weights must be nonnegative and finite."],
    ["mean([1 2], Weights=int8([1 2]))", "! mean: the weights must be a real double or single array."],
    ["mean(int8([1 2]), 'native', Weights=[1 2])", "! mean: 'native' with Weights is not supported for int8 input."],
  ]);
});

// (n values: the k-th smallest is the 100 (k - 0.5)/n percentile, linear between)
test("prctile and quantile of all values and over several dimensions", () => values([
  ["prctile([4 1; 3 2], [25 50 100], 'all')", "double 3x1 [1.5 2.5 4]"],
  ["quantile([4 1; NaN 2], 0.5, 'all')", "double 1x1 2"],
  ["quantile([4 1; 3 2], 3, 'all')", "double 3x1 [1.5 2.5 3.5]"],
  ["prctile([4 1 3 2], [25; 50], 'all')", "double 2x1 [1.5 2.5]"],
  ["prctile([4 1 3 2], [25 50], 'all')", "! prctile: 'all' with a vector A is supported in Sagebrush only for one value or a column of them: the page doesn't say whether the result is a row or a column. Leave 'all' out for a row."],
  ["prctile(reshape(1:8, 2, 2, 2), [25 50], [1 2])", "double 2x1x2 [1.5 2.5 5.5 6.5]"],
  ["prctile(reshape(1:8, 2, 2, 2), [25 50], [2 1])", "double 2x1x2 [1.5 2.5 5.5 6.5]"],
  // (1 2 5 6 and 3 4 7 8)
  ["quantile(reshape(1:8, 2, 2, 2), [0.25 0.5 0.75], [1 3])", "double 3x2 [1.5 3.5 5.5 3.5 5.5 7.5]"],
  // (1 3 5 7 and 2 4 6 8)
  ["quantile(reshape(1:8, 2, 2, 2), [0.25 0.5 0.75], [2 3])", "double 2x3 [2 3 4 5 6 7]"],
  ["quantile(reshape(1:8, 2, 2, 2), 3, [2 3])", "double 2x3 [2 3 4 5 6 7]"],
  ["quantile(reshape(1:24, 2, 3, 2, 2), 0.5, [2 4])", "double 2x1x2 [9 10 15 16]"],
  ["prctile([4 1; 3 2], [0 100], [2 3])", "double 2x2 [1 2 4 3]"],
  ["prctile([4 1; 3 2], [0 100], [3 4])", "double 2x2x2 [4 3 1 2 4 3 1 2]"],
  ["prctile(single([4 1; 3 2]), 50, [1 2])", "single 1x1 2.5"],
  ["prctile([4 1; 3 2], 50, [1 1])", "! prctile: the same dimension twice is not supported in Sagebrush."],
  ["prctile([4 1; 3 2], 50, [1 1.5])", "! prctile: the dimensions must be a vector of positive integers."],
  ["prctile([4 1; 3 2], 50, 1, 2)", "! Too many input arguments."],
  ["prctile([4 1; 3 2], 50, 'all', 2)", "! Too many input arguments."],
]));

test("cov 'omitrows': the rows with a NaN left out and not counted", () => values([
  // (left: [1 2; 3 8; 5 5], means 3 and 5)
  ["cov([1 2; NaN 4; 3 8; 5 5], 'omitrows')", "double 2x2 [4 3 3 9]"],
  ["cov([1 2; NaN 4; 3 8; 5 5], 1, 'omitrows')", "double 2x2 [2.6666667 2 2 6]"],
  ["cov([1 2 NaN 6], 'omitrows')", "double 1x1 7"],
  ["cov([1 NaN 3 5], [2 4 8 5], 'omitrows')", "double 2x2 [4 3 3 9]"],
  // (2 4 8 5: mean 4.75, squared deviations 18.75, over 3)
  ["cov([1 NaN 3 5], [2 4 8 5], 'includemissing')", "double 2x2 [NaN NaN NaN 6.25]"],
  ["cov([1 2; NaN 4], 'omitrows')", "double 2x2 [0 0 0 0]"],
  ["cov([1 2; 3 5], 'omitrows')", "double 2x2 [2 3 3 4.5]"],
  ["cov([NaN 2; 3 NaN], 'omitrows')", "! cov: 'omitrows' of data with a NaN in every row is not supported in Sagebrush: cov's page doesn't say what the covariance of no rows is."],
]));
