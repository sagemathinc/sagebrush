# numpy.random's distributions: values, shapes, errors and the generator's next number, as NumPy 2.5.1's
import numpy as np, warnings, zlib
def show(t, g, f):
    try:
        r = f(g)
        print(t, type(r).__name__, getattr(r, "dtype", ""), getattr(r, "shape", ""), r.tolist() if isinstance(r, np.ndarray) else r, g.random() if hasattr(g, "integers") else g.random_sample())
    except Exception as e: print(t, type(e).__name__, e)
inf, nan = float("inf"), float("nan")
ONE = dict(
    beta=[(2, 3), (.5, .5), (1, 1), (.01, .02), (1e-3, 5), (1e-110, 2e-110), (1e-320, 1), (300, 2.5), (0, 1), (1, -1)],
    chisquare=[(2,), (.3,), (1,), (70.5,), (0,), (-1,)],
    f=[(2, 3), (.5, 10), (100, 1), (0, 1), (1, 0)],
    geometric=[(.35,), (.9,), (1,), (.01,), (1 / 3,), (.3333,), (1e-5,), (0,), (1.1,), (nan,)],
    gumbel=[(), (1, 2), (0, 0), (-3, 1e-300), (0, -1), (0, -0.0), (nan, 1)],
    laplace=[(), (1, 2), (0, 0), (5, 1e10), (0, -1)],
    logistic=[(), (1, 2), (0, 0), (0, -1)],
    lognormal=[(), (1, 2), (0, 0), (700, 100), (0, -1)],
    logseries=[(.5,), (.99,), (.01,), (0,), (1 - 1e-9,), (1,), (-.1,), (nan,)],
    negative_binomial=[(5, .5), (.5, .1), (1, .9), (1000, .01), (3, 1), (0, .5), (3, 0), (3, 1.5), (2.5, 1e-6)],
    noncentral_chisquare=[(3, 2), (.5, 2), (1, 30), (5, 0), (3, nan), (.5, nan), (0, 1), (1, -1)],
    noncentral_f=[(3, 20, 2), (.5, 2, 3), (1, 1, 0), (3, 3, nan), (0, 1, 1), (1, 0, 1), (1, 1, -1)],
    pareto=[(3,), (.1,), (1e-3,), (1e10,), (0,), (-1,)],
    power=[(3,), (.1,), (1e5,), (0,), (-1,)],
    rayleigh=[(), (3,), (0,), (-1,)],
    standard_cauchy=[()],
    standard_t=[(3,), (.5,), (1e6,), (0,)],
    triangular=[(0, 1, 2), (-3, -3, 5), (0, 1, 1), (-1e10, 0, 1e-10), (2, 1, 3), (0, 3, 2), (1, 1, 1)],
    vonmises=[(0, 1), (1, 4), (0, 0), (3, .5), (0, 1e-6), (1, 1e-9), (0, 1e4), (3.1, 1e7), (10, 2), (-10, 2), (0, nan), (0, -1)],
    wald=[(1, 1), (3, 2), (1e-3, 1e3), (1e3, 1e-3), (1e8, 2.25), (0, 1), (1, 0)],
    weibull=[(5,), (.5,), (1,), (0,), (-1,)],
    zipf=[(2,), (1.5,), (4,), (1.01,), (1.0001,), (100,), (2000,), (1,), (nan,)],
    hypergeometric=[(10, 5, 7), (100, 200, 50), (1000, 20, 900), (5, 5, 10), (3, 200, 11), (0, 5, 3), (5, 0, 3), (10, 5, 16), (-1, 5, 2), (5, -1, 2), (5, 5, 0), (20, 400000, 15), (15, 15, 15)],
    standard_gamma=[(3,), (.3,), (1,), (0,), (-1,)],
    gamma=[(3, 2), (.3, 10), (1, 0), (1, -1)])
gens = dict(pcg=lambda: np.random.default_rng(5), mtg=lambda: np.random.Generator(np.random.MT19937(5)), phi=lambda: np.random.Generator(np.random.Philox(5)), old=lambda: np.random.RandomState(5), oldpcg=lambda: np.random.RandomState(np.random.PCG64(5)))
for name, params in ONE.items():
    for G, make in gens.items():
        for p in params:
            for size in (None, 4) if G in ("pcg", "old") else (3,):
                if name == "zipf" and (p[0] in (1.01, 1.0001) and size is not None or p[0] == 2000 and "old" in G): continue
                show((name, G, p, size), make(), lambda g: getattr(g, name)(*p, size=size))
A = np.array([.5, 1.5, 3.]); B = np.array([[1.], [2.]]); P = np.array([.1, .5, .9]); Q = np.array([[.2], [.7]])
MANY = dict(beta=(A, B), chisquare=(A,), f=(A, B), geometric=(P,), gumbel=(A, B), laplace=(A, 2), logistic=(1, B), lognormal=(A, B), logseries=(P,), negative_binomial=(A, Q), noncentral_chisquare=(A, B), noncentral_f=(A, B, 2.), pareto=(A,), power=(B,), rayleigh=(A,), standard_t=(A,), triangular=(-A, 0, B), vonmises=(A, B), wald=(A, B), weibull=(A,), zipf=(A + 1.2,), hypergeometric=(np.array([10, 20, 30]), np.array([[50], [5]]), 12), standard_gamma=(B,), gamma=(A, B))
for name, p in MANY.items():
    for G in ("pcg", "old"):
        make = gens[G]
        show((name, G, "arrays"), make(), lambda g: getattr(g, name)(*p))
        show((name, G, "(2, 2, 3)"), make(), lambda g: getattr(g, name)(*p, size=(2, 2, 3)))
        show((name, G, "(4,)"), make(), lambda g: getattr(g, name)(*p, size=(4,)))
        show((name, G, "()"), make(), lambda g: getattr(g, name)(*p, size=()))
        show((name, G, "0"), make(), lambda g: getattr(g, name)(*[q if np.ndim(q) == 0 else q.ravel()[0] for q in p], size=0))
        show((name, G, "empty"), make(), lambda g: getattr(g, name)(*[q if np.ndim(q) == 0 else q[:0] for q in p]))
        show((name, G, "neg"), make(), lambda g: getattr(g, name)(*[-q for q in p]))
        # (a gamma shape that is NaN: NumPy never returns)
        if name in ("gumbel", "laplace", "logistic", "lognormal", "pareto", "power", "rayleigh", "weibull", "zipf", "geometric", "logseries", "triangular", "hypergeometric"): show((name, G, "nan"), make(), lambda g: getattr(g, name)(*[q * nan for q in p]))
        show((name, G, "list"), make(), lambda g: getattr(g, name)(*[q if np.ndim(q) == 0 else q.tolist() for q in p]))
        show((name, G, "text"), make(), lambda g: getattr(g, name)(*["x" for q in p]))
        show((name, G, "0-d"), make(), lambda g: getattr(g, name)(*[q if np.ndim(q) == 0 else np.array(q.ravel()[1]) for q in p]))
        show((name, G, "complex"), make(), lambda g: getattr(g, name)(*[np.ravel(q) * 1j for q in p]))
for G in ("pcg", "old"):
    make = gens[G]
    for n, pv, size in ((20, [1 / 6] * 6, None), (20, [1 / 6.] * 6, 2), (100, [.1] * 10, (2, 1)), (5, [.2, .3, .5], ()), (0, [.5, .5], 2), (10, [1.], 2), (10, [0, 1, 0], 2), (10, [.5, .6, 0], 1), (10, [-.1, 1.1], 1), (-1, [.5, .5], 1), (10, [], None), (10, .5, None), (10, [[.5, .5], [.2, .8]], None),
                        ([5, 10], [.5, .5], None), ([5, 10], [.5, .5], (3, 2)), ([5, 10], [.5, .5], 3), ([[5], [10]], [[.5, .5], [.2, .8]], None), (10, np.array([.3, .7], "f4"), 1), (10, np.array([.7, .30001, 0], "f4"), 1), (10**6, [.3, .3, .4], 2), (2.5, [.5, .5], 1), (10, [nan, 1], 1), (10, [.5, .5], 2.5), (10, [.5, .5], 0), (10, np.array([.5, .5j]), 1), (7, [.1, .2, .3], 3)):
        show(("multinomial", G, n, str(pv)[:30], size), make(), lambda g: g.multinomial(n, pv, size))
    for a, size in (([1, 2, 3], None), ([1, 2, 3], 2), ([.01, .02, .03], (2, 1)), ([1e-3, 1e-4], 2), ([5.], 2), ([0, 1], 1), ([-1, 1], 1), ([], None), ([1, 2], 0), (3, None), ([[1, 2]], None), ([100, 200, 300.], ())):
        show(("dirichlet", G, a, size), make(), lambda g: g.dirichlet(a, size))
g = gens["pcg"]
for c, n, size, method in (([16, 8, 4], 6, None, "marginals"), ([16, 8, 4], 6, 3, "marginals"), ([16, 8, 4], 6, 3, "count"), ([16, 8, 4], 20, (2, 2), "marginals"), ([16, 8, 4], 20, (2, 2), "count"), ([1000, 2000, 3000, 5], 400, 2, "marginals"), ([5], 3, 2, "count"), ([], 0, 2, "count"), ([5, 5], 0, 2, "marginals"), ([5, 5], 11, 1, "count"), ([5, -5], 1, 1, "count"), ([5, 5.], 1, 1, "count"), ([5, 5], 1.5, 1, "count"), ([5, 5], -1, 1, "count"), ([5, 5], 1, 1, "x"), ([10**9, 5], 1, 1, "marginals"), ([[5, 5]], 1, 1, "count")):
    show(("mvhg", c, n, size, method), g(), lambda g: g.multivariate_hypergeometric(c, n, size, method=method))
for k in (3, .3, 1, 0, 50.5):
    show(("gamma32", k), g(), lambda g: g.standard_gamma(k, 5, dtype=np.float32)); show(("gamma32", k), g(), lambda g: g.standard_gamma(k, dtype="f4"))
show("gamma32 of arrays", g(), lambda g: g.standard_gamma(A, dtype=np.float32)); show("gamma i4", g(), lambda g: g.standard_gamma(1, dtype="i4"))
for o in (np.zeros(3), np.zeros((2, 3)), np.zeros((2, 3), order="F"), np.zeros(4), np.zeros(3, "f4")):
    show("gamma out", g(), lambda g: (g.standard_gamma(A, out=o), o)[1]); show("gamma out 1", g(), lambda g: (g.standard_gamma(2., out=o), o)[1]); show("gamma out size", g(), lambda g: (g.standard_gamma(2., size=3, out=o), o)[1])
np.random.seed(7)
for name in ("beta", "chisquare", "f", "geometric", "gumbel", "hypergeometric", "laplace", "logistic", "lognormal", "logseries", "negative_binomial", "noncentral_chisquare", "noncentral_f", "pareto", "power", "rayleigh", "standard_cauchy", "standard_t", "triangular", "vonmises", "wald", "weibull", "zipf"):
    print(name, getattr(np.random, name)(*ONE[name][0]), name in np.random.__all__, name in dir(np.random.mtrand))
print(np.random.multinomial(20, [.2, .3, .5]), np.random.dirichlet([1, 2, 3]))
# many draws, summed: the same stream over long runs
for name, p in dict(beta=(2.2, 3.1), geometric=(.02,), gumbel=(), laplace=(), logistic=(), lognormal=(), logseries=(.7,), negative_binomial=(4, .3), noncentral_chisquare=(3, 2), pareto=(3,), power=(2.5,), rayleigh=(), standard_cauchy=(), standard_t=(4,), triangular=(0, 1, 3), vonmises=(1, 2), wald=(1, 2), weibull=(1.7,), zipf=(2.5,), hypergeometric=(100, 150, 60)).items():
    for G in ("pcg", "old"):
        g_ = gens[G](); r = np.asarray(getattr(g_, name)(*p, size=20000)); print(name, G, np.sort(r)[[0, 100, 5000, 10000, 15000, 19900, -1]].tolist(), g_.uniform())

# NaN parameters: the numbers drawn on the way count too
for name, args in [("standard_gamma", (np.nan,)), ("gamma", (np.nan,)), ("gamma", (2, np.nan)), ("beta", (np.nan, 2)), ("beta", (2, np.nan)),
                   ("beta", (0.5, np.nan)), ("chisquare", (np.nan,)), ("f", (np.nan, 2)), ("f", (2, np.nan)), ("standard_t", (np.nan,)),
                   ("noncentral_chisquare", (np.nan, 2)), ("noncentral_chisquare", (0.5, np.nan)), ("noncentral_chisquare", (3, np.nan)),
                   ("noncentral_f", (3, np.nan, 2)), ("noncentral_f", (3, 2, np.nan)), ("vonmises", (0, np.nan)), ("vonmises", (np.nan, 1)),
                   ("wald", (np.nan, 1)), ("wald", (1, np.nan)), ("pareto", (np.nan,)), ("power", (np.nan,)), ("weibull", (np.nan,)),
                   ("rayleigh", (np.nan,)), ("triangular", (0, np.nan, 1)), ("dirichlet", ([np.nan, 1],)), ("dirichlet", ([0.05, np.nan],))]:
    for g in (np.random.default_rng(1), np.random.RandomState(1)):
        for size in (None, 7):
            print("nan", name, args, np.asarray(getattr(g, name)(*args, size=size)).tolist(), g.random())
g = np.random.default_rng(1)
print("nan f4", g.standard_gamma([np.nan, 0.5, 3], dtype=np.float32).tolist(), g.random())

# single counts past 2**53
for args in [(10**16, 5, 7), (5, 10**16, 7), (10**16, 10**16, 3), (2**53, 2**53, 10), (2**60, 3 * 2**55, 1000), (2**62, 2**61, 50), (2**52, 1, 2**52), (2**53, 0, 2**53)]:
    s = np.random.RandomState(3)
    try:
        got = s.hypergeometric(*args)
        print("large", args, type(got).__name__, got, s.hypergeometric(*args, size=3).tolist(), s.random())
    except ValueError as e:
        print("large", args, e)

# counts past 2**53 whose parts are doubles; what is left of the trials stays exact
for n, p in [(2**54, [.1, .45, .45]), (2**54 + 4, [.5, .5]), (2**53 + 2, [.3, .7]), (2**62, [1., 0]), (2**63 - 1024, [0, 1.]), (2**60, [0., 0, 1])]:
    for G in ("pcg", "old"): show(("multinomial", G, n, p), gens[G](), lambda g: g.multinomial(n, p)); show(("multinomial", G, n, p, 2), gens[G](), lambda g: g.multinomial(n, p, 2) if n < 2**54 else g.multinomial(5, p))
show("multinomial wide", gens["pcg"](), lambda g: g.multinomial([2**54, 5], [[.1, .45, .45]]))
# a shape within the output's memory
for dt in (np.float64, np.float32):
    for i, shape in enumerate((lambda a: a[:1], lambda a: a[2:3], lambda a: a[::-1], lambda a: a, lambda a: a[1:2].reshape(()), lambda a: a[1:2].astype("f4"), lambda a: a[::-1].astype("f8"))):
        a = np.array([.5, 2, 3, 40], dt); show(("gamma overlap", dt.__name__, i), gens["pcg"](), lambda g: (g.standard_gamma(shape(a), out=a, dtype=dt) is a, a.tolist()))
a = np.arange(1., 7).reshape(2, 3); show("gamma overlap column", gens["pcg"](), lambda g: g.standard_gamma(a[:, 1:2], out=a))
# the same bits over long runs
for a in (.01, 1.2, 3, 40):
    print("weibull", a, zlib.crc32(np.random.default_rng(17).weibull(a, 50000).tobytes()))
    # (pareto's and power's last bits are the C library's expm1's)
    for name in ("pareto", "power"): print(name, a, " ".join("%.11e" % v for v in getattr(np.random.default_rng(17), name)(a, 300)))
for k in (.03, .3, .5, .99, 1.001, 30): print("gamma32", k, zlib.crc32(np.random.default_rng(42).standard_gamma(k, 50000, dtype="f4").tobytes()))
# the types of a parameter
class Index:
    def __index__(self): return 2
class Float:
    def __float__(self): return 2.5
class Int:
    def __int__(self): return 2
class Text(str): pass
TYPES = dict(int=3, bool=True, float=2.5, complex=2 + 1j, none=None, text="2", word="x", bytes=b"2", big=2**70, minus=-1, minus0=-0.0, tiny=-1e-60, huge=1e40, index=Index(), hasfloat=Float(), hasint=Int(), mytext=Text("2"),
             ints=[1, 2], bools=[True, False], texts=["1", "2"], nones=[1, None], complexes=[1j, 2], ragged=[[1], [2, 3]], mixed=[1, [2, 3]], empty=[], range=range(1, 3), dict={1: 2}, set={1}, keys={1: 2}.keys(), bytearray=bytearray(b"\x01\x02"), indices=[Index(), 1], floats=[Float(), 1],
             objects=np.array([1, 2], object), onone=np.array([1, None], object), otext=np.array(["1", "2"], object), ocomplex=np.array([1j, 1], object), o0=np.array(2, object), o0none=np.array(None, object), o0text=np.array("2", object), words=np.array(["x", "1"]), hugef8=np.array([1e40, 2]), minusi8=np.array([1, -1]), i8huge=np.float64(1e40))
for t in "bool int8 uint8 int16 int32 int64 uint32 uint64 float32 float64 complex64 complex128 U3 >f4 >f8 >i8".split():
    x = np.array([1, 2]).astype(t); TYPES.update({t + "s": x, t + "[0]": x[0], t + "()": np.array(x[1]).astype(t), t + "none": x[:0]})
CALLS = dict(gamma32=("pcg", lambda g, v: g.standard_gamma(v, dtype="f4")), gamma32_2=("pcg", lambda g, v: g.standard_gamma(v, 2, dtype="f4")), gamma=("pcg", lambda g, v: g.standard_gamma(v)), oldgamma=("old", lambda g, v: g.standard_gamma(v)),
             n=("pcg", lambda g, v: g.multinomial(v, [.3, .7])), n2=("pcg", lambda g, v: g.multinomial(v, [[.3, .7], [.5, .5]])), oldn=("old", lambda g, v: g.multinomial(v, [.3, .7])),
             pvals=("pcg", lambda g, v: g.multinomial(5, v)), oldpvals=("old", lambda g, v: g.multinomial(5, v)), alpha=("pcg", lambda g, v: g.dirichlet(v)), oldalpha=("old", lambda g, v: g.dirichlet(v)))
for t, v in TYPES.items():
    for name, (G, f) in CALLS.items():
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always"); show((name, t), gens[G](), lambda g: f(g, v))
        for x in w: print("   ", x.category.__name__, x.message)
for G in ("pcg", "old"):
    for n, p, size in (("x", [2, 3.], None), (-1, [2, 3.], None), ("1", [.5, .5], -1), (-1, [.5, .5], -1), (3, [.5, .5], -1), (3, [.5, .5], (2, -1)), ([3, 4], [.5, .5], -1), (3, [[.5, .5]], (-1, 1))): show(("multinomial", G, n, p, size), gens[G](), lambda g: g.multinomial(n, p, size))
# a wrapped normal, for a large kappa; a shape inside another array that is the output's too
for mu in (3.1415, -3.1415, 100): show(("vonmises wrapped", mu), gens["pcg"](), lambda g: g.vonmises(mu, 1.5e6, 6))
a = np.arange(1., 9); show("gamma out inside", gens["pcg"](), lambda g: (g.standard_gamma(a[:4], out=a[2:6]).tolist(), a.tolist()))
for G in ("pcg", "old"):
    for x in (.5, 1e20): show(("noncentral nan", G, x), gens[G](), lambda g: g.noncentral_chisquare(np.nan, x, 3))
