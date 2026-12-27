import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// Options of numeric MATLAB functions, each from its documentation page. The expected numbers are worked out by hand from
// the page's rule or are exact integrals.
const CLI = __dirname + "/../src/cli.js";
const run = (lines: string[]) => execFileSync(process.execPath, [CLI, "--matlab", "-c", lines.join("\n")], { encoding: "utf8", timeout: 120000 })
  .split("\n").map((s) => s.trim()).filter((s) => s !== "");
const check = (cases: [string, string][]) => {
  const out = run(cases.map(([code]) => `try, ${code}; catch e, disp(e.message), end`));
  assert.deepEqual(out, cases.flatMap(([, want]) => want.split("\n")));
};
const m = (e: string) => `disp(mat2str(${e}))`;

test("round: TieBreaker for integers, decimals and significant digits", () => check([
  [m('round([-6.5 -5.5 5.5 6.5 6.4 6.6], TieBreaker="even")'), "[-6 -6 6 6 6 7]"],
  [m('round([-6.5 -5.5 5.5 6.5], TieBreaker="odd")'), "[-7 -5 5 7]"],
  [m('round([-6.5 5.5], TieBreaker="plusinf")'), "[-6 6]"],
  [m('round([-6.5 5.5], TieBreaker="minusinf")'), "[-7 5]"],
  [m('round([-6.5 5.5], TieBreaker="tozero")'), "[-6 5]"],
  [m("round([-6.5 5.5], 'tiebreaker', 'FromZero')"), "[-7 6]"],
  // (3.145 and 3.135 are ties as written, though neither double is one; 3.1451 is none)
  [m('round([3.145 3.135 3.1451], 2, TieBreaker="even")'), "[3.14 3.14 3.15]"],
  [m('round([350 450 451], -2, "decimals", TieBreaker="even")'), "[400 400 500]"],
  [m('round([0.0245 7350 -7450], 2, "significant", TieBreaker="even")'), "[0.024 7400 -7400]"],
  [m('round([NaN Inf -Inf 0], TieBreaker="odd")'), "[NaN Inf -Inf 0]"],
  [m('round(4.5 - 5.5i, TieBreaker="even")'), "4-6i"],
  // (the single nearest 8.45 is below it)
  ['x = round(single(8.45), 1, TieBreaker="even"); disp(class(x)); disp(x == single(8.4))', "single\n1"],
  // (the double just below a half is no tie)
  [m('round(0.5 - eps/4, TieBreaker="even") == 0 && round(1.5 - eps, TieBreaker="even") == 1'), "true"],
  ['round(int8(5), TieBreaker="even")', "round: with TieBreaker, X must be single or double, not int8."],
  ['round(2.5, TieBreaker="up")', "round: TieBreaker must be 'fromzero', 'tozero', 'even', 'odd', 'plusinf' or 'minusinf', and the last argument."],
  ["round(2.5, 'digits')", "round: the option 'digits' is not supported in Sagebrush."],
]));

test("sortrows: MissingPlacement and ComparisonMethod", () => check([
  ["[~, i] = sortrows([4 1; NaN 5; 2 2; NaN 3], MissingPlacement='first'); " + m("i'"), "[4 2 3 1]"],
  ["[~, i] = sortrows([4 1; NaN 5; 2 2; NaN 3], 'descend', 'MissingPlacement', 'last'); " + m("i'"), "[1 3 2 4]"],
  ["[~, i] = sortrows([4 1; NaN 5; 2 2; NaN 3], [-1 2], MissingPlacement='auto'); " + m("i'"), "[4 2 1 3]"],
  // (by magnitude, then angle: 3 before -3)
  ["[~, i] = sortrows([-3; 3; -1; 2], ComparisonMethod='abs'); " + m("i'"), "[3 4 2 1]"],
  ["[~, i] = sortrows(int8([-128; 127; 5]), 1, 'descend', ComparisonMethod='abs'); " + m("i'"), "[1 2 3]"],
  // (by real part, then imaginary part; a NaN in either part is missing)
  ["[~, i] = sortrows([2+3i; 2-4i; -9; complex(NaN, 1)], ComparisonMethod='real', MissingPlacement='first'); " + m("i'"), "[4 3 2 1]"],
  ["[~, i] = sortrows([\"q\"; missing; \"c\"], MissingPlacement='first'); " + m("i'"), "[2 3 1]"],
  ["sortrows([\"q\"; \"c\"], ComparisonMethod='abs')", "sortrows: 'ComparisonMethod' is for numeric input."],
  ["sortrows([2; 1], 'Order', 'up')", "sortrows: unknown option 'Order'; the options are 'MissingPlacement' and 'ComparisonMethod'."],
]));

test("xcorr: LagSelection keeps one side's lags", () => check([
  ["[r, l] = xcorr([2 1 4], [1 3 0], LagSelection='nonnegative'); " + m("[r; l]"), "[5 13 4;0 1 2]"],
  ["[r, l] = xcorr([2 1 4], [1 3 0], 1, 'biased', LagSelection='nonpositive'); " + m("[3*r; l]"), "[6 5;-1 0]"],
  [m("size(xcorr((1:4)', 6, 'unbiased', LagSelection='nonnegative'))"), "[7 1]"],
  [m("isequal(xcorr([2 1 4], LagSelection='all'), xcorr([2 1 4]))"), "true"],
  ["xcorr([2 1 4], LagSelection='left')", "xcorr: LagSelection must be 'all', 'nonnegative' or 'nonpositive'."],
]));

test("rat: the continued fraction as text", () => check([
  ["disp(rat(0.75))", "1 + 1/(-4)"],
  ["disp(rat(-3.2))", "-3 + 1/(-5)"],
  // (e = [3; -4, 2, ...]: 3 - 1/4 is within 0.05 of it)
  ["disp(rat(exp(1), 0.05))", "3 + 1/(-4)"],
  ["disp(rat(6.5))", "7 + 1/(-2)"],
  ["rat([1 NaN])", "rat with one output (the continued fraction as text) takes finite double values in Sagebrush, at least one."],
]));

test("qr: the column permutation, as a matrix and as a vector", () => check([
  // (norms 5 and 10: the second column first; then 40/10 and sqrt(25 - 16))
  ["A = [3 0; 4 10; 0 0]; [Q, R, p] = qr(A, 'econ', 'vector'); " + m("[p round(abs(R(:)'), 12) size(Q) norm(A(:, p) - Q*R) < 1e-14]"), "[2 1 10 0 4 3 3 2 1]"],
  ["[Q, R, P] = qr(A); " + m("[P(:)' size(Q) size(R) norm(A*P - Q*R) < 1e-14]"), "[0 1 1 0 3 3 3 2 1]"],
  ["[Q, R, p] = qr(A, 0); " + m("[p size(R)]"), "[2 1 2 2]"],
  ["B = [1+1i 2 0; 3i 1 4-2i]; [Q, R, P] = qr(B); " + m("norm(B*P - Q*R) < 1e-14 && norm(Q'*Q - eye(2)) < 1e-14 && isreal(diag(R)) && abs(R(1)) > abs(R(4))"), "true"],
  ["[Q, R, P] = qr(single(A)); disp([class(Q) ' ' class(R) ' ' class(P)])", "single single double"],
  ["C = magic(30); [Q, R, p] = qr(C, 'vector'); " + m("norm(C(:, p) - Q*R) < 1e-10 && all(diff(abs(diag(R))) < 1e-10) && isequal(sort(p), 1:30)"), "true"],
  // (squares that would overflow or underflow)
  ["for s = [1e200 1e-200], [Q, R, P] = qr(s*A); disp(norm(A*P - Q*(R/s)) < 1e-13); end", "1\n1"],
  ["[Q, R] = qr(A, 'vector')", "qr: the outputForm argument needs three outputs, [Q, R, P] = qr(...)."],
  ["[Q, R, P] = qr([1 Inf])", "qr: the column permutation of a matrix with Inf or NaN is not supported in Sagebrush."],
  ["[Q, R, P] = qr(sparse(A))", "qr: the column permutation P of a sparse matrix (chosen to reduce fill-in) is not supported in Sagebrush."],
]));

test("integral2 and integral3: the tiled method against exact integrals", () => check([
  [m("abs(integral2(@(x,y) x.^3.*y, 0, 2, 1, 3, Method='tiled') - 16) < 1e-12"), "true"],
  [m("abs(integral2(@(x,y) 1./sqrt(x.*y), 0, 1, 0, 4, Method='tiled') - 8) < 1e-5"), "true"],
  [m("abs(integral2(@(x,y) abs(x-y), 0, 2, 0, 2, Method='tiled') - 8/3) < 1e-5"), "true"],
  [m("integral2(@(x,y) x.*y, 1, 0, 0, @(x) x, Method='tiled') + 1/8 < 1e-15"), "true"],
  // (the ball of radius 2, and a prism with slanted faces: 53/120)
  [m("abs(integral3(@(x,y,z) ones(size(x)), -2, 2, @(x)-sqrt(4-x.^2), @(x)sqrt(4-x.^2), @(x,y)-sqrt(max(4-x.^2-y.^2,0)), @(x,y)sqrt(max(4-x.^2-y.^2,0)), Method='tiled') - 32*pi/3) < 1e-4"), "true"],
  [m("abs(integral3(@(x,y,z) x.^2+y.*z, 0, 1, 0, @(x) x, 0, @(x,y) x+y, Method='tiled') - 53/120) < 1e-9"), "true"],
  ["integral3(@(x,y,z) x, 0, 1, 0, 1, 0, Inf, Method='tiled')", 'integral3: the "tiled" method needs finite limits; use "iterated".'],
]));

test("clearvars -global removes globals everywhere; methods refuses -full", () => assert.deepEqual(run([
  "global wa wb zc", "wa = 1; wb = 2; zc = 3; own = 4; w = 5; hide()",
  "clearvars -global w* -except wb",
  "disp([exist('wa') exist('wb') exist('zc') exist('own') exist('w')])", "look()",
  "clearvars -global", "disp([exist('wb') exist('zc') own])", "look()",
  "try, clearvars own -global, catch e, disp(e.message), end", "try, inner(), catch e, disp(e.message), end",
  "try, methods('MException', '-full'), catch e, disp(e.message), end",
  "function hide(), global whidden, whidden = 6; end",
  "function look(), global wa wb zc whidden, disp([isempty(wa) isempty(wb) isempty(zc) isempty(whidden)]); end",
  "function inner(), clearvars -global, end",
]), ["0     1     1     1     1", "1   0   0   1", "0     0     4", "1   1   1   1",
  "clearvars: -global must be the first argument, and isn't supported inside a function.",
  "clearvars: -global must be the first argument, and isn't supported inside a function.",
  "methods: '-full' (the methods' signatures and attributes) is not supported in Sagebrush; methods without it gives their names."]));
