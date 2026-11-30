import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// NumPy's integer and bool scalars under <<, >>, &, |, ^ (and the reflected forms), ~ and **, and the integer
// kernels that wrap: power with a large exponent, square, and 32-bit multiply. The scalars once inherited
// int's bitwise operators (np.int8(100) << 3 was the Python int 800, NumPy's np.int8(32); ~np.uint8(100) was
// -101, NumPy's np.uint8(155)), and the kernels computed in doubles past 2^53 (int8 3 ** 100 was 0, NumPy's
// -47; int32 (2^31 - 1)^2 was 0, NumPy's 1), and a shift count below 0 or at least the width shifted anyway
// (np.int8(5) >> np.int8(-1) was 10, NumPy's 0). Each line is NumPy 2.5.5's, printed by
// test/numpy_scalar_bitwise_cases.py there (observed 2026-11-28).
const WANT = `int8 lshift ss | int8 np.int8(32)
int8 lshift sp | int8 np.int8(32)
int8 lshift ps | int8 np.int8(0)
int8 rshift ss | int8 np.int8(12)
int8 rshift sp | int8 np.int8(12)
int8 rshift ps | int8 np.int8(0)
int8 and ss | int8 np.int8(0)
int8 and sp | int8 np.int8(0)
int8 and ps | int8 np.int8(0)
int8 or ss | int8 np.int8(103)
int8 or sp | int8 np.int8(103)
int8 or ps | int8 np.int8(103)
int8 xor ss | int8 np.int8(103)
int8 xor sp | int8 np.int8(103)
int8 xor ps | int8 np.int8(103)
int8 pow ss | int8 np.int8(64)
int8 pow sp | int8 np.int8(64)
int8 pow ps | int8 np.int8(-47)
int8 inv | int8 np.int8(-101)
uint8 lshift ss | uint8 np.uint8(32)
uint8 lshift sp | uint8 np.uint8(32)
uint8 lshift ps | uint8 np.uint8(0)
uint8 rshift ss | uint8 np.uint8(12)
uint8 rshift sp | uint8 np.uint8(12)
uint8 rshift ps | uint8 np.uint8(0)
uint8 and ss | uint8 np.uint8(0)
uint8 and sp | uint8 np.uint8(0)
uint8 and ps | uint8 np.uint8(0)
uint8 or ss | uint8 np.uint8(103)
uint8 or sp | uint8 np.uint8(103)
uint8 or ps | uint8 np.uint8(103)
uint8 xor ss | uint8 np.uint8(103)
uint8 xor sp | uint8 np.uint8(103)
uint8 xor ps | uint8 np.uint8(103)
uint8 pow ss | uint8 np.uint8(64)
uint8 pow sp | uint8 np.uint8(64)
uint8 pow ps | uint8 np.uint8(209)
uint8 inv | uint8 np.uint8(155)
int16 lshift ss | int16 np.int16(800)
int16 lshift sp | int16 np.int16(800)
int16 lshift ps | int16 np.int16(0)
int16 rshift ss | int16 np.int16(12)
int16 rshift sp | int16 np.int16(12)
int16 rshift ps | int16 np.int16(0)
int16 and ss | int16 np.int16(0)
int16 and sp | int16 np.int16(0)
int16 and ps | int16 np.int16(0)
int16 or ss | int16 np.int16(103)
int16 or sp | int16 np.int16(103)
int16 or ps | int16 np.int16(103)
int16 xor ss | int16 np.int16(103)
int16 xor sp | int16 np.int16(103)
int16 xor ps | int16 np.int16(103)
int16 pow ss | int16 np.int16(16960)
int16 pow sp | int16 np.int16(16960)
int16 pow ps | int16 np.int16(5073)
int16 inv | int16 np.int16(-101)
uint32 lshift ss | uint32 np.uint32(800)
uint32 lshift sp | uint32 np.uint32(800)
uint32 lshift ps | uint32 np.uint32(0)
uint32 rshift ss | uint32 np.uint32(12)
uint32 rshift sp | uint32 np.uint32(12)
uint32 rshift ps | uint32 np.uint32(0)
uint32 and ss | uint32 np.uint32(0)
uint32 and sp | uint32 np.uint32(0)
uint32 and ps | uint32 np.uint32(0)
uint32 or ss | uint32 np.uint32(103)
uint32 or sp | uint32 np.uint32(103)
uint32 or ps | uint32 np.uint32(103)
uint32 xor ss | uint32 np.uint32(103)
uint32 xor sp | uint32 np.uint32(103)
uint32 xor ps | uint32 np.uint32(103)
uint32 pow ss | uint32 np.uint32(1000000)
uint32 pow sp | uint32 np.uint32(1000000)
uint32 pow ps | uint32 np.uint32(3476558801)
uint32 inv | uint32 np.uint32(4294967195)
int64 lshift ss | int64 np.int64(800)
int64 lshift sp | int64 np.int64(800)
int64 lshift ps | int64 np.int64(0)
int64 rshift ss | int64 np.int64(12)
int64 rshift sp | int64 np.int64(12)
int64 rshift ps | int64 np.int64(0)
int64 and ss | int64 np.int64(0)
int64 and sp | int64 np.int64(0)
int64 and ps | int64 np.int64(0)
int64 or ss | int64 np.int64(103)
int64 or sp | int64 np.int64(103)
int64 or ps | int64 np.int64(103)
int64 xor ss | int64 np.int64(103)
int64 xor sp | int64 np.int64(103)
int64 xor ps | int64 np.int64(103)
int64 pow ss | int64 np.int64(1000000)
int64 pow sp | int64 np.int64(1000000)
int64 inv | int64 np.int64(-101)
uint64 lshift ss | uint64 np.uint64(800)
uint64 lshift sp | uint64 np.uint64(800)
uint64 lshift ps | uint64 np.uint64(0)
uint64 rshift ss | uint64 np.uint64(12)
uint64 rshift sp | uint64 np.uint64(12)
uint64 rshift ps | uint64 np.uint64(0)
uint64 and ss | uint64 np.uint64(0)
uint64 and sp | uint64 np.uint64(0)
uint64 and ps | uint64 np.uint64(0)
uint64 or ss | uint64 np.uint64(103)
uint64 or sp | uint64 np.uint64(103)
uint64 or ps | uint64 np.uint64(103)
uint64 xor ss | uint64 np.uint64(103)
uint64 xor sp | uint64 np.uint64(103)
uint64 xor ps | uint64 np.uint64(103)
uint64 pow ss | uint64 np.uint64(1000000)
uint64 pow sp | uint64 np.uint64(1000000)
bool_ lshift ss | int8 np.int8(2)
bool_ lshift sp | int64 np.int64(8)
bool_ lshift ps | int64 np.int64(6)
bool_ rshift ss | int8 np.int8(0)
bool_ rshift sp | int64 np.int64(0)
bool_ rshift ps | int64 np.int64(1)
bool_ and ss | bool np.True_
bool_ and sp | int64 np.int64(1)
bool_ and ps | int64 np.int64(1)
bool_ or ss | bool np.True_
bool_ or sp | int64 np.int64(3)
bool_ or ps | int64 np.int64(3)
bool_ xor ss | bool np.False_
bool_ xor sp | int64 np.int64(2)
bool_ xor ps | int64 np.int64(2)
bool_ pow ss | int8 np.int8(1)
bool_ pow sp | int64 np.int64(1)
bool_ pow ps | int64 np.int64(3)
bool_ inv | bool np.False_
int8 64 << 1 | int8 np.int8(-128)
int8 3 ** 100 | int8 np.int8(-47)
int16 3 ** 100 | int16 np.int16(5073)
uint32 3 ** 100 | uint32 np.uint32(3476558801)
int8 array ** 100 | ndarray array([-47], dtype=int8)
int16 array ** 100 | ndarray array([5073], dtype=int16)
int32 array ** 100 | ndarray array([-818408495], dtype=int32)
uint8 array ** 100 | ndarray array([209], dtype=uint8)
uint32 array ** 100 | ndarray array([3476558801], dtype=uint32)
uint8 array ** uint8 200 | ndarray array([161], dtype=uint8)
int32 array ** 2 | ndarray array([1], dtype=int32)
uint32 array ** 2 | ndarray array([1], dtype=uint32)
uint32 array ** 3 | ndarray array([4294967295], dtype=uint32)
int32 square | ndarray array([          1,           0, -2147479015], dtype=int32)
int32 multiply | ndarray array([         1, 2147418111], dtype=int32)
uint32 multiply | ndarray array([1], dtype=uint32)
int32 multiply strided | ndarray array([[-2147483646,  1073741825],
       [          4, -1073741821]], dtype=int32)
bool left_shift | ndarray array([2, 0], dtype=int8)
bool right_shift | int8 np.int8(0)
int8 5 << -1 | int8 np.int8(0)
int8 5 >> -1 | int8 np.int8(0)
int8 -7 >> -1 | int8 np.int8(-1)
int8 5 << 8 | int8 np.int8(0)
int8 5 >> 8 | int8 np.int8(0)
int8 -7 >> 8 | int8 np.int8(-1)
int8 5 << 9 | int8 np.int8(0)
int8 5 >> 9 | int8 np.int8(0)
int8 -7 >> 9 | int8 np.int8(-1)
int8 5 << 16 | int8 np.int8(0)
int8 5 >> 16 | int8 np.int8(0)
int8 -7 >> 16 | int8 np.int8(-1)
int16 5 << -1 | int16 np.int16(0)
int16 5 >> -1 | int16 np.int16(0)
int16 -7 >> -1 | int16 np.int16(-1)
int16 5 << 16 | int16 np.int16(0)
int16 5 >> 16 | int16 np.int16(0)
int16 -7 >> 16 | int16 np.int16(-1)
int16 5 << 17 | int16 np.int16(0)
int16 5 >> 17 | int16 np.int16(0)
int16 -7 >> 17 | int16 np.int16(-1)
int16 5 << 32 | int16 np.int16(0)
int16 5 >> 32 | int16 np.int16(0)
int16 -7 >> 32 | int16 np.int16(-1)
int32 5 << -1 | int32 np.int32(0)
int32 5 >> -1 | int32 np.int32(0)
int32 -7 >> -1 | int32 np.int32(-1)
int32 5 << 32 | int32 np.int32(0)
int32 5 >> 32 | int32 np.int32(0)
int32 -7 >> 32 | int32 np.int32(-1)
int32 5 << 33 | int32 np.int32(0)
int32 5 >> 33 | int32 np.int32(0)
int32 -7 >> 33 | int32 np.int32(-1)
int32 5 << 64 | int32 np.int32(0)
int32 5 >> 64 | int32 np.int32(0)
int32 -7 >> 64 | int32 np.int32(-1)
uint8 5 << 8 | uint8 np.uint8(0)
uint8 5 >> 8 | uint8 np.uint8(0)
uint8 5 << 9 | uint8 np.uint8(0)
uint8 5 >> 9 | uint8 np.uint8(0)
uint32 5 << 32 | uint32 np.uint32(0)
uint32 5 >> 32 | uint32 np.uint32(0)
uint32 5 << 33 | uint32 np.uint32(0)
uint32 5 >> 33 | uint32 np.uint32(0)
int8 -7 >> -1 (int) | int8 np.int8(-1)
3 >> int8 -7 | int8 np.int8(0)
-1 >> int32 max | int32 np.int32(-1)
int8 array >> -1 | ndarray array([ 0, -1, -1,  0], dtype=int8)
int8 array << -1 | ndarray array([0, 0, 0, 0], dtype=int8)
int16 array >> 16 | ndarray array([ 0, -1], dtype=int16)
int8 << 1.5 | !! TypeError
1.5 >> int8 | !! TypeError
int8 & 1.0 | !! TypeError
int8 & uint64 | !! TypeError
uint64 | int16 | !! TypeError
int8 ^ 1j | !! TypeError
uint8 | float32 | !! TypeError
bool_ ^ 1.0 | !! TypeError
float64 << int8 | !! TypeError
~float64 | !! TypeError
`;

test("NumPy integer scalars' bitwise operators, ~ and **, and the wrapping integer kernels, are NumPy's", () => {
  const name = __dirname + "/../../test/numpy_scalar_bitwise_cases.py";
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", name], { encoding: "utf8" }).split("\n");
  const want = WANT.split("\n");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `line ${i + 1}`);
});

test("wide NumPy scalar bitwise operators keep exact operands and results", () => {
  const src = [
    "import numpy as np",
    "print(repr(np.int64(2**53) | np.int64(1)))",
    "print(repr(1 | np.int64(2**53)))",
    "print(repr(np.bitwise_or(np.uint64(2**63), 1)))",
    "print(repr(np.int64(2**53 + 1) ^ 1))",
    "print(repr(np.int64(-2**63) | 1))",
    "print(repr(np.uint64(2**64 - 1) & 3))",
  ].join("\n");
  assert.equal(execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }), [
    "np.int64(9007199254740993)",
    "np.int64(9007199254740993)",
    "np.uint64(9223372036854775809)",
    "np.int64(9007199254740992)",
    "np.int64(-9223372036854775807)",
    "np.uint64(3)",
    "",
  ].join("\n"));
});
