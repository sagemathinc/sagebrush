# Written from the documents complexfield.md and log.md, exact fractions and printed answers of Sage 10.10.
"""python3 rounding.py FOLDER [TEST ...]: the tests (default: all) of the two modules in FOLDER. Prints for each the number of cases and of failures."""
import os, sys, time, random
from fractions import Fraction as Q
from math import isqrt
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, sys.argv[1]))
import _sage_complex as C, _sage_log as L
del sys.path[0]                                                # (the folder has modules named as Python's own: decimal)

BIG = C.EMAX
PREC = 2, 3, 5, 24, 53, 100
Z0 = 1, 0, 0
total = bad = 0


def report(name, cases, fails):
    global total, bad
    total += cases
    bad += len(fails)
    print('%-58s %7d cases %6d wrong %s' % (name, cases, len(fails), 'e.g. %.150s' % (fails[0],) if fails else ''), flush=True)


# ---------------------------------------------------------------- the second method: exact fractions, one decision

def two(k):
    return Q(1 << k) if k >= 0 else Q(1, 1 << -k)


def once(v, S, p):
    """v*2^S (v a Fraction) rounded once, range included. S may be huge."""
    if not v:
        return Z0
    s = 1 if v > 0 else -1
    v = abs(v)
    k = v.numerator.bit_length() - v.denominator.bit_length() + 1
    while v < two(k - 1):
        k -= 1
    while v >= two(k):
        k += 1
    if k + S < -C.EMAX:                                            # below the smallest number m: m or 0, m/2 goes to 0
        return (s, 1, -C.EMAX - 1) if k + S == -C.EMAX - 1 and v > two(k - 1) else (s, 0, 0)
    w = v * two(p - k)
    q = w.numerator // w.denominator
    r = w - q
    if r > Q(1, 2) or r == Q(1, 2) and q & 1:
        q += 1
    if q == 1 << p:
        k += 1
        q >>= 1
    return (C.INF if s > 0 else C.NINF) if k + S > C.EMAX else (s, q, S + k - p)


def root(v, p):
    """sqrt(v) with a sticky bit, as a Fraction: on the same side of every breakpoint."""
    K = 4 * p + 80 + 2 * max(0, v.denominator.bit_length())
    n = v * two(2 * K)
    q = isqrt(n.numerator // n.denominator)
    return Q(q) / two(K) if q * q == n else (q + Q(1, 2)) / two(K)


def same(a, b):
    if isinstance(a, str) or isinstance(b, str):
        return a == b
    if not a[1] or not b[1]:
        return not a[1] and not b[1]
    d = a[2] - b[2]
    return a[0] == b[0] and (a[1] << d == b[1] if d >= 0 else a[1] == b[1] << -d)


def val(x, S=0):
    return x[0] * x[1] * two(x[2] - S) if x[1] else Q(0)


R = random.Random(20261226)


def num(p, E):
    """A random number of p bits 0.1... 2^E; near a power of 2 half of the time."""
    t = R.random()
    m = R.getrandbits(p) | 1 << p - 1
    if t < .25:
        m = (1 << p - 1) + min(R.randrange(3), (1 << p - 1) - 1)
    elif t < .5:
        m = (1 << p) - 1 - min(R.randrange(3), (1 << p - 1) - 1)
    return R.choice((1, -1)), m, E - p


def bottom_and_top():
    for p in PREC:
        for where, H in (('bottom', -BIG - 1), ('top', BIG)):
            fails = []
            n = 0

            def check(name, args, got, want):
                nonlocal n
                n += 1
                if not all(same(a, b) for a, b in zip(got, want)):
                    fails.append((name, args, got, want))
            for i in range(400):
                # products: exponents that add up to H, each about H/2, or one of them near the limit
                A = R.choice((H // 2, H // 2 + 1000, H + 9 if H < 0 else H - 9))
                B = H - A
                d = lambda: R.randint(-3, 3)
                clip = lambda E: max(-BIG, min(BIG, E))
                nn = lambda E: num(p, clip(E + d()))
                z, w = (nn(A), nn(A)), (nn(B), nn(B))
                if i % 3 == 0:
                    z = z[0], Z0
                if i % 5 == 0:
                    w = w[0], Z0
                a, b, c, e = val(z[0], A), val(z[1], A), val(w[0], B), val(w[1], B)
                check('mul', (z, w, p), C.mul(z, w, p), (once(a * c - b * e, A + B, p), once(a * e + b * c, A + B, p)))
                # quotients z/w with w of size 2^-B
                w = nn(-B), Z0 if i % 5 == 0 else nn(-B)
                c, e = val(w[0], -B), val(w[1], -B)
                D = c * c + e * e
                check('div', (z, w, p), C.div(z, w, p), (once((a * c + b * e) / D, A + B, p), once((b * c - a * e) / D, A + B, p)))
                # squares, norm
                h = H // 2 + R.randint(0, 1)
                z = nn(h), nn(h) if i % 3 else Z0
                a, b = val(z[0], h), val(z[1], h)
                check('square', (z, p), C.power_int(z, 2, p), (once(a * a - b * b, 2 * h, p), once(2 * a * b, 2 * h, p)))
                check('norm', (z, p), (C.norm(z, p),), (once(a * a + b * b, 2 * h, p),))
                # 1/z, abs, cube
                z = nn(-H), nn(-H) if i % 3 else Z0
                a, b = val(z[0], -H), val(z[1], -H)
                D = a * a + b * b
                check('inv', (z, p), C.inv(z, p), (once(a / D, H, p), once(-b / D, H, p)))
                check('abs', (z, p), (C.absolute(z, p),), (once(root(D, p), -H, p),))
                h = H // 3 + R.randint(0, 1)
                z = nn(h), nn(h)
                a, b = val(z[0], h), val(z[1], h)
                check('cube', (z, p), C.power_int(z, 3, p),
                      (once(a ** 3 - 3 * a * b * b, 3 * h, p), once(3 * a * a * b - b ** 3, 3 * h, p)))
                # operands longer than p, and conversions
                x = num(p + R.randint(1, 60), clip(H + d()))
                y = num(p + R.randint(1, 60), clip(H + d()))
                check('round', (x, p), (C.round_real(x, p),), (once(val(x, H), H, p),))
                check('add', (x, y, p), (C.add((x, y), (y, x), p)[0],), (once(val(x, H) + val(y, H), H, p),))
                # an enclosure
                t = val(x, H)
                mid = 2 * int(t * two(p + 80)) + 1                     # no tie: the loop ends
                check('enclosure', (x, p), (C.from_enclosure(lambda W: (mid << W, 1, W + p + 81 - H), p),),
                      (once(Q(mid), H - p - 81, p),))
                # square roots of numbers near the limit, both parts
                z = nn(H + (H & 1)), Z0
                a = val(z[0], H + (H & 1))
                r = once(root(abs(a), p), (H + (H & 1)) // 2, p)
                check('sqrt', (z, p), C.sqrt(z, p), (r, Z0) if a > 0 else (Z0, r))
            report('A exact fractions, %s of the range, p = %d' % (where, p), n, fails)


def sage_lines():
    """Printed by Sage 10.10 (q1.sage): products and quotients around m/2 for six precisions."""
    m = 1, 1, -BIG - 1
    fails = []
    n = 0
    for p in PREC:
        u = 1, (1 << p - 1) + 1, 1 - p                             # 1 + 2^(1-p)
        v = 1, (1 << p) - 1, -p - 1                                # (1 - 2^-p)/2
        mu = 1, u[1], u[2] - BIG - 1
        for got, want in ((C.mul((mu, Z0), (v, Z0), p), m), (C.mul((mu, Z0), ((1, 1, -1), Z0), p), m),
                          (C.div((mu, Z0), ((1, 1, 1), Z0), p), m), (C.mul((m, Z0), (v, Z0), p), Z0),
                          (C.mul((m, Z0), ((1, 1, -1), Z0), p), Z0)):
            n += 1
            if not same(got[0], want):
                fails.append((p, got[0], want))
    report('A lines printed by Sage', n, fails)


# ---------------------------------------------------------------- all functions, with a small range: every number is a fraction

FUN = ('exp sin cos tan cot sec csc sinh cosh tanh coth sech csch arcsin arccos arctan arccot arcsec arccsc arcsinh arccosh '
       'arctanh arccoth arcsech arccsch log arg sqrt inv absolute norm').split()


def value(f, z, *more):
    """The parts at 700 bits with the full range."""
    C.EMAX, keep = BIG, C.EMAX
    try:
        r = f(z, *more)
    finally:
        C.EMAX = keep
    return r if isinstance(r[0], tuple) or isinstance(r[0], str) and len(r) == 2 else (r,)


def compare(f, z, p, more=()):
    ref = value(f, z, *more, 700)
    got = f(z, *more, p)
    if not (isinstance(got, tuple) and len(got) == 2):
        got = got,
    want = [r if isinstance(r, str) else once(val(r, r[2]), r[2], p) for r in ref]
    if all(same(a, b) for a, b in zip(got, want)):
        return None
    return f.__name__, z, more, p, got, want


def small_range():
    try:
        for p, E in ((1, 5), (2, 5), (3, 3)):
            C.EMAX = E
            X = [(1, m, e - p) for m in range(1 << p - 1, 1 << p) for e in range(-E, E + 1)] + [Z0]
            for part in (FUN[:13], FUN[13:]):
                fails = []
                n = 0
                for name in part:
                    f = getattr(C, name)
                    for x in X:
                        for y in X:
                            for s in (1, -1):
                                n += 1
                                r = compare(f, ((s * x[0], x[1], x[2]), y), p)
                                if r:
                                    fails.append(r)
                report('A exhaustive, |E| <= %d, p = %d, %s...%s' % (E, p, part[0], part[-1]), n, fails)
        # at p = 5 ... 100: arguments whose image is next to m/2
        for p in PREC[2:]:
            fails = []
            n = 0
            for i in range(60 if p < 53 else 30):
                C.EMAX = R.randint(20, 60)
                near = lambda E: num(p, max(-C.EMAX, min(C.EMAX, E)))
                for name in FUN:
                    a, b = R.choice(((0, -C.EMAX), (1, -C.EMAX), (2, -C.EMAX), (-C.EMAX // 2, -C.EMAX // 2), (C.EMAX, 0),
                                     (C.EMAX, C.EMAX), (C.EMAX // 2, -C.EMAX // 2), (4, 0), (5, 5), (0, C.EMAX), (-C.EMAX, 0)))
                    if name in FUN[:13]:
                        a, b = min(a, 6), min(b, 6)
                    z = near(a + R.randint(-1, 1)), near(b + R.randint(-1, 1))
                    if R.random() < .5:
                        z = (z[0][0], 1, a - 1), z[1]
                    if R.random() < .5:
                        z = z[0], (z[1][0], 1, max(b, -C.EMAX) - 1)
                    n += 1
                    r = compare(getattr(C, name), z, p)
                    if r:
                        fails.append(r)
            report('A all functions, |E| <= 20..60, p = %d' % p, n, fails)
        # the neighbours of the argument where a part crosses m/2, found by bisection
        for p in PREC[2:]:
            fails = []
            n = 0
            for name in FUN + ['r(1, 3)', 'r(-5, 2)', 'r(3, 1)', 'r(-1, 7)']:
                more = eval(name[1:]) if name[1] == '(' else ()
                f = getattr(C, name) if not more else C.power_ratio
                for k in range(24):
                    C.EMAX = E = R.randint(20, 60)
                    half = two(-E - 2)
                    if k % 2:
                        fix = 1, 1, R.choice((-E - 1, -E, 3 - E, -E // 2, -E // 2 - 1, E - 1, E - 2))
                    else:
                        fix = num(p, R.choice((-E, -E // 2, 0, E // 2, E)))
                    turn = R.random() < .5
                    if name in FUN[:13] and fix[1].bit_length() + fix[2] > 5:
                        continue
                    arg = lambda i: (1, (1 << p - 1) + i % (1 << p - 1), (i >> p - 1) - E - p)
                    z = lambda i: (fix, arg(i)) if turn else (arg(i), fix)
                    for part in (0, 1):
                        size = lambda i: value(f, z(i), *more, 300)[part]
                        if part and name in ('arg', 'absolute', 'norm'):
                            continue

                        def over(i):
                            t = size(i)
                            return t == C.INF if isinstance(t, str) else abs(val(t)) > half
                        lo, hi = 0, ((E + 5 if name in FUN[:13] else 2 * E + 1) << p - 1) - 1
                        if over(lo) == over(hi):
                            continue
                        up = over(hi)
                        while hi - lo > 1:
                            c = (lo + hi) // 2
                            if over(c) == up:
                                hi = c
                            else:
                                lo = c
                        for i in (lo - 1, lo, hi, hi + 1):
                            if i >= 0:
                                n += 1
                                r = compare(f, z(i), p, more)
                                if r:
                                    fails.append(r)
            report('A beside the crossing of m/2, p = %d' % p, n, fails)
        # powers
        for p in (2, 3, 5, 24):
            fails = []
            n = 0
            for i in range(400):
                C.EMAX = R.randint(20, 40)
                for a, b in ((-3, 2), (5, 3), (-1, 2), (7, 4), (12, 1), (-9, 1), (70, 1), (-65, 1)):
                    h = max(-C.EMAX, min(C.EMAX, -C.EMAX * b // a + R.randint(-1, 1)))
                    z = num(p, h), num(p, h)
                    n += 1
                    r = compare(C.power_ratio, z, p, (a, b))
                    if r:
                        fails.append(r)
            report('A powers next to the bottom, p = %d' % p, n, fails)
    finally:
        C.EMAX = BIG


def traps():
    """m/2 (1 + tiny) with the real range: the first-order term is m/2, the sign of the next one decides."""
    fails = []
    n = 0
    m = -BIG - 1                                                   # exponent of the smallest number
    one, two_, im = (1, 1, 0), (1, 1, 1), (1, 1, m)
    h = 1, 1, m // 2
    up = (1, (1 << 52) + 1, m - 52)
    M, O = im, Z0
    for p in (2, 53, 100):
        for name, z, i, want in (
                ('sqrt', (one, im), 1, O),                         # m/2 (1 - m^2/8)
                ('arg', (two_, im), 0, O),                         # atan(m/2) < m/2
                ('log', (one, h), 0, O),                           # m/2 - m^2/4
                ('log', (two_, im), 1, O),
                ('cos', ((1, 1, m // 2 - 1), h), 1, (-1, 1, m)),   # -xy (1 + (y^2 - x^2)/6), |y| > |x|
                ('cos', (h, (1, 1, m // 2 - 1)), 1, O),
                ('sec', (h, (1, 1, m // 2 - 1)), 1, M),            # xy (1 + 5 (x^2 - y^2)/6)
                ('sec', ((1, 1, m // 2 - 1), h), 1, O),
                ('cosh', (h, (1, 1, m // 2 - 1)), 1, M),           # xy (1 + (x^2 - y^2)/6)
                ('cosh', ((1, 1, m // 2 - 1), h), 1, O),
                ('arctanh', (im, one), 0, O),                      # x/(1 + y^2) (1 - ...): tanh(2 Re) = 2x/(2 + x^2)
                ('arctan', (one, im), 1, O)):
            n += 1
            r = getattr(C, name)(z, p)
            r = (r,) if name == 'arg' else r
            if not same(r[i], want):
                fails.append((name, z, p, r[i], want))
    report('A m/2 times (1 + tiny), real range', n, fails)


# ---------------------------------------------------------------- B: log z/log b by a second method (own series, fixed point)

def ln(v, F):
    """log of a Fraction > 0 in units 2^-F: v = 2^k c, log c = 2 atanh((c-1)/(c+1))."""
    k = v.numerator.bit_length() - v.denominator.bit_length()
    c = v / two(k)

    def series(t):
        u = t * t >> F
        s = 0
        j = 1
        while t:
            s += t // j
            t = t * u >> F
            j += 2
        return 2 * s
    fix = lambda a: (a.numerator << F) // a.denominator
    return series(fix((c - 1) / (c + 1))) + (k * series(fix(Q(1, 3))) if k else 0)


def atan(t, F):
    """atan of a Fraction 0 <= t <= 1 in units 2^-F."""
    t = (t.numerator << F) // t.denominator
    one = 1 << F
    for i in range(8):
        t = (t << F) // (one + isqrt((one << F) + t * t))
    u = t * t >> F
    s = 0
    j = 1
    while t:
        s += t // j if j & 2 == 0 else -(t // j)
        t = t * u >> F
        j += 2
    return s << 8


def ang(x, y, F):
    a, b = abs(x), abs(y)
    q = atan(b / a, F) if b <= a else 2 * atan(Q(1), F) - atan(a / b, F)
    if x < 0:
        q = 4 * atan(Q(1), F) - q
    return q if y >= 0 else -q


def quotient(z, b, F, p):
    x, y = val(z[0]), val(z[1])
    c, d = val(b[0]), val(b[1])
    A, T = ln(x * x + y * y, F), 2 * ang(x, y, F)
    B, U = ln(c * c + d * d, F), 2 * ang(c, d, F)
    D = B * B + U * U
    out = []
    for n in (A * B + T * U, T * B - A * U):
        # both logarithms are off by a few thousand units
        assert not n or abs(n).bit_length() > F + p + 30 + max(0, D.bit_length() - 2 * F), 'the second method needs more bits'
        out.append(once(Q(n, D), 0, p))
    return out


def attempt(z, b, p):
    try:
        return L.complex_log_base(z, b, p)
    except NotImplementedError:
        return 'refused', 'refused'


def bases():
    I = lambda n, e=0: (1 if n > 0 else -1, abs(n), e)
    fixed = [                                                      # z, b, the parts printed by Sage at 2048 or 12000 bits
        ((I(2), I(1, -600)), (I(4), I(4, -600)), '0.50000000000000000000000', '2.1723556079858187094385e-543'),
        ((I(4), I(4, -600)), (I(2), I(1, -600)), '2.0000000000000000000000', '-8.6894224319432748377538e-543'),
        ((I(4), I(4, -3000)), (I(2), I(1, -3000)), '2.0000000000000000000000', '-3.3344340340430431727209e-2710'),
        ((I(2), I(-1, -3000)), (I(8), I(1, -3000)), '0.33333333333333333333333', '-2.1173780318377816343983e-904'),
        ((I(1, -600), I(2)), (I(-4), I(1, -600)), '0.50000000000000000000000', '-1.0624863217218743776984e-182'),
        ((I(-8), I(1, -600)), (I(-8), I(2, -600)), '1.0000000000000000000000', '4.4133083709730539361127e-183'),
        ((I(1), I(1, -3000)), (I(1), I(3, -3000)), '0.33333333333333333333333', '2.7095162085192451468240e-904')]
    fails = []
    for z, b, re, im in fixed:
        r = attempt(z, b, 53)
        for t, s in zip(r, (re, im)):
            if isinstance(t, str) or abs(val(t) - Q(s)) > abs(Q(s)) * two(-52):
                fails.append((z, b, t, s))
    report('B lines printed by Sage', 2 * len(fixed), fails)
    fails = []
    n = refused = 0
    for i in range(400):
        p = R.choice(PREC)
        g = R.choice((3, 60, 600) if i % 10 else (1500, 3000))
        # z = a^j, b = a^k in the leading part, tiny (or huge) imaginary parts of both signs
        a, s = R.choice(((2, 0), (3, 0), (3, 0), (5, 0), (1, 3), (1, -5), (-2, 0)))
        j, k = R.randint(1, 3), R.randint(1, 3)
        if p < 24 and a not in (1, 2, -2):
            a = 3
            j = k = 1
        part = lambda j: I(a ** j, s * j)
        tiny = lambda: num(R.choice((1, 2, p)), -g + R.randint(-3, 3))
        z, b = (part(j), tiny()), (part(k), tiny())
        kind = i % 4
        if kind == 1:                                              # t and a multiple of it
            t = tiny()
            z, b = (part(j), t), (part(k), (t[0], t[1] * R.choice((1, 2, 3)), t[2]))
        elif kind == 2:                                            # huge imaginary parts
            t = R.randint(1, 3)
            z, b = (num(p, 1), num(p, g)), (num(p, 0), num(p, g * t))
        elif kind == 3:                                            # a negative base
            b = I(R.choice((-2, -3, -4))), Z0
        if val(z[0]) ** 2 + val(z[1]) ** 2 == 1 or val(b[0]) ** 2 + val(b[1]) ** 2 == 1:
            continue
        r = attempt(z, b, p)
        n += 1
        if (z[0], z[1]) == (b[0], b[1]):
            want = I(1), Z0
        else:
            want = quotient(z, b, 6 * g + 4 * p + 800, p)
        if r[0] == 'refused':
            refused += 1
        if not all(same(a, b) for a, b in zip(r, want)):
            fails.append((z, b, p, r, want))
    report('B random tiny and huge imaginary parts (%d refused)' % refused, n, fails)
    # exact cases
    fails = []
    cases = [((I(3), I(4)), (I(-7), I(24)), Q(1, 2)), ((I(-7), I(24)), (I(3), I(4)), Q(2)), ((Z0, I(2)), (Z0, I(2)), Q(1)),
             ((I(1), I(1)), (Z0, I(2)), Q(1, 2)), ((I(1), Z0), (I(3), I(4)), Q(0)),
             ((I(7), I(1, -40000000)), (I(7), I(1, -40000000)), Q(1)),
             ((I(-7), I(1, -10**12)), (I(-14, -1), I(2, -10**12 - 1)), Q(1))]
    for p in PREC:
        for z, b, q in cases:
            r = attempt(z, b, p)
            if isinstance(r[0], str) or not same(r[0], once(q, 0, p)) or not same(r[1], Z0):
                fails.append((p, str(z)[:60], str(b)[:60], r))
    report('B exact quotients', len(PREC) * len(cases), fails)
    # out of reach: refused, quickly, never a 0
    fails = []
    t0 = time.time()
    for g in (150000, 10 ** 9, 1 << 61):
        r = attempt((I(2), I(1, -g)), (I(4), I(4, -g)), 53)
        if r[0] != 'refused':
            fails.append((g, r))
    report('B out of reach: refused (%.2f s)' % (time.time() - t0), 3, fails)
    fails = []
    t0 = time.time()
    r = attempt((I(2), I(1, -30000)), (I(4), I(4, -30000)), 53)
    # the imaginary part is c t^3 (1 + O(t^2)): Sage's value at t = 2^-600 gives c
    r0 = attempt((I(2), I(1, -600)), (I(4), I(4, -600)), 53)
    if isinstance(r[1], str) or r[1][:2] != r0[1][:2] or r[1][2] - r0[1][2] != -3 * 29400:
        fails.append(r)
    report('B t = 2^-30000 (%.2f s)' % (time.time() - t0), 1, fails)


def gamma():
    """log_gamma at arguments with many bits, next to a zero of log|Gamma(x)|: not a value without right digits."""
    fails = []
    lo, hi = -2458 << 2990, -2456 << 2990                          # units 1/(1000 * 2^2990) are not dyadic: use 2^-3000
    lo, hi = (lo << 10) // 1000, (hi << 10) // 1000
    f = lambda n, p: L.real_log_gamma((-1, -n, -3000), p)[0]
    try:
        s = f(lo, 60)[0]
        while hi - lo > 1:
            c = (lo + hi) // 2
            if f(c, 2)[0] == s:
                lo = c
            else:
                hi = c
        a, b = f(lo, 53), f(lo, 200)
        if not same(a, once(val(b), 0, 53)) or f(lo, 2)[0] == f(hi, 2)[0]:
            fails.append((a, b))
        # log|Gamma| is nearly linear there: the difference of the values at lo and hi is |psi(x)| 2^-3000, psi(-2.457...) = -1.8..
        d = abs(val(f(hi, 200)) - val(b)) * two(3000)
        if not Q(1, 10) < d < 10:
            fails.append(('slope', float(d)))
    except NotImplementedError:
        fails.append('refused')
    report('B log_gamma next to its zero -2.457..., 3000 bits', 1, fails)


for test in (sage_lines, bottom_and_top, traps, small_range, bases, gamma):
    if sys.argv[2:] and test.__name__ not in sys.argv[2:]:
        continue
    test()
print('%d cases, %d wrong' % (total, bad))
sys.exit(1 if bad else 0)
