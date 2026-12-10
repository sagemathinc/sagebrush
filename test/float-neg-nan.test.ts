import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// float() of a string keeps -nan's sign bit, as CPython 3.14's: EXPECTED is what CPython 3.14.10 prints for PROGRAM
// (signs and spellings with surrounding whitespace, negation and abs of the result, malformed strings, a float
// subclass).
const PROGRAM = String.raw`import math, struct
for s in ("-nan", "nan", "-NaN", " -nan ", "+nan", "-inf", "\t-NAN\n", "-Nan", " -nan"):
    v = float(s)
    print(repr(s), math.copysign(1.0, v), struct.pack(">d", v).hex(), repr(v))
print(math.copysign(1.0, -float("-nan")), math.copysign(1.0, abs(float("-nan"))))
for s in ("--nan", "-nann", "- nan"):
    try:
        print(s, math.copysign(1.0, float(s)))
    except ValueError as e:
        print(s, "ValueError", e)
class F(float):
    pass
print(math.copysign(1.0, F("-nan")), type(F("-nan")).__name__)
`;
const EXPECTED = "'-nan' -1.0 fff8000000000000 nan\n'nan' 1.0 7ff8000000000000 nan\n'-NaN' -1.0 fff8000000000000 nan\n' -nan ' -1.0 fff8000000000000 nan\n'+nan' 1.0 7ff8000000000000 nan\n'-inf' -1.0 fff0000000000000 -inf\n'\\t-NAN\\n' -1.0 fff8000000000000 nan\n'-Nan' -1.0 fff8000000000000 nan\n'\\u2009-nan' -1.0 fff8000000000000 nan\n1.0 1.0\n--nan ValueError could not convert string to float: '--nan'\n-nann ValueError could not convert string to float: '-nann'\n- nan ValueError could not convert string to float: '- nan'\n-1.0 F\n";

test("float('-nan') keeps the sign bit, as CPython's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", PROGRAM], { encoding: "utf8" });
  assert.equal(out, EXPECTED);
});

// float() of bytes, a bytearray, a memoryview or an array: its ASCII text read as a str's, as CPython's; EXPECTED_BYTES
// is what CPython 3.14.9 prints for PROGRAM_BYTES (#8135 review)
const PROGRAM_BYTES = String.raw`import array
for v in (b"0.25", bytearray(b" 1.5 "), memoryview(b"2.5"), b"-nan", b"1_0", b"-inf", array.array("b", b"12")):
    print(type(v).__name__, repr(float(v)))
for v in (b"abc", bytearray(b"x"), b"\xc2\xa01", b"", memoryview(b"\xff")):
    try:
        float(v)
    except ValueError as e:
        print(type(v).__name__, "ValueError", str(e) if not isinstance(v, memoryview) else str(e).split(" at ")[0])
`;
const EXPECTED_BYTES = "bytes 0.25\nbytearray 1.5\nmemoryview 2.5\nbytes nan\nbytes 10.0\nbytes -inf\narray 12.0\nbytes ValueError could not convert string to float: b'abc'\nbytearray ValueError could not convert string to float: bytearray(b'x')\nbytes ValueError could not convert string to float: b'\\xc2\\xa01'\nbytes ValueError could not convert string to float: b''\nmemoryview ValueError could not convert string to float: <memory\n";

test("float() of a bytes-like object reads its ASCII text, as CPython's", () => {
  const out = execFileSync(process.execPath, [__dirname + "/../src/cli.js", "-c", PROGRAM_BYTES], { encoding: "utf8" });
  assert.equal(out, EXPECTED_BYTES);
});
