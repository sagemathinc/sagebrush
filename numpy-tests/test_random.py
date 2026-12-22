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
