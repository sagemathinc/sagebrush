import numpy as np
np.random.seed(0)
print(repr(np.random.rand(5)), repr(np.random.rand()), repr(np.random.rand(2, 3)))
print(repr(np.random.randn(6)), repr(np.random.randn()))
print(repr(np.random.randint(0, 10, size=12)), repr(np.random.randint(5)), repr(np.random.randint(-1000, 10**6, 4)))
print(repr(np.random.normal(5, 2, size=4)), repr(np.random.uniform(-1, 1, 3)), repr(np.random.random((2, 2))))
print(repr(np.random.exponential(2.0, 3)), repr(np.random.poisson(3.0, 8)), repr(np.random.poisson(25.0, 8)))
a = np.arange(10); np.random.shuffle(a); print(repr(a))
print(repr(np.random.permutation(8)), repr(np.random.choice(5, 6)), repr(np.random.choice([10, 20, 30], 4, p=[0.1, 0.3, 0.6])))
print(repr(np.random.choice(10, 4, replace=False)), repr(np.random.choice(["a", "b", "c"], 3) if False else 0))
rs = np.random.RandomState(42)
print(repr(rs.rand(3)), repr(rs.randn(3)), repr(rs.randint(0, 100, 5)), repr(rs.normal(size=2)))
np.random.seed(12345)
x = np.random.randn(1000)
print(repr(x.mean()), repr(x.std()), repr(np.sort(x)[:3]))
g = np.random.default_rng(42)
print(repr(g.random(5)), repr(g.integers(0, 10, 8)), repr(g.integers(100)), repr(g.uniform(1, 2, 3)))
print(repr(g.permutation(10)), repr(g.choice(10, 3)), repr(g.choice(10, 4, replace=False)), repr(g.integers(0, 2**40, 3)))
g2 = np.random.default_rng(2024)
print(repr(g2.random()), repr(g2.integers(1, 7, size=(2, 3))))
b = np.arange(6); g2.shuffle(b); print(repr(b))

# Generator's normals and exponentials: NumPy's ziggurats (with glibc's
# exp and log1p in the rare branches), bit for bit
for seed in (0, 7, 2024):
    g = np.random.default_rng(seed)
    a = g.standard_normal(200000)
    print(repr(a[:3]), repr(float(a.sum())), repr(float(a.min())), repr(float(a.max())))
    b = g.exponential(2.0, 100000)
    print(repr(b[:3]), repr(float(b.sum())), repr(float(b.max())))
    c = g.normal(5, 3, (100, 50))
    print(repr(float(c.sum())), repr(g.standard_exponential(4)), repr(g.standard_normal()), repr(g.random(2)))
x = np.random.default_rng(1).random(10**5) * 2 - 0.999
print(repr(float(np.log1p(x).sum())), repr(np.log1p(np.array([1e-300, 0.25, -0.5, 3.0, 1e6, 2.0**52]))))

# R2-NUM-F7: array parameters give one draw per broadcast element
g = np.random.default_rng(73)
a = g.normal(scale=np.ones(2)); print(a[0] != a[1], a.shape)
print(g.uniform(high=np.ones(3)).shape, g.exponential(scale=[1.0, 2.0]).shape, g.poisson(lam=[1.0, 50.0]).shape)
print(g.normal(loc=[0.0, 10.0], size=(3, 2)).shape)
try:
    g.normal(loc=[0.0, 1.0, 2.0], size=2)
except ValueError as e:
    print("ValueError")
r = np.random.RandomState(5)
print(r.normal([0.0, 1.0], 1.0).round(6).tolist(), r.uniform(0, [1.0, 2.0, 3.0]).round(6).tolist())
print(r.exponential([1.0, 2.0]).round(6).tolist(), r.poisson([1.0, 3.0, 100.0]).tolist(), r.poisson(4.0, size=3).tolist())
print(type(r.normal()).__name__, type(g.normal()).__name__, r.normal(size=2).round(6).tolist())
print(r.exponential(np.array([[1.0], [2.0]]), size=(2, 3)).round(6).tolist())

# Full-width draws cannot reject. Check their PCG64 state against consuming
# exactly the corresponding number of whole words through bytes(), and print
# the state too so both paths are checked against NumPy's.
for dt, bits in ((np.bool_, 1), (np.int8, 8), (np.uint8, 8), (np.int16, 16), (np.uint16, 16)):
    per_word = 32 // bits
    lo = -(2**(bits - 1)) if np.dtype(dt).kind == "i" else 0
    for k in (1, per_word, per_word + 1, 2 * per_word + 1):
        g = np.random.default_rng(42)
        words = np.random.default_rng(42)
        a = g.integers(lo, lo + 2**bits, k, dtype=dt)
        words.bytes(4 * ((k + per_word - 1) // per_word))
        state = g.bit_generator.state
        print(a.tolist(), state == words.bit_generator.state, state)

# Array bounds in NumPy's conversions: a dtype below 64 bits compares them before truncating, so a NaN passes and a
# fractional inclusive bound may lie above the maximum; a 64-bit one takes each through int(). Object arrays too.
import warnings
def bounds(dt, low, high, endpoint=False):
    for legacy in range(1 if endpoint else 2):
        g = np.random.RandomState(42) if legacy else np.random.default_rng(42)
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            try:
                r = g.randint(low, high, dtype=dt) if legacy else g.integers(low, high, dtype=dt, endpoint=endpoint)
                r = [str(r.dtype), r.tolist()]
            except (ValueError, OverflowError, TypeError) as e:
                r = [type(e).__name__, str(e)]
        print(r, [str(x.message) for x in w], g.random_sample() if legacy else g.bit_generator.state)
nan, inf = np.nan, np.inf
for dt in (np.bool_, np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32, np.int64, np.uint64):
    bounds(dt, 0, [nan])
    bounds(dt, [nan, 0, nan], [1, 1, nan])
    bounds(dt, [nan], [1, nan], True)
    bounds(dt, 0, [inf])
    bounds(dt, [inf], 1)
    top = 1 if dt is np.bool_ else 2**(8 * dt().itemsize - (np.dtype(dt).kind == "i")) - 1
    bounds(dt, 0, np.array([top + 1, 1], object), True)
    bounds(dt, [0, 0], np.array([0.5, 1.5]), True)
    bounds(dt, np.array([0, 0.5], object), np.array([1.5, 1], object))
    if top < 2**32:
        bounds(dt, 0, np.array([top, 1], object), True)
        bounds(dt, 0, [top + 0.9, 0.9], True)
        bounds(dt, 0, np.array([top + 0.9], object), True)
        bounds(dt, 0, [top + 1.5])
bounds(np.uint8, np.array([3], object), np.array([2], object))
bounds(np.uint8, np.array([0], object), np.array([0], object))
bounds(np.int64, [1.9], [1.2], True)
bounds(np.int64, [0.9], [0.2])
bounds(np.uint64, [3], [-1])
bounds(np.uint8, [0, -1], [300, 5])

# 64-bit ranges past 2**53, drawn exactly, between draws of other widths (scalars: an array holds a draw past 2**53
# only where a double does)
wide = ((-2**63, 2**63, np.int64), (0, 2**63 - 1, np.int64), (2**62 + 1, 2**63 - 1, np.int64), (-2**63, -2**63 + 2**54 + 1, np.int64),
        (2**63 - 1, 2**63, np.int64), (0, 2**64, np.uint64), (3, 2**64 - 1, np.uint64), (2**63 - 5, 2**63 + 2**33, np.uint64))
for seed in range(3):
    g, r = np.random.default_rng(seed), np.random.RandomState(seed)
    for f in (g.integers, r.randint):
        for lo, hi, dt in wide:
            a = [int(f(lo, hi, dtype=dt)) for _ in range(8)]
            print(a, all(lo <= x < hi for x in a), f(100), f(200, dtype=np.uint8), f(2**33 + 1, size=2).tolist())
        # (bounds in a list, exact too: 2**53 + 1 and 2**60 + 1 aren't doubles)
        print(f(0, [2**53 + 1, 5]).tolist(), f([-2**53 - 1, 2**60, 0], [0, 2**60 + 1, 2**53 + 1]).tolist())
    print(g.bit_generator.state, r.randint(2**32, size=2).tolist())

# A full-width draw can't reject: it is the stream's next 64 bits, which bytes() gives too (the low word first; the
# RandomState's high word first)
for seed in range(3):
    for f, words in ((np.random.default_rng(seed).integers, np.random.default_rng(seed)),
                     (np.random.RandomState(seed).randint, np.random.RandomState(seed))):
        a = [int(f(2**64, dtype=np.uint64)) if i % 2 else int(f(-2**63, 2**63)) + 2**63 for i in range(6)]
        b = [int.from_bytes(words.bytes(4), "little") for _ in range(12)]
        b = [x + 2**32 * y if hasattr(words, "integers") else 2**32 * x + y for x, y in zip(b[::2], b[1::2])]
        print(a == b, a, f(2**64, dtype=np.uint64) == (int.from_bytes(words.bytes(8), "little") if hasattr(words, "integers")
                                                       else words.randint(2**64, dtype=np.uint64)))

# glibc's log at inputs whose rounded result needs its fused sums: through math.log, np.log (short and long arrays),
# and RandomState's exponentials, one at a time and 256 at once
import math
hard = [float.fromhex(h) for h in "0x1.39e0e5afbefafp-1 0x1.51ff34af9e9edp-1 0x1.02c3e8a8befacp-1 0x1.49efc45107b3cp-1 "
        "0x1.3c00160e53844p-3 0x1.82860627f187cp-2 0x1.1f7fcc1c3f944p-2 0x1.27ffb173e1cf6p-2".split()]
print([math.log(x).hex() for x in hard])
print([x.hex() for x in np.log(np.array(hard)).tolist()], [x.hex() for x in np.log(np.array(hard * 50)).tolist()[-8:]])
for n in (None, 1, 255, 256, 1000):
    r = np.random.RandomState(42)
    r.random(568247)
    print(float(np.ravel(r.standard_exponential(n))[0]).hex(), r.random())

# Seeds, parameters and output arrays converted as NumPy converts them, each value alone and with the next draw
R, G = np.random.RandomState, np.random.default_rng
print(R(np.array(3)).random(), R(np.array(0)).random(), R(np.array([3])).random(), R([3]).random(), G([3]).random(),
      G(np.array([3, 4])).random())
for make in (G, R):
    r = make(0)
    print([repr(x) for x in (r.uniform(np.float32(.1), np.float32(1.5)), r.uniform(np.int8(-128), np.int8(127)), r.poisson(np.array(2)),
                             r.uniform(np.int8([-128, 100]), np.int8(127)), r.normal(np.float32(.1), np.float32(.3)),
                             r.exponential(np.float32(.1)), r.normal(np.uint8(250), np.uint8(200), 2), r.random())])
    for f in (lambda: r.poisson(np.nan), lambda: r.uniform(-1e308, 1e308), lambda: r.normal(np.full((1,) * 33, .5)),
              lambda: r.poisson(np.full((1,) * 33, .5)), lambda: r.uniform(0, np.ones((1,) * 33)), lambda: r.exponential(np.ones((1,) * 33)),
              lambda: r.random(size=np.float64(2.0))):
        try:
            print(f())
        except Exception as e:
            print(type(e).__name__, e)
    print(r.random())
o = np.empty((2, 3), order="F")
for f in (G(0).random, G(0).standard_normal, G(0).standard_exponential):
    print(f(out=o) is o, o.tolist(), o.flags.f_contiguous)
print(G(0).random(out=np.asfortranarray(np.zeros((2, 2)))).tolist(), G(0).random(out=np.zeros((3, 2)).T).tolist())
# (an output array of another dtype refused before anything is drawn)
g = G(0)
try:
    g.random(out=np.zeros(2, np.int32))
except TypeError as e:
    print(e, g.random())
# one stream shared by two generators, and by a RandomState and a Generator
b = np.random.PCG64(0)
print(G(b).random(), G(b).random(), G(b).bit_generator is b, np.random.PCG64(0).random_raw(), np.random.MT19937(0).random_raw())
r = R(0)
print(G(r).random(), r.random(), type(np.random.get_bit_generator()).__name__)
# the narrow draws of a RandomState after the first
print(R(0).randint(256, size=6, dtype=np.uint8), R(0).binomial(2**53 + 1, 1))
# doubles are the words of random_raw, and PCG64's are bytes()'s
for seed in range(3):
    w = [int(np.random.PCG64(seed).random_raw())] + [int.from_bytes(G(seed).bytes(8), "little")]
    print(w[0] == w[1], G(seed).random() == (w[0] >> 11) / 2**53)
# a refused shape past 2**53 is NumPy's shape or an error, never another shape
for f in (R(0).random_sample, G(0).random, G(0).standard_normal, R(0).standard_exponential, lambda s: G(0).integers(5, size=s),
          lambda s: R(0).poisson(3, s), lambda s: G(0).uniform(size=s), lambda s: G(0).binomial(5, .5, s)):
    try:
        shape = f((0, 2**53 + 1)).shape
    except NotImplementedError:
        shape = (0, 2**53 + 1)
    print(shape)

# choice without replacement: the tail shuffle past population // 50, or // 20 unshuffled; float32 probabilities
for n, k in ((10001, 200), (10001, 201), (10001, 500), (10001, 501), (20000, 401), (20000, 1000), (20000, 1001)):
    for shuffle in (True, False):
        g = np.random.default_rng(0)
        c = g.choice(n, k, replace=False, shuffle=shuffle)
        print(n, k, shuffle, c[:3], len(set(c.tolist())) == k, g.random())
for r in (np.random.RandomState(0), np.random.default_rng(0)):
    print(r.choice(3, p=np.array([.33333334] * 3, dtype=np.float32)), r.random(), r.choice(4, 3, replace=False, p=[.1, .2, .3, .4]), r.random())
# a population no array could hold
print(np.random.RandomState(0).choice(2**32 + 1), np.random.default_rng(0).choice(2**32 + 1, 3))

# float32 streams: 32-bit draws, so two values use one PCG64 word and random() after an odd count starts a new one
for seed in range(4):
    for name in ("random", "standard_normal", "standard_exponential"):
        g = np.random.default_rng(seed)
        a = getattr(g, name)(200001, dtype=np.float32)
        print(name, a[:3].tolist(), float(a.max()), float(a.sum(dtype=float)), g.random(), repr(getattr(g, name)(dtype=np.float32)))
    g = np.random.default_rng(seed)
    print(g.standard_exponential(3, method="inv").tolist(), g.standard_exponential(3, np.float32, method="inv").tolist())
    words = np.random.default_rng(seed).bytes(12)
    print(np.random.default_rng(seed).random(3, np.float32).tolist() == [(int.from_bytes(words[i:i + 4], "little") >> 8) / 2**24 for i in (0, 4, 8)])

# Philox: its words, the known answer of Random123's philox4x64_10 test vectors (key and counter all ones, then the
# digits of pi), and a stream across blocks
print(np.random.Philox(0).random_raw(), [np.random.Philox(key=2**128 - 1, counter=2**256 - 2).random_raw()])
p = np.random.Philox(key=0x452821e638d01377 | 0xbe5466cf34e90c6c << 64, counter=(0x243f6a8885a308d3 | 0x13198a2e03707344 << 64 | 0xa4093822299f31d0 << 128 | 0x082efa98ec4e6c89 << 192) - 1)
print([hex(p.random_raw()) for _ in range(6)])
g = np.random.Generator(np.random.Philox(3))
print(g.random(5).tolist(), g.standard_normal(300)[-3:].tolist(), g.integers(9, size=7).tolist(), g.random())
