import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// The functions of lib/_matlab_everyday.py: their MathWorks pages' examples and rules, and edge cases worked by hand.

const CLI = join(__dirname, "..", "src", "cli.js");

/** each expression's value as class and mat2str (a cell's elements side by side), or its error, in one process */
function values(cases: [string, string][]): void {
  const code = cases.map(([c]) => {
    const [pre, ex] = c.includes(" :: ") ? c.split(" :: ") : ["", c];
    return `try, ${pre} x = ${ex}; if iscell(x), x = [x{:}]; end, if isstring(x), x = char(strjoin(x, '|')); end, fprintf('@%s %s\\n', class(x), mat2str(x, 6)); catch e, fprintf('@! %s\\n', e.message); end`;
  });
  const got = execFileSync(process.execPath, [CLI, "--matlab", "-c", code.join("\n")], { encoding: "utf8" })
    .split(/^@/m).slice(1).map(s => s.trim());
  assert.deepEqual(got.map((g, i) => [cases[i][0], g]), cases);
}

test("atan2d, cart2sph and sph2cart", () => values([
  ["atan2d([1 -1 0], [0 -1 -1])", "double [90 -135 180]"],
  ["[a, e, r] = cart2sph([1 -1], [1 -1], [1 1]); :: [a; e; r]", "double [0.785398 -2.35619;0.61548 0.61548;1.73205 1.73205]"],
  ["[a, e, r] = cart2sph(1, [1 2], 3); :: size([a; e; r])", "double [3 2]"],
  ["[x, y, z] = sph2cart(pi/4, pi/6, 2); :: [x y z]", "double [1.22474 1.22474 1]"],
]));

test("ipermute undoes permute; shiftdim's three forms", () => values([
  ["isequal(ipermute(permute(reshape(1:24, 2, 3, 4), [3 1 2]), [3 1 2]), reshape(1:24, 2, 3, 4))", "logical true"],
  ["size(shiftdim(ones(4, 2, 3, 5), 2))", "double [3 5 4 2]"],
  ["size(shiftdim(ones(4, 2, 3, 5), -2))", "double [1 1 4 2 3 5]"],
  ["[B, n] = shiftdim(ones(1, 1, 3, 2, 4)); :: [size(B) n]", "double [3 2 4 2]"],
]));

test("strjust and strvcat", () => values([
  ["strjust([\"Skylab\" \"Mir   \"])", "char 'Skylab|   Mir'"],
  ["strjust({'Euler    ', '    Gauss'}, 'center')", "char '  Euler    Gauss  '"],
  ["strjust(['a  '; 'bb '])", "char ['  a';' bb']"],
  ["strjust('ab ', 'center')", "! strjust: an odd number of spaces to center is not supported in Sagebrush: its page doesn't say which side gets one more."],
  ["strvcat('First', '', 'Second')", "char ['First ';'Second']"],
]));

test("rms, rmse and iqr: the pages' examples, and squares that would overflow", () => values([
  ["rms([4 -5 1; 2 3 5; -9 1 7])", "double [5.8023 3.41565 5]"],
  ["rms([1.77 -0.005 NaN -2.95; NaN 0.34 NaN 0.19], \"omitnan\")", "double [1.77 0.240442 NaN 2.09029]"],
  ["squeeze(rms(cat(3, [2 4; -2 1], [9 13; -5 7], [4 4; 8 -3]), [1 2]))'", "double [2.5 9 5.12348]"],
  ["rms([3e200 4e200])", "double 3.53553e+200"],
  ["rms([3+4i 0])", "double 3.53553"],
  ["rmse([1 2; 10 5; 9 10], [1; 9; 10])", "double [0.816497 2.38048]"],
  ["iqr(reshape(1:24, [3 4 2]), \"all\")", "double 12"],
  ["[r, q] = iqr([1 2; 3 5; 9 7; 4 4]); :: [r; q]", "double [4.5 3;2 3;6.5 6]"],
]));

test("polyarea and inpolygon: far from the origin, holes, edges, and a pentagram's middle", () => values([
  ["p = linspace(0, 2*pi, 9)'; :: polyarea(1.2*cos(p), 1.2*sin(p))", "double 4.07294"],
  ["polyarea([0 1 1 0] + 1e8, [0 0 1 1] + 1e8)", "double 1"],
  // (a square with a square hole: in the ring, in the hole, on the hole's edge, outside, a corner)
  ["[i, o] = inpolygon([1.5 2.5 2 5 1], [1.5 2.5 2.5 5 1], [1 4 4 1 1 NaN 2 2 3 3 2], [1 1 4 4 1 NaN 2 3 3 2 2]); :: double([i; o])",
    "double [1 0 1 0 1;0 0 1 0 1]"],
  ["a = pi/2 + (0:4)*4*pi/5; :: inpolygon([0 0.9], [0 0], cos(a), sin(a))", "logical [true false]"],
]));

test("topkrows: directions, ties in their order, missing values last", () => values([
  ["topkrows([1 2; 3 4; 3 1; 2 9], 2)", "double [3 4;3 1]"],
  ["[B, I] = topkrows([1 2; 3 1; 3 4; 2 9], 3, 1); :: [B I]", "double [3 1 2;3 4 3;2 9 4]"],
  ["topkrows([1 2; 3 4; 3 1; 2 9], 10, [1 2], {'descend', 'ascend'})", "double [3 1;3 4;2 9;1 2]"],
  ["[B, I] = topkrows([1 NaN 3]', 2); :: [B I]", "double [3 3;1 1]"],
]));

test("uniquetol and ismembertol: the pages' examples", () => values([
  ["uniquetol([1 1.1 1.11 1.12 1.13 2], 1e-1)", "double [1 2]"],
  ["uniquetol([1 1.1 1.11 1.12 1.13 2], 1e-1, \"highest\")", "double [1.13 2]"],
  ["x = (1:6)'*pi; :: size(uniquetol([x; 10.^log10(x)]))", "double [6 1]"],
  ["numel(uniquetol([10^10 exp(log(10^10))], 10^-6, DataScale=1))", "double 2"],
  ["[C, IA, IC] = uniquetol([3 1 3.0000000000001 1]); :: {C, IA', IC'}", "double [1 3 2 1 2 1 2 1]"],
  ["uniquetol([1 2; 1 2; 3 4], ByRows=true)", "double [1 2;3 4]"],
  ["x = (1:6)'*pi; :: all(ismembertol(x, 10.^log10(x)))", "logical true"],
  ["[t, l] = ismembertol([1 5], [4 1.0000000000001 1]); :: [t; l]", "double [1 0;2 0]"],
  ["ismembertol(1e10, exp(log(1e10)), 1e-6, 'DataScale', 1)", "logical false"],
]));

test("findgroups and splitapply", () => values([
  ["findgroups([\"b\" \"a\" \"a\" \"b\"])", "double [2 1 1 2]"],
  ["[G, I1, I2] = findgroups([\"a\" \"a\" \"b\" \"b\"], [0 1 0 0]); :: {G, I2}", "double [1 2 3 3 0 1 0]"],
  ["[G, ID] = findgroups([3; NaN; 1; 3]); :: {G', ID'}", "double [2 NaN 1 2 1 3]"],
  ["splitapply(@(x) [min(x) max(x)], [10 20 30 40]', [1 2 2 1]')", "double [10 40;20 30]"],
  ["[a, b] = splitapply(@max, [10 20 30 40]', [1 NaN 2 1]'); :: [a b]", "double [40 2;30 1]"],
  ["splitapply(@(x) sum(x, 2), [1 2 3; 4 5 6], [1 2 1])", "double [4 2;10 5]"],
  ["splitapply(@mean, [1 2 3], [1 3 3])", "! splitapply: the group numbers must be positive integers, each from 1 to the greatest occurring."],
]));

test("pagemtimes and pagetranspose", () => values([
  ["Z = pagemtimes(ones(3, 3, 2), cat(4, eye(3), 2*eye(3), 3*eye(3))); :: [size(Z) Z(2, 3, 1, 3)]", "double [3 3 2 3 3]"],
  ["pagemtimes([1 2i], 'ctranspose', [3 4], 'none')", "double [3+0i 4+0i;0-6i 0-8i]"],
  ["Z = pagetranspose(cat(3, [1 2; 3 4], [5 6; 7 8])); :: Z(:, :, 2)", "double [5 7;6 8]"],
]));

test("swapbytes, rgb2hsv and hsv2rgb", () => values([
  ["dec2hex(swapbytes(uint32(hex2dec('4D3C2B1A'))))", "char '1A2B3C4D'"],
  ["double(swapbytes(uint16([0 1 128 65535])))", "double [0 256 32768 65535]"],
  ["rgb2hsv([1 0 0; 1 .5 0; 0 0 1; .5 .5 .5; 2/3 0 1])", "double [0 1 1;0.0833333 1 1;0.666667 1 1;0 0 0.5;0.777778 1 1]"],
  ["[a, b, c] = ndgrid(0:0.25:1); x = [a(:) b(:) c(:)]; :: max(abs(hsv2rgb(rgb2hsv(x)) - x), [], 'all') < 1e-15", "logical true"],
]));

test("exist finds the functions the compiler handles itself", () => values([
  ["[exist('clear') exist('exist') exist('who') exist('sin') exist('no_such_name')]", "double [5 5 5 5 0]"],
]));

test("histcounts' integer bins cover the finite values", () => values([
  ["[N, E, B] = histcounts([0 Inf], 'BinMethod', 'integers'); :: {N, E, B}", "double [1 -0.5 0.5 1 0]"],
  ["histcounts([0 Inf -Inf], [0 1 Inf])", "double [1 1]"],
  ["histcounts([1 2 NaN -Inf], 'BinMethod', 'integers')", "double [1 1]"],
]));
