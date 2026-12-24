"use strict";
// The numbers domain of the Python differential fuzzer (fuzz/python/README.md): int, bool, float and complex, their
// operators, methods and conversions, and math and cmath. Each statement is one independent check, `P(lambda: expression)`,
// as the strings domain's. A float is compared by its repr, so to the last bit.
const { mulberry32, pick } = require("./files.cjs");

const I = ["0", "1", "-1", "2", "3", "-7", "10", "255", "-256", "1000003", "2**31", "-2**31", "2**53", "2**53+1", "-2**53-1", "2**63-1", "2**63", "-2**63", "2**64+13", "10**20", "-10**25+7", "3**80", "2**1023", "2**1024", "-10**400", "True", "False"];
const F = ["0.0", "-0.0", "1.0", "-1.5", "0.1", "0.5", "2.5", "3.5", "-2.5", "1e-5", "1e16", "1e22", "123456789.125", "1e300", "-1e308", "5e-324", "2.2250738585072014e-308", "1.7976931348623157e308", "4503599627370497.5", "9007199254740993.0", "inf", "-inf", "nan", "1/3", "0.30000000000000004", "1e-320", "2.675", "-0.49999999999999994", "3.141592653589793", "0.7", "-3.3"];
const C = ["0j", "1j", "-1j", "1+2j", "-1.5+0.5j", "complex(0.0, -0.0)", "complex(-0.0, 0.0)", "complex(inf, 1)", "complex(nan, 0)", "1e200+1e200j", "3-4j", "complex(-1, -0.0)", "1e-200j", "2+0j"];
const SMALL = ["0", "1", "2", "3", "5", "-1", "-2", "-3", "7", "64", "True"];
const OTHER = ["'1'", "None", "[1]", "b'1'", "(1,)", "Ellipsis"];
const BIN = ["+", "-", "*", "/", "//", "%", "+", "-", "*", "/", "//", "%", "<", "<=", "==", "!=", ">", ">="];
const BIT = ["&", "|", "^", "<<", ">>"];
const M1 = ["sqrt", "exp", "exp2", "expm1", "log", "log2", "log10", "log1p", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "ceil", "floor", "trunc", "fabs", "degrees", "radians", "gamma", "lgamma", "erf", "erfc", "isfinite", "isinf", "isnan", "frexp", "modf", "cbrt", "ulp", "factorial", "isqrt"];
const M2 = ["atan2", "copysign", "fmod", "remainder", "pow", "ldexp", "nextafter", "hypot", "gcd", "lcm", "comb", "perm", "isclose", "dist", "log"];
const CM = ["sqrt", "exp", "log", "log10", "sin", "cos", "tan", "asin", "acos", "atan", "sinh", "cosh", "tanh", "asinh", "acosh", "atanh", "phase", "polar", "isfinite", "isinf", "isnan"];

const num = (r) => (r() < 0.45 ? pick(r, I) : r() < 0.75 ? pick(r, F) : r() < 0.9 ? pick(r, C) : pick(r, OTHER));
const real = (r) => (r() < 0.5 ? pick(r, I) : r() < 0.97 ? pick(r, F) : pick(r, OTHER));
const int = (r) => (r() < 0.93 ? pick(r, I) : pick(r, [...F, ...OTHER]));
const p = (x) => `(${x})`;

const OPS = [
  ["binary", 24, (r) => `${p(num(r))} ${pick(r, BIN)} ${p(num(r))}`],
  ["bits", 9, (r) => { const op = pick(r, BIT); return `${p(int(r))} ${op} ${p(op.length === 2 ? pick(r, [...SMALL, "2.0", "None"]) : int(r))}`; }],
  ["power", 8, (r) => (r() < 0.6 ? `${p(num(r))} ** ${p(r() < 0.5 ? pick(r, SMALL) : pick(r, [...F, ...C]))}` : `pow(${pick(r, SMALL)}, ${pick(r, SMALL)}, ${pick(r, ["5", "-7", "0", "1", "2**64+13", "2.0", "None"])})`)],
  ["divmod", 5, (r) => `divmod(${num(r)}, ${num(r)})`],
  ["round", 8, (r) => `round(${num(r)}${r() < 0.7 ? ", " + pick(r, ["0", "1", "2", "3", "-1", "-2", "20", "-400", "400", "None", "1.0", "True"]) : ""})`],
  ["unary", 5, (r) => `${pick(r, ["-", "+", "~", "abs", "not "])}${p(num(r))}`],
  ["convert", 10, (r) => `${pick(r, ["int", "float", "complex", "bool", "str", "repr", "hash", "hex", "oct", "bin"])}(${num(r)})`],
  ["int-method", 5, (r) => `${p(pick(r, I))}.${pick(r, ["bit_length()", "bit_count()", "as_integer_ratio()", "conjugate()", "is_integer()", "numerator", "denominator", "real", "imag", "__index__()", "__trunc__()", "__floor__()", "__round__(-1)"])}`],
  ["to-bytes", 4, (r) => `${p(pick(r, I))}.to_bytes(${pick(r, ["", "1", "2", "8", "9", "0", "-1", "8, 'big'", "8, 'little', signed=True", "2, 'little'", "2, 'big', signed=True", "4, 'middle'", "4, 'big', True"])})`],
  ["from-bytes", 3, (r) => `int.from_bytes(${pick(r, ["b''", "b'\\xff'", "b'\\x80\\x00'", "b'abcdefghi'", "[1, 2]", "[256]", "'a'", "bytearray(b'\\xff\\x01')", "5"])}, ${pick(r, ["'big'", "'little'", "'big', signed=True", "'little', signed=True", "'x'"])})`],
  ["float-method", 5, (r) => `${p(pick(r, F))}.${pick(r, ["as_integer_ratio()", "is_integer()", "hex()", "conjugate()", "real", "imag", "__trunc__()", "__floor__()", "__ceil__()", "__round__()", "__int__()"])}`],
  ["from-hex", 2, (r) => `float.fromhex(${pick(r, ["'0x1.8p3'", "'1.8p3'", "'-0x.1p-1074'", "'inf'", "'nan'", "'0x1p1024'", "'x'", "''", "' 0x1p-1075 '", "'0x1.fffffffffffff8p0'", "'0x1.00000000000008p0'", "'1e5'"])})`],
  ["complex-method", 3, (r) => `${p(pick(r, C))}.${pick(r, ["conjugate()", "real", "imag", "__abs__()", "__complex__()"])}`],
  ["complex-of", 4, (r) => `complex(${num(r)}, ${num(r)})`],
  ["math-1", 16, (r) => { const f = pick(r, M1); return `math.${f}(${r() < 0.4 || f === "factorial" ? pick(r, [...SMALL, "1.0", "None"]) : real(r)})`; }],
  ["math-2", 9, (r) => { const f = pick(r, M2), g = r() < 0.4 || f === "comb" || f === "perm" ? (q) => pick(q, SMALL) : real; return f === "dist" ? `math.dist([${g(r)}, ${g(r)}], [${g(r)}, ${g(r)}])` : `math.${f}(${g(r)}, ${g(r)})`; }],
  ["math-n", 5, (r) => { const xs = `[${real(r)}, ${real(r)}, ${real(r)}]`; return pick(r, [`math.fsum(${xs})`, `math.prod(${xs})`, `sum(${xs})`, `sum(${xs}, 0.5)`, `math.hypot(*${xs})`, `max(${xs})`, `min(${xs})`, `sorted(${xs})`, `math.sumprod(${xs}, ${xs})`, `math.fma(*${xs})`, `math.gcd(*${xs})`]); }],
  ["cmath", 6, (r) => `cmath.${pick(r, CM)}(${num(r)})`],
  ["cmath-2", 2, (r) => `cmath.${pick(r, ["rect", "log", "isclose"])}(${num(r)}, ${num(r)})`],
  ["chain", 3, (r) => `${p(real(r))} ${pick(r, ["<", "<=", "==", ">"])} ${p(real(r))} ${pick(r, ["<", "!=", ">=", "=="])} ${p(real(r))}`],
  ["mixed", 5, (r) => `(${real(r)} ${pick(r, ["+", "-", "*"])} ${real(r)}) ${pick(r, ["/", "*", "-", "//", "%"])} ${p(real(r))}`],
  ["range", 3, (r) => `${pick(r, ["list", "len", "sum", "repr", "tuple"])}(range(${pick(r, SMALL)}, ${pick(r, SMALL)}, ${pick(r, ["1", "2", "-1", "-3", "0", "1.0"])}))`],
];

const PRELUDE = `import math, cmath
from math import inf, nan
def P(f):
    try:
        v = f()
        s = repr(v)
    except Exception as e:
        print(type(e).__name__ + ':', ascii(str(e)))
    else:
        print(type(v).__name__, s if len(s) < 300 else (len(s), s[:60], s[-60:]))
# a value or its error
if 0:
    print('missing')`;

// Not drawn: a sequence repeated a huge number of times (all of memory), and a hash that differs from one process to the
// next (a str's, a bytes', Ellipsis's, a NaN's).
const SEQ = /'1'|\[1\]|\(1,\)/, HUGE = /\*\*|\d{4}/;
const refused = (e) => (SEQ.test(e) && HUGE.test(e) && / \* |prod\(/.test(e)) || /^hash\(.*(nan|'|Ellipsis)/.test(e);

function program(seed) {
  const r = mulberry32(seed);
  const total = OPS.reduce((s, o) => s + o[1], 0);
  const lines = [PRELUDE];
  for (let i = 0; i < 60; i++) {
    let x = r() * total, op = OPS[0];
    for (const o of OPS) {
      if ((x -= o[1]) < 0) {
        op = o;
        break;
      }
    }
    let e = op[2](r);
    while (refused(e)) e = op[2](r);
    lines.push(`P(lambda: ${e})`);
  }
  return lines.join("\n") + "\n";
}

module.exports = { program, OPS: OPS.map(([name, weight]) => ({ name, weight })) };

if (require.main === module) {
  const a = process.argv[2];
  if (a === "--ops") console.log(JSON.stringify(module.exports.OPS));
  else process.stdout.write(program(Number(a)));
}
