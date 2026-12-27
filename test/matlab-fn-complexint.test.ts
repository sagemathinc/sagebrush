import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Complex values of the integer classes (lib/_matlab_fn/_complexint.py).  Expected values: the rules of the functions'
// documentation pages, applied by hand.
const CLI = __dirname + "/../src/cli.js";
const run = (code: string[]) => {
  const r = spawnSync(process.execPath, [CLI, "--matlab"], { input: code.join("\n") + "\n", encoding: "utf8", timeout: 240000 });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r.stdout;
};
// (a value as its class, whether it is real, its size, its real parts and its imaginary parts)
const SHOW = "s = @(x) fprintf('%s %d [%s] [%s] [%s]\\n', class(x), isreal(x), num2str(size(x)), num2str(double(reshape(real(x), 1, []))), num2str(double(reshape(imag(x), 1, []))));";
const rows = (cases: [string, ...string[]][]) =>
  assert.deepEqual(run([SHOW, ...cases.map((c) => c[0])]).trimEnd().split("\n").map((l) => l.replace(/ +/g, " ")), cases.flatMap((c) => c.slice(1)));
const message = (e: string) => `try, ${e}; disp('ran'), catch e, disp(e.message), end`;

test("complex integers: conversion rounds and saturates each part, and stays complex", () => {
  rows([
    ["s(int8([1.5-2.5i NaN+6i 400-400i]))", "int8 0 [1 3] [2 0 127] [-3 6 -128]"],
    ["s(uint16(complex(9, 1e-30)))", "uint16 0 [1 1] [9] [0]"],
    ["s(int32(single(3 - 8i)))", "int32 0 [1 1] [3] [-8]"],
    ["s(uint8(int16([-5+300i 7])))", "uint8 0 [1 2] [0 7] [255 0]"],
    ["s(double(int8(6 + 9i))), s(single(int8([6+9i 1])))",
      "double 0 [1 1] [6] [9]", "single 0 [1 2] [6 1] [9 0]"],
    ["s(double(int8(complex(6))))", "double 0 [1 1] [6] [0]"],
    ["s(cast(int8(6 + 9i), 'uint32')), s(cast(4.5, 'like', int8(1i)))",
      "uint32 0 [1 1] [6] [9]", "int8 0 [1 1] [5] [0]"],
    ["s(cast(2 + 7i, 'like', int8(1))), s(cast(int8(6 + 9i), 'like', 1))",
      "int8 0 [1 1] [2] [7]", "double 0 [1 1] [6] [9]"],
    ["s(int64(2^40 + 3i))", "int64 0 [1 1] [1099511627776] [3]"],
  ]);
});

test("complex integers: complex, real, imag, conj and the prototypes", () => {
  rows([
    ["s(complex(int16([4 -9]), int16([8 0])))", "int16 0 [1 2] [4 -9] [8 0]"],
    ["s(complex(int16([4; -9]), 2.5))", "int16 0 [2 1] [4 -9] [3 3]"],
    ["s(complex(6, uint8([1 2])))", "uint8 0 [1 2] [6 6] [1 2]"],
    ["s(complex(uint8(6)))", "uint8 0 [1 1] [6] [0]"],
    ["s(complex(complex(uint8(6))))", "uint8 0 [1 1] [6] [0]"],
    ["s(real(int8([5+6i 7]))), s(imag(int8([5+6i 7])))",
      "int8 1 [1 2] [5 7] [0 0]", "int8 1 [1 2] [6 0] [0 0]"],
    ["s(conj(int8([5+6i 7-128i])))", "int8 0 [1 2] [5 7] [-6 127]"],
    ["s(zeros(1, 2, 'like', int8(1i)))", "int8 0 [1 2] [0 0] [0 0]"],
    ["s(ones(2, 1, like=uint32(1i)))", "uint32 0 [2 1] [1 1] [0 0]"],
    ["s(eye(2, 'like', int8(1i)))", "int8 0 [2 2] [1 0 0 1] [0 0 0 0]"],
    ["s(intmax('like', uint16(1i))), s(intmin(like=int32(1i)))",
      "uint16 0 [1 1] [65535] [0]", "int32 0 [1 1] [-2147483648] [0]"],
  ]);
});

test("complex integers: indexing, assignment, deletion, joining and moving elements", () => {
  rows([
    ["a = int8([1+2i 3; 4 5-6i]); s(a(:, 1)), s(a(end)), s(a(1, 2)), s(a(logical([0 1; 1 0])))",
      "int8 0 [2 1] [1 4] [2 0]", "int8 0 [1 1] [5] [-6]", "int8 1 [1 1] [3] [0]", "int8 1 [2 1] [4 3] [0 0]"],
    ["b = a; b(1) = 9; b(2, 3) = 400i; s(b), s(a)",
      "int8 0 [2 3] [9 4 3 5 0 0] [0 0 0 -6 0 127]", "int8 0 [2 2] [1 4 3 5] [2 0 0 -6]"],
    ["b(:, 2) = []; s(b)", "int8 0 [2 2] [9 4 0 0] [0 0 0 127]"],
    ["x = int8([1 2 3]); x(2) = 7i; s(x)", "int8 0 [1 3] [1 0 3] [0 7 0]"],
    ["y = int8([1 2]); y(4) = int16(300 + 7i); s(y)", "int8 0 [1 4] [1 2 0 127] [0 0 0 7]"],
    ["z = []; z(2) = int8(3i); s(z)", "int8 0 [1 2] [0 0] [0 3]"],
    ["d = [1 2]; d(1) = int8(3 + 4i); s(d)", "double 0 [1 2] [3 2] [4 0]"],
    ["s([int8(1) 2i; 3 4]), s([int8(1) int16(400 + 5i)]), s([2.5 uint8(1i)]), s(cat(3, a, a))",
      "int8 0 [2 2] [1 3 0 4] [0 0 2 0]", "int8 0 [1 2] [1 127] [0 5]", "uint8 0 [1 2] [3 0] [0 1]", "int8 0 [2 2 2] [1 4 3 5 1 4 3 5] [2 0 0 -6 2 0 0 -6]"],
    ["s(a.'), s(reshape(a, 1, 4)), s(repmat(int8(1 + 2i), 1, 2)), s(fliplr(a)), s(permute(a, [2 1]))",
      "int8 0 [2 2] [1 3 4 5] [2 0 0 -6]", "int8 0 [1 4] [1 4 3 5] [2 0 0 -6]", "int8 0 [1 2] [1 1] [2 2]", "int8 0 [2 2] [3 5 1 4] [0 -6 2 0]", "int8 0 [2 2] [1 3 4 5] [2 0 0 -6]"],
    ["c = {a}; c{1}(1) = 0; q.f = a; q.f(4) = 1; s(c{1}), s(q.f), s(a)",
      "int8 0 [2 2] [0 4 3 5] [0 0 0 -6]", "int8 0 [2 2] [1 4 3 1] [2 0 0 0]", "int8 0 [2 2] [1 4 3 5] [2 0 0 -6]"],
    ["for v = a, s(v), end",
      "int8 0 [2 1] [1 4] [2 0]", "int8 0 [2 1] [3 5] [0 -6]"],
  ]);
});

test("complex integers: == and isequal compare both parts, < the real ones; the class queries; whos", () => {
  assert.equal(run([
    "a = int8([1+2i 3 4-1i]); disp([a == [1+2i 3 4+1i]; a ~= 3; a > 2; 3 <= a])",
    "disp([isequal(a, [1+2i 3 4-1i]) isequal([1+2i 3 4-1i], a) isequal(a, a, a) isequal(a, real(a)) isequal(a, {a}) isequal(a, 'abc')])",
    "disp([isinteger(a) isnumeric(a) isfloat(a) isobject(a) isa(a, 'integer') isa(a, 'float') isrow(a) numel(a)])",
    "disp([isnan(a); isfinite(a)]), x = int32(a); w = whos; disp([w.bytes]), disp([w.complex])",
    "whos x",
  ]), "   1   1   0\n   1   0   1\n   0   1   1\n   0   1   1\n   1   1   1   0   0   0\n     1     1     0     0     1     0     1     3\n   0   0   0\n   1   1   1\n"
    + "     6    24\n   1   1\n  Name      Size            Bytes  Class     Attributes\n\n  x         1x3                24  int32     complex\n\n");
});

test("complex integers: display", () => {
  assert.equal(run(["z = uint8([3+4i; 5])", "w = int16(-20 + 3i)", "c = {int8(1 - 2i), int8([1i 2])}", "disp(int8([1i 2]))", "p = cat(3, uint8(1i), 2)", "e = complex(int8([]), int8([]))"]),
    "\nz =\n\n  2×1 uint8 column vector\n\n   3 +   4i\n   5 +   0i\n\n"
    + "\nw =\n\n  int16\n\n   -20 +     3i\n\n"
    + "\nc =\n\n  1×2 cell array\n\n    {[1 - 2i]}    {1×2 int8}\n\n"
    + "   0 +   1i   2 +   0i\n"
    + "\np =\n\n  1×1×2 uint8 array\n\np(:,:,1) =\n\n   0 +   1i\n\n\np(:,:,2) =\n\n   2 +   0i\n\n"
    + "\ne =\n\n  0×0 empty int8 matrix\n\n");
});

test("complex integers: arithmetic and what isn't supported are errors, never a value", () => {
  const ops = ["z + 1", "1 - z", "z .* z", "2 * z", "z ./ 2", "z / 2", "z \\ 2", "z .^ 2", "z ^ 2", "-z", "z'", "abs(z)", "angle(z)", "sum(z)", "plus(z, 1)",
    "int8(2) + 1i", "int8(2) * 1i", "z:3", "z & 1", "~z", "sprintf('%d', z)", "num2str(z)", "string(z)", "logical(z)", "['a' z]", "sort(z)", "z{1}", "z.re",
    "complex(z, 1)", "complex(int8(1), int16(1))", "complex(int8(1), single(1))", "complex(int8(1), [1 2])", "complex(int8(1), sparse(1))", "int64(1i * 2^60)"];
  const out = run(["z = int8(1 + 2i);", ...ops.map(message)]).trimEnd().split("\n");
  assert.equal(out.length, ops.length);
  out.forEach((l, k) => assert.doesNotMatch(l, /^ran$|ComplexInt/, ops[k]));
  assert.match(out[0], /an integer operand must be real/);
});

test("complex integers: the file is loaded only with the first of them", () => {
  assert.equal(run(["disp(1)"]), "     1\n");
  const r = spawnSync(process.execPath, [CLI, "-c", "import sys, _matlab as m\nm._B['int8'].call(1, [2.0])\nprint('_matlab_fn._complexint' in sys.modules)\nm._B['int8'].call(1, [2j])\nprint('_matlab_fn._complexint' in sys.modules)"], { encoding: "utf8" });
  assert.equal(r.stdout, "False\nTrue\n", r.stderr);
});
