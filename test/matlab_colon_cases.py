"""Tests of lib/_matlab_colon.py (a:d:b): [part [seed [seconds]]]

Parts: fixed, count, single, computed, chains, chains1, ends,
whole, extreme, array; without arguments all of them.
The truth is computed here from the decimals as written, in Fractions/whole
numbers, independently of the module.
"""
import math
import random
import sys
import time
from fractions import Fraction as F

import numpy as np

import _matlab_colon as cr
plan, element, array = cr.plan, cr.element, cr.array


def f32(x):
    with np.errstate(over="ignore"):
        return float(np.float32(x))


def fail(*what):
    raise AssertionError(" ".join(map(str, what)))


def ordered(p, ks, d, single=False):
    """Elements ks (increasing): start at a, monotonic, never past b."""
    last = p.a
    for k in ks:
        x = element(p, k)
        if single:
            x = f32(x)
        if (x < last or x > p.b) if d > 0 else (x > last or x < p.b):
            fail("order", p, k, x)
        last = x


def some(n, rnd):
    if n <= 6:
        return range(n)
    k = rnd.randrange(n - 1)
    return sorted({0, 1, k, k + 1, n - 2, n - 1})


def same(p):
    v = array(p)
    w = np.array([element(p, k) for k in range(p.n)], dtype=float)
    if v.dtype != np.float64 or v.tobytes() != w.tobytes():
        bad = np.flatnonzero(v.view(np.int64) != w.view(np.int64))
        fail("array != element", p, bad[:5])
    return v


def pages():
    """Every printed result found on MathWorks' help pages (design/matlab-ranges.md, 1)."""
    y = same(plan(0, .1, 1))                                    # find
    if np.flatnonzero(y == .3).size or \
            np.flatnonzero(abs(y - .3) < .001).tolist() != [3]:
        fail("find page", y)

    def shows(t, want):
        got = same(plan(*t))
        if ["%.4f" % x for x in got] != ["%.4f" % x for x in want]:
            fail("page", t, got)
        return got
    shows((0, .1, 1), [i / 10 for i in range(11)])              # colon
    shows((10, -2, 0), [10, 8, 6, 4, 2, 0])
    if plan(0, .3, 1).n != 4:
        fail("0:0.3:1")
    if shows((1, -.2, 0), [1, .8, .6, .4, .2, 0])[-1] != 0:     # for
        fail("for page")
    v = shows((0, 1 / 3, 1), [0, 1 / 3, 2 / 3, 1])              # isuniform
    if abs(np.diff(v) - np.diff(v).mean()).max() > 4 * math.ulp(1.0):
        fail("isuniform page")
    shows((1, .2, 2.1), [1, 1.2, 1.4, 1.6, 1.8, 2])    # creating matrices
    shows((-2.5, 1, 2.5), [-2.5, -1.5, -.5, .5, 1.5, 2.5])
    shows((.5, 1, 3.5), [.5, 1.5, 2.5, 3.5])                    # sym.colon


def fixed():
    pages()

    def is_(got, want):
        if list(map(repr, got)) != list(map(repr, want)):
            fail(got, "wanted", want)

    def full(a, d, b, single=False):
        if single:
            a, d, b = f32(a), f32(d), f32(b)
        return same(plan(a, d, b, single)).tolist()

    def way(a, d, n, b):
        return [a + k * d for k in range(n)] + [b]

    is_(full(0, .1, .5), way(0.0, .1, 5, .5))
    is_(full(0, .1, 1), way(0.0, .1, 10, 1.0))
    is_(full(0, .1, .3), [0.0, .1, .2, .3])
    is_(full(1, -.1, 0), way(1.0, -.1, 10, 0.0))
    is_(full(0, -.1, -.3), [0.0, -.1, -.2, -.3])
    is_(full(-1, .1, 1), way(-1.0, .1, 20, 1.0))
    if element(plan(-1, .1, 1), 10) != 0:
        fail("-1:0.1:1 misses 0")
    is_(full(0, .1, .55), way(0.0, .1, 5, 5 * .1))
    is_(full(100, .1, 100.3), way(100.0, .1, 3, 100.3))
    is_(full(0, 1, 5), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0])
    is_(full(0, 2, 5.5), [0.0, 2.0, 4.0])
    is_(full(3, 1, 3), [3.0])
    is_(full(.3, .1, .3), [.3])
    for a, d, b, n in ((0, .1, 1, 11), (0, .1, .3, 4), (1, -.1, 0, 11),
                       (100, .1, 100.3, 4), (0, .01, 1, 101)):
        if len(full(a, d, b, True)) != n:
            fail("single", a, d, b)
    # Ends plainly before the next element, all numbers stored exactly.
    for a, d, b, n in ((1e6, 1.5, 1000001.375, 1), (1e6, 1.5, 1000001.4375, 1),
                       (1e6, 1.5, 1000001.5, 2), (1000000.5, 1.5, 1000001.9375, 1),
                       (-1e6, -1.5, -1000001.375, 1), (1e6, 1.7, 1000001.5, 1),
                       (0, .25, .9999, 4), (0, .1, .9999, 10)):
        if len(full(a, d, b, True)) != n:
            fail("single end", a, d, b, "wanted", n)
    if full(1e15, 1.5, 1e15 + 1.375) != [1e15]:
        fail("double end")
    # Ends and steps that were computed.
    is_(full(0, .1, .7 - .4), [0.0, .1, .2, .7 - .4])
    is_(full(0, .1, .1 + .2), [0.0, .1, .2, .1 + .2])
    is_(full(0, .1, .7 - .6), [0.0, .7 - .6])
    for a, d, b, n in ((0, .02, 1 - .9, 6), (0, 3 * .1, .9, 4),
                       (0, .1 + .2, 3, 11), (0, 1.1 - 1, 1, 11),
                       (1, .9 - 1, 0, 11), (0, .1, 3 * .1, 4),
                       (.1 + .2, .1, 1, 8), (.1, (.7 - .1) / 7, .7, 8),
                       # Short decimals and whole steps: the strict rule.
                       (0, .1, .999999999999999, 10), (0, 1, 4.35 * 100, 435),
                       (0, .1, 1 - 1e-14, 10), (0, .1, .3 - 1e-15, 3)):
        if len(full(a, d, b)) != n:
            fail("computed", a, d, b, plan(a, d, b).n, "wanted", n)
    # The page's own examples.
    if plan(0, .3, 1).n != 4 or plan(1, .2, 2.1).n != 6:
        fail("page examples")
    inf, nan = math.inf, math.nan
    for t in ((1, 1, 0), (0, -1, 1), (0, 0, 1), (nan, 0, 1), (5, 1, -inf),
              (inf, 1, 5), (-inf, -1, 5), (0, 0, inf)):
        if plan(*t).n or array(plan(*t)).shape != (0,):
            fail("should be empty", t)
    is_(full(1, inf, 5), [1.0])
    is_(full(5, -inf, 1), [5.0])
    for t in ((nan, 1, 2), (1, nan, 2), (1, 1, nan), (inf, 1, inf),
              (0, inf, inf)):
        try:
            plan(*t)
        except ValueError as e:
            if str(e) == cr.TOO_LARGE:
                fail(t, e)
        else:
            fail("no error", t)
    for t in ((0, 1, inf), (0, -1, -inf), (-inf, 1, 0), (-inf, 1, inf)):
        try:
            plan(*t)
        except ValueError as e:
            if str(e) != cr.TOO_LARGE:
                fail(t, e)
        else:
            fail("no error", t)
    try:
        array(plan(0, 1e-300, 1e300))
    except ValueError as e:
        if str(e) != cr.TOO_LARGE:
            fail(e)
    else:
        fail("no error for a huge array")
    # Ends whose difference overflows; whole numbers near 2**53; -0.
    big = sys.float_info.max
    is_(full(-big, big, big), [-big, 0.0, big])
    is_(full(big, -big / 2, -big), [big, big / 2, 0.0, -big / 2, -big])
    t = 2.0 ** 53
    is_(full(t - 7, 7, t - 1), [t - 7])
    is_(full(t - 14, 7, t), [t - 14, t - 7, t])
    is_(full(-0.0, 1, 1), [-0.0, 1.0])
    is_(full(-1, .5, 0), [-1.0, -.5, 0.0])
    return 1


def decimals(rnd, digits):
    """Whole numbers i, j, m and a power e: the range i:j:m in units 10**e,
    every number of it, one more element included, below 10**digits."""
    while True:
        size = 10 ** rnd.randint(1, digits)
        i = rnd.choice((0, rnd.randrange(-size, size + 1)))
        kind = rnd.random()
        if kind < .5:
            j = rnd.choice((1, 2, 5, 10, 25, 3, 7))
            n = int(10 ** rnd.uniform(0, digits))
        else:
            n = int(10 ** rnd.uniform(0, min(digits, 6)))
            j = rnd.randint(1, max(1, 2 * size // (n + 1)))
        off = rnd.choice((0, 0, 0, 1, j - 1, rnd.randrange(j))) % j
        if rnd.random() < .5:
            j, off = -j, -off
        m = i + n * j + off
        if max(abs(i), abs(m), abs(j), abs(i + (n + 1) * j)) < 10 ** digits:
            return i, j, m, n + 1


def text(i, e):
    return float("%de%d" % (i, e))


def count(rnd, stop, single=False):
    """All decimals of up to 15 (single: 6) digits: the count must be exact."""
    digits, low, high = (6, -30, 30) if single else (15, -280, 290)
    done = 0
    while done & 255 or time.time() < stop:
        done += 1
        i, j, m, n = decimals(rnd, digits)
        e = rnd.randint(-digits, 3) if rnd.random() < .8 else \
            rnd.randint(low, high)
        a, d, b = text(i, e), text(j, e), text(m, e)
        if single:
            a, d, b = f32(a), f32(d), f32(b)
        p = plan(a, d, b, single)
        if p.n != n:
            fail("count", (i, j, m), "e%d" % e, "got", p.n, "wanted", n)
        if element(p, 0) != a:
            fail("start", p)
        if done % 4 == 0:
            ordered(p, some(n, rnd), d, single)
            k = rnd.randrange(n)
            x = element(p, k)
            if not single and 0 <= e and e + digits <= 15 and x != (i + k * j) * 10 ** e:
                fail("whole", p, k)
            # Near the decimal meant: a and d as stored, and two roundings.
            want = F(i + k * j) * F(10) ** e
            u = F(1, 2 ** (24 if single else 53))
            near = u * (abs(F(a)) + k * abs(F(d))) + F(1, 2 ** 53) * (
                k * abs(F(d)) + abs(F(x))) + u * abs(F(b)) * 4 * (k == n - 1)
            if abs(F(x) - want) > near * F(33, 32):
                fail("accuracy", (i, j, m), e, k, x)
    return done


def computed(rnd, stop):
    """Steps computed as (b-a)/n: n+1 elements, the last one b."""
    done = 0
    while done & 255 or time.time() < stop:
        done += 1
        a = rnd.choice((rnd.uniform(-1, 1), rnd.randint(-9, 9),
                        rnd.randint(-999, 999) / 100))
        a, b = float(a), rnd.uniform(-1, 1) * 10 ** rnd.randint(-2, 3)
        if rnd.random() < .3:
            b = float(round(b))
        n = int(10 ** rnd.uniform(0, 6))
        d = (b - a) / n
        if d == 0 or d == int(d):
            continue
        p = plan(a, d, b)
        if p.n != n + 1 or element(p, n) != b:
            fail("computed step", a, d, b, "got", p.n, "wanted", n + 1)
    return done


def short(v, single=False):
    return f32(float("%.5e" % v)) == v if single else float("%.14e" % v) == v


def chain(rnd, v, k, size, to):
    """The Fraction v by k operations + - * /, each rounded with `to`, from
    numbers rounded once; what is added or subtracted is at most `size`."""
    if k == 0:
        return to(v)
    k1 = rnd.randrange(k)
    k2 = k - 1 - k1
    if rnd.random() < .6:
        # x + y = v or x - y = v with |x|, |y| <= size
        x = F(rnd.randint(-1000, 1000), 1000) * size
        if abs(v - x) > size or x in (0, v):
            x = v / 2 if rnd.random() < .5 else (v + size * (1 if v > 0 else -1)) / 2
        y = v - x
        if x == 0 or y == 0:
            return to(v)
        s = chain(rnd, x, k1, size, to)
        if rnd.random() < .5:
            return to(s + chain(rnd, y, k2, size, to))
        return to(s - chain(rnd, -y, k2, size, to))
    y = F(rnd.choice((2, 3, 7, 10, 100, F(1, 10), F(3, 10), F(7, 5))))
    if rnd.random() < .5:
        x = v / y
        return to(chain(rnd, x, k1, size / y, to)
                  * chain(rnd, y, k2, size * y / abs(v), to))
    x = v * y
    return to(chain(rnd, x, k1, size * y, to)
              / chain(rnd, y, k2, size * y / abs(v), to))


def chains(rnd, stop, single=False):
    """a, d, b each by 0 to 3 operations on sizes up to twice the result
    (design/matlab-ranges.md, 2.7); the exact fractions tell the count."""
    u = F(1, 2 ** (24 if single else 53))
    done = skipped = 0

    def to(x):
        return f32(float(x)) if single else float(x)

    while done & 255 or time.time() < stop:
        A = F(rnd.randint(-999, 999), 10 ** rnd.randint(0, 3)) \
            if rnd.random() < .6 else F(0)
        D = F(rnd.randint(1, 999), 10 ** rnd.randint(1, 4)) \
            * rnd.choice((1, 1, -1, F(1, 3)))
        N = int(10 ** rnd.uniform(0, 3 if single else 6))
        on = rnd.random() < .7
        B = A + (N if on else N + F(rnd.randint(5, 95), 100)) * D
        room = 64 * u * max(abs(A), abs(B), abs(D))
        if D.denominator == 1 or B == 0 or 20 * room > abs(D):
            continue
        a, d, b = (chain(rnd, v, rnd.randint(0, 3) if v else 0, 2 * abs(v), to)
                   for v in (A, D, B))
        done += 1
        # The errors must be within the bound derived in the notes ...
        for v, V in ((a, A), (d, D), (b, B)):
            if abs(F(v) - V) > F(29, 2) * u * abs(V):
                fail("error bound", v, V)
        # ... and a wrong number that looks like a short decimal is taken for
        # one: documented, not counted.
        if any(short(v, single) and v != to(V)
               for v, V in ((a, A), (d, D), (b, B))):
            skipped += 1
            continue
        # An end short by over |d|/10**4 counts as short on purpose.
        if abs(F(a) + N * F(d) - F(b)) * 10 ** 4 > abs(F(d)):
            skipped += 1
            continue
        p = plan(a, d, b, single)
        if p.n != N + 1:
            fail("chain", a, d, b, "got", p.n, "wanted", N + 1)
        if done % 4 == 0:
            ordered(p, some(p.n, rnd), d, single)
    print("   (%d skipped: a computed number that looks short, or a gap over |d|/10^4)" % skipped)
    return done


def rule(a, d, b, single):
    """The count by design/matlab-ranges.md, 2, written again in Fractions."""
    bits, low = (24, -149) if single else (53, -1074)
    u = F(1, 2 ** bits)
    fa, fd, fb = F(a), F(d), F(b)

    def errors(v):
        v = abs(v)
        if v == math.floor(v) and v <= 2.0 ** bits:
            return F(0), F(0), True
        half = F(2) ** max(math.frexp(v)[1] - bits, low) / 2
        if v >= (2.0 ** -126 if single else 2.0 ** -1022) and short(v, single):
            if F("%.5e" % v if single else "%.14e" % v) == F(v):
                half = F(0)
            return half, half, True
        return half, max(half, 16 * u * F(v) + F(1, 2 ** 1075)), False

    (ha, ea, sa), (hd, ed, sd), (hb, eb, sb) = map(errors, (a, d, b))
    if hd == 0 and all(v == math.floor(v) for v in (a, d, b)):
        ha, ea = (ha, ea) if sa else (F(0), F(0))
        hb, eb = (hb, eb) if sb else (F(0), F(0))
    q = (fb - fa) / fd
    n = math.floor(q)
    past = (n + 1 - q) * abs(fd)
    if q == n or 2 * past >= abs(fd):
        return n + 1
    s = b - a
    if single:
        s = f32(s)
    s = abs(F(s) - (fb - fa)) if hd and math.isfinite(s) else F(0)
    close = past <= abs(fd) / 10 ** 4
    short3 = sa and sd and sb
    whole = d == math.floor(d) and abs(d) <= 2.0 ** bits
    if past <= max(ha + hb, s) + (n + 1) * hd and (hd or short3 or close):
        return n + 2
    if close and not short3 and not whole and \
            past <= max(ea + eb, s) + (n + 1) * ed:
        return n + 2
    return n + 1


def ends(rnd, stop):
    """a, d exact, b any number near an element: the count is that of
    fix((b-a)/d), unless b is within |d|/10**4 or is the nearest float; and
    whole numbers as the integer classes hold them, up to 2**53."""
    done = 0
    while done & 255 or time.time() < stop:
        done += 1
        single = rnd.random() < .6
        bits = 24 if single else 53
        sign = rnd.choice((1, -1))
        if rnd.random() < .3:
            top = rnd.choice((2 ** 7, 2 ** 15, 2 ** 23, 2 ** 31, 2 ** bits))
            top = min(top, 2 ** bits) - 1
            i, m = rnd.randint(-top, top), rnd.randint(-top, top)
            j = rnd.randint(1, max(1, int(10 ** rnd.uniform(0, 6)))) * sign
            want = max((m - i) // j + 1, 0)
            p = plan(i, j, m, single)
            if p.n != want:
                fail("whole", i, j, m, p.n, want)
            if want and element(p, want - 1) != i + (want - 1) * j:
                fail("whole element", i, j, m)
            if 0 < want <= 100 and \
                    same(p).tolist() != list(range(i, m + sign, j)):
                fail("whole array", i, j, m)
            continue
        a = float(rnd.randint(-10 ** rnd.randint(0, 6), 10 ** 6))
        if not single:
            a *= 10 ** rnd.randint(0, 9)
        d = rnd.choice((.5, .25, 1.5, 2.5, .75, .125, 3.0, 1.0)) * sign
        n = int(10 ** rnd.uniform(0, 4))
        b = F(a) + n * F(d) - F(d) * F(rnd.choice(
            (0, 1, 10, 100, rnd.randint(1, 499))), 1000)
        b = f32(float(b)) if single else float(b)
        q = (F(b) - F(a)) / F(d)
        if q < 0:
            continue
        p = plan(a, d, b, single)
        m = math.floor(q)
        past = (m + 1 - q) * abs(F(d))
        if p.n not in (m + 1, m + 2):
            fail("ends", a, d, b, p.n)
        near = F(float(np.spacing(np.float32(abs(b))))) / 2 if single \
            else F(math.ulp(b)) / 2
        if p.n == m + 2 and past > near and past * 10 ** 4 > abs(F(d)):
            fail("past a plain end", a, d, b)
        ordered(p, some(p.n, rnd), d, single)
    return done


def once(x, single):
    """The whole number x rounded once, by comparing the neighbours exactly."""
    y = f32(float(x)) if single else float(x)
    if abs(x) <= 2 ** 24:
        return y
    if not single:
        return y
    c = [float(v) for v in (np.nextafter(np.float32(y), np.float32(-np.inf)),
                            np.float32(y),
                            np.nextafter(np.float32(y), np.float32(np.inf)))]
    c = [v for v in c if math.isfinite(v)]
    near = min(abs(int(v) - x) for v in c)
    c = [v for v in c if abs(int(v) - x) == near]
    if len(c) == 2:                 # a tie: the even one
        c = [v for v in c if int(math.frexp(v)[0] * 2 ** 24) % 2 == 0]
    return c[0]


def whole_range(a, d, b, single, rnd=None):
    """Compare a whole range with whole numbers; False if some end or step is
    a short decimal not stored exactly, or the step isn't known exactly."""
    bits = 24 if single else 53
    i, j, m = int(a), int(d), int(b)
    for v in (a, b, d):
        written = short(v, single) and v != 0
        exact = written and F("%.5e" % v if single else "%.14e" % v) == F(v)
        if abs(v) > 2.0 ** bits and (written != exact or v == d and not exact):
            return False
    p = plan(a, d, b, single)
    n = max((m - i) // j + 1, 0)
    if p.n != n:
        fail("whole count", i, j, m, single, p.n, n)
    ks = range(n) if n <= 60 else sorted(
        set(some(n, rnd or random)) | {n // 2, n // 2 + 1, n - 3})
    v = same(p) if n <= 3000 else None
    for k in ks:
        want = once(i + k * j, single)
        got = [element(p, k)] + ([] if v is None else [float(v[k])])
        for x in got:
            if (f32(x) if single else x) != want:
                fail("whole value", i, j, m, single, "k", k, x, want)
    return True


def whole(rnd, stop):
    """Whole ranges near 2**53 and 2**24 and far above, against integers."""
    t = 2 ** 53
    if same(plan(-9007199254740991, 3002399751580331, 3)).tolist() != \
            [-9007199254740991.0, -6004799503160660.0, -3002399751580329.0, 2.0]:
        fail("the reported range")
    for a, d, b in ((-t + 1, 3002399751580331, 3), (t - 1, -3002399751580331, -3),
                    (-t, t - 1, t), (-t, 1, -t + 9), (t, 2, t + 20),
                    (2 ** 60, 3, 2 ** 60 + 1024), (-2 ** 62, 2 ** 53 - 1, 2 ** 62),
                    (0, 2 ** 53 - 1, 2 ** 70), (1, 3, 2 ** 53 + 4)):
        if not whole_range(float(a), float(d), float(b), False):
            if d != 2 ** 53 - 1:
                fail("not compared", a, d, b)
    done = compared = 0
    while done & 255 or time.time() < stop:
        done += 1
        single = rnd.random() < .5
        bits = 24 if single else 53
        to = (lambda x: f32(float(x))) if single else float
        c = rnd.random()
        if c < .4:                  # k*d within a few units of the limit
            n = rnd.randint(1, 40)
            lim = 2 ** rnd.choice((bits, bits, bits + 1, 53))
            d = (lim + rnd.randint(-3, 3 * n)) // n
            a = -rnd.randint(lim // 2 - 9, lim) \
                + rnd.randint(0, 3)
            b = a + n * d + rnd.randint(0, 3)
        elif c < .7:                # around 2**bits and up to 2**(bits+12)
            s = 2 ** (bits + rnd.randint(-1, 12))
            a = rnd.choice((-1, 1)) * (s + rnd.randint(-999, 999))
            d = rnd.randint(1, 10 ** rnd.randint(1, 7))
            b = a + rnd.randint(0, 2000) * d + rnd.randint(-5, 5)
        else:                       # any size
            a, b = (rnd.choice((-1, 1)) * int(2 ** rnd.uniform(0, 120))
                    for _ in "ab")
            d = max(1, min(abs(b - a) // rnd.randint(1, 99), 2 ** bits)) \
                if rnd.random() < .5 else rnd.randint(1, 2 ** bits)
        if rnd.random() < .5:
            a, d, b = -a, -d, -b
        a, d, b = to(a), to(d), to(b)
        if d == 0:
            continue
        compared += whole_range(a, d, b, single, rnd)
    print("   (%d of them compared)" % compared)
    return done


def extreme(rnd, stop):
    """Any bit patterns: subnormals, overflowing spans, tiny and huge steps.
    The count may differ from the exact one of the doubles by the one element
    at b only, and only within the documented tolerance."""
    top = sys.float_info.max
    done = 0

    def num():
        c = rnd.random()
        if c < .2:
            return rnd.choice((-1, 1)) * rnd.randrange(1, 2000) * 5e-324
        if c < .4:
            return rnd.uniform(-1, 1) * top
        if c < .5:
            return rnd.choice((0.0, top, -top, 5e-324, 2.0 ** 53, 1.0))
        return math.ldexp(rnd.uniform(-1, 1), rnd.randint(-1070, 1023))

    while done & 255 or time.time() < stop:
        a, b = num(), num()
        if rnd.random() < .3:
            b = a
            for _ in range(rnd.randint(0, 9)):
                b = math.nextafter(b, top)
        d = num()
        if rnd.random() < .5:
            d = (b / 2 - a / 2) / rnd.randint(1, 50)
        if rnd.random() < .5:
            d = math.copysign(d, b - a)
        done += 1
        p = plan(a, d, b)
        if d == 0 or (b - a) * d < 0 or (a < b) != (d > 0) and a != b:
            if p.n:
                fail("not empty", a, d, b)
            continue
        if p.n != rule(a, d, b, False):
            fail("count", a, d, b, p.n)
        a1, d1, b1 = f32(a), f32(d), f32(b)
        if d1 and all(map(math.isfinite, (a1, d1, b1))) and \
                (b1 - a1) * d1 > 0:
            p1 = plan(a1, d1, b1, True)
            if p1.n != rule(a1, d1, b1, True):
                fail("count in single", a1, d1, b1, p1.n)
            ordered(p1, some(p1.n, rnd), d1, True)
        ordered(p, some(p.n, rnd), d)
        if p.n <= 200:
            same(p)
    return done


def arrays(rnd, stop):
    """array == element, whole vectors, block borders included; ordering."""
    done = 0
    while time.time() < stop:
        done += 1
        n = int(10 ** rnd.uniform(0, 5.1 if done % 20 == 0 else 3))
        c = rnd.random()
        if c < .3:
            e = rnd.randint(-8, 2)
            i, j = rnd.randint(-10 ** 6, 10 ** 6), rnd.randint(1, 99)
            a, d, b = text(i, e), text(j, e), text(i + n * j, e)
        elif c < .5:                # ties: steps below the spacing
            a = 2.0 ** 52 + rnd.randrange(100)
            d = rnd.choice((.5, .25, .75, 1.5, .1))
            b = a + n * d
        elif c < .6:
            a, d = 0.0, rnd.uniform(0, 1)
            b = n * d + d / 3
        elif c < .7:
            a, d = float(rnd.randint(-99, 99)), float(rnd.randint(1, 9))
            b = a + n * d
        else:
            s = rnd.choice((0, 0, 1000, -1000, -1060))
            a = math.ldexp(rnd.uniform(-1, 1), s)
            d = math.ldexp(rnd.uniform(0, 1) / n, s)
            b = a + n * d + rnd.choice((0, d / 2))
        if rnd.random() < .5:
            a, d, b = -a, -d, -b
        p = plan(a, d, b)
        v = same(p)
        if p.n > 1:
            w = np.diff(v) * math.copysign(1, d)
            if w.min() < 0 or (v[-1] > b if d > 0 else v[-1] < b) or v[0] != a:
                fail("order", p)
    return done


PARTS = {
    "fixed": lambda r, s: fixed(),
    "count": count,
    "single": lambda r, s: count(r, s, True),
    "computed": computed,
    "chains": chains,
    "chains1": lambda r, s: chains(r, s, True),
    "ends": ends,
    "whole": whole,
    "extreme": extreme,
    "array": arrays,
}

if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    seed = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 4.5
    for name in PARTS if which == "all" else [which]:
        t = time.time()
        got = PARTS[name](random.Random(seed), t + seconds)
        print("%-9s seed %d: %d cases ok, %.1f s"
              % (name, seed, got, time.time() - t), flush=True)
