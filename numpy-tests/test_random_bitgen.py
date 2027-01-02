# numpy.random's bit generators: seeding (RandomState's and SeedSequence's), PCG64, MT19937 and Philox under both
# interfaces, one stream shared by two generators, state, spawning, copies and pickles; and the float64 and float32
# fills of Generator into output arrays of every layout.
import copy
import pickle
import warnings
import zlib
import numpy as np
warnings.simplefilter("ignore")
R, G = np.random.RandomState, np.random.default_rng
def show(x):
    if isinstance(x, np.ndarray): return f"{x.dtype}{x.shape}{'F' if x.flags.f_contiguous and not x.flags.c_contiguous else ''} {x.ravel()[:8].tolist()}"
    return f"{type(x).__name__} {x!r}"
def t(name, f):
    try: v = show(f())
    except Exception as e: v = f"{type(e).__name__}: {e}"
    print(name, v)
seeds = {"0d": np.array(3), "1": np.array([3]), "11": np.array([[3]]), "2": np.array([3, 4]), "12": np.array([[3, 4]]), "22": np.array([[3, 4], [5, 6]]), "l": [3], "l2": [3, 4], "t": (3,), "rng": range(3), "e": [], "ea": np.array([]), "eai": np.array([], int),
  "f": 3.0, "fl": [3.0], "npf": np.float64(3), "np": np.int64(3), "u8": np.uint8(3), "u8a": np.array([3, 4], np.uint8), "u64a": np.array([3, 4], np.uint64), "u32a": np.array([3, 4], np.uint32), "neg": -1, "nega": [-1], "big": 2**32, "biga": [2**32], "big2": 2**100, "bigl": [2**100, 5], "b": True, "npb": np.bool_(True),
  "s": "12", "sx": "0x1F", "sb": "ab", "sl": ["12", "0x1F", 4], "nest": [[1, 2], [3, 4]], "nesta": [np.array([1, 2])], "obj": np.array([1, 2], object), "obj0": np.array(5, object), "long": list(range(700)), "i64a": np.array([2**33, 1]), "f32": np.float32(1), "fa": np.array([1., 2.]), "c": 1j, "dict": {1: 2}, "set": {1, 2}, "mix": [1, 2.5], "0dl": [np.array(3)]}
for k, v in seeds.items():
    t(f"R {k}", lambda: R(v).random(3)); t(f"G {k}", lambda: G(v).random(3)); t(f"MT {k}", lambda: np.random.MT19937(v).random_raw(3)); t(f"SS {k}", lambda: np.random.SeedSequence(v).generate_state(3))
    r = R(1); r.randn(); t(f"seed {k}", lambda: r.seed(v)); t("  then", lambda: (r.randn(), r.random()))
t("noneR", lambda: R().random() != R().random()); t("noneG", lambda: G().random() != G().random())
B = (np.random.PCG64, np.random.MT19937, np.random.Philox)
for b in B:
    for w in (np.random.Generator, R):
        x = b(7); g, h = w(x), w(x)
        t(f"{b.__name__} {w.__name__}", lambda: [g.random(), h.random(), g.standard_normal(), h.standard_normal(), g.random(), str(g)])
        for m, a in (("random", ()), ("standard_normal", ()), ("standard_exponential", ()), ("poisson", (3.5,)), ("poisson", (50,)), ("binomial", (100, .4)), ("binomial", (10, .4)), ("permutation", (9,)), ("choice", (100,)), ("bytes", (7,))):
            t(f"  {m}", lambda: getattr(g, m)(*a) if m in ("permutation", "bytes") else getattr(g, m)(*a, size=5)); t(f"  {m} big", lambda: (lambda z: [float(z.astype(float).sum()), z[-3:].tolist()])(getattr(g, m)(*a, size=1000)) if m not in ("permutation", "bytes") else 0); t("  next", lambda: h.random())
        for dt in (np.int8, np.uint16, np.uint32, np.int64):
            t(f"  int {dt.__name__}", lambda: (g.integers if w is np.random.Generator else g.randint)(3, 100, 7, dtype=dt)); t("  next", lambda: h.random())
        t("  copy", lambda: (lambda c: [c.random(), g.random(), c.standard_normal(), g.standard_normal()])(copy.deepcopy(g)))
        t("  pickle", lambda: (lambda c: [c.random(), g.random(), c.standard_normal(), g.standard_normal()])(pickle.loads(pickle.dumps(g))))
        t("  shallow", lambda: (lambda c: [c.random(), g.random()])(copy.copy(g)))
    x = b(9); t(f"{b.__name__} raw", lambda: [x.random_raw(), x.random_raw(), x.random_raw(None, False), x.random_raw(3, False), x.random_raw(0), x.random_raw()])
    x = b(np.random.SeedSequence(4)); t("ss", lambda: [x.random_raw(), x.seed_seq]); t("spawn", lambda: [[y.random_raw(), y.seed_seq] for y in x.spawn(2) + x.spawn(1)])
    t("bad", lambda: b(1.5)); t("cls", lambda: np.random.Generator(b)); t("clsR", lambda: R(b))
    t("Rseed", lambda: R(b(3)).seed(4)); t("get", lambda: R(b(3)).get_state()[0] if b is np.random.MT19937 else 0)
    t("dflt", lambda: np.random.default_rng(b(3)).random()); t("dfltR", lambda: np.random.default_rng(R(b(3))).random())
t("G(5)", lambda: np.random.Generator(5)); t("G()", lambda: np.random.Generator(None)); t("base", lambda: np.random.BitGenerator())
t("G(R)", lambda: (lambda r: [G(r).random(), r.random(), G(r).random()])(R(0)))
t("isinst", lambda: [isinstance(G(0).bit_generator, np.random.PCG64), isinstance(np.random.get_bit_generator(), np.random.MT19937), isinstance(G(0).bit_generator, np.random.BitGenerator)])
t("Gspawn", lambda: [c.random() for c in G(5).spawn(3)]); t("spawn-1", lambda: G(5).spawn(-1))
for kw in ({}, {"spawn_key": (1, 2)}, {"spawn_key": [2**40]}, {"pool_size": 8}, {"pool_size": 3}, {"n_children_spawned": 4}, {"pool_size": 6, "spawn_key": (3,)}):
    for e in (0, 5, [1, 2, 3, 4, 5, 6, 7, 8, 9], 2**200):
        t(f"SS {e} {kw}", lambda: (lambda q: [q.generate_state(9).tolist(), q, q.state, q.pool.tolist(), q.spawn(2), q.n_children_spawned])(np.random.SeedSequence(e, **kw)))
t("gs", lambda: np.random.SeedSequence(1).generate_state(2, np.int64)); t("gs0", lambda: np.random.SeedSequence(1).generate_state(0))
for kw in ({"key": 5}, {"key": 5, "counter": 7}, {"counter": 2**200}, {"counter": 2**256 - 1}, {"key": 2**128}, {"seed": 1, "key": 2}, {"counter": -1}, {"key": [1, 2]}, {"key": np.array([1, 2], np.uint64)}, {"counter": [1, 2, 3, 4], "seed": 3}, {"key": [1, 2, 3]}, {"seed": 0, "counter": [2**32] * 4}):
    t(f"Philox {kw}", lambda: [np.random.Philox(**kw).random_raw() for _ in range(2)] if "key" in kw or "seed" in kw else 0)
    t(f"Philox {kw}", lambda: np.random.Philox(**dict({"seed": 1} if "key" not in kw else {}, **kw)).random_raw(5, False))
np.random.seed(3); b0 = np.random.get_bit_generator(); np.random.set_bit_generator(np.random.PCG64(3)); t("set", lambda: [np.random.random(), np.random.randn(), type(np.random.get_bit_generator()).__name__, np.random.default_rng(3).random()]); np.random.set_bit_generator(b0); t("back", lambda: np.random.random()); t("set bad", lambda: np.random.set_bit_generator(5))
x = np.random.MT19937(5); st = x.state; t("state", lambda: [st["bit_generator"], st["state"]["key"][:3].tolist(), st["state"]["pos"]]); x.random_raw(700); x.state = st; t("state", lambda: x.random_raw(2))
def setst(o, v): o.state = v
t("st bad", lambda: setst(x, 5)); t("st bad", lambda: setst(x, {"bit_generator": "PCG64"})); t("st tup", lambda: setst(x, ("MT19937", st["state"]["key"], 5))); t("st", lambda: x.random_raw(2)); t("st bad", lambda: setst(np.random.PCG64(1), {})); t("st tup", lambda: setst(x, ("MT19937", 1)))
# out
for m in ("random", "standard_normal", "standard_exponential"):
    for dt in (np.float64, np.float32, "f4", "d", float, None, np.int32, np.dtype("f4"), "f2x"):
        for s in (None, 3, (2, 3), (), 0): t(f"{m} {dt} {s}", lambda: (lambda g: (show(getattr(g, m)(s, dt)), g.random()))(G(4)))
    outs = {"C": lambda d: np.zeros((2, 3), d), "F": lambda d: np.zeros((2, 3), d, order="F"), "T": lambda d: np.zeros((3, 2), d).T, "3F": lambda d: np.zeros((2, 3, 4), d, order="F"), "perm": lambda d: np.zeros((2, 3, 4), d).transpose(1, 0, 2), "step": lambda d: np.zeros((4, 3), d)[::2], "sl1": lambda d: np.zeros(6, d)[::2], "rev": lambda d: np.zeros(6, d)[::-1], "sub": lambda d: np.zeros((4, 3), d)[1:3], "subF": lambda d: np.zeros((4, 3), d, order="F")[:, 1:], "0d": lambda d: np.zeros((), d), "0": lambda d: np.zeros((0, 3), d), "1x": lambda d: np.zeros((1, 4), d), "x1": lambda d: np.zeros((4, 1), d, order="F"), "300": lambda d: np.zeros((20, 30), d, order="F")}
    for k, mk in outs.items():
        for d in (np.float64, np.float32, np.int32):
            for dt in (np.float64, np.float32):
                for s in (None, (2, 3), 2):
                    if d is np.int32 and s: continue
                    def f():
                        g = G(4); o = mk(d)
                        try: r = getattr(g, m)(size=s, dtype=dt, out=o); return (r is o, show(o), g.random())
                        except Exception as e: return (type(e).__name__, str(e), g.random())
                    t(f"out {m} {k} {np.dtype(d)} {np.dtype(dt)} {s}", f)
    ro = np.zeros(3); ro.flags.writeable = False; t("ro", lambda: getattr(G(1), m)(out=ro)); t("size arr", lambda: getattr(G(1), m)(size=np.array([2, 3]), out=np.zeros((2, 3)))); t("size list", lambda: getattr(G(1), m)(size=[3], out=np.zeros(3)))
for s in range(3):
    for m in ("random", "standard_normal", "standard_exponential"):
        g = G(s); a = getattr(g, m)(1000000, np.float32); print(m, zlib.crc32(a.tobytes()), float(np.abs(a).max()), g.random())
    # (method="inv" is -log1p(-u): Sagebrush's log1p is Sun's, whose last bit differs from glibc's for about one float64 in
    # a thousand (NUMPY.md), so the float64 values are compared to a multiple of 2^-32)
    a = G(s).standard_exponential(300000, method="inv"); print("inv", a.dtype, zlib.crc32(np.rint(a * 2.0**32).tobytes()))
    a = G(s).standard_exponential(300000, dtype=np.float32, method="inv"); print("inv", a.dtype, zlib.crc32(a.tobytes()))

# Rare branches of the float32 streams, reached with a Mersenne Twister whose next words are chosen: rejection tests
# that the last bit of a table entry decides, and log1pf where its argument's reduction changes
def untemper(y):
    y ^= y >> 18
    y ^= y << 15 & 0xefc60000
    x = y
    for _ in range(5):
        x = y ^ x << 7 & 0x9d2c5680
    y = x & 0xffffffff
    return y ^ y >> 11 ^ y >> 22
def chosen(words):
    m = np.random.MT19937(0)
    m.state = {"bit_generator": "MT19937", "state": {"key": np.array([untemper(w) for w in words] + [1] * (624 - len(words)), np.uint32), "pos": 0}}
    assert m.random_raw(len(words)).tolist() == words
    m.state = {"bit_generator": "MT19937", "state": {"key": np.array([untemper(w) for w in words] + [1] * (624 - len(words)), np.uint32), "pos": 0}}
    return np.random.Generator(m)
for pair in ((4289717504, 698598400), (4292287232, 356452864), (4294177076, 108406272), (4288377140, 904613376), (4270890804, 3318413312),
             (4289028950, 799832064), (4264566614, 4121154048), (4286209366, 1180450048)):
    g = chosen(list(pair))
    print(pair, repr(g.standard_exponential(dtype=np.float32)), g.bit_generator.state["state"]["pos"])
for j in range(1, 24):
    for m in range(0x3504f3, 0x3504f8):
        k = 2**24 - (2**23 + m) * 2 / 2**j
        if k == int(k):
            print(j, m, repr(chosen([8388000 << 9, int(k) << 8, 0xffffff00]).standard_normal(dtype=np.float32)), repr(chosen([0xffffff00, int(k) << 8]).standard_exponential(dtype=np.float32)))


class Mine(np.random.PCG64):
    pass


b = Mine(3)
b.state = b.state
print(b.state["bit_generator"], np.random.Generator(b).integers(0, 100, 5))
r, g = np.random.RandomState(3), np.random.default_rng(3)
print(r.randint(5), r.randint(-3, 4), type(r.randint(5)).__name__, g.integers(5), g.integers(-3, 4, endpoint=True), type(g.integers(5)).__name__)
print(r.randint(0, 100, 9, dtype=np.uint32), g.integers(0, 100, 9, dtype=np.int32), r.normal(np.float64(2), np.float32(0.5)))


class Other(np.random.MT19937):
    pass


b = Other(3)
b.state = b.state
print(b.state["bit_generator"], np.random.Generator(b).integers(0, 100, 5))
