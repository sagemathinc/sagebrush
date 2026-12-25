# numpy.random's parameters, of both interfaces: every kind of number and array for each parameter, every kind of size,
# choice's populations and probabilities, permutation and shuffle.  Each line ends with the next draw, so a call that
# fails must leave the stream where NumPy leaves it.
import warnings
import numpy as np
warnings.simplefilter("ignore")
R, G = np.random.RandomState, np.random.default_rng
def show(x):
    if isinstance(x, np.ndarray): return f"{x.dtype}{x.shape}{'F' if x.flags.f_contiguous and not x.flags.c_contiguous else ''} {x.ravel()[:8].tolist()}"
    return f"{type(x).__name__} {x!r}"
def t(name, f):
    for tag, make in (("G", G), ("R", R)):
        r = make(5)
        if tag == "G" and "gamma" in name:
            continue  # (Generator's gammas are not implemented)
        try: v = show(f(r))
        except Exception as e: v = f"{type(e).__name__}: {e}"
        print(tag, name, v, r.random())
P = {"f": 2.5, "i": 3, "0": 0, "neg": -1, "-0.": -0.0, "nan": np.nan, "inf": np.inf, "0d": np.array(2), "0df": np.array(2.5), "f32": np.float32(.1), "i8": np.int8(127), "u8": np.uint8(200),
     "u64": np.uint64(2**60), "bool": True, "npbool": np.bool_(True), "l": [1, 2.5], "l32": np.array([.1, 2], np.float32), "i8a": np.array([-128, 127], np.int8), "col": np.array([[1.], [2.]]),
     "3": np.array([1, 2, 3]), "e": [], "cplx": 1j, "cplxa": np.array([1j]), "npc": np.complex128(1), "str": "2", "strs": ["1", "2"], "obj": np.array([1, 2], object), "none": None, "F": np.asfortranarray(np.arange(1., 7).reshape(2, 3)), "T": np.arange(1., 7).reshape(3, 2).T, "rev": np.arange(1., 4)[::-1],
     "nana": [1, np.nan], "nega": [1, -1], "nz": [1, -0.0], "big": 1e300, "33": np.ones((1,) * 33), "tiny": [5e-324, 1.]}
S = [None, 2, (2, 2), (), 0, (2, 3), (1, 2), range(2, 3), -1, 2.0, (0, 5)]
for m in ("exponential", "poisson", "standard_gamma", "gamma"):
    for k, v in P.items():
        for s in (None, 2, (2, 3)):
            t(f"{m} {k} {s}", lambda r: getattr(r, m)(v, size=s) if hasattr(r, m) else None)
for m in ("normal", "uniform", "gamma"):
    for k, v in P.items():
        for k2, w in list(P.items())[::1 if k in ("f", "col", "i8") else 4]:
            t(f"{m} {k},{k2}", lambda r: getattr(r, m)(v, w) if hasattr(r, m) else None)
        for s in S[1:]:
            t(f"{m} {k} {s}", lambda r: getattr(r, m)(v, 1.5, s) if hasattr(r, m) else None)
for k, v in P.items():
    if k == "u64":
        continue  # (its array draws are past 2**53, which int64 arrays here refuse by name)
    for k2, w in (("p", .3), ("p1", 1), ("ps", [.1, .9]), ("p2", 2), ("pn", np.nan), ("pa", [.5, np.nan]), ("p32", np.float32(.1)), ("p0d", np.array(.4)), ("pneg0", -0.0), ("pc", [[.1], [.5]])):
        if k == "str" and np.ndim(w):
            continue
        t(f"binomial {k} {k2}", lambda r: r.binomial(v, w))
    t(f"binomial {k} size", lambda r: r.binomial(v, .3, (2, 2)))
    t(f"binomial 5 {k} size", lambda r: r.binomial(5, v, 2))
for s in S:
    for m in ("random", "standard_normal", "standard_exponential", "normal", "uniform", "poisson", "exponential"):
        t(f"{m} size {s}", lambda r: getattr(r, m)(size=s))
    t(f"choice size {s}", lambda r: r.choice(5, s))
    if s != 2.0:  # (NumPy finds this error only after drawing)
        t(f"choice nr size {s}", lambda r: r.choice(5, s, False))
    t(f"choice p size {s}", lambda r: r.choice(3, s, p=[.2, .3, .5])); t(f"choice a size {s}", lambda r: r.choice([1.5, 2, 3], s))
for a in (0, -1, 1, np.int64(4), np.array(4), 2.0, "ab", [], [[1, 2], [3, 4]], ["a", "bc"], np.array([1, "a", None], object), True, np.float64(3), None, 2**33 + 7, 2**60, (1, 2), [1 + 2j, 3]):
    for kw in ({}, {"size": 0}, {"size": 2}, {"size": 2, "replace": False}, {"replace": False}, {"size": ()}, {"p": [.5, .5]}, {"p": [.5, .5], "replace": False, "size": 2}):
        if isinstance(a, int) and a > 2**32 and (kw.get("replace") is False or a > 2**53 and "size" in kw):
            continue
        t(f"choice {a!r} {kw}", lambda r: r.choice(a, **kw))
for p in ([.5, .5, 0], [1, 1, 1], [.5, np.nan, .5], [-.5, 1, .5], [.5, .5], [[.5, .5, 0]], np.array([1, 0, 0]), np.array([.33333334] * 3, np.float32), [.33333334] * 3, .5, ["0.5", "0.5", "0"], np.array([.5, .5, 0])[::-1], np.array([.5, .5, 0], object), [np.inf, 0, 0]):
    for kw in ({}, {"size": 2, "replace": False}, {"size": 3, "replace": False}, {"size": (2, 1), "replace": False}, {"size": 4}):
        t(f"p {p!r} {kw}", lambda r: r.choice(3, p=p, **kw))
for n, k in ((10001, 201), (10001, 200), (10001, 500), (10001, 501), (10000, 5000), (20000, 400), (20000, 401), (20000, 1000), (20000, 1001), (10001, 10001), (50, 50), (2**40, 5), (2**33, 300)):
    for sh in (True, False):
        r = G(3); c = r.choice(n, k, replace=False, shuffle=sh); print("floyd", n, k, sh, c[:5], int(c.sum()), r.random())
for x in (5, np.int64(5), np.uint64(5), True, 0, np.array(5), [3, 1, 2], (1, 2, 3), "abc", [[1, 2], [3, 4], [5, 6]], np.zeros((3, 0)), np.zeros((0, 3)), np.arange(8.)[::2], ["a", "bb", "c"], 2.0):
    t(f"perm {x!r}", lambda r: r.permutation(x))
def sh(r, x): return (r.shuffle(x), show(np.asarray(x)))[1]
for mk in (lambda: np.arange(12).reshape(4, 3), lambda: np.zeros((3, 0)), lambda: np.zeros((0, 3)), lambda: list(range(6)), lambda: np.arange(6)[::-1], lambda: np.array(3), lambda: np.arange(8).reshape(2, 2, 2)):
    t("shuffle", lambda r: sh(r, mk()))
t("array size", lambda r: (r.random(np.array([2, 2])), r.choice(5, np.array([2, 2]), False)))
for f in (lambda r, s: r.random(s), lambda r, s: r.normal(size=s), lambda r, s: r.normal([1.], size=s), lambda r, s: r.poisson(3., s), lambda r, s: r.choice(5, s), lambda r, s: r.choice(3, s, p=[.2, .3, .5])):
    t("numpy float size", lambda r: f(r, np.float64(3)))
for s in (2**64, (0, 2**64), (2**64, 0), (1, 10**400), -2**63 - 1, (2**63, 2**64), 2**63, (0, 2**63)):
    for kw in ({}, {"p": [.2, .3, .5]}):
        for a in (3, [1.5, 2, 3]): t(f"choice huge size {str(s)[:30]} {kw}", lambda r: r.choice(a, s, **kw))
    if s != 2**63 and s != (0, 2**63):  # (NumPy has other words for these two without replacement)
        t(f"choice huge size {str(s)[:30]} nr", lambda r: r.choice(3, s, False))

# hypergeometric over small, middling and large populations, and the draw after it
for i, n in enumerate([(9 * 10**8, 10**6, 10**5), (10**6, 9 * 10**8, 10**5), (5 * 10**8, 4 * 10**8, 10**7), (60, 70, 30),
                       (126, 127, 126), (300, 20, 200), (10**6, 10**6, 10**6), (999999999, 999999999, 10**9)]):
    g = np.random.default_rng(i)
    r = g.hypergeometric(*n, 5000)
    print("hypergeometric", n, int(r.sum()), r[:5].tolist(), g.random())

# NumPy text as a parameter: refused alone, a number beside an array or in a list
for v in (np.str_("1"), "1", b"1"):
    t(f"text {v!r}", lambda r: r.normal(v))
    t(f"text {v!r} scale", lambda r: r.uniform(0., v))
    t(f"text {v!r} beside an array", lambda r: r.normal(v, [1., 2.]))
    t(f"text {v!r} in a list", lambda r: r.exponential([v, v]))
    t(f"text {v!r} lam", lambda r: r.poisson(v, 2))
    t(f"text {v!r} p", lambda r: r.binomial(5, v))
t("text 0-d", lambda r: r.normal(np.array("1")))
