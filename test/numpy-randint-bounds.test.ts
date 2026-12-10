import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// RandomState.randint checks low and high against the requested dtype's bounds (#6427). Outputs from NumPy 2.5.1;
// the rows that draw show only what Sagebrush's stream shares with NumPy's (a wide interval's and a narrow dtype's
// draws are #6426's, a draw past 2**53 is #2286's).
test("RandomState.randint refuses bounds outside the dtype, as NumPy's", () => {
  const rows = [
    ["rs().randint(2**63, 2**63 + 1, 4)", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 2**63 + 1, size=2)", "ValueError high is out of bounds for int64"],
    ["rs().randint(-2**63 - 1, 0, size=2)", "ValueError low is out of bounds for int64"],
    ["rs().randint(-2**63 - 1, 2**63 + 1)", "ValueError low is out of bounds for int64"],
    ["rs().randint(2**63 + 1)", "ValueError high is out of bounds for int64"],
    ["rs().randint(2**63, 2**63 + 1, None)", "ValueError high is out of bounds for int64"],
    ["rs().randint(-2**70, -2**71)", "ValueError low is out of bounds for int64"],
    ["rs().randint(2**70, 5)", "ValueError low >= high"],
    ["rs().randint(np.int64(5), 2**63 + 1, 2)", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 2**63 + 1, dtype=int)", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 2**63 + 1, 2, dtype='int64')", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 2**63 + 1, 3.0)", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 2**64, -1)", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 3, -1)", "ValueError negative dimensions are not allowed"],
    ["rs().randint(5, 3, -1)", "ValueError low >= high"],
    ["rs().randint(0, 257, 2, dtype=np.uint8)", "ValueError high is out of bounds for uint8"],
    ["rs().randint(-1, 3, 2, dtype=np.uint8)", "ValueError low is out of bounds for uint8"],
    ["rs().randint(-1, -5, dtype=np.uint8)", "ValueError low is out of bounds for uint8"],
    ["rs().randint(300, 2, 2, dtype=np.uint8)", "ValueError low >= high"],
    ["rs().randint(-129, 3, 2, dtype=np.int8)", "ValueError low is out of bounds for int8"],
    ["rs().randint(0, 129, dtype=np.int8)", "ValueError high is out of bounds for int8"],
    ["rs().randint(200, None, 2, dtype=np.int8)", "ValueError high is out of bounds for int8"],
    ["rs().randint(0, 2**31 + 1, 2, dtype=np.int32)", "ValueError high is out of bounds for int32"],
    ["rs().randint(0, 2**64 + 1, 2, dtype=np.uint64)", "ValueError high is out of bounds for uint64"],
    ["rs().randint(-1, 3, dtype=np.uint64)", "ValueError low is out of bounds for uint64"],
    ["rs().randint(0, 3, 2, dtype=bool)", "ValueError high is out of bounds for bool"],
    ["rs().randint(-1, 1, 2, dtype=bool)", "ValueError low is out of bounds for bool"],
    ["rs().randint(0, 3, 2, dtype=float)", "TypeError Unsupported dtype dtype('float64') for randint"],
    ["rs().randint(0, 3, dtype=np.float32)", "TypeError Unsupported dtype dtype('float32') for randint"],
    ["rs().randint(0, 3, dtype='U3')", "TypeError Unsupported dtype dtype('<U3') for randint"],
    ["rs().randint(-1, 3, 0, dtype=float)", "TypeError Unsupported dtype dtype('float64') for randint"],
    // (at the bounds: accepted)
    ["rs().randint(-2**63, -2**63 + 1, size=2)", "array([-9223372036854775808, -9223372036854775808])"],
    ["rs().randint(2**63 - 1, 2**63, size=2).shape", "(2,)"],
    ["rs().randint(0, 2**63, size=2).dtype", "dtype('int64')"],
    ["rs().randint(255, 256, 2, dtype=np.uint8)", "array([255, 255], dtype=uint8)"],
    ["rs().randint(-128, -127, 2, dtype=np.int8)", "array([-128, -128], dtype=int8)"],
    ["rs().randint(2**64 - 1, 2**64, 2, dtype=np.uint64).dtype", "dtype('uint64')"],
    ["rs().randint(0, 2**64, 2, dtype=np.uint64).dtype", "dtype('uint64')"],
    ["rs().randint(1, 2, 2, dtype=bool)", "array([ True,  True])"],
    // (an empty size: an empty array, without the bound check)
    ["rs().randint(2**63, 2**63 + 1, 0)", "array([], dtype=int64)"],
    ["rs().randint(2**63, 2**63 + 1, (0,))", "array([], dtype=int64)"],
    ["rs().randint(0, 2**63 + 1, (2, 0))", "array([], shape=(2, 0), dtype=int64)"],
    ["rs().randint(-1, 3, 0, dtype=np.uint8)", "array([], dtype=uint8)"],
    ["rs().randint(0, 2**64 + 5, 0)", "array([], dtype=int64)"],
    // (review of #8611: a dtype's other spellings, the bounds converted before they are checked, an empty size
    // without converting them, and a size given as an array or a range)
    ["rs().randint(0, 3, 2, dtype='i')", "array([2, 0], dtype=int32)"],
    ["int(rs().randint(0, 1, dtype='i'))", "0"],
    ["rs().randint(0, 3, 2, dtype='>i4')", "array([2, 0], dtype=int32)"],
    ["int(rs().randint(0, 1, dtype='>i4'))", "0"],
    ["rs().randint(0, 300, 2, dtype='>i1')", "ValueError high is out of bounds for int8"],
    ["rs().randint(0, 2**16, 2, dtype='h')", "ValueError high is out of bounds for int16"],
    ["rs().randint(-1, 3, 2, dtype='H')", "ValueError low is out of bounds for uint16"],
    ["rs().randint(-1, 3, 2, dtype='P')", "ValueError low is out of bounds for uint64"],
    ["rs().randint(0, 2**63 + 1, 2, dtype='p')", "ValueError high is out of bounds for int64"],
    ["rs().randint(0, 1, dtype='float16')", "TypeError Unsupported dtype dtype('float16') for randint"],
    ["rs().randint(0, 1, dtype='e')", "TypeError Unsupported dtype dtype('float16') for randint"],
    ["rs().randint(0, 1, dtype=np.float16)", "TypeError Unsupported dtype dtype('float16') for randint"],
    ["rs().randint(0, 1, dtype=np.array([1], dtype=np.int32))", "TypeError Cannot construct a dtype from an array"],
    ["rs().randint(-1, float('inf'), 2, dtype=np.uint8)", "OverflowError cannot convert float infinity to integer"],
    ["rs().randint(float('-inf'), 3, 2)", "OverflowError cannot convert float infinity to integer"],
    ["rs().randint(float('nan'), 3, 2)", "ValueError cannot convert float NaN to integer"],
    ["rs().randint(1, float('inf'), 0, dtype=np.uint8)", "array([], dtype=uint8)"],
    ["rs().randint(1, float('nan'), (2, 0))", "array([], shape=(2, 0), dtype=int64)"],
    ["rs().randint(5, 2**63 + 1, np.array([1, 2]))", "ValueError high is out of bounds for int64"],
    ["rs().randint(5, 2**63 + 1, np.array([2, 0]))", "array([], shape=(2, 0), dtype=int64)"],
    ["rs().randint(5, 2**63 + 1, range(2))", "array([], shape=(0, 1), dtype=int64)"],
    ["rs().randint(0, 3, np.array(2))", "array([2, 0])"],
    ["rs().randint(0, 3, np.array([2, 1])).tolist()", "[[2], [0]]"],
    ["rs().random_sample(range(2))", "array([], shape=(0, 1), dtype=float64)"],
    ["rs().random_sample(np.array([2, 1])).shape", "(2, 1)"],
  ];
  const src = "import numpy as np\nrs = lambda: np.random.RandomState(3)\n" + rows.map(([expr]) =>
    `try:\n    print(repr(${expr}))\nexcept Exception as e:\n    print(type(e).__name__, str(e))`).join("\n");
  const got = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", src], { encoding: "utf8" }).trimEnd().split("\n");
  assert.equal(got.length, rows.length);
  rows.forEach(([expr, want], i) => assert.equal(got[i], want, expr));
});
