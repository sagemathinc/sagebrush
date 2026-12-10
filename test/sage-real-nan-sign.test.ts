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

// Only -x, abs(x), copies and a conversion keep or set a NaN's sign: frac,
// sqrt, sinh, arcsinh and log_gamma give a new NaN, sqrt(all=True) both NaNs,
// and a pickle drops the sign (a zero's is kept), as Sage 10.10's (review of
// #10427).
test("RealField(p) functions and pickles of -NaN give a NaN without its sign (#4628)", () => {
  const r = run([
    "import copy, pickle",
    "R = RealField(80); x = -R('NaN')",
    "print([getattr(x, f)().sign_mantissa_exponent()[0] for f in ['frac', 'sinh', 'arcsinh', 'log_gamma', 'sqrt']])",
    "print([v.sign_mantissa_exponent()[0] for v in x.sqrt(all=True)], [v.sign_mantissa_exponent()[0] for v in RealField(3)('NaN').sqrt(all=True)])",
    "print([pickle.loads(pickle.dumps(x, protocol=p)).sign_mantissa_exponent()[0] for p in (2, 3, 4, 5)])",
    "print([pickle.loads(pickle.dumps(v, protocol=4)) for v in (-R(0), R(-1.5), R('-inf'))])",
    "print(copy.copy(x).sign_mantissa_exponent()[0], copy.deepcopy(x).sign_mantissa_exponent()[0], copy.copy(-R(0)))",
    "print(R('inf').sinh(), R(0).arcsinh(), R('inf').log_gamma(), R(4).sqrt(all=True))",
  ].join("\n"));
  assert.equal(r.status, 0, r.stderr.slice(-400));
  assert.equal(r.stdout,
    "[1, 1, 1, 1, 1]\n" +
    "[1, -1] [1, -1]\n" +
    "[1, 1, 1, 1]\n" +
    "[-0.00000000000000000000000, -1.5000000000000000000000, -infinity]\n" +
    "-1 -1 -0.00000000000000000000000\n" +
    "+infinity 0.00000000000000000000000 +infinity [2.0000000000000000000000, -2.0000000000000000000000]\n");
});
