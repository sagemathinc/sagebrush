"""The rounding part as Rill calls it: one number by the shorter way and by the general one, the shorter way of signif()
at ties, packed operands, options(ts.eps) (test/rill-part-rounding.test.ts)."""
import itertools
import math
import random
import struct
from fractions import Fraction

from _rill import packed
from _rill.operators import OPERATORS
from _rill.parts.rounding import edges, joined
from _rill.values import Lang, sym
from by_decimals import _pi, polar_power
from rill_stub import NotSupported, RError, RVector, Session, chr_, dbl, int_, lgl

count, failed = 0, []
rnd = random.Random(20261225)


def ok(good, what):
    global count
    count += 1
    if not good:
        failed.append(what)


def outcome(f, *args, eps=None):
    sess = Session()
    if eps is not None:
        sess.options["ts.eps"] = eps
    try:
        v = f(sess, Lang(sym("%%"), list(args)), list(args))
        return v.type, [(type(x).__name__, repr(x)) for x in v.data], sess.warnings
    except (RError, NotSupported) as e:
        return type(e).__name__, str(e)


def any_double():
    while True:
        x = struct.unpack("d", rnd.randbytes(8))[0]
        if x - x == 0:
            return x


numbers = [0.0, -0.0, 2.5, -2.5, 2.345, 1.005, 1e308, 5e-324, math.inf, -math.inf, math.nan, None, 123456.789, 2.0 ** 60]
for name, rule in (("round", edges.r_round), ("signif", edges.r_signif)):
    for x, d in itertools.product(numbers, (None, 0.0, 1.0, 2.0, 3.0, -2.0, 15.0, 22.0, 400.0, -400.0, 1.5, math.nan, math.inf)):
        args = [("x", dbl([x]))] + ([] if d is None else [("digits", dbl([d]))])
        ok(outcome(joined.FUNCTIONS[name], *args) == outcome(rule, *args), (name, x, d))
wholes = [0, 1, -1, 2, 7, -7, 2147483647, -2147483647, None]
ones = [dbl([x]) for x in numbers] + [int_([x]) for x in wholes] + [lgl([x]) for x in (True, False, None)]
for op in ("%%", "%/%"):
    for a, b in itertools.product(ones, repeat=2):
        ok(outcome(OPERATORS[op], (None, a), (None, b)) == outcome(edges._operator(op), (None, a), (None, b)), (op, a, b))
    for c in (3, -3, 1, 2147483647, 0, None):                # M115
        for x in (wholes, wholes[:-1]):
            got = OPERATORS[op](Session(), None, [(None, int_(x)), (None, int_([c]))])
            want = [None if e is None or not c else e % c if op == "%%" else e // c for e in x]
            ok(got.data == want and got.type == "integer", (op, x, c))
    v = OPERATORS[op](Session(), None, [(None, packed.pack(dbl([5.5, None, -3.0]))), (None, dbl([2.0]))])
    ok(hasattr(v.data, "take") and list(v.data) == ([1.5, None, 1.0] if op == "%%" else [2.0, None, -2.0]), (op, "packed"))

# S37, ties as they are written: k5e<size> for k = 1 to 999, to as many figures as k has.  Here the double nearer to the
# number as it is held, as in round(), and the even figure only if both are as near; the
# table is the way R 4.5.3 goes (a bit is 1 where its result is above x, four bits to a figure), LONE how often that differs
TIES = {
    0: ("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
    -1: ("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
           "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
    -2: ("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
           "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
    -3: ("aaaaaaaaaaaaae2aaaaaaaaaa0aaaaf0aaaaaaaaaaaaaaaaaaaaa00aaffaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa6eeaaaaaa8899bbaaaaaaa226"
           "6eeaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaba9a8aaaaea6a6a6a2aaaba9a9a9a8aaaaea6a6a6a2aaaba9a8"),
    -5: ("2aaaaaaeaaaaaaaaaaaa2aeaaa8eaaa8aaaaaaaaaeba2aaaaaaeba28aaaaaabaaaaaaaaaaaaaaaae8aeaaaaaa2ba2baaaaaa8ae8aaaaaaba2ba2aaaa8ae8a"
           "eaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaeaaa2aeaba2a8abaae8aaaaeaaa2aaabaaa8abaae8aa2aeaaa2aaabaaa8aaaae8aa2aeaba2a8abaaa8aaaaeaaa2a"),
    -9: ("2aaaaab2aaaaa2acaaaaaaabeaa8aeaaaaaaaaaaaaaaaaabaaa26aaa9baaaa6eaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa8aa6a2aba9aaea6a2a9a9aaea6aaa9"
           "a8aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa3aaa1eaa87aaa1eaa8eaaa3aaa8eaa87aaa1eaa87aaa3aaa8eaaa3aa"),
    3: ("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
    8: ("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
          "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
}
LONE = {0: 0, -1: 0, -2: 286, -3: 188, -5: 248, -9: 159, 3: 0, 8: 0}
for size, bits in TIES.items():
    ups = f"{int(bits, 16):0{4 * len(bits)}b}"
    differ = 0
    for k in range(1, 1000):
        x = float(f"{k}5e{size}")
        got = edges._signifier(float(len(str(k))))(x)
        low, high = float(f"{k}e{size + 1}"), float(f"{k + 1}e{size + 1}")
        beyond = 2 * Fraction(x) - Fraction(low) - Fraction(high)
        ok(got == (high if beyond > 0 or beyond == 0 and k % 2 else low), ("signif, tie", x))
        ok(got == edges._rounder(float(-size - 1))(x), ("signif, tie, as round()", x))
        differ += (got > x) != (ups[k - 1] == "1")
    ok(differ == LONE[size], ("signif, ties R takes the other way", size, differ))
# R48, whole numbers half way between two multiples of 10^d, (2j+1) * 5 * 10^(d-1) for j = 0, 1, ...: here the even multiple;
# R 4.5.3 gives the same for the first 1,600 with d = 1 to 4, 6 to 8, 10, 12 to 14 and 16, and goes these ways with the
# others (a bit is 1 where its result is above x; with d = 18 as far as doubles are exact)
HALVES = {
    5: ("fdf7fd5fffd555fffffff55555557fffffffffffff555555555555555fffffffffffffffffffffffffff555555555555555555555555555555ff"
        "ffffffffffffffffffffffffffffffffffffffffffffffffffff555555555555555555555555555555555555555555555555555555555557ffff"
        "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff555555555555"
        "5555555555555555555555555555555555555555555555555555"),
    9: ("fdd5d557f5555557fd5555555555557fffd55555555555555555555555555ffffffff55555555555555555555555555555555555555555555555"
        "5555557ffffffffffffffd5555555555555555555555555555555555555555555555555555555555555555555555555555555555555555555555"
        "5555555555555ffffffffffffffffffffffffffffff5555555555555555555555555555555555555555555555555555555555555555555555555"
        "5555555555555555555555555555555555555555555555555555"),
    11: ("55555155550555555555005555555555555555550000555555555555555555555555555555555555400000005555555555555555555555555555"
         "55555555555555555555555555555555555555555555500000000000000055555555555555555555555555555555555555555555555555555555"
         "55555555555555555555555555555555555555555555555555555555555555555555555555555555555555555540000000000000000000000000"
         "0000555555555555555555555555555555555555555555555555"),
    15: ("ffdff57ffd555fffffd5555557ffffffffffd555555555555557ffffffffffffffffffffd555555555555555555555555555555fffffffffffff"
         "ffffffffffffffffffffffffffffd5555555555555555555555555555555555555555555555555555555555555ffffffffffffffffffffffffff"
         "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffd55555555555555555555555555555555555555555555555555555555555"
         "5555555555555555555555555555555555555555555555555555"),
    17: ("5df57f555fff555555fffffd555555555555ffffffffffd5555555555555555555555557ffffffffffffffffffffd55555555555555555555555"
         "555555555555555555555555555fffffffffffffffffffffffffffffffffffffffffd55555555555555555555555555555555555555555555555"
         "5555555555555555555555555555555555555555555555555555557fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"
         "fffffffffffffffffffff5555555555555555555555555555555"),
    18: ("fdd7f55ffd55557fffd5555555557ffffffff555555555555555555557ffffffffffffffff55555555555555555555555555555555555555557f"
         "ffffffffffffffffffffffffffffffff555555555555555555555555555555555555555555555555555555555555555555555555555555555fff"
         "fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"),
}
OTHERWISE = {5: 436, 9: 126, 11: 119, 15: 338, 17: 334, 18: 269}
for d in range(1, 19):
    n = 4 * len(HALVES[d]) if d in HALVES else 1600
    theirs = f"{int(HALVES[d], 16):0{n}b}" if d in HALVES else "01" * 800
    rule, differ = edges._rounder(float(-d)), 0
    for j in range(n):
        x = (2 * j + 1) * 5 * 10 ** (d - 1)
        got = rule(float(x))
        ok(got == float((j + j % 2) * 10 ** d), ("round, tie", x, -d))
        differ += (got > x) != (theirs[j] == "1")
    ok(differ == OTHERWISE.get(d, 0), ("round, ties R takes the other way", -d, differ))
for i in range(4000):                                        # S8: x itself from 17 digits on
    x = any_double()
    ok(all(edges._signifier(d)(x) == x for d in (17.0, 22.0, 23.0, 1e10, math.inf)), ("signif, many digits", x))


def part():
    how = rnd.randrange(7)
    return (rnd.gauss(0, 1) if how == 0 else float(rnd.randint(-9, 9)) if how == 1 else rnd.choice((1, -1)) * 10 ** rnd.uniform(-60, 60) if how == 2
            else round(rnd.uniform(-20, 20), 2) if how == 3 else rnd.choice((0.0, -0.0, 1.0, -1.0, 0.5, 2.0, 1 / 3)) if how == 4 else any_double() if how == 5
            else 1 + rnd.choice((1, -1)) * 10 ** rnd.uniform(-16, -3))


def exactly(z, w=None):
    a, b, s = edges._gauss(z)
    if w is None:
        return edges._whole_power(a, b, s, 2)
    c, d, t = edges._gauss(w)
    size = c * c + d * d
    return complex(edges._scaled(a * c + b * d, size, t - s), edges._scaled(b * c - a * d, size, t - s))


def times(p, q):
    return p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]


def beside(z, k, v):
    """P29: v = z^k, a part that is 0 with the sign it has where z's own zero is moved a little to the side its sign tells,
    in fractions"""
    if z.real and z.imag or not k:
        return v
    size = Fraction(abs(z.real or z.imag))
    near = [Fraction(e) / size if e else Fraction(int(math.copysign(1, e)), 10 ** 6) for e in (z.real, z.imag)]
    if k < 0:
        whole = near[0] ** 2 + near[1] ** 2
        near = [near[0] / whole, -near[1] / whole]
    out = (Fraction(1), Fraction(0))
    for _ in range(abs(k)):
        out = times(out, near)
    return complex(*(e if e else math.copysign(0.0, o) for e, o in zip((v.real, v.imag), out)))


for z in (complex(a, b) for a, b in ((4.0, 0.0), (-4.0, 0.0), (4.0, -0.0), (-4.0, -0.0), (0.0, 3.0), (0.0, -3.0), (-0.0, 3.0), (-0.0, -3.0), (1.0, -0.0), (0.0, 1e-9))):
    for k in range(-13, 14):
        got = edges.complex_power(z, complex(k))
        ok(got.real == 0 or got.imag == 0, ("on an axis", z, k))
        if not (z == 1 and math.copysign(1, z.imag) > 0):     # (1 to any power is 1, P13)
            ok(repr(got) == repr(beside(z, k, got)), ("P29", z, k, got))
        if k % 2:                                             # what the sign is for: which side of the cut a root takes
            ok(edges.complex_power(got.conjugate(), 0.5 + 0j) == edges.complex_power(got, 0.5 + 0j).conjugate(), ("P29, root", z, k))
for z in (0j, complex(-0.0, 0.0), complex(0.0, -0.0), complex(1e-300, -0.0), complex(math.inf, -0.0), complex(math.nan, 2.0)):
    ok(repr(edges.complex_power(z, 1 + 0j)) == repr(z), ("exponent 1", z))

# P30: an infinite base and a real exponent, by the direction in which the exact power of ever larger numbers goes
inf, nan = math.inf, math.nan
for z, w, want in ((complex(-inf, 0.0), 3, complex(-inf, nan)), (complex(-inf, 0.0), 2, complex(inf, nan)), (complex(-inf, -0.0), 0.5, complex(nan, -inf)), (complex(1.0, inf), 2, complex(-inf, nan)),
                   (complex(1.0, -inf), 3, complex(nan, inf)), (complex(-inf, 2.0), 3, complex(-inf, nan)), (complex(inf, inf), 2, complex(nan, inf)), (complex(inf, inf), 3, complex(-inf, inf)),
                   (complex(inf, -inf), 1.5, complex(inf, -inf)), (complex(-inf, inf), 1e300, complex(inf, nan)), (complex(inf, 0.0), 0.5, complex(inf, nan)), (complex(-inf, 0.0), -3, 0j)):
    got = edges.complex_power(z, complex(w))
    ok(repr(got) == repr(want), ("P30", z, w, got))

# P26, P27: pairs of doubles and numbers in units of 2^-160 beside the exact way: the same double, or no answer
sure = [0, 0, 0]
for i in range(6000):
    z, w = complex(part(), part()), complex(part(), part())
    if w == 0 or z == 0:
        continue
    for k, got, want in ((0, edges._paired_quotient(z, w), exactly(z, w)), (1, edges._paired_square(z), beside(z, 2, exactly(z)))):
        ok(got is None or repr(got) == repr(want), (("/", "^2")[k], z, w))
        sure[k] += got is not None
    if i % 40 == 0 and max(abs(w.real), abs(w.imag)) < 1e9:
        a, b, _ = edges._gauss(z)
        ok(repr(edges._polar_power(z, a, b, w)) == repr(polar_power(z, a, b, w)), ("^", z, w))
for z in (3 + 4j, -2 - 1.5j, 0.3 + 0.7j, complex(-2, -0.0), complex(-2, 0.0), 5j, 1 + 1j, 1e-200 + 1e200j):
    for w in (0.5 + 0j, 1 / 3 + 0j, 2 - 1j, -0.25 + 3j, 1000.5 + 0j):
        a, b, _ = edges._gauss(z)
        ok(repr(edges._near_power(z, a, b, w, 160)) == repr(polar_power(z, a, b, w)), ("^", z, w))        # the fewest places are enough
ok(sure[0] > 2400 and sure[1] > 3000, sure)
import decimal
with decimal.localcontext(decimal.Context(prec=70)):
    for made, value in zip(edges._half_pi_and_log_2(160), (_pi(65) / 2, decimal.Decimal(2).ln())):
        ok(abs(made - int(value * 2 ** 160)) <= 2, "pi/2 and log 2")
for z, w in ((1 + 1e-300j, 2.5), (1 + 1e-16j, 1e15 + 3j), (.6 + .8j, 1e300), (1j, 1e300 + 1j), (1j, 2.5 + 2j), (-1 + 0j, 3 + 2j), (1 + 1e-300j, 1e299j),
             (3 + 4j, 700.5), (1e-300 + 1e-320j, 1e15j), (2 + 0j, 1e-300j), (1e308 + 1e308j, .5), (5e-324 + 0j, 1 / 3), (.6 + .8j, 1.7e308 + 1e-300j),
             (1.46 - 2.2446391759864362e+244j, 1100), (1j, -5.3e-202 - 7.9e34j), (1e222 + 1.22j, 7.86e24), (2 - 2j, 1.8455316907652936e20 + 5.7e-137j),
             (.5 + 0j, 1040.5), (3j, -660.25), (.6 - .7j, 9000.5),
             (2 + 0j, 1.7e308 + 1.7e308j), (.3 + 0j, 1.7e308 - 1.7e308j), (1j, 1.7e308 + 1.7e308j)):
    a, b, _ = edges._gauss(z)                                # far ends: more places, the same double
    ok(repr(edges._polar_power(z, a, b, complex(w))) == repr(polar_power(z, a, b, complex(w))), ("^, far ends", z, w))

ok(edges._near_power(3 + 4j, 3, 4, .5 + .1j, 64) is None, "a bound that leaves two doubles is no answer")
ok(outcome(OPERATORS["^"], (None, RVector("complex", [4 + 0j])), (None, dbl([-537.5])))[0] == "NotSupported", "half the smallest double, exactly")
for other in (0.0, 1j):                                      # P24, P31: one missing part that isn't a plain NA
    lost = RVector("complex", [edges.cplx_of(1.0, None)])
    ok((outcome(OPERATORS["/"], (None, lost), (None, dbl([other]) if other == 0 else RVector("complex", [other])))[0] == "NotSupported") is False, ("one missing part /", other))
for name, digits in itertools.product(("round", "signif"), ([], [("digits", dbl([2.0]))])):
    for z in (edges.cplx_of(None, 1.0), edges.cplx_of(1.0, None)):
        ok(outcome(joined.FUNCTIONS[name], ("x", RVector("complex", [z])), *digits)[0] == "NotSupported", (name, "one missing part", z))
half = RVector("complex", [edges.cplx_of(None, 1.0)])
for op, one in (("/", 0.0), ("^", 1.0)):                     # P31: by parts, and x itself
    for b in (dbl([one]), RVector("complex", [complex(one)])):
        v = OPERATORS[op](Session(), None, [(None, half), (None, b)]).data[0]
        ok(edges.cplx_parts(v) == (None, math.inf if op == "/" else 1.0), ("one missing part", op, b.data, v))
for base in (dbl([0.0]), RVector("complex", [0j]), dbl([math.inf]), RVector("complex", [complex(1, -math.inf)])):
    ok(outcome(OPERATORS["^"], (None, base), (None, half))[0] == "NotSupported", ("one missing part", "^", base.data))
for k in (65536.0, 65537.0, 1e5, 2147483647.0, 1e300):       # P23: a plain NA to a whole power
    for e, base in itertools.product((k, -k), (None, edges.cplx_of(None, 0.0), "real")):
        a = dbl([None]) if base == "real" else RVector("complex", [1j, base])
        for b in ([dbl([e])] if base != "real" else []) + [RVector("complex", [complex(e)])]:
            v = OPERATORS["^"](Session(), None, [(None, a), (None, b)]).data[-1]
            ok(v is None if k == 65536 else type(v) is complex and v.real != v.real and v.imag != v.imag, ("NA to a whole power", base, e, v))
for size in (*range(60, 171, 5), 163, 164):                  # P26: far from 1 the exact way, never an exception
    for one, two in itertools.product((-size, size), repeat=2):
        z, w = (complex(rnd.uniform(1, 9) * 10.0 ** p, rnd.uniform(1, 9) * 10.0 ** q) for p, q in ((0, 0), (one, two)))
        for got, want in ((edges.complex_quotient(z, w), exactly(z, w)), (edges.complex_quotient(w, z), exactly(w, z)), (edges.complex_power(w, 2 + 0j), exactly(w))):
            ok(repr(got) == repr(want), ("far from 1", z, w))

# what a complex Date can't do yet is refused in a sentence
import _rill
for call in ("diff(x)", "seq(x[1], by = 1, length.out = 3)", "seq(as.Date(0), x[1])", "x - as.Date(Inf)", "difftime(as.Date(0) + complex(real = 1, imaginary = NaN), x)"):
    r = _rill.run_cases([("", 'x <- as.Date(c("2024-03-01", "2024-03-05")) + 1i\nr <- ' + call)])[0]
    ok("doesn't support" in r["stderr"] and "Traceback" not in r["stderr"], ("complex Date", call, r["stderr"]))


def series(start):
    return RVector("double", [1.0, 2.0, 3.0, 4.0], {"tsp": dbl([start, start + 3.0, 1.0]), "class": chr_(["ts"])})


pair = (None, series(1.0)), (None, series(1.0 + 2e-5))       # M112: beyond 1e-5 an error, with a larger ts.eps in between
ok(outcome(OPERATORS["%%"], *pair)[0] == "RError" and outcome(OPERATORS["%%"], *pair, eps=1e-3)[0] == "NotSupported", "ts.eps")
for what in failed[:12]:
    print("FAILED", str(what)[:300])
print("the join: %d of %d pass" % (count - len(failed), count))
