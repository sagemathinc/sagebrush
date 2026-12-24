import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// mpmath 1.3.0 (packages/pypi-mpmath) on prime counting and the zeta function: li, Li, riemannr, zetazero and zeta
// on the critical line, at 15 and 30 digits. test/mpmath_zeta_cases.py; its .out is CPython 3.14.10's, with the
// committed package on its path. (Upstream's own suite runs in pypi-tests/mpmath.)
const ROOT = join(__dirname, "../..");
const CASES = join(ROOT, "test/mpmath_zeta_cases.py");
const OUT = join(ROOT, "test/mpmath_zeta_cases.out");

test("mpmath interval atan2 encloses principal angles", () => {
  const cases = join(ROOT, "test/mpmath_iv_atan2_cases.py");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), cases], { encoding: "utf8" });
  assert.equal(got.trim(), "12 pinned atan2 rows and 200 random rectangles");
});

test("mpmath 1.3.0: li, Li, riemannr, zetazero and zeta on the critical line, as CPython 3.14.10", () => {
  const want = readFileSync(OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 40, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `mpmath_zeta_cases.py line ${i + 1}`);
});

// (the recording's provenance: CI's CPython, when it is 3.14.10, prints the committed .out)
test("mpmath_zeta_cases.out is what CPython 3.14.10 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys; print('%d.%d.%d' % sys.version_info[:3])"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10") return t.skip(`python3 is ${v}, not the recording's 3.14.10`);
  const live = execFileSync("python3", [CASES], {
    encoding: "utf8",
    // (CPython runs the overlaid package on its python backend: the default, the core, is only Sagebrush's)
    env: { ...process.env, PYTHONPATH: join(ROOT, "packages/pypi-mpmath/py"), SAGEBRUSH_MPMATH_BACKEND: "python", MPMATH_NOGMPY: "1" },
  });
  assert.equal(live, readFileSync(OUT, "utf8"));
});

// NumPy's scalars and arrays in mpmath, and the last bits of its contour derivatives (the B1423 and B1424 audits):
// test/mpmath_numpy_cases.py, its .out CPython 3.14.10's with NumPy 2.5.1. Each row is one of the audits' witnesses
// or a control beside it: the python backend's trigonometric and cosh/sinh cutoffs under the core (libelefun's
// 'sagebrush' branch), NumPy integer scalars into the core's from_man_exp, NumPy scalars where mpmath's conversions
// take CPython's (ctx_mp's 'sagebrush' branch), float() and int() of a NumPy complex scalar, complex64 scalar math in
// float32, only a 0-d array converted to a scalar, and the diagnostics' names (+=, decimal.Decimal, numpy.complex64,
// tuple_iterator, complex()'s %T).
const NP_CASES = join(ROOT, "test/mpmath_numpy_cases.py");
const NP_OUT = join(ROOT, "test/mpmath_numpy_cases.out");

test("mpmath 1.3.0 with NumPy's scalars and arrays, and its contour derivatives' raw values, as CPython 3.14.10 with NumPy 2.5.1", () => {
  const want = readFileSync(NP_OUT, "utf8").split("\n");
  const got = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), NP_CASES], { encoding: "utf8" }).split("\n");
  assert.ok(want.length > 250, "the recording has every case");
  for (let i = 0; i < Math.max(want.length, got.length); i++) assert.equal(got[i], want[i], `mpmath_numpy_cases.py line ${i + 1}`);
});

test("mpmath_numpy_cases.out is what CPython 3.14.10 with NumPy 2.5.1 prints", (t) => {
  const v = execFileSync("python3", ["-c", "import sys\ntry:\n import numpy; n = numpy.__version__\nexcept ImportError: n = None\nprint('%d.%d.%d' % sys.version_info[:3], n)"], { encoding: "utf8" }).trim();
  if (v !== "3.14.10 2.5.1") return t.skip(`python3 and NumPy are ${v}, not the recording's 3.14.10 2.5.1`);
  const live = execFileSync("python3", [NP_CASES], {
    encoding: "utf8",
    // (pure-Python mpmath whatever the host has installed: gmpy2 would switch upstream's backend to gmpy, with mpz
    // mantissas and its own cutoffs; and NumPy on its X86_V3 loops, as every other recording)
    env: { ...process.env, PYTHONPATH: join(ROOT, "packages/pypi-mpmath/py"), SAGEBRUSH_MPMATH_BACKEND: "python", MPMATH_NOGMPY: "1", NPY_DISABLE_CPU_FEATURES: "X86_V4 AVX512_ICL AVX512_SPR" },
  });
  assert.equal(live, readFileSync(NP_OUT, "utf8"));
});

// Where Sagebrush differs from mpmath 1.3.0 on purpose, pinned both ways: the core's sum is correctly rounded where
// 1.3.0's far-apart shortcut was not (#2399, mpmath/mpmath#1251), which moves eig's and svd's last bits (B1424's
// first finding); a finite complex over an infinite one is 0 in the core (mpmath 1.4.1's mpc_div, engine/mp's
// mpc.rs), so diff with an infinite complex step is 0 (B1423's ninth); the rollback, the python backend, gives
// upstream's 1.3.0 values for both.
test("mpmath's documented divergences from 1.3.0: eig and svd's correctly rounded sums, a finite complex over an infinite one", () => {
  const code = [
    "from mpmath import mp, mpf, mpc, inf",
    "mp.dps = 30",
    "a = 2**40; b = mpf(2)**-50",
    "print(mp.eig(mp.matrix([[a,1,0,0],[0,a,1,0],[0,0,a,1],[b,0,0,a]]), right=False)[0]._mpc_)",
    "z = mp.mpc('0.013','-7e-19'); w = mp.mpc('-5e-16','-11e20')",
    "print(mp.svd(mp.matrix([[z,w],[z,0]]))[0][0,0].real._mpf_)",
    "mp.dps = 15",
    "print(mp.diff(lambda x: 1j, 0, h=mpc(inf)))",
  ].join("\n");
  const run = (backend: string) => execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8", env: { ...process.env, SAGEBRUSH_MPMATH_BACKEND: backend } });
  assert.equal(run("sagebrush"), [
    "((0, 5070602400912917605986812878749, -62, 103), (0, 3585457327479102055063919008511, -114, 102))",
    "(1, 5070602400912917605986812821505, -102, 103)",
    "(0.0 + 0.0j)",
    "",
  ].join("\n"));
  assert.equal(run("python"), [
    "((0, 2535301200456458802993406212713, -61, 101), (0, 1792728664600280346127482785007, -113, 101))",
    "(1, 1, 0, 1)",
    "(nan + nanj)",
    "",
  ].join("\n"));
});

// The correctly rounded trig ruling (Sagebrush's math.sin/cos are correctly rounded, kept over glibc's by
// the review ruling; crmath.ts): fp.diff's contour quadrature sums those values, so its last bits differ from
// CPython's glibc-based ones (B1423's fourth finding). Pinned so that a change to the trig kernels shows here.
test("mpmath fp.diff by contour quadrature uses the correctly rounded trig ruling's sin and cos", () => {
  const code = "from mpmath import fp\nprint(fp.diff(fp.exp, 0, method='quad'))";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.equal(out, "(0.9999999999999989+9.52839817187792e-17j)\n");
});

// The final review round's witnesses (PR #10244), each NumPy 2.5.1's, mpmath 1.3.0's (pure Python) or CPython
// 3.14.10's output but where a decision below names it: np.multiply of two complex64 scalars runs the array loop,
// the operator alone NumPy's float32 scalar math (finding 1); a power whose exponent's cast to complex64 overflows is
// the platform libm's cexp(-inf + inf*i), as NumPy uses it, 0 (2); an imag of None refused (3); float() and complex() of a 1-d array of any dtype
// refused for its dimensions first (9); from_man_exp's man is int(man), an int subclass's own __int__, its exp and
// mpf()'s cached small ints by value (8); a nested operation names its own operator, not the in-place one around it
// (11); *= names decimal.Decimal (12). Decision (13): a complex scalar's // and % with an object NumPy knows nothing
// of decline, as on master, so Python's TypeError names 'complex64'; NumPy's names its tp_name, 'numpy.complex64'
// (complex64's own C-type name is not set: that would rename it in every other message too).
test("the final review round's NumPy scalar, mpmath conversion and operator-message witnesses", () => {
  const code = "import warnings\nfrom decimal import Decimal\nimport numpy as np\nimport mpmath\ndef show(label, f):\n    with warnings.catch_warnings():\n        warnings.simplefilter(\"ignore\")\n        try:\n            r = f()\n        except Exception as e:\n            r = \"%s: %s\" % (type(e).__name__, e)\n    print(label, r if isinstance(r, str) else repr(r))\na, b = np.complex64(1e19+1e19j), np.complex64(2-3j)\nshow(\"multiply ufunc\", lambda: float(np.multiply(a, b).imag))\nshow(\"multiply operator\", lambda: float((a * b).imag))\nshow(\"power underflow\", lambda: np.complex64(1+1j)**1e100j)\nshow(\"power inf exponent\", lambda: np.complex128(1+1j)**complex(0, float(\"inf\")))\nshow(\"imag None\", lambda: np.complex64(2, None))\nshow(\"real None\", lambda: np.complex64(None, 2))\nshow(\"float 1-d str\", lambda: float(np.array(['1'])))\nshow(\"complex 1-d object\", lambda: complex(np.array([1], dtype=object)))\nshow(\"floordiv None\", lambda: np.complex64(0) // None)\nshow(\"mod None\", lambda: np.complex64(0) % None)\nshow(\"add None\", lambda: np.complex64(0) + None)\nclass I(int):\n    def __int__(self):\n        return 100\nshow(\"from_man_exp man\", lambda: mpmath.libmp.from_man_exp(I(9), 0))\nshow(\"from_man_exp exp\", lambda: mpmath.libmp.from_man_exp(I(9), I(1)))\nshow(\"iv.convert\", lambda: mpmath.iv.convert(I(9)))\nshow(\"mpf cached\", lambda: mpmath.mpf(I(9)))\nshow(\"mpf uncached\", lambda: mpmath.mpf(I(300)))\nclass Label:\n    def __str__(self):\n        return str(1 + None)\ndef nested():\n    p = '%s'\n    p %= Label()\nshow(\"nested in-place\", nested)\ndef dec():\n    x = Decimal(1)\n    x *= 0.5\nshow(\"Decimal *=\", dec)\n";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "multiply ufunc -9.999999980506448e+18",
    "multiply operator -9.99999888099482e+18",
    "power underflow np.complex64(0j)",
    "power inf exponent np.complex128(0j)",
    "imag None TypeError: Could not convert arguments into a complex scalar. '(2, None)' given.",
    "real None TypeError: Could not convert arguments into a complex scalar. '(None, 2)' given.",
    "float 1-d str TypeError: only 0-dimensional arrays can be converted to Python scalars",
    "complex 1-d object TypeError: only 0-dimensional arrays can be converted to Python scalars",
    "floordiv None TypeError: unsupported operand type(s) for //: 'complex64' and 'NoneType'",
    "mod None TypeError: unsupported operand type(s) for %: 'complex64' and 'NoneType'",
    "add None TypeError: unsupported operand type(s) for +: 'complex' and 'NoneType'",
    "from_man_exp man (0, 25, 2, 5)",
    "from_man_exp exp (0, 25, 3, 5)",
    "iv.convert mpi('100.0', '100.0')",
    "mpf cached mpf('9.0')",
    "mpf uncached mpf('100.0')",
    "nested in-place TypeError: unsupported operand type(s) for +: 'int' and 'NoneType'",
    "Decimal *= TypeError: unsupported operand type(s) for *=: 'decimal.Decimal' and 'float'",
  ]);
});

// Finding 10 of the final review round: a complex64 power by an integer of magnitude 100 or more is the general
// power's, not repeated multiplication. Its value is the more accurate one (the coordinator's policy; numpy.ts,
// cpowGeneral): np.complex64(1+1j)**100 is exactly -2^50 (mpmath: -1125899906842624 + 0i), here
// -1.1258999e+15+3.4470742j (the formula in double, rounded once: an imaginary part 3e-15 of the real one); NumPy
// 2.5.1's is -1.1259011e+15-1.655428e+09j, its product w log z rounded to float (an imaginary part 1.7e9 where the
// exact one is 0, a real part 1.2e9 off). Decision (finding 2): the cast's
// RuntimeWarning (overflow encountered in cast) NumPy gives for an exponent that overflows complex64 is not given
// (np.complex64(1e40) has the same gap); the value is NumPy's.
test("complex64 powers: the integer-exponent cutoff as cpowf, and the cast's missing warning, a decision pinned", () => {
  const code = [
    "import warnings",
    "import numpy as np",
    "print(repr(np.complex64(1+1j)**100))",
    "with warnings.catch_warnings(record=True) as w:",
    "    warnings.simplefilter('always')",
    "    print(repr(np.complex64(1+1j)**1e100j), len(w))",
  ].join("\n");
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.equal(out, "np.complex64(-1.1258999e+15+3.4470742j)\nnp.complex64(0j) 0\n");
});

// A complex power's exponent with a real part of exactly -inf is cexp(-inf + i*y) as C11 Annex G specifies it, 0 for an infinite y, as
// NumPy's: an exponent cast to complex64 overflowing (np.complex64(1+1j)**1e100j) or an infinite one given
// (complex(0, inf)). A finite real part whose exponential only underflows, with y overflowing to infinity, is not
// that case: cexp gives NaN + NaN*i there, (.01+.01j)**(2e307-4e307j) in NumPy (the TESTS hold at 2726ee80); its
// neighbours .5+.5j, .1+.1j and .5-.5j beside it. A real part of +inf with an infinite y is cexp's inf + NaN*i.
// Every value NumPy 2.5.1's. Where a finite exponent's huge imaginary part makes the angle d*log|z| + c*arg(z) past
// double precision (|angle| ~ 1e99 to 1e308), the angle's bits follow log|z|'s last bit, so an underflowed result's
// zeros take the signs of that angle's cos and sin: log|z| as log(hypot(a, b)) away from the unit circle gives
// NumPy's 0.0 -0.0 for (.1+.1j)**w and for np.complex128(1+1j)**1e100j (master gave -0.0 -0.0).
test("complex power: only an exponent whose real part is -inf takes cexp's zero, an underflowing one keeps NaN, as NumPy", () => {
  const code = "import warnings\nimport numpy as np\nwarnings.simplefilter(\"ignore\")\nw = np.complex128(2e307-4e307j)\ndef show(label, r):\n    print(label, type(r).__name__, repr(float(r.real)), repr(float(r.imag)))\nfor z in (.01+.01j, .5+.5j, .1+.1j, .5-.5j):\n    show(\"complex128 (%r)**w\" % z, np.complex128(z) ** w)\nshow(\"complex128 (1+1j)**inf*1j\", np.complex128(1+1j) ** complex(0, float(\"inf\")))\nshow(\"complex128 (1-1j)**inf*1j\", np.complex128(1-1j) ** complex(0, float(\"inf\")))\nshow(\"complex64 (1+1j)**1e100j\", np.complex64(1+1j) ** 1e100j)\nshow(\"complex64 (1-1j)**1e100j\", np.complex64(1-1j) ** 1e100j)\nshow(\"complex64 (1+1j)**inf*1j\", np.complex64(1+1j) ** complex(0, float(\"inf\")))\nshow(\"complex128 (1+1j)**1e100j\", np.complex128(1+1j) ** 1e100j)\n";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "complex128 ((0.01+0.01j))**w complex128 nan nan",
    "complex128 ((0.5+0.5j))**w complex128 -inf inf",
    "complex128 ((0.1+0.1j))**w complex128 0.0 -0.0",
    "complex128 ((0.5-0.5j))**w complex128 0.0 0.0",
    "complex128 (1+1j)**inf*1j complex128 0.0 0.0",
    "complex128 (1-1j)**inf*1j complex128 inf nan",
    "complex64 (1+1j)**1e100j complex64 0.0 0.0",
    "complex64 (1-1j)**1e100j complex64 inf nan",
    "complex64 (1+1j)**inf*1j complex64 0.0 0.0",
    "complex128 (1+1j)**1e100j complex128 0.0 -0.0",
  ]);
});

// The final review round's HOLD at 3946da70 (finding 1): a complex64 power's exponent y * clog(x) is computed in float,
// as NumPy's complex64 power does (computed in float), so a product past float's range is infinite and inf - inf NaN; np.complex64(-2) **
// complex(-inf, -1.7e38) is NaN + NaN*i, not cexp(-inf + i*y)'s 0, which needs y infinite or NaN. Each row the class
// of the scalar operator's and the array ufunc's parts (n NaN, I/i +-inf, +0/-0, f finite), every pair a 2600-pair
// grid (c64 and c128; bases with a negative real part; +-inf and huge finite parts) found the PR's earlier head to
// differ on from both NumPy 2.5.1 and master; every row NumPy's (the two complex128 rows (.01+.01j)**(1e38-1e300j)
// and **(-1e38+1e300j), an angle past double precision, by log|z|'s last bit as above).
test("complex64 power: the exponent's product in float, its overflows NaN where NumPy's are, the -inf case only for an infinite or NaN angle", () => {
  const code = "import math, warnings\nimport numpy as np\nwarnings.simplefilter(\"ignore\")\ninf = float(\"inf\")\ndef cat(v):\n    v = float(v)\n    if v != v: return \"n\"\n    if v in (inf, -inf): return \"I\" if v > 0 else \"i\"\n    if v == 0: return \"-0\" if math.copysign(1, v) < 0 else \"+0\"\n    return \"f\"\npairs = [('-2', '-inf-1.7e+38j'), ('-2', 'inf+1.7e+38j'), ('-2', '1e+300+1.7e+38j'), ('-2', '-1e+300-1.7e+38j'), ('-2+1j', '-inf-1.7e+38j'), ('-2+1j', 'inf+1.7e+38j'), ('-2+1j', '1e+300+1.7e+38j'), ('-2+1j', '-1e+300-1.7e+38j'), ('-0.5-0.5j', '-inf-1.7e+38j'), ('-0.5-0.5j', 'inf+1.7e+38j'), ('-0.5-0.5j', '1e+300+1.7e+38j'), ('-0.5-0.5j', '-1e+300-1.7e+38j'), ('-1e-30+0j', '-inf+1.7e+38j'), ('-1e-30+0j', 'inf-1.7e+38j'), ('-1e-30+0j', '1e+38-1e+300j'), ('-1e-30+0j', '1e+38-infj'), ('-1e-30+0j', '-1e+38+1e+300j'), ('-1e-30+0j', '-1e+38+infj'), ('-1e-30+0j', '1e+300-1.7e+38j'), ('-1e-30+0j', '-1e+300+1.7e+38j'), ('-3e+30+1j', '-inf-1.7e+38j'), ('-3e+30+1j', 'inf+1.7e+38j'), ('-3e+30+1j', '1e+38+1e+300j'), ('-3e+30+1j', '1e+38+infj'), ('-3e+30+1j', '-1e+38-1e+300j'), ('-3e+30+1j', '-1e+38-infj'), ('-3e+30+1j', '1e+300+1.7e+38j'), ('-3e+30+1j', '-1e+300-1.7e+38j'), ('0.01+0.01j', '1e+38-1e+300j'), ('0.01+0.01j', '1e+38-infj'), ('0.01+0.01j', '-1e+38+1e+300j'), ('0.01+0.01j', '-1e+38+infj'), ('-0+0.001j', '1e+38-1e+300j'), ('-0+0.001j', '1e+38-infj'), ('-0+0.001j', '-1e+38+1e+300j'), ('-0+0.001j', '-1e+38+infj')]\nfor T in (np.complex64, np.complex128):\n    for z, w in pairs:\n        zs, ws = T(complex(z)), T(complex(w))\n        r1, r2 = zs ** ws, np.power(np.array([zs]), np.array([ws]))[0]\n        print(T.__name__, z, w, cat(r1.real) + cat(r1.imag), cat(r2.real) + cat(r2.imag))\n";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "complex64 -2 -inf-1.7e+38j nn nn",
    "complex64 -2 inf+1.7e+38j nn nn",
    "complex64 -2 1e+300+1.7e+38j nn nn",
    "complex64 -2 -1e+300-1.7e+38j nn nn",
    "complex64 -2+1j -inf-1.7e+38j nn nn",
    "complex64 -2+1j inf+1.7e+38j nn nn",
    "complex64 -2+1j 1e+300+1.7e+38j nn nn",
    "complex64 -2+1j -1e+300-1.7e+38j nn nn",
    "complex64 -0.5-0.5j -inf-1.7e+38j nn nn",
    "complex64 -0.5-0.5j inf+1.7e+38j nn nn",
    "complex64 -0.5-0.5j 1e+300+1.7e+38j nn nn",
    "complex64 -0.5-0.5j -1e+300-1.7e+38j nn nn",
    "complex64 -1e-30+0j -inf+1.7e+38j nn nn",
    "complex64 -1e-30+0j inf-1.7e+38j nn nn",
    "complex64 -1e-30+0j 1e+38-1e+300j nn nn",
    "complex64 -1e-30+0j 1e+38-infj nn nn",
    "complex64 -1e-30+0j -1e+38+1e+300j nn nn",
    "complex64 -1e-30+0j -1e+38+infj nn nn",
    "complex64 -1e-30+0j 1e+300-1.7e+38j nn nn",
    "complex64 -1e-30+0j -1e+300+1.7e+38j nn nn",
    "complex64 -3e+30+1j -inf-1.7e+38j nn nn",
    "complex64 -3e+30+1j inf+1.7e+38j nn nn",
    "complex64 -3e+30+1j 1e+38+1e+300j nn nn",
    "complex64 -3e+30+1j 1e+38+infj nn nn",
    "complex64 -3e+30+1j -1e+38-1e+300j nn nn",
    "complex64 -3e+30+1j -1e+38-infj nn nn",
    "complex64 -3e+30+1j 1e+300+1.7e+38j nn nn",
    "complex64 -3e+30+1j -1e+300-1.7e+38j nn nn",
    "complex64 0.01+0.01j 1e+38-1e+300j nn nn",
    "complex64 0.01+0.01j 1e+38-infj nn nn",
    "complex64 0.01+0.01j -1e+38+1e+300j nn nn",
    "complex64 0.01+0.01j -1e+38+infj nn nn",
    "complex64 -0+0.001j 1e+38-1e+300j nn nn",
    "complex64 -0+0.001j 1e+38-infj nn nn",
    "complex64 -0+0.001j -1e+38+1e+300j nn nn",
    "complex64 -0+0.001j -1e+38+infj nn nn",
    "complex128 -2 -inf-1.7e+38j +0-0 +0-0",
    "complex128 -2 inf+1.7e+38j In In",
    "complex128 -2 1e+300+1.7e+38j ii ii",
    "complex128 -2 -1e+300-1.7e+38j -0+0 -0+0",
    "complex128 -2+1j -inf-1.7e+38j +0-0 +0-0",
    "complex128 -2+1j inf+1.7e+38j In In",
    "complex128 -2+1j 1e+300+1.7e+38j iI iI",
    "complex128 -2+1j -1e+300-1.7e+38j -0-0 -0-0",
    "complex128 -0.5-0.5j -inf-1.7e+38j In In",
    "complex128 -0.5-0.5j inf+1.7e+38j +0-0 +0-0",
    "complex128 -0.5-0.5j 1e+300+1.7e+38j -0+0 -0+0",
    "complex128 -0.5-0.5j -1e+300-1.7e+38j ii ii",
    "complex128 -1e-30+0j -inf+1.7e+38j In In",
    "complex128 -1e-30+0j inf-1.7e+38j +0+0 +0+0",
    "complex128 -1e-30+0j 1e+38-1e+300j Ii Ii",
    "complex128 -1e-30+0j 1e+38-infj In In",
    "complex128 -1e-30+0j -1e+38+1e+300j +0+0 +0+0",
    "complex128 -1e-30+0j -1e+38+infj +0-0 +0-0",
    "complex128 -1e-30+0j 1e+300-1.7e+38j -0-0 -0-0",
    "complex128 -1e-30+0j -1e+300+1.7e+38j iI iI",
    "complex128 -3e+30+1j -inf-1.7e+38j +0-0 +0-0",
    "complex128 -3e+30+1j inf+1.7e+38j In In",
    "complex128 -3e+30+1j 1e+38+1e+300j -0-0 -0-0",
    "complex128 -3e+30+1j 1e+38+infj +0+0 +0+0",
    "complex128 -3e+30+1j -1e+38-1e+300j iI iI",
    "complex128 -3e+30+1j -1e+38-infj In In",
    "complex128 -3e+30+1j 1e+300+1.7e+38j ii ii",
    "complex128 -3e+30+1j -1e+300-1.7e+38j -0+0 -0+0",
    "complex128 0.01+0.01j 1e+38-1e+300j II II",
    "complex128 0.01+0.01j 1e+38-infj In In",
    "complex128 0.01+0.01j -1e+38+1e+300j +0-0 +0-0",
    "complex128 0.01+0.01j -1e+38+infj +0-0 +0-0",
    "complex128 -0+0.001j 1e+38-1e+300j Ii Ii",
    "complex128 -0+0.001j 1e+38-infj In In",
    "complex128 -0+0.001j -1e+38+1e+300j +0+0 +0+0",
    "complex128 -0+0.001j -1e+38+infj +0-0 +0-0",
  ]);
});

// The numeric review's HOLD at 47bce570: the complex power is cexp(y * clog(x)) with C's complex product (C11 G.6.4.1), whose Annex G
// step recovers infinities only where both parts are NaN, and clog's real part near the unit circle is log1p(x^2 +
// y^2 - 1) / 2, tiny but not 0, so np.exp(0.7j)**(inf+infj) is NaN + NaN*i (an inf times that tiny part, not 0
// times inf); only where |z| is exactly 1, np.complex64(1e-40+1j) (1e-40 is 0 in float), does the recovery give 0 or
// inf. A complex64 base's Python float exponent is cast to complex64, and its product w log z rounded to float
// decides overflow and the special values: np.complex64(np.exp(0.1j))**1e20 is inf+infj. Every row NumPy 2.5.1's
// but two finite values, the more accurate ones (the coordinator's policy; mpmath at 50 digits rounded to float
// agrees with each): exp(0.1j)**123456789.5 is 1.1465557-3.9676712j (NumPy's -1.7697159-3.7316363j: its angle
// 1.2e7 rounded to float, an ulp of 1), and exp(0.1j)**0.5 0.99875027+0.04997917j (NumPy's imaginary part
// 0.049979165, 0.65 ulp from the exact 0.0499791676; this 0.35).
test("complex power near the unit circle and with a Python float exponent: the platform libm NumPy uses, matched by behaviour", () => {
  const code = "import math, warnings\nimport numpy as np\nwarnings.simplefilter(\"ignore\")\ninf = float(\"inf\")\ndef show(label, r):\n    print(label, repr(float(r.real)), repr(float(r.imag)))\nz = np.exp(np.complex128(0.7j))\nfor w in (complex(inf, inf), complex(-inf, -inf), complex(inf, -inf)):\n    show(\"exp(0.7j) ** %r\" % w, z ** np.complex128(w))\n    show(\"power(exp(0.7j), %r)\" % w, np.power(np.array([z]), np.array([np.complex128(w)]))[0])\nshow(\"c64 (1e-20+1j) ** (inf+infj)\", np.complex64(1e-20+1j) ** np.complex64(complex(inf, inf)))\nshow(\"c128 (1e-20+1j) ** (inf+infj)\", np.complex128(1e-20+1j) ** np.complex128(complex(inf, inf)))\nshow(\"c64 (1e-40+1j) ** (inf+infj)\", np.complex64(1e-40+1j) ** np.complex64(complex(inf, inf)))\nshow(\"c64 (1e-40+1j) ** (-inf-infj)\", np.complex64(1e-40+1j) ** np.complex64(complex(-inf, -inf)))\nshow(\"c128 (-1+1e-30j) ** (inf+infj)\", np.complex128(-1+1e-30j) ** np.complex128(complex(inf, inf)))\nz = np.complex64(np.exp(0.1j))\nfor w in (1e20, -1e20, 1e38, 123456789.5, 0.5):\n    print(\"c64 exp(0.1j) ** %r\" % w, repr(z ** w), repr(np.power(np.array([z]), w)[0]))\nshow(\"c64 -2 ** (-inf-1.7e38j)\", np.complex64(-2) ** np.complex64(complex(-inf, -1.7e38)))\n";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "exp(0.7j) ** (inf+infj) nan nan",
    "power(exp(0.7j), (inf+infj)) nan nan",
    "exp(0.7j) ** (-inf-infj) nan nan",
    "power(exp(0.7j), (-inf-infj)) nan nan",
    "exp(0.7j) ** (inf-infj) inf nan",
    "power(exp(0.7j), (inf-infj)) inf nan",
    "c64 (1e-20+1j) ** (inf+infj) nan nan",
    "c128 (1e-20+1j) ** (inf+infj) nan nan",
    "c64 (1e-40+1j) ** (inf+infj) 0.0 0.0",
    "c64 (1e-40+1j) ** (-inf-infj) inf nan",
    "c128 (-1+1e-30j) ** (inf+infj) nan nan",
    "c64 exp(0.1j) ** 1e+20 np.complex64(inf+infj) np.complex64(inf+infj)",
    "c64 exp(0.1j) ** -1e+20 np.complex64(-0j) np.complex64(-0j)",
    "c64 exp(0.1j) ** 1e+38 np.complex64(-inf-infj) np.complex64(-inf-infj)",
    "c64 exp(0.1j) ** 123456789.5 np.complex64(1.1465557-3.9676712j) np.complex64(1.1465557-3.9676712j)",
    "c64 exp(0.1j) ** 0.5 np.complex64(0.99875027+0.04997917j) np.complex64(0.99875027+0.04997917j)",
    "c64 -2 ** (-inf-1.7e38j) nan nan",
  ]);
});

// Documented differences from NumPy 2.5.1 (the coordinator's policy: where NumPy's last bits are not the more
// accurate, the more accurate result): a complex power is computed in double with exact products (numpy.ts,
// cpowGeneral; complex64 rounded once to float), NumPy's from w log z rounded to the result's precision. Three rows,
// each nearer mpmath's value (50 digits) than NumPy's:
// - np.complex64(-3+4j) ** 2.5 is exactly 41-38j (mpmath 41-38j): NumPy's 41.000008-37.999996j;
// - np.complex128(1.5-0.5j) ** (7.25-1.5j): mpmath -16.97100572407346296 - 2.075337479802480506i, here
//   -16.971005724073464-2.075337479802481j (1.3 ulps), NumPy's -16.971005724073468-2.0753374798024846j (9.3 ulps);
// - np.complex128(5+0.5j) ** (-1.75+3j): mpmath -0.0019151980387865644174 - 0.043929099848697436716i, here
//   -0.0019151980387865618-0.04392909984869743j (12 ulps in the small real part), NumPy's real part
//   -0.001915198038786538 (122 ulps).
test("complex power: documented differences from NumPy's last bits, each the more accurate", () => {
  const code = "import numpy as np\nprint(repr(np.complex64(-3+4j) ** 2.5))\nprint(repr(np.complex128(1.5-0.5j) ** (7.25-1.5j)))\nprint(repr(np.complex128(5+0.5j) ** (-1.75+3j)))\n";
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "np.complex64(41-38j)",
    "np.complex128(-16.971005724073464-2.075337479802481j)",
    "np.complex128(-0.0019151980387865618-0.04392909984869743j)",
  ]);
});

// The final review round's HOLD at 3946da70 (finding 3): the in-place symbol names only the in-place operation's own
// binary refusal, matched by its operator and operands; an operation a nested __str__ runs on the same operands,
// self.pattern - self inside p %= item, names its own '-', as CPython 3.14.10's (with the controls beside it).
test("an in-place operator's symbol: not inherited by a nested operation on the same operands", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", "class Label:\n    def __str__(self):\n        return self.pattern - self\ndef nested_sub():\n    p = '%s'\n    item = Label()\n    item.pattern = p\n    p %= item\nclass Label2:\n    def __str__(self):\n        return str(1 + None)\ndef nested_add():\n    p = '%s'\n    p %= Label2()\ndef own():\n    x = 1\n    x += None\ndef own_mod():\n    x = 1.5\n    x %= 'a'\nfor f in (nested_sub, nested_add, own, own_mod):\n    try:\n        f()\n    except TypeError as e:\n        print(f.__name__, e)\n"], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "nested_sub unsupported operand type(s) for -: 'str' and 'Label'",
    "nested_add unsupported operand type(s) for +: 'int' and 'NoneType'",
    "own unsupported operand type(s) for +=: 'int' and 'NoneType'",
    "own_mod unsupported operand type(s) for %=: 'float' and 'str'",
  ]);
});

// pypi-tests/mpmath is the pinned listing of upstream's suite, but its per-PR gate is bench/mpmath/compare.py (CI's
// numeric group; SOURCE.json's "gate"; the coordinator's ruling, Nov 9). So that the two can't drift apart: CI must
// still run compare.py over the same mpmath release, compare.py must still run every test_*.py of mpmath's own
// tests, and those must be the files pypi-tests/mpmath pins, byte for byte.
test("bench/mpmath runs the very suite pypi-tests/mpmath pins, over the shipped release", async () => {
  const { createHash } = await import("node:crypto");
  const { readdirSync } = await import("node:fs");
  const sha = (p: string) => createHash("sha256").update(readFileSync(p)).digest("hex");
  const src = JSON.parse(readFileSync(join(ROOT, "pypi-tests/mpmath/SOURCE.json"), "utf8"));
  const pkg = JSON.parse(readFileSync(join(ROOT, "packages/pypi-mpmath/sagebrush.json"), "utf8"));
  assert.deepEqual(src.gate?.runner, "bench/mpmath/compare.py", "SOURCE.json names compare.py as the gate");
  assert.equal(src.version, pkg.version, "the pinned suite is the shipped release's");
  // (CI: the numeric group installs that release for CPython and runs compare.py over it, whole)
  const ci = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
  assert.ok(new RegExp(`pip install [^\\n]*\\bmpmath==${src.version.replace(/\./g, "\\.")}\\b`).test(ci), `CI installs mpmath==${src.version}`);
  const numeric = /numeric\)\n([\s\S]*?);;/.exec(ci);
  assert.ok(numeric, "CI has the numeric mode group");
  // (in the modes job's one step, each command through its group helper: the CI capacity ruling, Nov 22 2026)
  assert.match(numeric![1], /^\s*group mpmath-compare python3 bench\/mpmath\/compare\.py -j "\$SAGEBRUSH_CPUS" \|\| rc=\$\?\s*$/m, "the numeric group runs compare.py, every module");
  // (compare.py: the installed mpmath's tests, every test_*.py, discovered, not listed)
  const cmp = readFileSync(join(ROOT, "bench/mpmath/compare.py"), "utf8");
  assert.ok(cmp.includes('shutil.copytree(os.path.dirname(mpmath.__file__), os.path.join(work, "mpmath")'), "compare.py runs the installed mpmath");
  assert.ok(cmp.includes('mods = sorted(f[:-3] for f in os.listdir(os.path.join(work, "mpmath", "tests")) if f.startswith("test_") and f.endswith(".py"))'), "compare.py runs every test_*.py");
  // (the shipped wheel's tests, the files CI's pip installs: exactly the pinned ones)
  const shipped = join(ROOT, "packages/pypi-mpmath/py/mpmath/tests");
  const tests = readdirSync(shipped).filter((f) => f.startsWith("test_") && f.endsWith(".py")).sort();
  assert.deepEqual(Object.keys(src.files).sort(), tests, "pypi-tests/mpmath pins every test_*.py the release ships");
  for (const f of tests) assert.equal(src.files[f], sha(join(shipped, f)), `${f} is the shipped file`);
  assert.equal(pkg.files[`py/mpmath/tests/${tests[0]}`], src.files[tests[0]], "and the package's own record agrees");
});

// The Core API records a registry package's modules only as its sagebrush.json declares them (python.modules),
// not every submodule the introspection reaches; what was already recorded stays (scripts/core-api-surface.mjs,
// undeclared(); the coordinator's ruling, Nov 9). So mpmath is recorded as `mpmath` alone, and the packages recorded
// before keep their entries byte for byte (their hash below is master 2614c7ad's, but for the inherited `args`
// descriptor every exception class gained at level 74, scipy.io's MatReadError's too).
test("Core API: a registry package's undeclared submodules aren't recorded; earlier packages' records are unchanged", async () => {
  const { createHash } = await import("node:crypto");
  const api = JSON.parse(readFileSync(join(ROOT, "core-api-surface.json"), "utf8"));
  const reg = JSON.parse(readFileSync(join(ROOT, "packages/registry.json"), "utf8"));
  assert.ok(api.modules.mpmath, "mpmath, which pypi-mpmath declares, is recorded");
  assert.deepEqual(Object.keys(api.modules).filter((k) => k.startsWith("mpmath.")), [], "none of its undeclared submodules (mpmath.ctx_mp, mpmath.libmp, ...)");
  assert.deepEqual(Object.keys(api.modules).filter((k) => k.startsWith("networkx.")), [], "none of networkx's either");
  // (networkx is the later package: its own entry comes with the next stamp of the Core API)
  const roots = Object.keys(reg.modules).filter((m) => m !== "mpmath" && m !== "networkx");
  const keys = Object.keys(api.modules).filter((k) => roots.some((r) => k === r || k.startsWith(r + "."))).sort();
  assert.deepEqual(keys, ["scipy.io", "scipy.io.matlab", "sortedcontainers", "sortedcontainers.sorteddict", "sortedcontainers.sortedlist", "sortedcontainers.sortedset", "tabulate"]);
  // (scipy.io has grown since: only what is added is free; loadmat and savemat are byte for byte what they were,
  // and whosmat still takes the file's name and any keywords, with at most *args between them)
  const io = api.modules["scipy.io"].names;
  const hash = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
  assert.equal(hash([io.loadmat, io.savemat]), "2bd7a34745c2077eee19b907b42aa7ca774fc9169dc12aa9cf426f89bde17b94", "loadmat's and savemat's recorded entries");
  const { params, ...rest } = io.whosmat;
  assert.deepEqual(rest, { kind: "function", since: 1 });
  assert.deepEqual(params.filter((q: { kind: string }) => q.kind !== "varargs"), [{ default: false, kind: "pos", name: "file_name", since: 1 }, { default: true, kind: "varkw", name: "kwargs", since: 1 }]);
  const h = createHash("sha256").update(JSON.stringify(keys.filter((k) => !/^scipy\.io(\.|$)/.test(k)).map((k) => [k, api.modules[k]]))).digest("hex");
  assert.equal(h, "18d089dbea344d4f19cbd0dc2f9e4f55a23ed652da9100e47755ce8e0639f8de", "the others' recorded entries, byte for byte");
});

// Codex round 1 of PR #12708, mpmath 1.3.0's output (pure Python, CPython 3.14): from_man_exp's exponent takes
// the reference's own steps, Python's operators on exp as given (finding 4): a NumPy int8 exponent wraps as its
// own addition does (np.int8(-128), an int8), an int subclass's own __iadd__ (and __add__ for one trailing zero)
// answers, and an exponent no shift touches comes back as it is (True, None, np.int8(4) after one); the mantissa is
// int(man), an __index__ alone too. Decision: the RuntimeWarning (overflow encountered in scalar add) NumPy gives
// for the int8 wrap is not given, as Sagebrush's np.int8(127) + 1 gives none (an int64's does; backlog #12782); the
// value is NumPy's.
test("from_man_exp's exponent by the reference's own steps, its mantissa by int()", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", "import warnings\nimport numpy as np\nfrom mpmath.libmp import from_man_exp\ndef show(label, f):\n    with warnings.catch_warnings():\n        warnings.simplefilter(\"ignore\")\n        try:\n            r = f()\n        except Exception as e:\n            r = \"%s: %s\" % (type(e).__name__, e)\n    print(label, r if isinstance(r, str) else repr(r))\nclass E(int):\n    def __iadd__(self, o):\n        return 42\n    def __add__(self, o):\n        return 43\nclass C(int):\n    n = 0\n    def __iadd__(self, o):\n        C.n += 1\n        return C(int(self) + o)\nclass I:\n    def __index__(self):\n        return 9\nshow(\"int8 exponent wraps\", lambda: from_man_exp(2, np.int8(127)))\nshow(\"int8 exponent type\", lambda: type(from_man_exp(2, np.int8(127))[2]).__name__)\nshow(\"int8 exponent untouched\", lambda: from_man_exp(6, np.int8(3)))\nshow(\"int8 exponent rounded\", lambda: from_man_exp(7, np.int8(127), 2))\nshow(\"iadd exponent\", lambda: from_man_exp(24, E(9)))\nshow(\"add exponent\", lambda: from_man_exp(6, E(9)))\nshow(\"iadd exponent rounded\", lambda: from_man_exp(255, E(9), 4))\nshow(\"iadd steps\", lambda: (from_man_exp(3*2**17, C(0)), C.n))\nshow(\"bool exponent\", lambda: from_man_exp(3, True))\nshow(\"float exponent\", lambda: from_man_exp(4, 1.0))\nshow(\"None exponent\", lambda: from_man_exp(3, None))\nshow(\"None exponent shifted\", lambda: from_man_exp(4, None))\nshow(\"index mantissa\", lambda: from_man_exp(I(), 0))\nshow(\"int8 mantissa\", lambda: from_man_exp(np.int8(6), 3))\n"], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "int8 exponent wraps (0, 1, np.int8(-128), 1)",
    "int8 exponent type int8",
    "int8 exponent untouched (0, 3, np.int8(4), 2)",
    "int8 exponent rounded (0, 3, np.int8(-128), 2)",
    "iadd exponent (0, 3, 42, 2)",
    "add exponent (0, 3, 43, 2)",
    "iadd exponent rounded (0, 15, 42, 4)",
    "iadd steps ((0, 3, 17, 2), 3)",
    "bool exponent (0, 3, True, 2)",
    "float exponent (0, 1, 3.0, 1)",
    "None exponent (0, 3, None, 2)",
    "None exponent shifted TypeError: unsupported operand type(s) for +=: 'NoneType' and 'int'",
    "index mantissa (0, 9, 0, 4)",
    "int8 mantissa (0, 3, 4, 2)",
  ]);
});

// Codex round 1 of PR #12708, CPython 3.14's and NumPy 2.5.1's output: an in-place operation two primitives refuse
// names the in-place symbol (finding 11), and a NumPy scalar's operation with an object NumPy takes as an object
// scalar, one with __iter__ or __len__ alone or a dict, not a sequence (__len__ and __getitem__ both), passes the
// object the scalar's plain value (finding 12).
test("in-place refusals of primitives, and NumPy scalars with iterable objects", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", "import numpy as np\ndef show(label, f):\n    try:\n        r = f()\n    except Exception as e:\n        r = \"%s: %s\" % (type(e).__name__, e)\n    print(label, r if isinstance(r, str) else repr(r))\ndef imatmul():\n    a = 1\n    a @= 2\ndef ilshift():\n    a = 1.5\n    a <<= 1\nshow(\"int @= int\", imatmul)\nshow(\"float <<= int\", ilshift)\nclass Iterable:\n    def __iter__(self):\n        return iter(())\n    def __radd__(self, x):\n        return type(x).__name__\nclass Sized:\n    def __len__(self):\n        return 0\n    def __radd__(self, x):\n        return type(x).__name__\nshow(\"int64 + iterable\", lambda: np.int64(1) + Iterable())\nshow(\"float32 + iterable\", lambda: np.float32(1) + Iterable())\nshow(\"int64 + sized\", lambda: np.int64(1) + Sized())\nshow(\"int64 + dict\", lambda: np.int64(1) + {})\n"], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "int @= int TypeError: unsupported operand type(s) for @=: 'int' and 'int'",
    "float <<= int TypeError: unsupported operand type(s) for <<=: 'float' and 'int'",
    "int64 + iterable int",
    "float32 + iterable float",
    "int64 + sized int",
    "int64 + dict TypeError: unsupported operand type(s) for +: 'int' and 'dict'",
  ]);
});

// Codex round 2 of PR #12708 (finding 4), mpmath 1.3.0's output: a precision that is not a plain int (a NumPy
// integer scalar, a bool, a float) takes the reference's own _normalize steps with Python's operators too, so the
// rounded mantissa, exponent and bit count it reaches are promoted as NumPy's arithmetic promotes them
// (from_man_exp(4, np.int8(127), np.int64(2)) is (0, np.int64(1), np.int64(129), 1)), a falsy one is no precision,
// and a rounding mode is looked up only where the reference rounds (KeyError 'x').
test("from_man_exp with a NumPy precision promotes as the reference's own arithmetic", () => {
  const out = execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", "import numpy as np, warnings\nfrom mpmath.libmp import from_man_exp\ndef show(label, f):\n    with warnings.catch_warnings():\n        warnings.simplefilter(\"ignore\")\n        try:\n            r = f()\n        except Exception as e:\n            r = \"%s: %s\" % (type(e).__name__, e)\n    print(label, r if isinstance(r, str) else repr(r), \"\" if isinstance(r, str) else [type(v).__name__ for v in r])\nshow(\"int64 prec\", lambda: from_man_exp(4, np.int8(127), np.int64(2)))\nshow(\"int64 prec plain exp\", lambda: from_man_exp(4, 3, np.int64(2)))\nshow(\"int64 prec no rounding\", lambda: from_man_exp(12, 3, np.int64(10)))\nshow(\"int64 prec zero\", lambda: from_man_exp(12, 3, np.int64(0)))\nshow(\"int64 prec nearest\", lambda: from_man_exp(0b1011011, 3, np.int64(3), 'n'))\nshow(\"int64 prec nearest tie\", lambda: from_man_exp(0b1011000, 3, np.int64(3), 'n'))\nshow(\"int64 prec ceiling neg\", lambda: from_man_exp(-0b1011011, 3, np.int64(3), 'c'))\nshow(\"int64 prec up\", lambda: from_man_exp(0b1011011, 3, np.int64(3), 'u'))\nshow(\"int64 prec floor\", lambda: from_man_exp(0b1011011, 3, np.int64(3), 'f'))\nshow(\"bad rnd\", lambda: from_man_exp(0b1011011, 3, np.int64(3), 'x'))\nshow(\"bad rnd no rounding\", lambda: from_man_exp(3, 3, np.int64(3), 'x'))\nshow(\"int8 exp int prec\", lambda: from_man_exp(7, np.int8(127), 2))\nshow(\"int32 prec big man\", lambda: from_man_exp(2**70+2**40+1, 1, np.int32(30), 'n'))\nshow(\"uint8 prec\", lambda: from_man_exp(255, 0, np.uint8(4)))\nshow(\"float prec\", lambda: from_man_exp(255, 0, 4.0))\nshow(\"bool prec\", lambda: from_man_exp(6, 0, True))\nshow(\"prec man zero\", lambda: from_man_exp(0, np.int8(3), np.int64(4)))\nshow(\"int8 exp none prec\", lambda: from_man_exp(2, np.int8(127)))\n"], { encoding: "utf8" });
  assert.deepEqual(out.trimEnd().split("\n"), [
    "int64 prec (0, np.int64(1), np.int64(129), 1) ['int', 'int64', 'int64', 'int']",
    "int64 prec plain exp (0, np.int64(1), np.int64(5), 1) ['int', 'int64', 'int64', 'int']",
    "int64 prec no rounding (0, 3, 5, 2) ['int', 'int', 'int', 'int']",
    "int64 prec zero (0, 3, 5, 2) ['int', 'int', 'int', 'int']",
    "int64 prec nearest (0, np.int64(3), np.int64(8), np.int64(2)) ['int', 'int64', 'int64', 'int64']",
    "int64 prec nearest tie (0, np.int64(3), np.int64(8), np.int64(2)) ['int', 'int64', 'int64', 'int64']",
    "int64 prec ceiling neg (1, np.int64(5), np.int64(7), np.int64(3)) ['int', 'int64', 'int64', 'int64']",
    "int64 prec up (0, np.int64(3), np.int64(8), np.int64(2)) ['int', 'int64', 'int64', 'int64']",
    "int64 prec floor (0, np.int64(5), np.int64(7), np.int64(3)) ['int', 'int64', 'int64', 'int64']",
    "bad rnd KeyError: 'x' ",
    "bad rnd no rounding (0, 3, 3, 2) ['int', 'int', 'int', 'int']",
    "int8 exp int prec (0, 3, np.int8(-128), 2) ['int', 'int', 'int8', 'int']",
    "int32 prec big man OverflowError: Python int too large to convert to C long ",
    "uint8 prec (0, np.uint8(15), np.uint8(4), np.uint8(4)) ['int', 'uint8', 'uint8', 'uint8']",
    "float prec TypeError: unsupported operand type(s) for >>=: 'int' and 'float' ",
    "bool prec (0, 1, 2, 1) ['int', 'int', 'int', 'int']",
    "prec man zero (0, 0, 0, 0) ['int', 'int', 'int', 'int']",
    "int8 exp none prec (0, 1, np.int8(-128), 1) ['int', 'int', 'int8', 'int']",
  ]);
});

// The narrow check of PR #12708 (item 14): an unsigned NumPy precision wraps bc - prec (3 - np.uint8(4) is
// np.uint8(255)), which rounds the mantissa to 0. mpmath 1.3.0 then strips the trailing zeros of 0 forever (a hang;
// a probe stopped after 5 s), after NumPy's RuntimeWarning (overflow encountered in scalar subtract), and with
// warnings as errors it stops at that warning instead. Here the strip loop refuses a zero mantissa (RuntimeError),
// with warnings as errors too, since NumPy's scalar overflow warning for integer types narrower than 64 bits is not
// given here (only int64's is; backlog #12782); every loop of the operator path is bounded. The other lines are
// mpmath's. Each run under a timeout.
test("from_man_exp with an unsigned precision that rounds the mantissa to 0 never hangs", () => {
  const run = (code: string) => {
    try {
      return execFileSync(process.execPath, [join(__dirname, "../src/cli.js"), "-c", code], { encoding: "utf8", timeout: 60000, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e: any) {
      if (e.signal || e.code === "ETIMEDOUT") throw new Error("timed out: " + code);
      throw e;
    }
  };
  const pre = "import warnings\nimport numpy as np\nfrom mpmath.libmp import from_man_exp\n";
  const show = (label: string, mode: string, call: string) =>
    `with warnings.catch_warnings(record=True) as w:\n    warnings.simplefilter(${JSON.stringify(mode)})\n    try:\n        r = repr(${call})\n    except Exception as e:\n        r = '%s: %s' % (type(e).__name__, e)\nprint(${JSON.stringify(label)}, r, [str(x.message) for x in w])\n`;
  const out = run(pre +
    show("uint8 precision, warnings as errors", "error", "from_man_exp(4, 0, np.uint8(4))") +
    show("uint8 precision", "always", "from_man_exp(4, 0, np.uint8(4))") +
    show("uint8 precision kept", "ignore", "from_man_exp(255, 0, np.uint8(4))") +
    show("uint8 precision nearest", "ignore", "from_man_exp(255, 0, np.uint8(4), 'n')"));
  assert.deepEqual(out.trimEnd().split("\n"), [
    "uint8 precision, warnings as errors RuntimeError: from_man_exp: the mantissa was rounded to 0, where mpmath 1.3.0's _normalize strips its trailing zeros forever []",
    "uint8 precision RuntimeError: from_man_exp: the mantissa was rounded to 0, where mpmath 1.3.0's _normalize strips its trailing zeros forever []",
    "uint8 precision kept (0, np.uint8(15), np.uint8(4), np.uint8(4)) []",
    "uint8 precision nearest (0, np.uint8(1), np.uint8(8), 1) []",
  ]);
});
