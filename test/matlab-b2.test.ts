import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// MATLAB functions and behaviors from the numeric track's findings: var of a logical, an if on a complex value,
// sinpi, cospi, reallog, realsqrt, num2hex, bsxfun, compose, readmatrix, binary fread and fwrite, containers.Map,
// sort's 'ComparisonMethod' 'real' on a complex matrix, num2str and mat2str of -0, and interp1's message. Values as
// an observed MATLAB run (R2026b, 2026-11-21) or MATLAB's documentation gives them.

const cli = join(__dirname, "..", "src", "cli.js");

function run(src: string, files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sb-b2-"));
  writeFileSync(join(dir, "main.m"), src);
  for (const [n, t] of Object.entries(files)) writeFileSync(join(dir, n), t);
  const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
  return { out: r.stdout, err: r.stderr, status: r.status, dir };
}

test("var of a logical, an if on a complex value, num2str and mat2str of -0, interp1's duplicate points: MATLAB's", () => {
  const r = run([
    "fprintf('%.4f\\n', var([true false true true]))",
    "try, if [1+1i 2+2i], end, catch e, disp(e.identifier), disp(e.message), end",
    "if complex(1, 0), disp('a zero imaginary part decides by the real part'), end",
    "disp(num2str(-0, 17)), disp(mat2str(-0)), disp(mat2str([-0 1]))",
    "try, interp1([1 1 2], [1 2 3], 1.5), catch e, disp(e.identifier), disp(e.message), end",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "0.2500\nMATLAB:nologicalcomplex\nComplex values cannot be converted to logicals.\n" +
    "a zero imaginary part decides by the real part\n0\n0\n[0 1]\n" +
    "MATLAB:griddedInterpolant:NonUniqueCompVecsPtsErrId\nSample points must be unique.\n");
});

test("sinpi, cospi, reallog and realsqrt: exact at the integers and half-integers, signed zeros, MATLAB's errors", () => {
  const r = run([
    "fprintf('%g ', 1 ./ sinpi([-0 0 2 -2]), sinpi([0.5 -0.5 2.5 1/6 Inf])), fprintf('\\n')",
    "fprintf('%g ', cospi([0 1 2 1/3 Inf]), 1 ./ cospi([0.5 1.5 -0.5])), fprintf('\\n')",
    "disp(class(sinpi(single(0.25))))",
    "fprintf('%g ', reallog([1 exp(2) 0]), realsqrt([4 0]), 1 / realsqrt(-0)), fprintf('\\n')",
    "try, reallog(-Inf), catch e, disp(e.identifier), end",
    "try, realsqrt([1 -4]), catch e, disp(e.identifier), end",
    // (realsqrt(-0) is +0 and a complex input MATLAB's validator error; a single is computed in double and rounded
    // once, so sinpi(single(1/3)) is correctly rounded, 0.86602544784545898, where MATLAB gives 0.86602538824081421,
    // a single ulp below: a documented difference, within the accuracy contract)
    "try, realsqrt(1+1i), catch e, disp(e.identifier), end",
    "fprintf('%.17g\\n', sinpi(single(1/3)))",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "-Inf Inf Inf -Inf 1 -1 1 0.5 NaN \n1 -1 1 0.5 NaN Inf Inf Inf \nsingle\n0 2 -Inf 2 0 Inf \n" +
    "MATLAB:reallog:complexResult\nMATLAB:realsqrt:complexResult\nMATLAB:validators:mustBeReal\n0.86602544784545898\n");
});

test("sinpi and cospi are correctly rounded in double (MATLAB's can differ by one ulp): sinpi(0.25) == sqrt(2)/2", () => {
  // (the expected bits are mpmath's sinpi and cospi at 300 bits, rounded once to double)
  const xs = "[0.1 0.2 0.25 1/3 0.3 0.4 1/7 0.01 1e-5 123.456 -0.7 1.9]";
  const r = run([
    `x = ${xs}; s = sinpi(x); c = cospi(x);`,
    "fprintf('%s ', string(num2hex(s))), fprintf('\\n')",
    "fprintf('%s ', string(num2hex(c))), fprintf('\\n')",
    "disp([sinpi(0.25) == sqrt(2)/2, cospi(0.25) == sqrt(2)/2, sinpi(-0.75) == -sqrt(2)/2])",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out,
    "3fd3c6ef372fe950 3fe2cf2304755a5e 3fe6a09e667f3bcd 3febb67ae8584caa 3fe9e3779b97f4a8 3fee6f0e13445500 " +
    "3fdbc4c04d71abc1 3fa015122df75860 3f0078930424a5d3 bfefb1dc28ea220d bfe9e3779b97f4a8 bfd3c6ef372fe954 \n" +
    "3fee6f0e134454ff 3fe9e3779b97f4a8 3fe6a09e667f3bcd 3fe0000000000000 3fe2cf2304755a5e 3fd3c6ef372fe94e " +
    "3fecd4bca9cb5c71 3feffbf52e9d1086 3fefffffffbc2d35 bfc1a31cbc19312a bfe2cf2304755a5d 3fee6f0e134454ff \n" +
    "   1   1   1\n");
});

test("sinpi's tiny arguments round once, subnormal results included", () => {
  // (|x| < 2^-500 is computed as pi x in double-double, scaled by 2^600; a subnormal result is rounded once on its
  // grid. The expected bits are mpmath's sinpi at 600 bits, rounded exactly to nearest-even on the subnormal grid:
  // mpmath's own float() rounds a subnormal twice and gives ...988 for the seventh point.)
  const xs = "[2.225073858507201e-308 1.4506367304891706e-308 -1.962468067507107e-308 3.0549363634996043e-151 " +
    "3.054936363499605e-151 3.0549363634996054e-151 1.99762326109528e-309 2.2250738585072014e-308 5e-324]";
  const r = run([`fprintf('%s ', string(num2hex(sinpi(${xs})))), fprintf('\\n')`].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "002921fb54442d17 002062a247d8a567 80262aa2c2c2cd4f 20c921fb54442d17 20c921fb54442d18 " +
    "20c921fb54442d1a 000483420abbe987 002921fb54442d18 0000000000000003 \n");
});

test("num2hex, bsxfun and compose: IEEE 754's bits, a row against a column, and each row of values in the format", () => {
  const r = run([
    "disp(num2hex([3 -0.75])), disp(num2hex(single(6)))",
    // (MATLAB's NaN has its sign bit set; an empty input is 0-by-16, 0-by-8 for a single)
    "disp(num2hex(NaN)), disp(num2hex(single(NaN))), disp([size(num2hex([])) size(num2hex(single([])))])",
    "c = compose('%d', []); disp(class(c)), disp(size(c))",
    "disp(bsxfun(@minus, [4 9 1], [2; 5]))",
    "try, bsxfun(@plus, [1 2], [1 2 3]), catch e, disp(e.identifier), end",
    "disp(compose(\"%.7f\", exp(1)))",
    "s = compose(\"cube of %d: %d\", (2:4)', ((2:4).^3)'); disp(size(s)), disp(s(1)), disp(s(3))",
    "s = compose(\"pair %d/%d\", [3 14 15 92; 6 53 5 8]); disp(size(s)), disp(s(1, 2))",
    "s = compose(\"%d left, %d right, then %d left, %d right\", [5 21; 13 8]); disp(s(1))",
    "c = compose('%d stones', [4 7]); disp(class(c)), disp(c{2})",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "4008000000000000\nbfe8000000000000\n40c00000\nfff8000000000000\nffc00000\n     0    16     0     8\ncell\n     0     0\n" +
    "     2     7    -1\n    -1     4    -4\n" +
    "MATLAB:bsxfun:arrayDimensionsMustMatch\n2.7182818\n     3     1\ncube of 2: 8\ncube of 4: 64\n     2     2\npair 15/92\n" +
    "5 left, 21 right, then %d left, %d right\ncell\n7 stones\n");
});

test("readmatrix: header lines and the delimiter found, empty and non-numeric fields NaN, short rows padded", () => {
  const r = run([
    "disp(readmatrix('r.csv'))",
    "disp(readmatrix('s.txt'))",
    "disp(readmatrix('r.csv', 'NumHeaderLines', 2))",
    "A = readmatrix('r.csv', 'OutputType', 'int16'); disp(class(A)), disp(A(2, :))",
    "try, readmatrix('none.csv'), catch e, disp(e.identifier), end",
    // (a comma in a ;-delimited number is no thousands separator; quoted fields may hold the delimiter)
    "disp(readmatrix('semi.csv')), disp(readmatrix('quoted.csv'))",
  ].join("\n"), { "r.csv": "a,b,c\n1,2,3\n4,,6\n7,x,9\n", "s.txt": "1 2\n3 4\n", "semi.csv": "x;y\n1,5;2\n3;4\n",
    "quoted.csv": '"1","2"\n"3,5",4\n' });
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "     1     2     3\n     4   NaN     6\n     7   NaN     9\n     1     2\n     3     4\n" +
    "     4   NaN     6\n     7   NaN     9\nint16\n   4   0   6\nMATLAB:textio:textio:FileNotFound\n" +
    "   NaN     2\n     3     4\n     1     2\n   NaN     4\n");
});

test("fread and fwrite: binary in column order, precisions, rounding and saturation, sizes, big-endian, UTF-8 text", () => {
  const r = run([
    "f = fopen('b.bin', 'w'); n = fwrite(f, [1 2 3], 'double'); fwrite(f, [300 -5 2.5], 'uint8'); fclose(f); disp(n)",
    "f = fopen('b.bin'); x = fread(f, 3, 'double')'; y = fread(f, Inf, 'uint8')'; fclose(f); disp([x y])",
    "f = fopen('b.bin', 'r'); [z, c] = fread(f, [2 Inf], 'uint8'); fclose(f); disp([size(z) c])",
    "f = fopen('b.bin'); w = fread(f, 2, '*uint8'); fclose(f); disp(class(w))",
    "f = fopen('be.bin', 'w', 'ieee-be'); fwrite(f, 258, 'uint16'); fclose(f);",
    "f = fopen('be.bin'); disp(fread(f, 2, 'uint8')'), fclose(f);",
    "f = fopen('t.txt', 'w'); fprintf(f, 'h\\xe9llo\\nworld\\n'); fclose(f);",
    "f = fopen('t.txt'); disp(fgetl(f)), s = fread(f, '*char')'; fclose(f); disp(double(s))",
    // (a matrix and a char matrix in column order: a 3 by 3 round trip, and the bytes themselves)
    "f = fopen('m.bin', 'w'); fwrite(f, [2 7 1; 8 0 6; 5 3 9], 'double'); fclose(f); f = fopen('m.bin'); disp(fread(f, [3 3], 'double')), fclose(f);",
    "f = fopen('o.bin', 'w'); fwrite(f, [1 2; 3 4]); fwrite(f, ['ab'; 'cd']); fclose(f); f = fopen('o.bin'); disp(fread(f)'), fclose(f);",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "     3\n     1     2     3   255     0     3\n     2    14    27\nuint8\n     1     2\nhéllo\n" +
    "   119   111   114   108   100    10\n     2     7     1\n     8     0     6\n     5     3     9\n" +
    "     1     3     2     4    97    99    98   100\n");
  assert.equal(readFileSync(join(r.dir, "t.txt"), "utf8"), "héllo\nworld\n");
});

test("containers.Map: keys in order, lookup and assignment, a handle shared by its copies, isKey, remove, values, errors", () => {
  const r = run([
    "m = containers.Map({'pears', 'apples'}, {5, 3});",
    "m('plums') = 2; disp(m('apples')), disp(keys(m)), disp(cell2mat(values(m)))",
    "m2 = m; m2('kiwis') = 9; disp([m.Count, length(m)])",
    "disp([isKey(m, 'kiwis'), isKey(m, 'figs')]), disp(isKey(m, {'apples', 'x'}))",
    "remove(m, 'kiwis'); disp(m.Count), disp(cell2mat(values(m, {'pears', 'apples'})))",
    "disp(class(m)), disp(m.KeyType), disp(m.ValueType)",
    "try, m('nope'), catch e, disp(e.identifier), end",
    "try, m(3), catch e, disp(e.identifier), end",
    "q = containers.Map('KeyType', 'double', 'ValueType', 'any'); q(3) = 'three'; q(1) = [1 2 3]; disp(cell2mat(keys(q))), disp(q(1))",
    // (Count is uint64, as documented)
    "e = containers.Map(); disp([isempty(e), e.Count]), disp(e.KeyType)",
    "w = containers.Map([10 20], [1.5 2.5]); disp(w.ValueType), disp(w(20))",
    // (Count-by-1 to size, numel 1; disp with its header; removing a key that is not there is no error)
    "disp([size(w) numel(w)]), disp(w), remove(w, 99); disp(w.Count)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "     3\n    {'apples'}    {'pears'}    {'plums'}\n     3     5     2\n   4   4\n   1   0\n   1   0\n" +
    "   3\n     5     3\ncontainers.Map\nchar\ndouble\nMATLAB:Containers:Map:NoKey\nMATLAB:Containers:TypeMismatch\n" +
    "     1     3\n     1     2     3\n   1   0\nchar\ndouble\n    2.5000\n     2     1     1\n" +
    "  Map with properties:\n\n        Count: 2\n      KeyType: double\n    ValueType: double\n\n   2\n");
});

// (sort of a complex matrix by 'ComparisonMethod' 'real' along any dimension, NaN last, and maxk by it: m3 and m7 of
// the numeric review's probe, as MATLAB R2026b printed them)
test("sort and maxk of a complex matrix by 'ComparisonMethod', 'real'", () => {
  const show = "pc = @(v) fprintf('%s\\n', strtrim(sprintf('%g%+gi ', [real(v(:).'); imag(v(:).')]))); p = @(v) fprintf('%s\\n', strtrim(sprintf('%g ', v(:).')));";
  const r = run([
    show,
    "M = [1+1i -2 1i; 3 -1-1i 2; NaN 0 -1i];",
    "[s, i] = sort(M, 'ComparisonMethod', 'real'); pc(s), p(i)",
    "[b, i] = maxk(M, 2, 'ComparisonMethod', 'real'); pc(b), p(i)",
  ].join("\n"));
  assert.equal(r.status, 0, r.err);
  assert.equal(r.out, "1+1i 3+0i NaN+0i -2+0i -1-1i 0+0i -0-1i 0+1i 2+0i\n1 2 3 1 2 3 3 1 2\n3+0i 1+1i 0+0i -1-1i 2+0i 0+1i\n2 1 3 2 2 1\n");
});
