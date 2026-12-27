"""Tests of lib/_matlab_colon.py (a:d:b): [part [seed [seconds]]]

Parts: fixed, count, single, computed, chains, chains1, extreme, array; without arguments all of them.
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


def fixed():
    def is_(got, want):
        if list(map(repr, got)) != list(map(repr, want)):
            fail(got, "wanted", want)

    def full(a, d, b, single=False):
        if single:
            a, d, b = f32(a), f32(d), f32(b)
        return same(plan(a, d, b, single)).tolist()

    is_(full(0, .1, .5), [0.0, .1, .2, .3, .4, .5])
    is_(full(0, .1, 1), [i / 10 for i in range(11)])
    is_(full(0, .1, .3), [0.0, .1, .2, .3])
    is_(full(1, -.1, 0), [i / 10 for i in range(10, -1, -1)])
    is_(full(0, -.1, -.3), [0.0, -.1, -.2, -.3])
    is_(full(-1, .1, 1), [i / 10 for i in range(-10, 11)])
    is_(full(0, .1, .55), [0.0, .1, .2, .3, .4, .5])
    is_(full(100, .1, 100.3), [100.0, 100.1, 100.2, 100.3])
    is_(full(0, 1, 5), [0.0, 1.0, 2.0, 3.0, 4.0, 5.0])
    is_(full(0, 2, 5.5), [0.0, 2.0, 4.0])
    is_(full(3, 1, 3), [3.0])
    is_(full(.3, .1, .3), [.3])
    for a, d, b, n in ((0, .1, 1, 11), (0, .1, .3, 4), (1, -.1, 0, 11),
                       (100, .1, 100.3, 4), (0, .01, 1, 101)):
        if len(full(a, d, b, True)) != n:
            fail("single", a, d, b)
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
            # The decimal a person means, rounded once.
            want = float(F(i + k * j) * F(10) ** e)
            if single:
                x, want = f32(x), f32(want)
            if x != want:
                fail("not the decimal meant", (i, j, m), e, k, x, want)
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
    (NOTES 2.7); the exact fractions tell the count."""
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
        p = plan(a, d, b, single)
        if p.n != N + 1:
            fail("chain", a, d, b, "got", p.n, "wanted", N + 1)
        if done % 4 == 0:
            ordered(p, some(p.n, rnd), d, single)
    print("   (%d with a computed number that looks short)" % skipped)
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
        q = (F(b) - F(a)) / F(d)
        n = math.floor(q)
        if p.n - 1 not in (n, n + 1):
            fail("count", a, d, b, p.n, float(q))
        if p.n - 1 == n + 1:
            past = (n + 1 - q) * abs(F(d))
            def exact(v):
                return abs(v) <= 2.0 ** 53 and v == math.floor(v)

            def err(v):
                half = F(math.ulp(v)) / 2
                if exact(d) or exact(v) or short(v) and abs(v) >= 2.0 ** -1022:
                    return half
                return max(half, abs(F(v)) / 2 ** 49 + F(1, 2 ** 1075))
            tol = err(a) + err(b) + (n + 1) * err(d)
            wide = abs(F(b) - F(a)) / 2 ** 53 + (n + 1) * F(math.ulp(d)) / 2
            if past > max(tol, wide) or 2 * past >= abs(F(d)):
                fail("added", a, d, b)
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
    "extreme": extreme,
    "array": arrays,
}

if __name__ == "__main__":
    which = sys.argv[1] if len(sys.argv) > 1 else "all"
    seed = int(sys.argv[2]) if len(sys.argv) > 2 else 1
    seconds = float(sys.argv[3]) if len(sys.argv) > 3 else 6
    for name in PARTS if which == "all" else [which]:
        t = time.time()
        got = PARTS[name](random.Random(seed), t + seconds)
        print("%-9s seed %d: %d cases ok, %.1f s"
              % (name, seed, got, time.time() - t), flush=True)
