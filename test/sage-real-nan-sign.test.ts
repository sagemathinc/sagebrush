import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A RealField(p) NaN has MPFR's sign bit: -x flips it, abs(x) clears it and a
// conversion to another RealField(p) keeps it (MPFR's documentation of
// mpfr_neg, mpfr_abs and mpfr_set), and sign_mantissa_exponent() reads it.
// (-RealField(3)('NaN')).sign_mantissa_exponent() was (1, 0, -4611686018427387903),
// Sage 10.10's is (-1, 0, -4611686018427387903) (#4628). The sign is not a
// value: -NaN prints as NaN, is unordered and has sign() 0.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("a negated RealField(p) NaN keeps its sign in sign_mantissa_exponent() (#4628)", () => {
  const r = run([
    "R = RealField(3); n = R('NaN'); m = -n",
    "print(m.sign_mantissa_exponent())",
    "print(n.sign_mantissa_exponent())",
    "print((-m).sign_mantissa_exponent(), abs(m).sign_mantissa_exponent(), m.abs().sign_mantissa_exponent())",
    "print(RealField(100)(m).sign_mantissa_exponent(), RealField(100)(n).sign_mantissa_exponent())",
    "print((-RealField(200)('NaN')).sign_mantissa_exponent())",
    "print(m, m.is_NaN(), m == m, m != m, m < 1, m > -1, m.sign(), (m * 2).is_NaN(), (m + 1).is_NaN())",
    "print((-R('inf')).sign_mantissa_exponent(), (-R('-inf')).sign_mantissa_exponent(), (-R(0)).sign_mantissa_exponent())",
  ].join("\n"));
  assert.equal(r.status, 0, r.stderr.slice(-400));
  assert.equal(r.stdout,
    "(-1, 0, -4611686018427387903)\n" +
    "(1, 0, -4611686018427387903)\n" +
    "(1, 0, -4611686018427387903) (1, 0, -4611686018427387903) (1, 0, -4611686018427387903)\n" +
    "(-1, 0, -4611686018427387903) (1, 0, -4611686018427387903)\n" +
    "(-1, 0, -4611686018427387903)\n" +
    "NaN True False True False False 0 True True\n" +
    "(-1, 0, -4611686018427387903) (1, 0, -4611686018427387903) (-1, 0, 0)\n");
});
