import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// Interpolation, polynomials, special matrices and dense linear algebra: shapes, classes, real results and warnings.
// The expected values are the documentation pages' rules, exact arithmetic, or Octave 8.4's where a page is silent.
function run(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "matlab-numeric-class-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.join("\n") + "\n");
    const r = spawnSync(process.execPath, [join(__dirname, "..", "src", "cli.js"), "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return { out: r.stdout.split("\n").map((x) => x.trim()).filter((x) => x), err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const lines = (src: string[]) => run(src).out;
// (each expression's value as mat2str writes it)
const shown = (exprs: string[]) => lines(exprs.map((e) => `disp(mat2str(${e}))`));
const classes = (exprs: string[]) => lines(exprs.map((e) => `disp(class(${e}))`));

test("mkpp takes a coefficient vector in element order, down the columns; an L-by-k matrix as it is", () => {
  assert.deepEqual(shown([
    "ppval(mkpp([0 1 2], [1 2 3 4]), [.5 1.5])",
    "getfield(mkpp(0:2, 1:8, 2), 'coefs')",
    "ppval(mkpp([0 1 2], [1 2; 3 4]), [.5 1.5])",
  ]), ["[3.5 5]", "[1 5;2 6;3 7;4 8]", "[2.5 5.5]"]);
});

test("a clamped spline's end slopes stay at min(x) and max(x) when x is not sorted", () => {
  assert.deepEqual(shown([
    "spline([2 1], [0 4 1 5], 1.25)",
    "spline([1 2], [0 1 4 5], 1.25)",
    "abs(spline([3 1 2 4], [0 9 1 4 16 8], 1.5) - 29/15) < 1e-14",
    "abs(spline([3 1 2 4], [0 9 1 4 16 8; 1 2 3 4 5 6], 1.5) - [29/15; 56/15]) < 1e-14",
    "spline([3 1 2], [0 9 1 4 8], [1 2 3])",
  ]), ["1.234375", "1.234375", "true", "[true;true]", "[1 4 9]"]);
});

test("interp1's cubic methods far outside the data: a straight end piece stays straight", () => {
  assert.deepEqual(shown([
    "interp1([1 2], [1 2], 1.7e9, 'spline')",
    "[interp1([1 2], [3 5], 1e6, 'spline') interp1([1 2], [3 5], 1e6, 'pchip') interp1([1 2], [3 5], -1e6, 'makima')]",
    "[interp1(1:5, [1 1 0 1 1], 1e6, 'pchip') interp1(1:5, [1 1 0 1 1], -1e6, 'pchip')]",
    "abs(pchip([1 2], [0 .1], 1e9) - 99999999.9) < 1e-6",
    "abs(interp1(1:4, (1:4).^3, [-3 9], 'spline') - [-27 729]) < 1e-10",
  ]), ["1700000000", "[2000001 2000001 -1999999]", "[1 1]", "true", "[true true]"]);
});

test("interp2 of integer values: 'nearest' keeps the class, the other methods are refused", () => {
  assert.deepEqual(lines([
    "v = interp2(int32([1 2; 3 4]), [1.6 5], [1.6 1], 'nearest'); disp(class(v)), disp(mat2str(double(v)))",
    "disp(interp2(int32([1 2; 3 4]), 5, 1, 'nearest', 7))",
    "try, interp2(int32([1 2; 3 4]), 1.5, 1.5), catch e, disp(e.message), end",
  ]), ["int32", "[4 0]", "7", "interp2: values of an integer class are interpolated only by the 'nearest' method."]);
});

test("rref never takes a NaN for a zero", () => {
  assert.deepEqual(shown([
    "rref(NaN)", "rref([1 NaN; 2 3])", "rref([NaN 1; 1 2])", "rref([1 2 5; 3 4 NaN])", "rref([1 1 1; 1 1 NaN])",
    "rref([0 NaN; 0 0])", "rref([1 2; 2 4])", "rref([0 0 0; 0 0 2])",
  ]), ["NaN", "[1 NaN;0 NaN]", "[1 NaN;NaN NaN]", "[1 0 NaN;0 1 NaN]", "[1 1 NaN;0 0 NaN]", "[0 NaN;0 NaN]", "[1 2;0 0]", "[0 0 1;0 0 0]"]);
});

test("polyint's constant may be complex; poly of NaN, Inf and conjugate roots is real", () => {
  assert.deepEqual(shown([
    "polyint([1 2], 1i)", "class(polyint([1 2], single(1i)))", "polyint([1 2], 3)",
    "poly([1 NaN 2])", "poly(Inf)", "poly([Inf 1])", "poly([1 2 3])", "poly([1i 2])",
    "isreal(poly([1+2i; 1-2i; .3+.1i; .3-.1i]))",
    "isreal(poly([0 1.1 .3 4; -1.7 .2 5 1; .1 -8 0 .7; -3 1 2 1]))",
    "isreal(poly([1i 1i]))",
  ]), ["[0.5+0i 2+0i 0+1i]", "'single'", "[0.5 2 3]", "[1 NaN NaN NaN]", "[1 -Inf]", "[1 -Inf Inf]", "[1 -6 11 -6]",
    "[1+0i -2-1i 0+2i]", "true", "true", "false"]);
});

test("pascal(0) and diag([]) are 0-by-0", () => {
  assert.deepEqual(shown(["size(pascal(0))", "size(diag([]))", "size(diag(zeros(0, 3)))", "class(diag(single([])))", "diag([1 2])"]),
    ["[0 0]", "[0 0]", "[0 1]", "'single'", "[1 0;0 2]"]);
});

test("a single input gives a single result", () => {
  const e = [
    "toeplitz(single([1 2]))", "toeplitz([1 2], single([1 3]))", "hankel(single([1 2]))", "vander(single([1 2]))",
    "polyder(single([1 2]), [1 3])", "polyvalm([1 2], single([1 2; 3 4]))",
    "ppval(mkpp([0 1], single([1 2])), .5)", "ppval(mkpp([0 1], [1 2]), single(.5))",
    "getfield(spline(1:4, single([1 4 9 17])), 'coefs')", "getfield(makima(1:4, single([1 4 9 17])), 'coefs')",
    "getfield(pchip(single(1:4), [1 4 9 17]), 'breaks')",
    "cond(single([1 2; 3 4]))", "cond(single([1 2; 3 4]), 1)", "condest(single([1 2; 3 4]))", "normest(single([1 2; 3 4]))",
    "logm(single([4 1; 1 3]))", "sqrtm(single([4 1; 1 3]))", "funm(single([4 1; 1 3]), @sin)", "funm(single([4 1; 1 3]), @sqrt)",
    "linsolve(single([1 2; 3 4]), [1; 2], struct('LT', true))", "linsolve(single([1 2; 3 4]), [1; 2], struct('UT', true))",
  ];
  assert.deepEqual(classes(e), e.map(() => "single"));
  // (and a double one a double)
  const d = e.map((x) => x.replace(/single\(/g, "("));
  assert.deepEqual(classes(d), d.map(() => "double"));
  assert.deepEqual(lines([
    "[q, d] = polyder(single([1 2]), [1 3]); disp(class(q)), disp(class(d))",
    "[b, c] = unmkpp(mkpp(single([0 1]), [1 2])); disp(class(b)), disp(class(c))",
    "disp(cond(single([1 2; 3 4])) == single(cond([1 2; 3 4])))",
    "disp(isequal(sqrtm(single([4 1; 1 3])), single(sqrtm([4 1; 1 3]))))",
    "[~, r] = sqrtm(single([4 1; 1 3])); disp(class(r))",
    "try, trapz({2}, [1 2 3]), catch e, disp(e.message), end",
  ]), ["single", "single", "single", "double", "1", "1", "single", "Expected a numeric value, not cell."]);
});

test("toeplitz and hankel of integers keep the integer class", () => {
  assert.deepEqual(lines([
    "T = toeplitz(int8([1 2])); disp(class(T)), disp(mat2str(double(T/2)))",
    "disp(class(toeplitz(int8([1 2]), [1 3]))), disp(class(toeplitz([1 2], int8([1 3]))))",
    "H = hankel(uint16([1 2]), [2 3]); disp(class(H)), disp(mat2str(double(H)))",
  ]), ["int8", "[1 1;1 1]", "int8", "int8", "uint16", "[1 2;2 3]"]);
});

test("trace and fft are real when no imaginary part is left; cumtrapz keeps that of X", () => {
  assert.deepEqual(shown([
    "isreal(trace([1 1i; -1i 2]))", "trace([1 1i; -1i 2])", "trace([1i 2; 3 4])",
    "isreal(fft(single([1 2 4]), 1))", "class(fft(single([1 2 4]), 1))", "isreal(fft(single([1 2 4])))",
    "cumtrapz([0 1i 2], [1 2 4])", "cumtrapz(1i, [1 2 4])", "cumtrapz([0 1i 2], [1 2 4; 1 2 3], 2)", "cumtrapz([0 1 3], [1 2 4])",
  ]), ["true", "3", "4+1i", "true", "'single'", "false", "[0+0i 0+1.5i 6-1.5i]", "[0+0i 0+1.5i 0+4.5i]",
    "[0+0i 0+1.5i 6-1.5i;0+0i 0+1.5i 5-1i]", "[0 1.5 7.5]"]);
});

test("\\ and / of dependent single columns: the basic solution, with a warning", () => {
  const { out, err } = run([
    "x = single([.1 .3; .2 .6; .7 2.1]) \\ single([1; 2; 3]); disp(class(x)), disp(max(abs(x - [0; 13/8.1])) < 1e-6)",
    "y = single([1 2 3]) / single([.1 .2 .7; .3 .6 2.1]); disp(max(abs(y - [0 13/8.1])) < 1e-6)",
    // (a double A of the same values has its own eps, and full rank here)
    "z = [1 1; 1 1+1e-9; 1 1] \\ [1; 1; 1]; disp(max(abs(z - [1; 0])) < 1e-6)",
  ]);
  assert.deepEqual(out, ["single", "1", "1", "1"]);
  assert.equal(err.match(/Rank deficient, rank = 1/g)?.length, 2, err);
  // (columns of very different sizes: the dependent one is left out, a small independent one kept; the right sides
  // are in the columns' span)
  const r = run([
    "t = (1:50)'; u = mod(t.^2, 7); f = single([1e5*t 1.8e5*t+3.2e6 ones(50, 1) 1e-6*u]); b = single(3e5*t + 7 + 2e-6*u);",
    "x = double(f \\ b); disp(sum(x == 0)), disp(norm(x) < 100), disp(norm(double(f)*x - double(b)) < 1e-6*norm(double(b)))",
    "g = mod((1:300)', 3); D = single([ones(300, 1) g==0 g==1 g==2]); y = double(D \\ single(5 + g));",
    "disp(sum(y == 0)), disp(norm(double(D)*y - (5 + g)) < 1e-4)",
  ]);
  assert.deepEqual(r.out, ["1", "1", "1", "1", "1"]);
  assert.equal(r.err.match(/Rank deficient, rank = 3/g)?.length, 2, r.err);
});

test("\\, / and linsolve of ordinary single fits keep every column, however many rows", () => {
  const { out, err } = run([
    "x = (1:10000)'; A = [ones(10000, 1) x]; b = 3 + 2*x;",
    "disp(mat2str(double(single(A) \\ single(b)), 6)), disp(mat2str(double(A \\ single(b)), 6)), disp(mat2str(double(single(A) \\ b), 6))",
    "x = (2000:2024)'; disp(mat2str(double(single([ones(25, 1) x]) \\ single(100 + 5*(x-2000))), 6))",
    "x = (1:300)'; A = single([ones(300, 1) x x.^2]); b = single(7 + .5*x + 2*x.^2);",
    "disp(mat2str(double(A \\ b), 5)), disp(mat2str(double(b' / A'), 5)), disp(mat2str(double(linsolve(A, b)), 5))",
    "x = (1:100)'; disp(mat2str(double(single([ones(100, 1) x x.^2 x.^3]) \\ single(5 + 4*x + 3*x.^2 + x.^3)), 4))",
    "x = (2000:2004)'; disp(mat2str(double(single([ones(5, 1) x x.^2]) \\ single(3 + 2*x + x.^2)), 3))",
    "g = mod((1:300)', 4); disp(mat2str(double(single([ones(300, 1) g==1 g==2 g==3 (1:300)']) \\ single(5 + g + (1:300)')), 5))",
  ]);
  assert.deepEqual(out, ["[3;2]", "[3;2]", "[3;2]", "[-9900;5]", "[7;0.5;2]", "[7 0.5 2]", "[7;0.5;2]", "[5;4;3;1]", "[3;2;1]", "[5;1;2;3;1]"]);
  assert.doesNotMatch(err, /Rank deficient/);
});

test("\\, / and inv warn of a nearly singular single matrix, and of an rcond that underflows to 0", () => {
  const near = "MATLAB:nearlySingularMatrix", sing = "MATLAB:singularMatrix";
  const id = (e: string) => [`lastwarn(''); x = ${e};`, "[~, id] = lastwarn; disp(['<' id '>'])"];
  assert.deepEqual(lines([
    "inv(single([1 2; 1 2.0000002]))", "single([1 2; 1 2.0000002]) \\ single([1; 2])", "[1 2] / single([1 2; 1 2.0000002])",
    "single([1 0; 0 1e-9]) \\ [1; 1]",
    "inv([1e200 0; 0 1e-200])", "[1e200 0; 0 1e-200] \\ [1; 1]",
    // (none where rcond is above the class's eps, however small or large the values are)
    "inv([1 2; 1 2.0000002])", "[1 0; 0 1e-9] \\ [1; 1]", "inv(single([1 2; 3 4]))", "(1e-300*[1 2; 3 4]) \\ [1; 1]", "inv(1e300*eye(2))",
  ].flatMap(id)), [near, near, near, near, sing, sing, "", "", "", "", ""].map((x) => `<${x}>`));
});

test("rref's pivot columns are exact columns of the identity, for complex matrices too", () => {
  assert.deepEqual(shown([
    "rref([10-3i; -3+10i]*1e16)", "rref([10-3i; -3+10i])", "rref([10-3i 5; -3+10i 2]*1e16)",
  ]), ["[1;0]", "[1;0]", "[1 0;0 1]"]);
});

test("normest of matrices with very small or large entries; trapz with a complex spacing", () => {
  assert.deepEqual(shown([
    "abs(normest([1 2 3]*1e-170)/(sqrt(14)*1e-170) - 1) < 1e-6",
    "abs(normest([1 2; 3 4]*1e-200)/(norm([1 2; 3 4])*1e-200) - 1) < 1e-6",
    "abs(normest([1 2; 3 4]*1e200)/(norm([1 2; 3 4])*1e200) - 1) < 1e-6",
    "abs(normest(sparse([1 2; 3 4]*1e-200))/(norm([1 2; 3 4])*1e-200) - 1) < 1e-6",
    "abs(normest(single([1 2; 3 4]*1e-30))/(norm([1 2; 3 4])*1e-30) - 1) < 1e-6",
    "[normest(zeros(2)) normest(5)]",
    "trapz(1i, [1 2 4])", "trapz(single(1i), [1 2 4])", "trapz(2, [1 2 4])", "trapz([0 1i 2], [1 2 4])",
  ]), ["true", "true", "true", "true", "true", "[0 5]", "0+4.5i", "0+4.5i", "9", "6-1.5i"]);
});

test("straight data with four or more sites stays a line far outside it", () => {
  assert.deepEqual(shown([
    "[interp1(1:4,1:4,1e9,'spline') interp1(1:4,1:4,1e9,'pchip') interp1(1:4,1:4,1e9,'makima')]",
    "[spline(1:4,1:4,1e9) spline(1:6,1:6,-1e9) spline(1:4,[1 1:4 1],1e9)]",
    "[pchip(1:4,3:3:12,1e9) pchip(1:7,3:3:21,-1e9)]",
    "spline(1:5,[1:5;2:2:10],1e9)", "spline(1:4,(1:4)*(1+2i),1e9)",
    // (values that round: within the chord's own rounding)
    "abs(spline((1:6)/10,(1:6)*.3,1e6)/3e6-1)<1e-12", "abs(pchip((0:4)*.3,3-(0:4)*.2,3e5)/(3-2e5)-1)<1e-12",
    // (data that bends, however little, still does)
    "abs(spline(0:4,(0:4).^2,100)-1e4)<1e-6", "spline(0:4,[0 1 2 3 4+2^-20],8)>8.00001",
  ]), ["[1000000000 1000000000 1000000000]", "[1000000000 -1000000000 1000000000]", "[3000000000 -3000000000]",
    "[1000000000;2000000000]", "1000000000+2000000000i", "true", "true", "true", "true"]);
});

test("a plane stays a plane far outside the grid of interp2, interp3 and interpn", () => {
  assert.deepEqual(shown([
    "interp2(2*(1:5)-3*(1:4)'+1,[1e6 1e6],[1e6 2.5],'spline')", "interpn(2*(1:5)-3*(1:4)'+1,[1e6 2.5],[1e6 1e6],'spline')",
    "interp3(2*(1:5)-3*(1:4)'+reshape(1:6,1,1,6),1e6,1e6,1e6,'spline')",
  ]), ["[-999999 1999993.5]", "[-999999 1999993.5]", "0"]);
});

test("straight data with sites very close together", () => {
  assert.deepEqual(shown([
    "pchip([0 1e-170],[0 1e-170],1)", "interp1([0 1e-310],[0 1e-310],1,'spline','extrap')", "interp1([0 1e-170],[0 1e-170],1,'makima')",
    "spline([0 1e-170],[1 0 1e-170 1],1)", "spline((0:4)*1e-170,(0:4)*1e-170,1)", "pchip((0:4)*1e-170,0:4,6e-170)",
    "interp1([0 1e-170],[0 1],2e-170,'spline')", "abs(spline((0:4)*1e-300,0:4,6e-300)-6)<1e-12",
  ]), ["1", "1", "1", "1", "1", "6", "2", "true"]);
});

test("interp2 of integers: 'nearest' with a complex extrapolation value is a complex double", () => {
  assert.deepEqual(shown(["interp2(int32([1 2;3 4]),[1 5],[1 1],'nearest',5+1i)"]), ["[1+0i 5+1i]"]);
  assert.deepEqual(classes(["interp2(int32([1 2;3 4]),[1 5],[1 1],'nearest',5+1i)", "interp2(int32([1 2;3 4]),[1 5],[1 1],'nearest',5)"]),
    ["double", "int32"]);
});

test("hankel and toeplitz of two classes: that of the column then the row, and of the row then the column", () => {
  assert.deepEqual(shown(["hankel(int16([300 400]),uint8([1 2]))", "toeplitz(int16([300 400]),uint8([1 2]))"]),
    ["[300 400;400 2]", "[255 2;255 255]"]);
  assert.deepEqual(lines([
    "k = {'int8','int16','int32','int64','uint8','uint16','uint32','uint64','single','double'}; bad = 0;",
    "for i = 1:10, for j = 1:10, c = cast([1 100], k{i}); r = cast([1 100], k{j});",
    "bad = bad + ~strcmp(class(hankel(c, r)), class([c r])) + ~strcmp(class(toeplitz(c, r)), class([r c])); end, end, disp(bad)",
  ]), ["0"]);
});

test("normest of values of very different sizes", () => {
  const near = (a: string, v: string) => `abs(normest(${a})/${v}/sqrt(2)-1)<1e-6`;
  assert.deepEqual(shown([
    near("[1e150 -1e150;0 1e-150]", "1e150"), near("sparse([1e150 -1e150;0 1e-150])", "1e150"), near("[1e150i -1e150i;0 1e-150]", "1e150"),
    near("[1e200 -1e200;0 1e-100]", "1e200"), near("[1 -1;0 1e-200]", "1"),
  ]), ["true", "true", "true", "true", "true"]);
});

test("dependent single columns whose entries are subnormal", () => {
  const { out, err } = run([
    "for s = [1 1e-30 4e-40 1e-42], A = single([.1 .3; .2 .6; .7 2.1]*s); x = double(A \\ single([1;2;3]*s)); disp([x(1) == 0, norm(x) < 10]), end",
  ]);
  assert.deepEqual(out, ["1   1", "1   1", "1   1", "1   1"]);
  assert.equal(err.match(/Rank deficient, rank = 1/g)?.length, 4, err);
});

test("rref near both ends of the range, for complex pivots and row sums that overflow", () => {
  assert.deepEqual(shown([
    "rref([1+1i 2;3 4i]*4e307)", "rref([1+1i 2;3 4i]*1e-310)", "rref([1e308+1e308i 1e308])", "rref([1.5e308 1.5e308;1 2]*.9)",
    "rref([1+1i;2-1i]*1e-310)", "rref([1 2;3 4]*1e-310)",
  ]), ["[1 0;0 1]", "[1 0;0 1]", "[1+0i 0.5-0.5i]", "[1 1;0 0]", "[1;0]", "[1 0;0 1]"]);
});

test("mkpp takes coefficients in an N-d array in element order", () => {
  assert.deepEqual(shown(["getfield(mkpp(0:2,reshape(1:4,1,2,2)),'coefs')"]), ["[1 3;2 4]"]);
});
