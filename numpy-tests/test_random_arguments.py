# How numpy.random reads its arguments: NumPy integers and floats as pool sizes, counts and seeds, integers past 2**53,
# array bounds of every memory layout, sizes that are no shape, text, float subclasses, output arrays, and the state and
# seed sequences it lets one set. Each line is a result, the warnings, and then the next draw, which shows how far the
# stream moved.
import copy
import pickle
import warnings

import numpy as np

R = np.random
G, S, RS = R.default_rng, R.SeedSequence, R.RandomState


def show(x):
    if isinstance(x, np.ndarray):
        return f"{x.dtype}{x.shape} {x.tolist()}"
    return f"{type(x).__name__} {x!r}"


def t(name, f, *gens):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            v = show(f())
        except Exception as e:
            v = f"{type(e).__name__}: {e}"
    print(name, "|", v, *[str(x.message)[:50] for x in w], *[g.random() for g in gens])


class Legacy:
    # (RandomState under Generator's names)
    def __init__(self):
        self.g = RS(0)

    def integers(self, *a, **k):
        return self.g.randint(*a, **k)

    def __getattr__(self, name):
        return getattr(self.g, name)


def both(name, f):
    for tag, g in (("G", G(0)), ("R", Legacy())):
        t(f"{tag} {name}", lambda: f(g), g)


def gen(name, f):
    g = G(0)
    t(f"G {name}", lambda: f(g), g)


# a NumPy integer as a pool size, a count or a seed is that integer
t("pool", lambda: [G(S(k, pool_size=np.int64(4))).random() for k in (0, 1)])
for v in (4, np.int64(4), np.int32(5), np.uint8(6), np.array(5), 4., 3, "4", None, np.float64(5), 2**63, -1):
    t(f"pool_size {v!r}", lambda: S(0, pool_size=v).pool.tolist())
    t("  attr", lambda: S(0, pool_size=v).pool_size)
for v in (np.int64(3), np.uint8(3), np.array(3), 2.5, None, "3", -1):
    t(f"count {v!r}", lambda: S(1).generate_state(v))
    t("  uint64", lambda: S(1).generate_state(v, np.uint64) if type(v) is int else 0)
    t("  children", lambda: S(0, n_children_spawned=v).n_children_spawned)
    t("  key", lambda: S(0, spawn_key=(v,)).generate_state(1))
    t("  spawn", lambda: [c.random_raw() for c in R.PCG64(5).spawn(v)])
    t("  Generator", lambda: [c.random() for c in G(5).spawn(v)])
    t("  philox", lambda: R.Philox(seed=0, counter=v).random_raw() if v is not None else 0)
    t("  RandomState", lambda: RS(v).random() if v is not None else 0)
    both("  integers", lambda g: g.integers(v))
    both("  choice", lambda g: g.choice(9, v) if v != "3" else 0)
    both("  choice apart", lambda g: g.choice(9, v, False))
for v in (2**32, 2**64, 1.5, True, 2**32 - 1):
    t(f"n_children_spawned {v!r}", lambda: S(0, n_children_spawned=v).n_children_spawned)

# binomial's n past 2**53 beside an array p, and n as text
both("binomial wide", lambda g: g.binomial(2**53 + 1, [.75]))
both("binomial wide", lambda g: g.binomial(2**60 + 1, [.3, 1e-18][1:]))
both("binomial wide", lambda g: g.binomial(2**63 - 1, .75))
for n in ("2", b"2", "a", None, ["2"], 2.7, 1j, 2**63, float("nan"), np.array("2")):
    for p in ([.3], .4, "a", 2.):
        both(f"binomial {n!r} {p!r}", lambda g: g.binomial(n, p))
    gen(f"hypergeometric {n!r}", lambda g: g.hypergeometric(n, [7], 3))

# Philox's key and counter as arrays: what np.asarray makes of them, cast to uint64
for k in ([2**63 + 1, 1], [2**64, 0], [1., 2.], [2**63 + 1, 2**63 + 5], [2**62 + 1, 5], [-1, 5], [1.5, -1.], ["1", "2"],
          [float("nan"), 1], [2.**64, 1], [1j, 2], [None, 1], [True, 2], (1, 2), range(2), [[1, 2]], [1], 2**128, 5.7,
          np.array([-1, 2], object), np.array([-1, 2], np.int8), np.array([1.5, 2], np.float32), np.uint64(2**63)):
    t(f"key {k!r}", lambda: R.Philox(key=k).random_raw())
for k in ([2**63 + 1, 1, 0, 0], [2**64, 1, 0, 0], [1., 2., 3., 4.], [-1] * 4, [1, 2], 2**255 + 3):
    t(f"counter {k!r}", lambda: R.Philox(seed=0, counter=k).random_raw())

# array bounds: 64-bit ones that need a cast are read in C order into their own layout
A = np.arange(6.).reshape(2, 3).T
B = np.arange(24.).reshape(2, 3, 4)
for dt in (np.int64, np.uint64, np.int32, np.uint8):
    for x in (A, A.astype(int), A.astype(np.uint64), A[::-1], B.transpose(1, 2, 0) % 9, B[:, :, ::2].T % 7,
              np.broadcast_to(np.arange(3.)[:, None], (3, 2)), A.astype(int).astype(object), A.astype(int).astype(str)):
        if x.dtype.kind in "OU" and dt is not np.int64:
            continue
        both(f"layout {dt.__name__}", lambda g: g.integers(x, 30, dtype=dt))
        gen("  endpoint", lambda g: g.integers(x, 30, dtype=dt, endpoint=True))
        if x.dtype.kind not in "OU":
            both("  high", lambda g: g.integers(x * 0, x + 1, dtype=dt))
            both("  order", lambda g: g.integers(x, x[..., ::-1] + 1, dtype=dt))
both("layout size", lambda g: g.integers(A, 10, size=(2, 3, 2)))
for name, f in (("poisson", lambda g: g.poisson(A)), ("normal", lambda g: g.normal(A, A + 1)), ("uniform", lambda g: g.uniform(A, A + 2)),
                ("exponential", lambda g: g.exponential(A)), ("binomial", lambda g: g.binomial(A.astype(int), .4))):
    both("layout " + name, f)

# bounds and size that broadcast together, at most 32 dimensions, and the order of the checks
for lo, hi, size in (([[0, 1]], 5, 2), ([[0], [1]], 5, (2, 3)), ([[[0, 1]]], 5, 2), ([0, 1], 5, (3, 2)), ([0, 1], 5, 3), ([0, 1, 2], 5, (3, 1)),
                     ([0, 1, 2], [5, 6], None), ([1, 2], 0, 3), ([], 5, 2), ([], 5, None), ([1, 2], 5, (0,)), ([1, 2], 5, ()), ([1, 2], 5, -1),
                     ([1, 2], 5, 2.), ([0], [2], (1,) * 32), ([0], [2], (1,) * 33)):
    for dt in (np.int64, np.uint8):
        both(f"broadcast {lo} {hi} {np.shape(size) if np.size(size) > 9 else size}", lambda g: np.squeeze(g.integers(lo, hi, size, dtype=dt)))
both("33", lambda g: g.integers(0, 2, size=(1,) * 33).item())
for lo, hi in (([-2**63 - 1], []), ([], [2**63 + 1]), ([], [-2**70]), ([5], [-2**63]), ([0], [-2**70]), ([5], [-2**70]), ([5, -2**70], [1, 2]),
               ([1., float("nan")], 5), ([1], [float("inf")]), ([0.5], [0.2]), ([0.], [-.5]), (["1"], ["5"]), (["a"], [5]), ([3], [2]), ([0], [0]),
               ([1 + 0j], 5), ([True], [2])):
    for dt in (np.int64, np.uint64, np.int32):
        both(f"checks {lo} {hi} {dt.__name__}", lambda g: g.integers(lo, hi, dtype=dt))
        gen("  endpoint", lambda g: g.integers(lo, hi, dtype=dt, endpoint=True))
for dt in (np.int32, np.uint8, np.bool_, np.int8, np.uint32):
    both(f"text {dt.__name__}", lambda g: g.integers(0, ["2"], dtype=dt))
    both("  low", lambda g: g.integers(["2"], 5, dtype=dt))
    both("  one", lambda g: g.integers("2", "5", dtype=dt))

# choice: populations past 2**53 for one draw, the axis, and sizes that are no shape
for a in (2**53 + 1, 2**63 - 1, 2**63, 2**64, np.int64(2**53 + 1), 2.5, "5", None, 0, -1, [], [[1, 2]]):
    both(f"choice {a!r}", lambda g: g.choice(a))
    both("  none", lambda g: g.choice(a, 0))
for a in (2**60, 2**63 - 1, 2**63, 2**53 + 1, 2**53, 2**40, 20000):
    for sh in (True, False):
        gen(f"choice apart {a!r}", lambda g: g.choice(a, replace=False, shuffle=sh))
gen("choice apart", lambda g: g.choice(2**53, 3, replace=False))
M = np.arange(12).reshape(3, 4)
for axis in (None, False, True, 1, -1, 2, np.int64(1), 1., np.True_, "a"):
    for x in ([3, 4, 5], M, 5):
        for size, rep in ((None, True), (2, False), ((), True)):
            gen(f"axis {axis!r} {np.shape(x)} {size}", lambda g: g.choice(x, size, rep, axis=axis))
for size in (2., (2.,), 7., (-1, -2), -1, (2, -1), True, "2", np.int64(2), np.array([1, 2]), 2**70, [], (0, 3), range(1, 3)):
    for p in (None, [.2] * 5):
        both(f"size {size!r} {p is None}", lambda g: g.choice(5, size, False, p))
        if not isinstance(size, str):
            both("  replace", lambda g: g.choice(5, size, True, p))

# a float subclass by its own value, but by its __float__ where an array is made of it
F = type("F", (float,), {"__float__": lambda self: 7.})
f = F(3)
for m, a in (("normal", (f,)), ("normal", (0, f)), ("normal", (f, [1.])), ("uniform", (f, 20)), ("uniform", (f, [20])), ("exponential", (f,)),
             ("poisson", (f,)), ("binomial", (5, F(.3)))):
    both(f"float subclass {m}", lambda g: getattr(g, m)(*a))
r = RS(0)
t("float subclass gamma", lambda: (r.gamma(f), r.gamma(f, f), r.standard_gamma(f)))
both("random_integers", lambda g: g.random_integers(5) if isinstance(g, Legacy) else 0)

# out: contiguous, writable and aligned
for m in ("random", "standard_normal", "standard_exponential"):
    for dt in (np.float32, np.float64):
        for off in (0, 1, dt().itemsize // 2, dt().itemsize):
            o = np.frombuffer(bytearray(3 * dt().itemsize + off), dt, offset=off)
            gen(f"out {m} {dt.__name__} {off}", lambda g: getattr(g, m)(dtype=dt, out=o))
            print(o.tolist())

# np.random.seed with another bit generator set, whose stream a Generator shares
was = R.get_bit_generator()
for bits in (R.PCG64(5), R.Philox(5), R.Philox(key=5), R.MT19937(5)):
    R.set_bit_generator(bits)
    g = G(bits)
    t(type(bits).__name__, lambda: (R.randn(), R.seed(3), R.random(), g.random(), R.randn(), R.randint(100)))
    t("  mtrand", lambda: (R.mtrand.seed(np.int64(3)), R.random(), R.seed([1, 2]), g.random(), R.seed(), R.random() != R.random()))
    t("  bad", lambda: R.seed(-1))
    t("  RandomState", lambda: RS(bits).seed(3))
R.set_bit_generator(was)
t("back", lambda: (R.seed(3), R.random()))

# seed sequences: children counted once they are made, attributes read-only, the pool its own array
for v in (1.5, "a", None, -1, np.float64(2), 2, 0, True):
    q = S(5)
    t(f"spawn {v!r}", lambda: len(q.spawn(v)))
    t("  then", lambda: (q.n_children_spawned, q.spawn(1)[0].spawn_key, q.n_children_spawned))
for name in ("entropy", "spawn_key", "pool", "pool_size", "n_children_spawned"):
    q = S(5)
    q.spawn(1)
    t(f"set {name}", lambda: setattr(q, name, 0))
    t("  delete", lambda: delattr(q, name))
    t("  then", lambda: (getattr(q, name), q.spawn(1)[0].spawn_key))
q = S(5)
q.pool[0] = 7
t("pool", lambda: (q.pool is q.pool, q.generate_state(3), R.PCG64(q).random_raw(), R.MT19937(q).random_raw(), R.Philox(q).random_raw()))
q = S(5, spawn_key=(3,), pool_size=6, n_children_spawned=2)
t("copies", lambda: [(c, c.pool, c.state) for c in (copy.copy(q), copy.deepcopy(q), pickle.loads(pickle.dumps(R.PCG64(q))).seed_seq)])

# random_raw's skipped words are the sum of size
for b in (R.PCG64, R.MT19937, R.Philox):
    for v in (3.5, 3., [2, 3], [1.5], [], (2, 2), -1, np.array(3), np.int64(3), True, None):
        x = b(5)
        t(f"skip {b.__name__} {v!r}", lambda: x.random_raw(v, output=False))
        t("  next", lambda: x.random_raw())

# MT19937's state: every word of the key a uint32_t, the others C ints
Z = np.arange(624)


def state(key, pos=5):
    x = R.MT19937(5)
    s = x.state
    s["state"].update(key=key, pos=pos)
    x.state = s
    return x.state["state"]["key"][:4].tolist(), x.state["state"]["pos"], x.random_raw()


for name, key in (("-1", [-1] * 624), ("2**32", [2**32] * 624), ("2**64", [2**64] * 624), ("1.5", [1.5] * 624), ("text", ["1"] * 624), ("None", None),
                  ("short", [1] * 5), ("short array", Z[:5]), ("int64", Z), ("negative", -Z), ("uint32", Z.astype(np.uint32)), ("float64", Z * 1.5),
                  ("long", np.arange(700)), ("2-d", np.zeros((624, 1), np.uint32)), ("wide", np.zeros((2, 624), np.uint32)), ("tuple", tuple(range(624))),
                  ("int8", np.full(624, -1, np.int8)), ("object", Z.astype(object))):
    t(f"key {name}", lambda: state(key))
    r = RS(1)
    t("  set_state", lambda: (r.set_state(("MT19937", key, 5)), r.random()))
for v in (5.7, "5", None, 2**31, 2**63, np.int64(5), True, [1]):
    t(f"pos {v!r}", lambda: state(Z, v))
    r = RS(1)
    t("  has_gauss", lambda: (r.set_state(("MT19937", Z, 5, v, F(1.5))), r.randn(), r.get_state()[3:]))
    t("  gauss", lambda: (r.set_state(("MT19937", Z, 5, 1, v)), r.randn()))
    x = R.PCG64(5)
    s = x.state
    s["has_uint32"], s["uinteger"] = v, 7
    t("  has_uint32", lambda: (setattr(x, "state", s), x.state, G(x).integers(100)))

# one draw's type is NumPy's own class for the dtype, the bounds are checked before a size that is no shape, and an empty
# size before the bounds
for d in (np.longlong, np.ulonglong, np.intc, np.uint8, np.bool_, bool, int, "i4", np.dtype("u8")):
    both(f"type {np.dtype(d)}", lambda g: type(g.integers(1, 2, dtype=d)))
for v in (2., 2**64, [2.], 0., (0, 2.), "a", -1, True, np.array([1, 2]), np.array(3), np.array([1., 2.])):
    for d in (np.int64, np.uint8):
        both(f"size {v!r} {d.__name__}", lambda g: g.integers(3, 1, size=v, dtype=d))
        both("  low", lambda g: g.integers(-2**70, 1, size=v, dtype=d))
        both("  array", lambda g: g.integers([3, 1], 1, size=v, dtype=d))
        if type(v) is not int:
            both("  fits", lambda g: g.integers(0, 2, size=v, dtype=d))
for v in ((2,), (1,), (3,), (1, 2), (3, 2, 2), (), (0,)):
    for d in ("int8", "int64"):
        both(f"bounds of more dimensions than size {v} {d}", lambda g: g.integers(0, [[1, 2]], size=v, dtype=d))

# streams past 32 bits and below them, in fills of both kinds (a kernel's and a loop's), and dirichlet's logarithms
for d, top in (("u1", 256), ("u1", 7), ("i1", 100), ("u2", 2**16), ("i2", 300), ("?", 2), ("u4", 2**32), ("i4", 10), ("i8", 2**32 + 1),
               ("i8", 2**40 + 7), ("i8", 2**50), ("i8", 2**53 - 1)):
    for n in (3, 1001):
        both(f"{d} below {top} x {n}", lambda g: [int(x) for x in np.append(g.integers(0, top, n, dtype=d)[-5:], g.integers(0, top, dtype=d))])
t("dirichlet", lambda: G(362).dirichlet([.001, .002, .003]))
t("dirichlet", lambda: [G(s).dirichlet([.004, .003, .001]).tolist() for s in range(40)])

# sequences and flags that refuse
for v in ("abc", (1, 2, 3), b"abc", range(3), [3, 4, 5], ()):
    both(f"shuffle {v!r}", lambda g: g.shuffle(v))
for f in (dict(shuffle=np.array([1, 0])), dict(replace=False, shuffle=np.array([1, 0])), dict(replace=False, shuffle=[])):
    gen(f"choice {f}", lambda g: g.choice(5, 3, **f))
for v in (np.str_("9"), b"9", np.float64(2.5), np.array(3), np.array("4"), 0, -1, 17):
    both(f"bytes {v!r}", lambda g: g.bytes(v))
for name in ("random", "standard_normal", "standard_exponential"):
    gen(f"{name} out=5", lambda g: getattr(g, name)(out=5))
