import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The parts of the MATLAB layer written from public sources (their pages and derivations stand at the head of each
// module): a:d:b, the rank tolerance of A\b, mat2str, interp1 and ppval, null(A,'r'), zscore and rescale, spy,
// subplot's positions, the texts of sqrtm, logm and funm. The cases files run under the engine and check the modules
// against the pages' examples and exact arithmetic; the programs here check what a user sees.
const TEST = __dirname + "/../../test/";
const CLI = __dirname + "/../src/cli.js";
const WALL = (ms: number) => ms * (Number(process.env.SAGEBRUSH_TIME_SCALE) || 1);

function cases(name: string, args: string[], want: RegExp): void {
  const r = spawnSync(process.execPath, [CLI, `${TEST}matlab_${name}_cases.py`, ...args], { encoding: "utf8", timeout: WALL(300_000) });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, want);
}
for (const part of ["fixed", "count", "single", "computed", "chains", "chains1", "ends", "whole", "extreme", "array"])
  test(`a:d:b against exact arithmetic: ${part}`, () => cases("colon", [part, "1", "4"], /^\w+ +seed 1: \d+ cases ok/m));
test("the rank rule and the basic solution", () => cases("rank", [], /^\d+ checks passed$/m));
test("mat2str's text read back", () => cases("mat2str", [], /^\d+ checks passed$/m));
test("interp1's lines and ppval", () => cases("interp", [], /^ok test_size$/m));
test("null(A,'r'), zscore, rescale", () => cases("rescale", [], /^check_null ok\ncheck_zscore ok\ncheck_zscore_mixed ok\ncheck_rescale ok$/m));
test("spy's plan", () => cases("spy", [], /^all passed$/m));
test("subplot's positions", () => cases("subplot", [], /^all checks passed$/m));
test("the texts of sqrtm, logm and funm", () => cases("matfun_texts", [], /^ok: 11 texts, 4 rules$/m));
test("the array forms give the single numbers' bits", () => cases("public_glue", [], /^ok blocks\nok linear_values\nok ppval_values\nok exponent and ldexp$/m));

function matlab(src: string): string {
  const dir = mkdtempSync(join(tmpdir(), "matlab-public-"));
  try {
    writeFileSync(join(dir, "p.m"), src);
    const r = spawnSync(process.execPath, [CLI, "--matlab", join(dir, "p.m")], { encoding: "utf8", timeout: WALL(60_000) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const said = (calls: string[]) => calls.map((c) => `try, x = ${c}; disp(mat2str(x)); catch e, disp(e.message); end`).join("\n");

test("ranges: for loops, vectors, compiled loops and one element agree", () => {
  const out = matlab(`function r = walk(a, d, b) %#jit
r = zeros(1, 0); k = 0;
for t = a:d:b, k = k + 1; r(k) = t; end
end
function r = plain(a, d, b)
r = [];
for t = a:d:b, r(end+1) = t; end
end
L = {0 .1 1; 1 -.1 0; -1 .05 1; 0 1/3 2; .1 .1 .9; 0 pi/100 2*pi; 5 2 -1; 2 .5 2; 0 .7 4.9; 1 2 9.5};
for i = 1:size(L, 1)
  [a, d, b] = L{i, :}; v = a:d:b; n = numel(v);
  fprintf('%d %d %d %d\\n', n, isequal(v, walk(a,d,b)) || n == 0, isequal(v, plain(a,d,b)) || n == 0, n == 0 || (v(1) == a && v(end) <= max(a,b)));
end
`);
  assert.equal(out, "11 1 1 1\n11 1 1 1\n41 1 1 1\n7 1 1 1\n9 1 1 1\n201 1 1 1\n0 1 1 1\n1 1 1 1\n8 1 1 1\n5 1 1 1\n");
});

test("ranges with decimal steps: loops, compiled loops and vectors have the same elements, a + k d but for the last", () => {
  const out = matlab(`function r = walk(a, d, b) %#jit
r = zeros(1, 0); k = 0;
for t = a:d:b, k = k + 1; r(k) = t; end
end
function r = plain(a, d, b)
r = zeros(1, 0);
for t = a:d:b, r(end+1) = t; end
end
bad = 0; count = 0;
for s = [10 100 1000 3 7]
  for i = [1 2 3 7 12 25]
    for a = [0 1 -1 .3 2.5 -17/s 100.1]
      for m = [0 1 3.5 10 41 70]
        for sgn = [1 -1]
          d = sgn * i / s; b = a + m * d; v = a:d:b; n = numel(v); w = a + (0:n-1) * d;
          ok = isequal(v, walk(a, d, b)) && isequal(v, plain(a, d, b)) && n == floor(m) + 1 && isequal(v(1:n-1), w(1:n-1)) && abs(v(n) - w(n)) < 1e-12;
          bad = bad + ~ok; count = count + 1;
        end
      end
    end
  end
end
fprintf('%d of %d\\n', bad, count);
`);
  assert.equal(out, "0 of 2520\n");
});

// (MathWorks' pages of find and of for; the last count follows from colon's fix((k-j)/i) = 0, the three numbers being exact)
test("ranges: what the documentation prints", () => {
  assert.equal(matlab(said(["size(find((0:0.1:1) == 0.3))", "find(abs((0:0.1:1) - 0.3) < 0.001)", "numel(0:0.3:1)", "numel(single(1000000):single(1.5):single(1000001.375))"])) +
    matlab("for v = 1.0:-0.2:0.0, end\nfprintf('%d %d\\n', v == 0, numel(1.0:-0.2:0.0));\n"),
  "[1 0]\n4\n4\n1\n1 6\n");
});

test("ranges: a NaN operand, empty and undefined ones", () => {
  assert.equal(matlab(said(["1:NaN", "NaN:0.5:3", "size(5:1)", "size(0:0:3)", "1:Inf:5"])), "NaN\nNaN\n[1 0]\n[1 0]\n1\n");
});

test("mat2str: 'class', no sign for a zero, refusals in words", () => {
  assert.equal(matlab(said(["mat2str(uint16([256 512]),'class')", "mat2str(-0)", "mat2str(pi,0)", "mat2str(1,'foo')", "mat2str({1})"])),
    "'uint16([256 512])'\n'0'\nmat2str: the precision must be a positive integer.\n" +
    "mat2str: the option after the matrix is 'class' or a number of digits, not 'foo'.\n" +
    "mat2str: the input must be a numeric, logical, character or string array, not cell.\n");
});

test("ranges of whole numbers beyond 2^52 are exact: vector and loop", () => {
  assert.equal(matlab(`x = -9007199254740991:3002399751580331:3; n = 0; t = 0;
for t = -9007199254740991:3002399751580331:3, n = n + 1; end
fprintf('%d %d %d %d\\n', x(end), numel(x), t, n);
`), "2 4 2 4\n");
});

test("a rectangular A\\b and b/A keep the small entries of b beside large ones", () => {
  assert.equal(matlab(`A = [1 0;0 1;0 0]; b = [1e300;1e-100;0];
fprintf('%d', isequal(A\\b, [1e300;1e-100]), isequal(b.'/A.', [1e300 1e-100]), isequal(A\\[b flipud(b)], [1e300 0;1e-100 1e-100]));
% (the largest numbers, small ones beside them; and an entry that is out of range leaves the other)
fprintf('%d', isequal(A\\[1.7e308;1e-310;0], [1.7e308;1e-310]), isequal([1e-5 0;0 1;0 0]\\[1e305;1e-310;0], [Inf;1e-310]));
% (Q'b overflows: solved again, scaled)
x = [1 0;1 0;1 0;0 1]\\[1.7e308;1.7e308;1.7e308;1e-100]; fprintf('%d', abs(x(1)/1.7e308 - 1) < 1e-14, abs(x(2)/1e-100 - 1) < 1e-14);
% (R overflows)
x = [1.7e308 0;1.7e308 0;0 1e300]\\[1.7e308;1.7e308;1e200]; fprintf('%d', abs(x(1) - 1) < 1e-14, abs(x(2)/1e-100 - 1) < 1e-14);
fprintf('\\n');
`), "111111111\n");
});

test("A\\b: swapped rows are only swapped, and a column that is used up is no pivot", () => {
  assert.equal(matlab(`x = [0 1;1 0;0 0]\\[1e300;1e-100;0]; fprintf('%d', isequal(x, [1e-100;1e300]));
% (rank 2: columns 1 and 3; column 2 is half of column 1)
x = [10 5 4;0 0 1;0 0 0;0 0 0]\\[1;1;0;0]; fprintf('%d', norm(x - [-.3;0;1]) < 1e-15);
fprintf('\\n');
`), "11\n");
});

test("sqrtm and logm of a number whose modulus overflows", () => {
  assert.equal(matlab(`z = complex(realmax, realmax); lastwarn('');
s = sqrtm(z); l = logm(z); w = complex(1.4730945569055655e154, 6.101757441282702e153); v = complex(710.1292864836639, 0.7853981633974483);
fprintf('%d %d [%s]\\n', abs(s/w - 1) < 1e-14, abs(l/v - 1) < 1e-14, lastwarn);
`), "1 1 []\n");
});

test("mat2str: complex numbers that aren't finite, a character above U+FFFF, every digit of an integer", () => {
  const out = matlab(["mat2str(complex(NaN,Inf))", "mat2str(complex([NaN 1],[Inf -Inf]))", "mat2str(complex(1,NaN))", "mat2str(single([1+2i 3]),'class')", "mat2str(complex(1,0))",
    "mat2str([1.5 2],'class')", "mat2str([true false],'class')", "mat2str('ab','class')", "mat2str('\u{1F600}')", "mat2str(int64(1234567890123456),'class')"].map((c) => `disp(${c})`).join("\n"));
  assert.equal(out, "NaN+1i*Inf\n[NaN+1i*Inf 1-1i*Inf]\n1+1i*NaN\nsingle([1+2i 3])\n1\ndouble([1.5 2])\nlogical([true false])\n'ab'\n'\u{1F600}'\nint64(1234567890123456)\n");
});

test("interp1 at a NaN query is NaN: eight methods, plain, with 'extrap' and with an extrapolation value", () => {
  const out = matlab(`m = {'linear','nearest','next','previous','pchip','cubic','makima','spline'};
for k = 1:8
  a = interp1(1:4,[1 4 9 16],[NaN 2 NaN],m{k}); b = interp1(1:4,[1 4 9 16],[NaN 2 NaN],m{k},'extrap'); c = interp1(1:4,[1 4 9 16],[NaN 2 9],m{k},7);
  d = interp1([1 2],[3 4],NaN,'nearest',7);
  fprintf('%d', isnan(a) == [1 0 1], isnan(b) == [1 0 1], isnan(c) == [1 0 0], c(3) == 7, isnan(d));
end
fprintf('\\n%s\\n', mat2str(interp1(1:4,[1 4 9 16],[NaN 2.5 9],'linear',0)));
`);
  assert.equal(out, "1".repeat(88) + "\n[NaN 6.5 0]\n");
});

test("interp1 and ppval without a query, or without values", () => {
  assert.equal(matlab(said(["size(interp1([1 2 3],[10 20 40],[]))", "size(interp1([1 2 3],[10 20 40],zeros(1,0)))", "size(interp1([1 2 3],[1 2;3 4;5 7],[]))",
    "size(interp1([1 2 3],[10 20 40],[],'linear','extrap'))", "size(class(interp1([1 2 3],single([1+2i 3 4]),[],'linear',0)))", "size(interp1([1 2 3],zeros(3,0),2))",
    "size(ppval(mkpp([0 1],[1 2 3]),[]))", "size(ppval(spline(1:4,[1 4 9 16]),zeros(0,3)))", "size(rescale([]))", "size(zscore(zeros(0,3)))", "size(null(zeros(0,3),'r'))"])),
  "[0 0]\n[1 0]\n[0 0 2]\n[0 0]\n[1 6]\n[1 0]\n[0 0]\n[0 3]\n[0 0]\n[0 3]\n[3 3]\n");
});

test("interp1 and ppval at NaN and Inf, rescale's refusals, null's whole numbers", () => {
  assert.equal(matlab(said(["interp1([1 2 3],[10 20 40],[NaN 0 2.5],'linear',7)", "ppval(mkpp([0 1],[1 2 3]),[-Inf Inf NaN])", "rescale([1 2 3],'InputMin',3,'InputMax',2)",
    "rescale([1 2 3],0,Inf)", "null(magic(4),'r')'", "zscore([.1 .1 .1])"])),
    "[NaN 7 30]\n[Inf Inf NaN]\nrescale: InputMin must not exceed InputMax\nrescale: an infinite l or u is documented only for constant input\n" + "[-1 -3 3 1]\n[0 0 0]\n");
});

test("spy's dots are drawn at their MarkerSize, in points", () => {
  const dir = mkdtempSync(join(tmpdir(), "matlab-spy-"));
  try {
    writeFileSync(join(dir, "p.m"), "figure; spy(speye(5)); figure; spy(speye(5), 'o', 12); figure; spy(speye(5), 6);\n");
    const r = spawnSync(process.execPath, [CLI, "--matlab", "--figures", dir, join(dir, "p.m")], { encoding: "utf8", timeout: WALL(60_000) });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const radii = [1, 2, 3].map((k) => [...readFileSync(join(dir, `figure-${k}.svg`), "utf8").matchAll(/<circle[^>]* r="([\d.]+)"/g)].map((m) => +m[1]));
    // (a point is 100/72 of the drawing's units)
    for (const [k, points] of [[0, 12], [1, 12], [2, 6]]) assert.ok(radii[k].length === 5 && radii[k].every((v) => Math.abs(v - (points / 2) * (100 / 72)) < 0.01), `${radii[k]}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
