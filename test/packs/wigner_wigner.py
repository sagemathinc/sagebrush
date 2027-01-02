# sympy.physics.wigner over the kernel of engine/algo-wigner-wigner, against SymPy 1.14.0, whose output is
# wigner_wigner.expected; its last line stands for what SymPy hasn't (`ours`).
import hashlib, random
from fractions import Fraction
from sympy import Rational
from sympy.physics.wigner import clebsch_gordan, gaunt, racah, wigner_3j, wigner_6j, wigner_9j

H = Rational(1, 2)


def show(f, *args, **kw):
    try:
        v = str(f(*args, **kw))
    except (TypeError, ValueError) as e:
        v = type(e).__name__ + (" " + str(e) if type(e) is ValueError else "")
    print(f.__name__, args, kw or "", v)


# the examples of the documentation of SymPy 1.14.0 (sympy.physics.wigner; BSD 3-Clause, NOTICE.md)
show(wigner_3j, 2, 6, 4, 0, 0, 0)
show(wigner_3j, 2, 6, 4, 0, 0, 1)
show(clebsch_gordan, Rational(3, 2), H, 2, Rational(3, 2), H, 2)
show(clebsch_gordan, Rational(3, 2), H, 1, Rational(3, 2), -H, 1)
show(clebsch_gordan, Rational(3, 2), H, 1, -H, H, 0)
show(wigner_6j, 3, 3, 3, 3, 3, 3)
show(wigner_6j, 5, 5, 5, 5, 5, 5)
show(racah, 3, 3, 3, 3, 3, 3)
show(wigner_9j, 1, 1, 1, 1, 1, 1, 1, 1, 0)
show(gaunt, 1, 0, 1, 1, 0, -1)
print(gaunt(1000, 1000, 1200, 9, 3, -12).n(64))
# kinds of arguments
show(wigner_3j, 2.5, 3.5, 1, 0.5, -0.5, 0)
show(wigner_3j, "1/2", 0.5, 1, Fraction(1, 2), -H, 0)
show(racah, 1.5, 2, 1.5, 1, 2.5, 2)
# zeros: by the selection rules, by the sum alone
for a in [(1, 1, 5, 0, 0, 0), (1, 1, 1, 2, -2, 0), (H, 1, 1, 0, 0, 0), (-1, -1, -1, 0, 0, 0), (1, 1, 1, H, -H, 0), (1, 1, 1, 0, 0, 0), (3, 3, 2, 2, -2, 0)]:
    show(wigner_3j, *a)
show(clebsch_gordan, 1, 1, 1, 1, 1, 1)
show(wigner_6j, 1, 1, 5, 1, 1, 1)
show(wigner_9j, *[1] * 9)
show(gaunt, 1, 1, 1, 0, 0, 0)
show(gaunt, 1, 1, 2, 2, -2, 0)
# errors
show(wigner_3j, 2.1, 6, 4, 0, 0, 0)
show(wigner_3j, 2, 6, 4, 1, 0, -1.1)
show(wigner_3j, True, 1, 2, 0, 0, 0)
show(wigner_3j, float("inf"), 1, 1, 0, 0, 0)
show(clebsch_gordan, None, 1, 1, 0, 0, 0)
show(wigner_6j, 1, 1, H, 1, 1, 1)
show(wigner_6j, float("nan"), 1, 1, 1, 1, 1)
show(wigner_6j, None, 1, 1, 1, 1, 1)
show(racah, 1.1, 1, 1, 1, 1, 1)
show(wigner_9j, 1, 1, 5, 1, 1, 1, 1, 1, H)
show(gaunt, 1.0, 0, 1, 0, 0, 0)
show(gaunt, 1, 0, 1, H, 0, -H)
# to so many digits
show(wigner_6j, 3, 2, 2, 1, 2, 3, 64)
show(wigner_6j, 3, 3, 3, 3, 3, 3, prec=20)
show(racah, 9, 8, 7, 6, 5, 4, prec=30)
show(gaunt, 1, 1, 2, 0, 0, 0, prec=20)

# many random ones, small and larger: a line for each kind with all its values
r = random.Random(3)


def side(a, b):
    return r.randrange(abs(a - b), a + b + 1, 2)


def m(j):
    return r.randrange(-j, j + 1, 2)


def halves(*a):
    return [Rational(x, 2) for x in a]


for big, count in (6, 40), (40, 15), (160, 4):
    all_ = {f.__name__: [] for f in (wigner_3j, clebsch_gordan, gaunt, wigner_6j, racah, wigner_9j)}
    for _ in range(count):
        a, b, d = [r.randrange(big + 1) for _ in range(3)]
        c, x, y = side(a, b), m(a), m(b)
        all_["wigner_3j"].append(wigner_3j(*halves(a, b, c, x, y, -x - y)))
        all_["clebsch_gordan"].append(clebsch_gordan(*halves(a, b, c, x, y, x + y)))
        l = r.randrange(abs(a - b), a + b + 1, 2)
        all_["gaunt"].append(gaunt(a, b, l, *(lambda x, y: (x, y, -x - y))(r.randint(-a, a), r.randint(-b, b))))
        f = side(d, b)
        lo, hi = max(abs(a - f), abs(d - c)), min(a + f, d + c)
        if lo <= hi:
            e = r.randrange(lo, hi + 1, 2)
            all_["wigner_6j"].append(wigner_6j(*halves(a, b, c, d, e, f)))
            all_["racah"].append(racah(*halves(a, b, e, d, c, f)))
        q = big // 4 + 2
        a, b, d, e = [r.randrange(q) for _ in range(4)]
        c, f, g, h = side(a, b), side(d, e), side(a, d), side(b, e)
        lo, hi = max(abs(c - f), abs(g - h)), min(c + f, g + h)
        if lo <= hi:
            all_["wigner_9j"].append(wigner_9j(*halves(a, b, c, d, e, f, g, h, r.randrange(lo, hi + 1, 2))))
    for name, v in all_.items():
        print(name, big, len(v), sum(x != 0 for x in v), max(map(str, v[:12]), key=len)[:100], hashlib.sha256("\n".join(map(str, v)).encode()).hexdigest()[:16])
# above the size where the pack once ended
print(hashlib.sha256(str(wigner_3j(1201, 1100, 1300, 3, -5, 2)).encode()).hexdigest()[:16])
print(hashlib.sha256(str(wigner_6j(1100, 1200, 1300, 1101, 1201, 1301)).encode()).hexdigest()[:16])



def ours():
    """What SymPy hasn't: under a bound that just admits it no call is refused after its start, and the families'
    values are those of the exact symbols."""
    import _algos, _skltree
    from _packs.wigner_wigner import exact, family_3j
    refused, wrong = [], []
    # (the largest first: what they leave in the module's memory would hide that a later one needs more than it says)
    for name, x in [("wigner", (0, 800000, 2, 800000, 800000, 0, -800000, 0, 0, 0)), ("wigner_family", (400000, 300000, 200, -4)),
                    ("wigner", (0, 8, 8, 8, 2, -4, 2, 0, 0, 0)), ("wigner", (0, 2400, 2400, 2400, 2, -4, 2, 0, 0, 0)),
                    ("wigner", (1, 3001, 900, 2501, 1, 0, 1, 0, 0, 0)), ("wigner", (0, 24000, 24000, 24000, 2, -4, 2, 0, 0, 0)),
                    ("wigner", (2,) + (6,) * 6 + (0,) * 3), ("wigner", (2,) + (8000,) * 6 + (0,) * 3), ("wigner", (3,) + (4,) * 9),
                    ("wigner", (3,) + (400,) * 9), ("wigner", (4, 2000, 2000, 2400, 18, 6, -24, 0, 0, 0)),
                    ("wigner_family", (10, 12, 2, -4))]:
        low, high = 1, 2 ** 31
        while high - low > high // 200:
            middle = (low + high) // 2
            _skltree._test_bound(middle)
            try:
                _algos.room("wigner", name, (), x)
                high = middle
            except MemoryError:
                low = middle
        _skltree._test_bound(high)
        try:
            _algos.call("wigner", name, (), x)
        except MemoryError:
            refused.append(x)
    _skltree._test_bound(None)
    for a in (2, 2, 0, 0), (2.5, 2, 1.5, -1), (3, 3, 1, 1), (20, 31.5, -7, 4.5), (2, 2, 3, 0), (60, 60, 60, -58):
        j1, values = family_3j(*a)
        for j, v in zip(j1.tolist(), values.tolist()):
            sign, s, n, q = exact("3j", [int(2 * x) for x in (j, *a[:2], -a[2] - a[3], *a[2:])])
            e = sign * s * n ** 0.5 / q
            if abs(v - e) > 1e-15 * abs(e):
                wrong.append((j, a, v, e))
        wrong += [] if len(j1) == (a[2] <= a[0]) * (a[0] + a[1] - max(abs(a[0] - a[1]), abs(a[2] + a[3])) + 1) else [a]
    return len(refused), len(wrong)


try:
    import _algos
except ImportError:
    print("refused after the start, wrong in families:", (0, 0))  # (SymPy)
else:
    print("refused after the start, wrong in families:", ours())
