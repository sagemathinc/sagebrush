# scipy.special's binom, comb, perm, factorials, Stirling, Bernoulli and Euler numbers.  The first part is SciPy 1.18.1's
# output: types, shapes, errors, and values to the digits that SciPy has.  The second is Sagebrush's own: values with all
# their digits, against whole numbers and mpmath 1.3.0 (400 bits), where SciPy has fewer; and the memory a call says it needs.
import math
import sys
import numpy as np
from scipy import special as s

INF, NAN = math.inf, math.nan


def show(tag, f):
    try:
        v = f()
    except Exception as e:
        print(tag, type(e).__name__, str(e)[:330].replace("\n", " / ").rstrip())
        return
    a = np.asarray(v)
    if a.dtype == object or type(v) is int:
        shown = [str(x) for x in a.ravel().tolist()]
    else:
        # (rounded to what a float32 and SciPy's formulas have)
        shown = ["%.*g" % (5 if a.dtype == np.float32 or "float32" in tag else 9, x) if type(x) is not complex else "%.9g%+.9gj" % (x.real, x.imag)
                 for x in a.ravel().tolist()]
    print(tag, type(v).__name__, a.dtype, a.shape, *([" ".join(shown)] if shown else []))


f32, i8 = np.float32, np.int8
odd = np.arange(24.0).reshape(4, 6)[::2, ::3]  # (not contiguous)
fixed = np.array([5.5, 3.0, NAN])
fixed.flags.writeable = False
for name, f in [("binom", s.binom), ("comb", s.comb), ("repetition", lambda n, k: s.comb(n, k, repetition=True)), ("perm", s.perm)]:
    for tag, n, k in [("ints", 10, 3), ("list", [5, 6, 0], [2, 7, 0]), ("real", 10.5, 3.25), ("float32", np.array([5.5, 7], f32), f32(2)),
                      ("int8", np.array([5, 9], i8), i8(2)), ("broadcast", [[5.5], [8]], [1, 2.5]), ("strided", odd + 0.5, 2),
                      ("read-only", fixed, 2), ("empty", [], 2), ("0-d", np.array(6), 2), ("overflow", 5000.0, 2500.0),
                      ("shapes", [1, 2], [1, 2, 3])]:
        if name != "binom" or tag != "shapes":
            show(f"{name} {tag}", lambda: f(n, k))
for tag, f in [("comb exact", lambda: s.comb(60, 30, exact=True)), ("comb exact 5.5", lambda: s.comb(5.5, 2, exact=True)),
               ("repetition exact", lambda: s.comb(30, 40, exact=True, repetition=True)), ("perm exact", lambda: s.perm(30, 28, exact=True)),
               ("perm exact list", lambda: s.perm([5, 6], 2, exact=True)), ("comb outside", lambda: s.comb([5, -3, 2.5], [-1, 2, 3])),
               ("repetition of none", lambda: s.comb([0, 0, 3], [0, 2, 0], repetition=True)),
               ("factorial at poles", lambda: s.factorial([-1, -2.0, -1.5], extend="complex")), ("perm outside", lambda: s.perm([5, -3, 2.5], [-1, 2, 3])), ("binom signs", lambda: np.signbit(s.binom([0, 0, -2.5, 5, 3.0], [2, 10, -1, 7, 40])) + 0), ("binom endless", lambda: s.binom([2.5, INF, 3], [INF, 2.5, -INF])),
               ("binom outside", lambda: s.binom([5, -3, 5.5], [-1, 2, NAN]))]:
    show(tag, f)

numbers = [("int", 9), ("0", 0), ("negative", -4), ("list", [3, 8, 0, -2]), ("int8", i8(5)), ("uint8", np.array([3, 200], np.uint8)),
           ("float", 4.5), ("floats", [4.5, -0.5, NAN, 3.0]), ("float32", f32(4.5)), ("0-d", np.array(7)), ("0-d 0", np.array(0)), ("empty", []),
           ("None", None), ("bool", True), ("text", "3"), ("bools", np.array([True])), ("complex", 1 + 2j), ("many", np.arange(40))]
for name, f in [("factorial", s.factorial), ("factorial2", s.factorial2), ("factorialk", lambda n, **o: s.factorialk(n, 3, **o))]:
    for tag, n in numbers:
        show(f"{name} {tag}", lambda: f(n))
        show(f"{name} exact {tag}", lambda: f(n, exact=True))
        show(f"{name} extended {tag}", lambda: f(n, extend="complex"))
    show(f"{name} extend", lambda: f(3, extend="no"))
    show(f"{name} both", lambda: f(3, exact=True, extend="complex"))
for k in (0, -2, 2.5, "a", None, True, 1 + 1j, 12, f32(1.5), i8(4)):  # (exact with an int8 k: SciPy's overflows, so not here)
    show(f"factorialk {k!r}", lambda: s.factorialk([7, 26], k))
    if type(k) is not i8:
        show(f"factorialk exact {k!r}", lambda: s.factorialk([7, 26], k, exact=True))
    show(f"factorialk extended {k!r}", lambda: s.factorialk([7, 2.5], k, extend="complex"))

grid = np.arange(-1, 14)
for tag, f in [("ints", lambda: s.stirling2(9, 4)), ("grid", lambda: s.stirling2(grid[:, None], grid)), ("0-d", lambda: s.stirling2(np.array(9), 4)),
               ("empty", lambda: s.stirling2(np.zeros(0, int), 3)), ("float", lambda: s.stirling2(9.0, 4)), ("K float", lambda: s.stirling2(9, [4.0])),
               ("bool", lambda: s.stirling2(True, 1)), ("shapes", lambda: s.stirling2([1, 2], [1, 2, 3])), ("uint8", lambda: s.stirling2(np.uint8(50), i8(20))),
               ("overflow", lambda: s.stirling2(300, 150)), ("exact", lambda: s.stirling2(80, 33, exact=True)),
               ("exact 0-d", lambda: s.stirling2(np.array(9), 4, exact=True)), ("exact grid", lambda: s.stirling2(grid[:, None], grid, exact=True)),
               ("exact far", lambda: s.stirling2([300, 7, 120], [290, 3, 5], exact=True))]:
    show("stirling2 " + tag, f)
for t in (np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32, np.int64, np.uint64):  # (a bound of 171 is beyond an int8)
    show(f"factorial {t.__name__}", lambda: s.factorial(np.array([0, 3, 4, 5], t)))
# (more than 100 of them, all past the doubles)
show("stirling2 beyond the doubles", lambda: np.isposinf(s.stirling2(np.arange(500, 620), 100)).sum())
for name, f in [("bernoulli", s.bernoulli), ("euler", s.euler)]:
    for n in (0, 1, 2.7, True, 30, -1, NAN, INF, [3], None, "3"):
        show(f"{name} {n!r}", lambda: f(n))
    v = f(300)
    print(name, v.shape, int(np.isfinite(v).sum()), v[-6:].tolist())

if "sagebrush" in sys.version.lower() or "--own" in sys.argv:
    print("own")

    def digits(tag, v):
        print(tag, *[float(x).hex() for x in np.asarray(v).ravel().tolist()])

    # a few values one by one, and among many (the kernel): the same digits
    for tag, f, n, k in [("binom", s.binom, [17.018964968832396, 1000.5, -2.5, 1e10], [650049500151.459, 500, 3.3, 20.5]),
                         ("comb", s.comb, [1574, 1000, 225952314000.35617], [252, 500, 22.9820195069246]),
                         ("perm", s.perm, [1000, 276.67271380367873, 40], [2.5, 47.46702862597711, 20]),
                         ("factorial2", lambda n, k: s.factorial2(n), [7, 33, 299], [0, 0, 0]),
                         ("stirling2", s.stirling2, [60, 100, 240, 10 ** 7], [59, 30, 200, 9999990])]:
        few = [f(a, b) for a, b in zip(n, k)]
        many = f(np.resize(np.array(n), 3001), np.resize(np.array(k), 3001))
        digits(tag, few)
        print(tag, np.array_equal(many, np.resize(few, 3001)))
    digits("repetition", s.comb([370, 3, 1e-300], [425, 2.0 ** 60, 2], repetition=True))
    digits("factorialk extended", s.factorialk([2.0, 60.0, 7.0], 0.3, extend="complex"))
    digits("limits", [s.binom(INF, 20.0), s.binom(1e308, 1e306), s.comb(INF, 2.5), s.perm(INF, 3)])
    digits("bernoulli", s.bernoulli(258)[[12, 100, 258]])
    digits("euler", s.euler(186)[[20, 100, 186]])
    whole = [(n, k) for n in range(0, 1100, 73) for k in range(0, n + 1, 31)]
    n, k = np.array(whole).T
    print("whole", s.comb(n, k).tolist() == [math.comb(a, b) / 1 if math.comb(a, b) < 2 ** 1023 else INF for a, b in whole])
    try:
        s.factorialk(2.5, 1e-7, extend="complex")
    except NotImplementedError as e:
        print(e)

    # a call that starts has the memory it said it needs
    import _algos
    import _skltree
    ran = refused = 0
    before = _algos._state()[1]
    try:
        for size, f in [(3, lambda x: s.binom(x, x)), (4000, lambda x: s.binom(x, 3.5)), (90000, lambda x: s.comb(x, 2)), (400000, lambda x: s.perm(x, 3)),
                        (200000, lambda x: s.comb(x, x[0], repetition=True)), (30, lambda x: s.bernoulli(260)), (30, lambda x: s.euler(260)),
                        (40, lambda x: s.stirling2(1000 + x.astype(int), 990)), (5000, lambda x: s.factorialk(x.astype(int), 7)),
                        (3000, lambda x: s.factorial2(x, extend="complex"))]:
            x = np.arange(size) % 600 + 0.5 if size == 4000 else np.arange(size) % 600 + 0.0
            for quarters in range(4, 60, 7):
                _skltree._test_bound(quarters * 2 ** 18)
                try:
                    f(x)
                    ran += 1
                except MemoryError:
                    refused += 1
    finally:
        _skltree._test_bound(None)
    print("refused after the start:", _algos._state()[1] - before, ran > 30, refused > 10)
