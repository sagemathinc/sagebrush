import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Rounding, remainders, integer division and bit operations whose results were silently wrong (audits #2922, #2933,
// #3058, #3063): each expected value is MathWorks' documentation's, or the exact result rounded once.
const cli = join(__dirname, "..", "src", "cli.js");

/** a script of one check a line; the checks that were not true, and the script's errors */
function checks(lines: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-round-"));
  try {
    writeFileSync(join(dir, "main.m"), lines.map((l) =>
      `try, r = ${l}; catch e, r = false; disp(e.message), end, if ~isequal(r, true), disp('${l.replace(/'/g, "''")}'), end`).join("\n"));
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, "");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** each statement stops with an error whose message contains the text */
function errors(rows: [string, string][]) {
  const dir = mkdtempSync(join(tmpdir(), "sb-round-"));
  try {
    writeFileSync(join(dir, "main.m"), rows.map(([l]) => `try, r = ${l}; disp('no error'), catch e, disp(e.message), end`).join("\n"));
    const r = spawnSync(process.execPath, [cli, "--matlab", "main.m"], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.trimEnd().split("\n");
    assert.equal(out.length, rows.length, r.stdout);
    rows.forEach(([l, text], i) => assert.ok(out[i].includes(text), `${l}: ${out[i]}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("round: whole doubles from 2^52 stay, the double below 0.5 is 0, arrays and scalars alike", () => {
  checks([
    "round(2^52 + 1) == 2^52 + 1",
    "round(-(2^52 + 1)) == -(2^52 + 1)",
    "isequal(round([2^52 + 1, 2^53 - 1, 0.49999999999999994, -2.5, 2.5, 1.2]), [2^52 + 1, 2^53 - 1, 0, -3, 3, 1])",
    "round(0.49999999999999994) == 0",
    "1/round(-0.2) == -Inf && all(1./round([-0.2 -0.4]) == -Inf)",
    "isequaln(round([NaN Inf -Inf]), [NaN Inf -Inf]) && isnan(round(NaN)) && round(-Inf) == -Inf",
    "isequal(round(single([8388609 0.5 2.5])), single([8388609 1 3]))",
  ]);
});

test("round, floor, ceil and fix of complex numbers: each part on its own, a nonfinite one too", () => {
  checks([
    "real(floor(complex(1.5, Inf))) == 1 && imag(floor(complex(1.5, Inf))) == Inf",
    "real(ceil(complex(1.5, NaN))) == 2 && isnan(imag(ceil(complex(1.5, NaN))))",
    "real(fix(complex(-1.5, -Inf))) == -1 && imag(fix(complex(-1.5, -Inf))) == -Inf",
    "real(round(complex(1, Inf))) == 1 && imag(round(complex(1, Inf))) == Inf",
    "isequal(real(round([complex(Inf, 2.5) complex(2.5, NaN)])), [Inf 3])",
    "round(2.5 - 3.5i) == 3 - 4i && floor(2.5 - 3.5i) == 2 - 4i && ceil(2.5 - 3.5i) == 3 - 3i && fix(2.5 - 3.5i) == 2 - 3i",
  ]);
});

test("mod and rem: 0 where the quotient is an integer up to rounding error", () => {
  checks([
    "mod(0.3, 0.1) == 0 && rem(0.3, 0.1) == 0 && mod(1, 0.1) == 0 && rem(1, 0.1) == 0",
    "mod(-0.3, 0.1) == 0 && rem(-0.3, 0.1) == 0 && mod(4*pi, 2*pi) == 0",
    "isequal(mod((0:10)/10, 0.1), zeros(1, 11)) && isequal(rem([0.3; 0.6; 0.9], 0.3), zeros(3, 1))",
    "mod(single(0.3), single(0.1)) == 0 && rem(single(1), single(0.1)) == 0",
    "isequal(class(mod(single(1), 0.1)), 'single')",
    "abs(mod(0.35, 0.1) - 0.05) < 1e-15 && mod(5.5, 2) == 1.5 && mod(-5, 3) == 1 && rem(-5, 3) == -2",
    "mod(5.5, 2.5) == 0.5 && rem(-5.5, 2.5) == -0.5",
    // (just off a multiple by more than rounding error: kept)
    "mod(0.3 + 1e-12, 0.1) > 0 && mod(0.3 - 1e-12, 0.1) > 0.09",
    "isequal(mod([1 2], [Inf 1]), [1 0]) && isequal(rem([1 2], [Inf 1]), [1 0])",
    "rem(5, Inf) == 5 && rem(-5, -Inf) == -5 && mod(5, Inf) == 5 && isequal(rem(0, Inf), 0) && isnan(rem(Inf, 5))",
    "1/mod(0, -1) == -Inf && isequal(1./rem([-0 -1], 1), [-Inf -Inf]) && 1/rem(-0, 1) == -Inf",
    "isequal(mod(int8([7 -7]), int8(3)), int8([1 2])) && isequal(mod(5, 0), 5) && isnan(rem(5, 0))",
  ]);
});

test("idivide: the exact quotient rounded once", () => {
  checks([
    "idivide(int64(4503599627370497), int64(1), 'round') == int64(4503599627370497)",
    "idivide(int64(6755399441055745), int64(3), 'round') == int64(2251799813685248)",
    "idivide(intmin('int64'), int64(1025), 'floor') == int64(-8998411743272953)",
    "idivide(1 - eps(1)/2, int8(2), 'round') == 0",
    "isequal(idivide(int32([7 -7 5]), int32(2)), int32([3 -3 2]))",
    "isequal(idivide(int32([7 -7 5]), int32(2), 'round'), int32([4 -4 3]))",
    "isequal(idivide(int32([7 -7 5]), int32(2), 'floor'), int32([3 -4 2]))",
    "isequal(idivide(int32([7 -7 5]), int32(2), 'ceil'), int32([4 -3 3]))",
    "isequal(idivide(int32([7 -7 0]), int32(0)), [intmax intmin 0])",
    // (a scalar double: the quotient in double, where 7/0.1 is 70)
    "idivide(int32(7), 0.1) == 70 && isequal(idivide(int32([7 14]), 0.1), int32([70 140]))",
    "idivide(int32(7), 2.5) == 2 && isequal(idivide(int32([7; 8]), int32([2 3])), int32([3 2; 4 2]))",
  ]);
  errors([
    ["idivide(1, 1)", "integer class"],
    ["idivide(int8(1), int8(2), 'ROUND')", "rounding option"],
    ["idivide(int8(1), int8(2), 3)", "rounding option"],
  ]);
});

test("64-bit integer arithmetic is rounded once", () => {
  checks([
    "int64(6755399441055745)./3 == int64(2251799813685248)",
    "int64(2^52 + 1) - 0.5 == int64(2^52 + 1)",
    "int64(2^52 + 1) + 0.25 == int64(2^52 + 1)",
    "-int64(2^52 + 1) + 0.5 == -int64(2^52 + 1)",
    "isequal(uint64([2^52 + 1, 7]) - 0.5, uint64([2^52 + 1, 7]))",
    "isequal(int64([5 7 -5])/2, int64([3 4 -3])) && int64(10)*0.25 == int64(3)",
  ]);
});

test("integer operands that MATLAB does not combine are errors", () => {
  errors([
    ["int8(1) + [1 2]", "same class, or scalar doubles"],
    ["[1; 2] .* int8([1; 2])", "same class, or scalar doubles"],
    ["int8([1 2]) * int8([1; 2])", "not fully supported for integer classes"],
    ["int8([1; 1]) \\ int8([2; 2])", "not fully supported for integer classes"],
    ["int8([2 2]) / int8([1 1])", "not fully supported for integer classes"],
  ]);
  checks([
    "isequal(int8([1 2]) + 1, int8([2 3])) && isequal(int8(2) * int8([1 2]), int8([2 4])) && isequal(int8([1 2]) + int8([3 4]), int8([4 6]))",
    "isequal(uint8([1 2 3]) * 2.5, uint8([3 5 8])) && isequal(uint8([10 20]) / 4, uint8([3 5]))",
    "isequal(int8([1 2]) + true, int8([2 3]))",
    // (max and min take an integer array with a double one)
    "isequal(max(int8([1 5]), [3 4]), [3 5]) && isequal(min([3 4], int8(3)), [3 3]) && isequal(max(uint8([1; 9]), [3 4]), [3 4; 9 9])",
  ]);
});

test("bitand, bitor, bitxor and bitshift: unsigned 64-bit doubles, logical results, assumedtype and argument checks", () => {
  checks([
    "bitand(2^63, 2^63) == 2^63 && bitor(2^63, 2^62) == 2^63 + 2^62 && bitxor(2^63, 2^63) == 0",
    "isequal(class(bitand(true, true)), 'logical') && bitand(true, true) && ~bitxor(true, true)",
    "isequal(bitor(uint8(1), uint8([2 4])), uint8([3 5])) && bitxor(int8(-1), int8(5)) == -6 && bitand(int64(-3), int64(7)) == 5",
    "isequal(bitand([1 2; 3 4], 1), [1 0; 1 0]) && bitand(uint8(12), 10) == 8 && isequal(class(bitand(uint8(12), 10)), 'uint8')",
    "bitshift(uint8(255), 1) == 254 && bitshift(255, 1, 'uint8') == 254 && bitshift(int8(-8), -1) == -4 && bitshift(int8(100), 1) == -56",
    "isequal(bitshift(uint8(1), [0 1 7 8]), uint8([1 2 128 0])) && bitshift(1, 64) == 0 && bitshift(1, 1e9) == 0 && bitshift(int16(-1), -1e9) == -1",
    "bitshift(2^63, -63) == 1 && bitshift(16, -2) == 4",
    // (scalar doubles, on their own path, as arrays)
    "isequal([bitshift(3, 63) bitshift(7, 62) bitshift(5, 0)], bitshift([3 7 5], [63 62 0])) && bitshift(3, 63) == 2^63",
  ]);
  errors([
    ["bitand(256, 1, 'uint8')", "in the range of 'uint8'"],
    ["bitand(-1, 1)", "in the range of 'uint64'"],
    ["bitor(1.5, 1)", "integer values"],
    ["bitand(uint8(255), 256)", "in the range of 'uint8'"],
    ["bitshift(uint8(1), 0.5)", "integer values"],
  ]);
});

test("expm1 and log1p of small complex numbers keep their digits", () => {
  // (the values are the series' first terms, exact to more digits than a double has)
  checks([
    "expm1(complex(1e-16, 0)) == 1e-16 && isreal(expm1(1e-16))",
    "log1p(complex(1e-16, 1e-16)) == complex(1e-16, 1e-16)",
    "abs(expm1(complex(1e-9, 2e-9)) - complex(1e-9 - 1.5e-18, 2e-9 + 2e-18)) < 1e-24",
    "abs(log1p(complex(1e-9, 2e-9)) - complex(1e-9 + 1.5e-18, 2e-9 - 2e-18)) < 1e-24",
    // (|1 + z|^2 - 1 = 2x + x^2 + y^2, where 2x and y^2 cancel: x^2/2 is left)
    "abs(real(log1p(complex(-5e-9, 1e-4))) - 1.25e-17) < 1e-23",
    "abs(expm1(2 + 3i) - (exp(2 + 3i) - 1)) < 1e-14 && abs(log1p(3 + 4i) - log(4 + 4i)) < 1e-15",
  ]);
});

test("mod and rem: an exact quotient and one that underflows keep the remainder", () => {
  checks([
    "isequal([mod(2^50 + .25, .5) rem(2^50 + .25, .5)], [.25 .25]) && isequal(mod([2^50 + .25 0.3], [.5 .1]), [.25 0])",
    "isequal([mod(single(2^21 + .25), .5) rem(single(2^21 + .25), .5)], single([.25 .25])) && mod(single(0.3), single(0.1)) == 0",
    "mod(eps(0), 2.5) == eps(0) && rem(eps(0), 2.5) == eps(0) && isequal(mod([eps(0) 3], 2.5), [eps(0) .5])",
    "isequal(mod([2^50 + .25 0.3]*2^-1000, [.5 .1]*2^-1000), [.25 0]*2^-1000)",
  ]);
});

test("round: the single just below a tie, and negative zero", () => {
  checks([
    "isequal([round(single(.5 - 2^-24)) round(single(.5 - 2^-24), 0)], single([0 0])) && round(0.49999999999999994, 0) == 0",
    "isequal(1./round([0 -0]), [Inf -Inf]) && isequal(1./round(single([0 -0])), single([Inf -Inf]))",
    "isequal(round([0.285 1.005 -1.005], 2), [0.29 1.01 -1.01]) && isequal(round(single([1.005 2.675]), 2), single([1.01 2.68]))",
  ]);
});

test("64-bit integers with a double: a result just beside a tie is rounded once", () => {
  checks([
    "isequal([int64(1) + (0.5 - 2^-54), int64(3)*0.8333333333333333, int64(5)/3.3333333333333335], int64([1 2 1]))",
    "int64(5)*0.3 == 1 && isequal([int64(5) 3]*0.3, int64([1 1])) && uint64(5)*0.3 == 1",
    "isequal([int64(5)/int64(2) int64(-5)/2 int64(1) + 0.5 int64(3)*0.5], int64([3 -3 2 2]))",
  ]);
});

test("bitand, bitor and bitxor: a scalar double goes with a logical, a logical scalar does not go with a double array", () => {
  // (MathWorks' pages: the same data type, unless one is a scalar double; upstream/numbl/README.md, "Not MATLAB")
  checks([
    "bitand(1, true) == 1 && bitand(3, true) == 1 && bitor(0, true) == 1 && bitxor(1, true) == 0 && bitand(2, true) == 0",
    "bitand(true, 3) == 1 && bitor(true, 2) == 3 && bitxor(true, 3) == 2 && bitor(false, 0) == 0",
    "isequal(bitand([true false], 3), [1 0]) && isequal(bitor(2, [true false]), [3 2]) && isequal(bitxor([true; false], 1), [0; 1])",
  ]);
  errors(["bitand", "bitor", "bitxor"].flatMap((f): [string, string][] => [
    [`${f}([1 2 3], true)`, "same class"],
    [`${f}(true, [1 2 3])`, "same class"],
    [`${f}([1 2 3], [true false true])`, "same class"],
  ]));
});

test("idivide, bitand and bitshift refuse classes and shifts their pages rule out", () => {
  errors([
    ["idivide(int64(7), 2)", "int64"],
    ["idivide(7, uint64(2))", "uint64"],
    ["bitand(uint8(3), logical([1 0]))", "same class"],
    ["bitshift(1, Inf)", "integer values"],
  ]);
});
