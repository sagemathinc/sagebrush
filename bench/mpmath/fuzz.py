"""The differential fuzzer of the multiprecision core (design/mpmath-core.md 6.1, point 3).

The same seeded cases run in two interpreters and their lines are compared:

    MPMATH_NOGMPY=1 python3 fuzz.py gen --seed 1 --n 10000 > ref.txt       (CPython, mpmath 1.3.0's python backend)
    SAGEBRUSH_MPMATH_BACKEND=sagebrush node dist/src/cli.js fuzz.py gen --seed 1 --n 10000 > got.txt
    python3 fuzz.py diff ref.txt got.txt

With --shuffle 1, the same cases run in a shuffled order and are printed by their index, so the lines are the same
as an unshuffled run's (the reference's): a case whose result depends on what ran before it shows as a mismatch.

Each line is a case's index, the case, and its result: the canonical text of
its exact value (tuples.canon's form, never printed digits) or its exception's
type and message.  The cases come from a splitmix64 stream, not the random
module, so both interpreters make the same ones.  The first line records the
interpreter, mpmath's version and its backend; diff compares the cases only.
"""
import sys

M64 = (1 << 64) - 1


class Rng:
    """splitmix64: the same stream in every interpreter."""

    def __init__(self, seed):
        self.s = seed & M64

    def u64(self):
        self.s = (self.s + 0x9E3779B97F4A7C15) & M64
        z = self.s
        z = ((z ^ (z >> 30)) * 0xBF58476D1CE4E5B9) & M64
        z = ((z ^ (z >> 27)) * 0x94D049BB133111EB) & M64
        return z ^ (z >> 31)

    def below(self, n):
        return self.u64() % n

    def bits(self, k):
        x = 0
        for _ in range((k + 63) // 64):
            x = (x << 64) | self.u64()
        return x >> (-k % 64)

    def pick(self, xs):
        return xs[self.below(len(xs))]


RNDS = "nfcdu"
# (and perfect squares: the core sizes series by int(prec**0.5), which a pow one ulp low would cut by one)
PRECS = [2, 3, 53, 54, 113, 1000, 64, 100, 144, 256, 1024]
# (the edges: the hybrid number's 2^53, the kernel fast path's 2^64, three limbs' 2^96 and
# 2^128; the multiplication's Karatsuba threshold, 32 limbs, one below and one above)
EDGE_BITS = [53, 64, 96, 128, 31 * 64, 32 * 64, 33 * 64]
# (exponents at the i64 promotion's edges and past 2^53, where the binding sends limbs)
EDGE_EXPS = [2**52 - 1, 2**52, 2**52 + 1, 2**53 - 1, 2**53, 2**53 + 1, 2**63 - 1, 2**63, -(2**63), -(2**63) - 1]


def mantissa(r):
    k = r.below(10)
    if k == 0:
        # (an edge: 2^b - 1, 2^b, 2^b + 1)
        return (1 << r.pick(EDGE_BITS)) + r.below(3) - 1
    if k == 1:
        # (an exact tie at a rounding bit: a 1 followed by zeros below a random cut)
        b = 2 + r.below(200)
        return (r.bits(b) | 1) << (1 + r.below(64))
    if k <= 5:
        return r.bits(1 + r.below(64)) or 1
    if k <= 8:
        return r.bits(1 + r.below(400)) or 1
    return r.bits(1 + r.below(3000)) or 1


def exponent(r, edges=True):
    k = r.below(12)
    if k == 0 and edges:
        return r.pick(EDGE_EXPS)
    if k == 1 and edges:
        return r.bits(r.below(70)) * (1 if r.below(2) else -1)
    return r.below(401) - 200


def mpf_tuple(r, libmp, edges=True):
    """an operand; edges: exponents at the promotion edges too (for the arithmetic only: an elementary
    function of a number near 2^(2^63) would need that many bits of pi or ln 2)"""
    k = r.below(40)
    if k == 0:
        return r.pick([libmp.fzero, libmp.fnzero, libmp.finf, libmp.fninf, libmp.fnan, libmp.fone, libmp.fnone])
    man = mantissa(r) if edges else r.bits(1 + r.below(300)) or 1
    return libmp.from_man_exp(man if r.below(2) else -man, exponent(r, edges) if edges else r.below(81) - 60)


def near(r, libmp, t):
    """t moved by a few ulps: a - b with a close to b (cancellation)."""
    if t[2] is None or not t[1]:
        return t
    s, man, exp, bc = t
    d = r.below(5) - 2
    return libmp.from_man_exp((-1 if s else 1) * man + d, exp)


def prec_of(r, big):
    if r.below(8) == 0:
        return 2 + r.below(big)
    return r.pick(PRECS)


def canon(v):
    if isinstance(v, tuple):
        if len(v) == 4 and all(isinstance(x, int) for x in v):
            return "(%d,%x,%d,%d)" % v
        return "(" + ",".join(canon(x) for x in v) + ")"
    if isinstance(v, bool):
        return repr(v)
    if isinstance(v, int):
        return "%x" % v if v >= 0 else "-%x" % -v
    if hasattr(v, "_mpf_"):
        return "mpf" + canon(v._mpf_)
    if hasattr(v, "_mpc_"):
        return "mpc" + canon(v._mpc_)
    return type(v).__name__ + ":" + repr(v)


def gen(seed, n, shuffle=False):
    import mpmath
    from mpmath import libmp
    from mpmath.libmp import libmpf, libelefun, libmpc, libintmath

    r = Rng(seed)
    mp = mpmath.mp
    ops = []

    def binary(name, f, big=10000):
        def run():
            a = mpf_tuple(r, libmp)
            b = near(r, libmp, a) if r.below(6) == 0 else mpf_tuple(r, libmp)
            p, rnd = prec_of(r, big), r.pick(RNDS)
            return "%s %s %s %d %s" % (name, canon(a), canon(b), p, rnd), lambda: f(a, b, p, rnd)
        ops.append(run)

    def unary(name, f, big=2000, edges=False):
        def run():
            a = mpf_tuple(r, libmp, edges)
            p, rnd = prec_of(r, big), r.pick(RNDS)
            return "%s %s %d %s" % (name, canon(a), p, rnd), lambda: f(a, p, rnd)
        ops.append(run)

    binary("mpf_add", libmpf.mpf_add)
    binary("mpf_sub", libmpf.mpf_sub)
    binary("mpf_mul", libmpf.mpf_mul)
    binary("mpf_div", libmpf.mpf_div)
    def power():
        a, b = mpf_tuple(r, libmp, False), mpf_tuple(r, libmp, False)
        if b[2] is not None and b[1] and b[2] + b[3] > 12:
            b = libmp.from_man_exp(b[1] >> max(0, b[3] - 8), r.below(5) - 4)
        p, rnd = prec_of(r, 600), r.pick(RNDS)
        return "mpf_pow %s %s %d %s" % (canon(a), canon(b), p, rnd), lambda: libelefun.mpf_pow(a, b, p, rnd)
    ops.append(power)
    unary("mpf_sqrt", libmpf.mpf_sqrt, 10000, True)
    unary("mpf_exp", libelefun.mpf_exp)
    unary("mpf_log", libelefun.mpf_log)
    unary("mpf_cos", libelefun.mpf_cos)
    unary("mpf_sin", libelefun.mpf_sin)

    def normalize():
        man = mantissa(r)
        e, p, rnd = exponent(r), prec_of(r, 10000), r.pick(RNDS)
        s = r.below(2)
        return "normalize %d %x %d %d %s" % (s, man, e, p, rnd), lambda: libmpf.normalize(s, man, e, man.bit_length(), p, rnd)
    ops.append(normalize)

    def from_man_exp():
        man = mantissa(r) * (1 if r.below(2) else -1)
        e, p, rnd = exponent(r), prec_of(r, 10000), r.pick(RNDS)
        return "from_man_exp %s %d %d %s" % (canon(man), e, p, rnd), lambda: libmpf.from_man_exp(man, e, p, rnd)
    ops.append(from_man_exp)

    for name, f in (("mpc_exp", libmpc.mpc_exp), ("mpc_sqrt", libmpc.mpc_sqrt)):
        def run(name=name, f=f):
            z = (mpf_tuple(r, libmp, False), mpf_tuple(r, libmp, False))
            p, rnd = prec_of(r, 1000), r.pick(RNDS)
            return "%s %s %d %s" % (name, canon(z), p, rnd), lambda: f(z, p, rnd)
        ops.append(run)

    # complex products, quotients and moduli: their exact products inside, rounded once
    for name, f in (("mpc_mul", libmpc.mpc_mul), ("mpc_div", libmpc.mpc_div)):
        def run(name=name, f=f):
            z = (mpf_tuple(r, libmp), mpf_tuple(r, libmp))
            w = (mpf_tuple(r, libmp), mpf_tuple(r, libmp)) if r.below(8) else (near(r, libmp, z[0]), near(r, libmp, z[1]))
            p, rnd = prec_of(r, 3000), r.pick(RNDS)
            return "%s %s %s %d %s" % (name, canon(z), canon(w), p, rnd), lambda: f(z, w, p, rnd)
        ops.append(run)

    def mpc_abs():
        z = (mpf_tuple(r, libmp), mpf_tuple(r, libmp))
        p, rnd = prec_of(r, 3000), r.pick(RNDS)
        return "mpc_abs %s %d %s" % (canon(z), p, rnd), lambda: libmpc.mpc_abs(z, p, rnd)
    ops.append(mpc_abs)

    def intmath():
        name = r.pick(["bitcount", "isqrt", "sqrtrem"])
        x = mantissa(r)
        if name != "bitcount" and r.below(2):
            # (a perfect square k^2, or k^2 +- 1: isqrt's float start, int(x**0.5), exact there)
            k = r.bits(1 + r.below(60)) or 1
            x = k * k + r.below(3) - 1 or 1
        return "%s %x" % (name, x), lambda: getattr(libintmath, name)(x)
    ops.append(intmath)

    # the kernel fast path's carry: two mantissas in [2^63, 2^64) at the same exponent, added or subtracted
    def carry():
        e = r.below(201) - 100
        a = libmp.from_man_exp(((1 << 63) | r.bits(63)) * (1 if r.below(2) else -1), e)
        b = libmp.from_man_exp(((1 << 63) | r.bits(63)) * (1 if r.below(2) else -1), e)
        name, f = r.pick([("mpf_add", libmpf.mpf_add), ("mpf_sub", libmpf.mpf_sub)])
        p, rnd = r.pick([0, 53, 64, 65, 128]), r.pick(RNDS)
        return "%s %s %s %d %s" % (name, canon(a), canon(b), p, rnd), lambda: f(a, b, p, rnd)
    ops.append(carry)

    # the kernel fast path's own carry (the typed + and -, both operands inline, below 2^53): a mantissa whose low
    # bits are all ones, shifted 11 to 52 bits past the other, so the low 64-bit word of the aligned sum carries
    def kernel_carry():
        off, e = 11 + r.below(42), r.below(201) - 100
        a = libmp.from_man_exp(((1 << 53) - 1) ^ (r.bits(8) << 45), e + off)
        b = libmp.from_man_exp((1 << 52) | r.bits(52) | 1, e)
        p, rnd, op = r.pick([53, 64, 113, 128]), r.pick(RNDS), r.pick(["+", "-"])

        def run():
            mp._prec_rounding[0], mp._prec_rounding[1] = p, rnd
            try:
                x, y = mp.make_mpf(a), mp.make_mpf(b)
                return x + y if op == "+" else x - (-y)
            finally:
                mp._prec_rounding[0], mp._prec_rounding[1] = 53, "n"
        return "mpf%skernel %s %s %d %s" % (op, canon(a), canon(b), p, rnd), run
    ops.append(kernel_carry)

    def ifac():
        k = r.below(400)
        return "ifac %d" % k, lambda: libintmath.ifac(k)
    ops.append(ifac)

    # the type-level arithmetic the native context takes over: x op y at the context's precision and rounding
    def typed():
        a, b = mpf_tuple(r, libmp), mpf_tuple(r, libmp)
        p, rnd = prec_of(r, 3000), r.pick(RNDS)
        op = r.pick(["+", "-", "*", "/"])

        def run():
            mp._prec_rounding[0], mp._prec_rounding[1] = p, rnd
            x, y = mp.make_mpf(a), mp.make_mpf(b)
            try:
                return {"+": lambda: x + y, "-": lambda: x - y, "*": lambda: x * y, "/": lambda: x / y}[op]()
            finally:
                mp._prec_rounding[0], mp._prec_rounding[1] = 53, "n"
        return "mpf%s %s %s %d %s" % (op, canon(a), canon(b), p, rnd), run
    ops.append(typed)
    ops.append(typed)

    def result(f):
        try:
            return canon(f())
        except Exception as e:
            return "%s: %s" % (type(e).__name__, e)

    print("# %s mpmath %s backend %s seed %d n %d" % (sys.version.split()[0], mpmath.__version__, libmp.BACKEND, seed, n))
    if not shuffle:
        for i in range(n):
            desc, f = r.pick(ops)()
            print("%d\t%s\t%s" % (i, desc, result(f)))
            if i % 50 == 49:
                sys.stdout.flush()  # (so a run that hangs still shows the cases before it)
        return
    # (the same cases, made in the same order, run in a shuffled one (a second stream's permutation), and printed by
    # their index: the same lines as an unshuffled run, unless a case's result depends on the cases run before it)
    cases = [r.pick(ops)() for i in range(n)]
    order, s = list(range(n)), Rng(seed ^ 0x5EED5EED5EED)
    for i in range(n - 1, 0, -1):
        j = s.below(i + 1)
        order[i], order[j] = order[j], order[i]
    out = [None] * n
    for i in order:
        out[i] = result(cases[i][1])
    for i in range(n):
        print("%d\t%s\t%s" % (i, cases[i][0], out[i]))


# mpmath 1.4.1's special values the core follows while the reference is still 1.3.0 (exempt-141.json, shared
# with test/mpcore-reimport.test.ts; removed by the pypi-mpmath 1.4.1 bump)
SPECIAL = {"0,0,-456,-2": "inf", "1,0,-789,-3": "ninf", "0,0,-123,-1": "nan"}


def exempt(x, y):
    """the id of the 1.4.1 rule that passes this mismatch (the same case, the core's value exactly the
    rule's 1.4.1 value), or None"""
    import json, os, re
    rules = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "exempt-141.json")))["rules"]
    px, py = x.split("\t", 2), y.split("\t", 2)
    if len(px) != 3 or len(py) != 3 or px[:2] != py[:2]:
        return None
    case, got = px[1], py[2]
    for r in rules:
        m = re.match(r["fuzz"], case) if "fuzz" in r else None
        if not m:
            continue
        g = m.groupdict()
        if r["id"] == "cdiv-finite-by-inf":
            # (the dividend finite, the divisor with an infinite part and no nan)
            kinds = {SPECIAL.get(g["c"]), SPECIAL.get(g["d"])}
            if g["a"] in SPECIAL or g["b"] in SPECIAL or "nan" in kinds or not kinds & {"inf", "ninf"}:
                continue
        if got == r["fuzz_core"].format(**g):
            return r["id"]
    return None


# Where the core rounds an addition correctly and mpmath 1.3.0 does not (mpmath/mpmath#1251: mpf_add's
# shortcut for a far smaller operand rounds as if it were a sticky bit, wrongly at some precisions), a
# mismatch passes only if each part that differs is, in the core, the correctly rounded exact result,
# and in the reference is not.  Only the operations whose result is an exact rational, from finite
# arguments, are judged.
CR_OPS = {"mpf_add": 2, "mpf_sub": 2, "mpf_mul": 2, "mpf_div": 2, "mpc_mul": 4, "mpc_div": 4}
CR_ID = "mpmath-1251-correctly-rounded"


def correctly_rounded(x, y):
    """CR_ID if the core's value (y) differs from the reference's (x) only in parts where the core's is
    the correctly rounded exact result and the reference's is not, else None"""
    import re
    from fractions import Fraction
    from mpmath.libmp import from_rational, round_up, round_floor, round_down, round_nearest, round_ceiling
    px, py = x.split("\t", 2), y.split("\t", 2)
    if len(px) != 3 or len(py) != 3 or px[:2] != py[:2]:
        return None
    case = px[1].split()
    if len(case) < 3 or case[0] not in CR_OPS:
        return None
    rnd = {"u": round_up, "f": round_floor, "d": round_down, "n": round_nearest, "c": round_ceiling}.get(case[-1])
    if rnd is None or not case[-2].isdigit():
        return None
    prec = int(case[-2])
    T = r"\(([01]),([0-9a-f]+),(-?\d+),(\d+)\)"
    args, ref, got = (re.findall(T, t) for t in (" ".join(case[1:-2]), px[2], py[2]))
    parts = 2 if case[0].startswith("mpc") else 1
    # (an infinity or a nan, whose bit count is negative, matches no tuple: the counts tell)
    if len(args) != CR_OPS[case[0]] or len(ref) != parts or len(got) != parts:
        return None
    v = [(-1 if s == "1" else 1) * Fraction(int(m, 16)) * Fraction(2) ** int(e) for s, m, e, b in args]
    if case[0] == "mpc_mul":
        a, b, c, d = v
        exact = [a * c - b * d, a * d + b * c]
    elif case[0] == "mpc_div":
        a, b, c, d = v
        q = c * c + d * d
        if not q:
            return None
        exact = [(a * c + b * d) / q, (b * c - a * d) / q]
    elif case[0] == "mpf_div":
        if not v[1]:
            return None
        exact = [v[0] / v[1]]
    else:
        exact = [{"mpf_add": v[0] + v[1], "mpf_sub": v[0] - v[1], "mpf_mul": v[0] * v[1]}[case[0]]]
    for q, r, g in zip(exact, ref, got):
        if r == g:
            continue
        t = from_rational(q.numerator, q.denominator, prec, rnd)
        want = (str(t[0]), "%x" % t[1], str(t[2]), str(t[3]))
        # (the reference, differing, is then not correctly rounded)
        if g != want:
            return None
    return CR_ID


# Where the core's directed power is on the true value's side and mpmath 1.3.0's is not (#2411: mpf_pow
# rounds log s in the result's direction, which a negative t turns around), a mismatch passes only if the
# core's value is the certified directed rounding of s^t and the reference's is not.  The certificate:
# exp(t log s) at wp bits, widened by a bound on its error, (|t log s| + 2) 2^(8 - wp) relative, far above
# mpmath's own error at wp bits; its two ends rounded to the case's precision and direction must agree, else
# wp doubles, at most four times.  An exact power never separates from its ends: never certified, so it
# stays a mismatch, as does every case whose certificate doesn't come.
POW_ID = "mpmath-pow-directed-side"


def pow_rounded(s, t, prec, rnd):
    """the directed rounding of s^t (s > 0, both finite mpf tuples) at prec, certified, or None"""
    import mpmath
    from mpmath.libmp import mpf_exp, mpf_log, mpf_mul, mpf_pos
    keep = mpmath.mp.prec
    try:
        # (the bits of |t log s|'s integer part: an absolute error in it is a relative one in the result)
        mpmath.mp.prec = 64
        mag = int(abs(mpmath.mpf(t) * mpmath.log(mpmath.mpf(s)))) + 1
        wp = prec + 64 + mag.bit_length() + 32
        for _ in range(5):
            mpmath.mp.prec = wp
            # (log and the product on the exact operands, each rounded once at wp: an operand converted to
            # wp bits first would carry an error of |t| 2^-wp in t log s, which the bound doesn't cover)
            L = mpmath.mpf(mpf_mul(t, mpf_log(s, wp), wp))
            v = mpmath.mpf(mpf_exp(L._mpf_, wp))
            m = (abs(L) + 2) * mpmath.mpf(2) ** (8 - wp)
            a, b = mpf_pos((v * (1 - m))._mpf_, prec, rnd), mpf_pos((v * (1 + m))._mpf_, prec, rnd)
            if a == b:
                return a
            wp *= 2
        return None
    finally:
        mpmath.mp.prec = keep


def pow_directed(x, y):
    """POW_ID if the core's mpf_pow value (y) is the certified directed rounding of s^t and the reference's
    (x) is not, else None"""
    import re
    from mpmath.libmp import round_up, round_floor, round_down, round_ceiling
    px, py = x.split("\t", 2), y.split("\t", 2)
    if len(px) != 3 or len(py) != 3 or px[:2] != py[:2]:
        return None
    case = px[1].split()
    if len(case) != 5 or case[0] != "mpf_pow" or not case[3].isdigit():
        return None
    rnd = {"u": round_up, "f": round_floor, "d": round_down, "c": round_ceiling}.get(case[4])
    T = r"^\(([01]),([0-9a-f]+),(-?\d+),(\d+)\)$"
    tup = lambda t: (lambda m: m and (int(m[1]), int(m[2], 16), int(m[3]), int(m[4])))(re.match(T, t))
    s, t, ref, got = tup(case[1]), tup(case[2]), tup(px[2]), tup(py[2])
    # (finite arguments, a positive base and two finite results; an infinity or a nan matches no tuple)
    if rnd is None or not (s and t and ref and got) or s[0] != 0 or s[1] == 0 or ref == got:
        return None
    want = pow_rounded(s, t, int(case[3]), rnd)
    return POW_ID if want is not None and got == want else None


def selftest_pow():
    """pow_directed()'s own rows: 0 if all hold"""
    S, T = "(0,24e9c1a36f5cacad323890121b8563107c2c8f1379c5eabd,9,190)", "(1,3e836e34a75d,-35,46)"
    REF, CORE = "(0,3,-396647,2)", "(0,1,-396497,1)"
    rows = [
        # (case, reference value, core value, the rule's verdict)
        # (the fuzz case 7911: s^t is 2^-396497.116; rounded up at 2 bits, 2^-396497)
        ("mpf_pow %s %s 2 u" % (S, T), REF, CORE, POW_ID),
        ("mpf_pow %s %s 2 c" % (S, T), REF, CORE, POW_ID),
        # (rounded down it is 3 2^-396499: the core's up value is then wrong)
        ("mpf_pow %s %s 2 d" % (S, T), REF, CORE, None),
        ("mpf_pow %s %s 2 d" % (S, T), REF, "(0,3,-396499,2)", POW_ID),
        # (one unit above the right value, a value on the right side but not the rounding, nearest, and a match)
        ("mpf_pow %s %s 2 u" % (S, T), REF, "(0,5,-396496,3)", None),
        ("mpf_pow %s %s 2 u" % (S, T), REF, "(0,3,-396496,2)", None),
        ("mpf_pow %s %s 2 n" % (S, T), REF, CORE, None),
        ("mpf_pow %s %s 2 u" % (S, T), CORE, CORE, None),
        # ((3^100)^(-2/7 at 53 bits) rounded up at 53 bits: mpmath 1.3.0 is 1.6e-18 below the true value)
        ("mpf_pow (0,%x,0,159) (1,%x,-53,52) 53 u" % (3 ** 100, 2573485501354569), "(0,%x,-98,53)" % 0x1a452e06e6b9cf,
         "(0,%x,-94,49)" % 0x1a452e06e6b9d, POW_ID),
        ("mpf_pow (0,%x,0,159) (1,%x,-53,52) 53 u" % (3 ** 100, 2573485501354569), "(0,%x,-94,49)" % 0x1a452e06e6b9d,
         "(0,%x,-98,53)" % 0x1a452e06e6b9cf, None),
        # (a base with more bits than the working precision near 1, and a large t: 1 + 2^-118 + 2^-160 to the
        # 2^120, rounded up at 53 bits; with the base rounded to wp first, a value 6988 units low was certified)
        ("mpf_pow (0,%x,-160,161) (0,1,120,1) 53 u" % ((1 << 160) + (1 << 42) + 1), "(0,%x,-47,53)" % 7684006504512089,
         "(0,%x,-47,53)" % 7684006504519077, POW_ID),
        ("mpf_pow (0,%x,-160,161) (0,1,120,1) 53 u" % ((1 << 160) + (1 << 42) + 1), "(0,%x,-47,53)" % 7684006504519077,
         "(0,%x,-47,53)" % 7684006504512089, None),
        # (an exact power, 2^-28 to the 201/4 = 2^-1407: never certified, so never passed)
        ("mpf_pow (0,1,-28,1) (0,c9,-2,8) 53 u", "(0,1,-1406,1)", "(0,1,-1407,1)", None),
        # (and the reverse: the exact power as the reference, a value one unit above it as the core; with no
        # error bound the widened ends would round alike and certify that value)
        ("mpf_pow (0,1,-28,1) (0,c9,-2,8) 53 u", "(0,1,-1407,1)", "(0,%x,-1459,53)" % 4503599627370497, None),
        # (a negative base, a zero base and another operation are outside the rule)
        ("mpf_pow (1,3,0,2) (0,1,-1,1) 53 u", REF, CORE, None),
        ("mpf_pow (0,0,0,0) (0,1,-1,1) 53 u", REF, CORE, None),
        ("mpf_exp %s 2 u" % S, REF, CORE, None),
    ]
    bad = 0
    for case, ref, core, want in rows:
        got = pow_directed("7\t%s\t%s" % (case, ref), "7\t%s\t%s" % (case, core))
        if got != want:
            bad += 1
            print("selftest pow: %s, ref %s, core %s: %r, want %r" % (case, ref, core, got, want))
    # (an exact power is never certified: its true value is a representable end of every widened interval)
    from mpmath.libmp import round_up
    if pow_rounded((0, 1, -28, 1), (0, 201, -2, 8), 53, round_up) is not None:
        bad += 1
        print("selftest pow: the exact power 2^-1407 was certified")
    print("selftest pow: %d rows, %d wrong" % (len(rows) + 1, bad))
    return 1 if bad else 0


def selftest_cr():
    """correctly_rounded()'s own rows: 0 if all hold"""
    ONE, ULP9 = "(0,1,0,1)", "(0,201,-9,10)"
    rows = [
        # (case, reference value, core value, the rule's verdict)
        ("mpf_add (0,1,0,1) (0,1,-100,1) 10 d", ULP9, ONE, CR_ID),
        ("mpf_add (0,1,0,1) (0,1,-100,1) 10 d", ONE, ULP9, None),
        ("mpf_add (0,1,0,1) (0,1,-100,1) 10 d", ULP9, "(0,3ff,-9,10)", None),
        ("mpf_add (0,1,0,1) (0,1,-100,1) 10 u", ONE, ULP9, CR_ID),
        ("mpf_sub (0,1,0,1) (1,1,-100,1) 10 d", ULP9, ONE, CR_ID),
        ("mpf_add (0,1,0,1) (0,0,-456,-2) 10 d", ULP9, ONE, None),
        ("mpf_exp (0,1,0,1) 10 d", ULP9, ONE, None),
        ("mpc_mul (0,1,0,1) (0,0,0,0) (0,1,0,1) (0,1,-100,1) 10 d", "(%s,%s)" % (ONE, ULP9), "(%s,%s)" % (ONE, ONE), None),
        ("mpc_mul (0,1,0,1) (0,1,-100,1) (0,1,0,1) (0,0,0,0) 10 d", "(%s,(0,1,-100,1))" % ONE, "(%s,(0,1,-100,1))" % ULP9, None),
        ("mpc_mul (0,1,0,1) (1,1,-100,1) (0,1,0,1) (0,1,0,1) 10 d", "((0,1,0,1),(0,201,-9,10))", "((0,1,0,1),(0,1,0,1))", None),
        ("mpc_mul (0,1,0,1) (0,1,-100,1) (0,1,0,1) (0,1,0,1) 10 d", "((0,3ff,-10,10),%s)" % ULP9, "((0,3ff,-10,10),%s)" % ONE, CR_ID),
    ]
    bad = 0
    for case, ref, core, want in rows:
        got = correctly_rounded("7\t%s\t%s" % (case, ref), "7\t%s\t%s" % (case, core))
        if got != want:
            bad += 1
            print("selftest correctly rounded: %s, ref %s, core %s: %r, want %r" % (case, ref, core, got, want))
    print("selftest correctly rounded: %d rows, %d wrong" % (len(rows), bad))
    return 1 if bad else 0


def selftest():
    """exempt()'s own rows (test/mpcore-reimport.test.ts runs this): each fuzz rule passes its case only at its
    exact 1.4.1 value; a wrong (finite) value, a nan, a case outside the rule stays a mismatch.  0 if all hold."""
    INF, NINF, NAN, ZERO, ONE = "0,0,-456,-2", "1,0,-789,-3", "0,0,-123,-1", "0,0,0,0", "0,1,0,1"
    rows = [
        # (ref case, core value, the rule that passes it or None)
        ("mpc_sqrt ((0,1,0,1),(%s)) 53 n" % NINF, "((%s),(%s))" % (INF, NINF), "csqrt-inf-imag"),
        ("mpc_sqrt ((1,3,0,2),(%s)) 64 d" % INF, "((%s),(%s))" % (INF, INF), "csqrt-inf-imag"),
        ("mpc_sqrt ((0,1,0,1),(%s)) 53 n" % NINF, "((%s),(%s))" % (ONE, NINF), None),
        ("mpc_sqrt ((0,1,0,1),(%s)) 53 n" % NINF, "((%s),(%s))" % (INF, NAN), None),
        ("mpc_sqrt ((0,1,0,1),(%s)) 53 n" % NAN, "((%s),(%s))" % (INF, NAN), None),
        ("mpc_sqrt ((0,1,0,1),(0,5,0,3)) 53 n", "((%s),(%s))" % (INF, INF), None),
        ("mpc_div ((0,1,0,1),(0,3,0,2)) ((%s),(0,1,0,1)) 53 n" % INF, "((%s),(%s))" % (ZERO, ZERO), "cdiv-finite-by-inf"),
        ("mpc_div ((0,1,0,1),(0,3,0,2)) ((0,1,0,1),(%s)) 53 n" % NINF, "((%s),(%s))" % (ZERO, ZERO), "cdiv-finite-by-inf"),
        ("mpc_div ((0,1,0,1),(0,3,0,2)) ((%s),(0,1,0,1)) 53 n" % INF, "((%s),(%s))" % (ONE, ZERO), None),
        ("mpc_div ((0,1,0,1),(0,3,0,2)) ((%s),(%s)) 53 n" % (INF, NAN), "((%s),(%s))" % (ZERO, ZERO), None),
        ("mpc_div ((%s),(0,3,0,2)) ((%s),(0,1,0,1)) 53 n" % (INF, INF), "((%s),(%s))" % (ZERO, ZERO), None),
        ("mpc_div ((0,1,0,1),(0,3,0,2)) ((0,5,0,3),(0,1,0,1)) 53 n", "((%s),(%s))" % (ZERO, ZERO), None),
        ("mpf_add (%s) (%s) 53 n" % (ONE, INF), "(%s)" % INF, None),
    ]
    bad = 0
    for case, core, want in rows:
        got = exempt("7\t%s\tREF" % case, "7\t%s\t%s" % (case, core))
        if got != want:
            bad += 1
            print("selftest: %s -> %s: %r, want %r" % (case, core, got, want))
    print("selftest: %d rows, %d wrong" % (len(rows), bad))
    return 1 if bad else 0


def diff(a, b, show=20):
    la = [l for l in open(a).read().splitlines() if not l.startswith("#")]
    lb = [l for l in open(b).read().splitlines() if not l.startswith("#")]
    bad, passed = [], {}
    for x, y in zip(la, lb):
        if x != y:
            r = exempt(x, y) or correctly_rounded(x, y) or pow_directed(x, y)
            if r is None:
                bad.append((x, y))
            else:
                passed[r] = passed.get(r, 0) + 1
    for x, y in bad[:show]:
        print("REF", x[:600])
        print("GOT", y[:600])
    for r in sorted(passed):
        if r == CR_ID:
            print("correctly rounded where mpmath 1.3.0 is not (mpmath/mpmath#1251): %d" % passed[r])
        elif r == POW_ID:
            print("a directed power on the true value's side where mpmath 1.3.0's is not (#2411): %d" % passed[r])
        else:
            print("1.4.1 special values (exempt-141.json) %s: %d" % (r, passed[r]))
    print("cases %d / %d, mismatches %d" % (len(la), len(lb), len(bad) + abs(len(la) - len(lb))))
    return 1 if bad or len(la) != len(lb) else 0


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["gen"]:
        kw = dict(zip(a[1::2], a[2::2]))
        gen(int(kw.get("--seed", "1")), int(kw.get("--n", "10000")), kw.get("--shuffle", "0") == "1")
    elif a[:1] == ["diff"]:
        sys.exit(diff(a[1], a[2]))
    elif a[:1] == ["selftest"]:
        sys.exit(selftest() | selftest_cr() | selftest_pow())
    else:
        print(__doc__)
        sys.exit(2)
