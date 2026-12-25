import numpy as np

# A resampling loop's large calls (issue 12121), each on its fast path and its edges: choice with replacement from
# int, float, string and other pools (np.random and Generator, sizes up to 20,000, tuple and 0 sizes, p=, axis),
# its stream after (the next draws), replace=False; an integer-array gather from a 1-D string array (negative,
# out-of-range, strided and 2-D indices); string == and != against a scalar (NULs, empty, astral, 0-d, views);
# sum and count_nonzero of bool and narrow integer arrays; integer arange; searchsorted; shuffle and permutation


def show(f):
    try:
        r = f()
        if isinstance(r, np.ndarray):
            v = r.ravel().tolist()
            print(r.dtype, r.shape, v[:12], v[-4:], len(v))
        else:
            print(repr(r), type(r).__name__)
    except Exception as e:
        print(type(e).__name__, e)


pools = [np.arange(1000), np.arange(1000) * 0.5, np.arange(7, dtype=np.int32), np.arange(5, dtype=np.float32) / 3,
         np.array(["a"] * 995 + ["b"] * 5), np.array(["apple", "kiwi", "fig", "plums"] * 25),
         np.array([True, False, False]), np.arange(10, dtype=np.uint8), np.arange(30)[::3], np.arange(20)[::-2],
         np.array(["x", "", "yz\U0001F600"]), np.array([1 + 2j, 3 - 1j])]
for size in (None, 1, 7, 300, 5000, 12000, (3, 4), (2, 0), [2, 3], np.int64(9)):
    for pool in pools:
        np.random.seed(5)
        show(lambda: np.random.choice(pool, size))
        print(np.random.randint(0, 10**6, 3).tolist())
        g = np.random.default_rng(5)
        show(lambda: g.choice(pool, size))
        print(g.integers(0, 10**6, 3).tolist())
rs = np.random.RandomState(11)
two = np.array(["Yes"] * 7000 + ["No"] * 5000)
print([int(np.sum(rs.choice(two, 12000) == "Yes")) for _ in range(20)])
g = np.random.default_rng(11)
print([int(np.count_nonzero(g.choice(two, 12000) != "No")) for _ in range(20)])
# (the errors and the paths left as they were: a negative size, a float size, an empty pool, a 2-D pool, axis, p=)
for f in (lambda: np.random.choice(np.arange(3), -1), lambda: np.random.choice(np.arange(3), 2.5),
          lambda: np.random.choice(np.array(["a"]), 0),
          lambda: np.random.default_rng(1).choice(np.array([], dtype=int), 3),
          lambda: np.random.default_rng(1).choice(np.arange(6).reshape(3, 2), 4),
          lambda: np.random.default_rng(1).choice(np.arange(6).reshape(3, 2), 4, axis=1),
          lambda: np.random.default_rng(1).choice(np.array(["a", "b", "c"]), 5, axis=-1),
          lambda: np.random.default_rng(1).choice(5, 4), lambda: np.random.RandomState(1).choice(5, 4),
          lambda: np.random.RandomState(1).choice(np.array(["p", "q", "r"]), 2000, p=[0.5, 0.25, 0.25]),
          lambda: np.random.default_rng(1).choice(np.array(["p", "q", "r"]), 2000, p=[0.5, 0.25, 0.25]),
          lambda: np.random.RandomState(1).choice(np.arange(100), 30, replace=False),
          lambda: np.random.RandomState(1).choice(np.array(["p", "q", "r", "s"]), 3, replace=False, p=[0.1, 0.2, 0.3, 0.4]),
          lambda: np.random.default_rng(1).choice(np.arange(100), 30, replace=False),
          lambda: np.random.RandomState(2).choice(5000, 1200, replace=False),
          lambda: np.random.default_rng(2).choice(20000, 1200, replace=False)):
    show(f)
# gathers from a string array
s = np.array(["ab", "c", "", "d\x00e", "f"])
for idx in (np.array([0, 4, -1, -5, 2]), np.array([2, 2], dtype=np.int32), np.array([1, 0], dtype=np.uint8),
            np.array([[1, 2], [3, 4]]), np.array([0, 1, 2, 3, 4, 5])[::2], np.array([5]), np.array([-6]),
            np.array([], dtype=int), np.array([3, -1], dtype=np.int16), np.array([1, 2], dtype=np.uint64),
            np.arange(12).reshape(3, 4).T % 5):
    show(lambda: s[idx])
show(lambda: s[::2][np.array([0, 2, -1])])
show(lambda: s[::-1][np.array([0, 4])])
show(lambda: np.arange(10.)[np.array([1, -1, 3, -10])])
show(lambda: np.arange(10)[np.array([1, 10])])
show(lambda: np.arange(10.)[np.array([2, -11])])
show(lambda: np.array(["a", "b"]).take(np.array([1, 1, 0])))
# string == and != against a scalar
for arr in (s, np.array(["Yes", "No", "Yes", ""]), np.array("Yes"), np.array([["a", "b"], ["b", "a"]]),
            np.array([["a", "b"], ["b", "a"]]).T, np.array(["a", "b", "a"])[::2], np.array(["\U0001F600", "￿"])):
    for v in ("a", "Yes", "", "d\x00e", "d\x00e\x00", "b\x00", "\U0001F600", np.str_("a")):
        show(lambda: arr == v)
        show(lambda: arr != v)
        show(lambda: v == arr)
        show(lambda: np.equal(arr, v))
show(lambda: s == 3)
show(lambda: s != None)
show(lambda: s < "c")
# sum and count_nonzero
b = np.array([True, False, True, True] * 1000)
for x in (b, b[::3], b.reshape(40, 100), b.reshape(40, 100).T, np.array(True), np.array([], dtype=bool),
          np.arange(-5, 300, dtype=np.int8), np.arange(70000, dtype=np.uint16), np.arange(-9, 9, dtype=np.int32) * 100000000,
          np.array([2**32 - 1] * 5, dtype=np.uint32), np.arange(6.0) - 2, np.array([0.0, -0.0, np.nan, 1e-300]),
          np.array([1 + 0j, 0j, 1j]), np.arange(1, 5, dtype=np.int64)):
    show(lambda: np.sum(x))
    show(lambda: x.sum())
    show(lambda: np.count_nonzero(x))
    show(lambda: np.sum(x, axis=0) if x.ndim else np.sum(x))
    show(lambda: np.sum(x, keepdims=True))
    show(lambda: np.sum(x, dtype=np.int8))
    show(lambda: np.sum(x, initial=5))
    show(lambda: np.count_nonzero(x, axis=0) if x.ndim else np.count_nonzero(x))
    show(lambda: np.count_nonzero(x, keepdims=True))
show(lambda: np.count_nonzero([0, 1, 2]))
show(lambda: np.count_nonzero(np.array([0, None, 2, ""], dtype=object)))
# arange of integers
for args in ((10,), (3, 20, 4), (20, 3, -3), (-5, 5), (0,), (5, 5), (2**53 - 3, 2**53), (-2**53 + 1, -2**53 + 4),
             (0, 2**53, 2**52), (-2**52, 2**52, 2**51), (2**52, -2**52, -2**52 + 1), (np.int64(4),), (3, 10, np.int32(2))):
    show(lambda: np.arange(*args))
show(lambda: np.arange(5, dtype=np.uint64))
show(lambda: np.arange(-3, 2, dtype=np.uint64))
show(lambda: np.arange(2**53 - 3, 2**53, dtype=np.uint64))
# searchsorted
cdf = np.cumsum(np.full(10, 0.1))
u = np.random.RandomState(3).random_sample(25)
for a, v in ((cdf, u), (cdf, u.reshape(5, 5)), (np.array([1, 2, 2, 3]), np.array([2, 2.5, 0, 9])),
             (np.array([3, 1, 2]), np.array([1, 2, 3])), (np.array([], dtype=float), np.array([1.0])),
             (np.arange(5, dtype=np.int32), np.arange(5, dtype=np.float32) + 0.5), (np.array([1.0, 2.0]), np.array(1.5)),
             (np.array([1.0, 2.0]), [0.5, 1.0, 2.0]), (np.arange(10)[::2], np.array([3, 4]))):
    for side in ("left", "right"):
        show(lambda: np.searchsorted(a, v, side=side))
show(lambda: np.searchsorted(np.array([3, 1, 2]), np.array([2]), sorter=np.array([1, 2, 0])))
# shuffle and permutation
for x in (np.arange(10), np.arange(10.0)[::2], np.array([1 + 1j, 2, 3j, 4]), np.array(["a", "bb", "c", "dd"]),
          np.array([None, 1, "x"], dtype=object), np.arange(12).reshape(3, 4), np.arange(1), np.arange(0)):
    y = x.copy()
    np.random.seed(7)
    np.random.shuffle(y)
    print(y.tolist(), np.random.randint(0, 1000))
    y = x.copy()
    g = np.random.default_rng(7)
    g.shuffle(y)
    print(y.tolist(), g.integers(0, 1000))
    np.random.seed(7)
    print(np.random.permutation(x).tolist(), np.random.permutation(5).tolist())
    print(np.random.default_rng(7).permutation(x).tolist())
z = np.arange(10)
z.flags.writeable = False
for f in (lambda: np.random.shuffle(z), lambda: np.random.default_rng(1).shuffle(z)):
    show(f)
w = np.arange(12).reshape(3, 4)
np.random.default_rng(3).shuffle(w, axis=1)
print(w.tolist())
v = np.arange(10)
np.random.seed(4)
np.random.shuffle(v[::3])
print(v.tolist())
lst = list(range(8))
np.random.seed(4)
np.random.shuffle(lst)
print(lst)
# (signalling NaNs and NaN payloads kept bit for bit by every move: shuffle (legacy and Generator, forward and
# reversed views), choice and fancy gathers, float32, complex64 and float64; the stream after each)
b32 = np.array([0x7f800001, 0x3f800000, 0xff800001, 0x40000000, 0x7fc01234, 0x40400000, 0xffc05678, 0x40800000],
               dtype=np.uint32)
# (float64's bits as little-endian uint32 pairs: low word, high word)
b64 = np.array([1, 0x7ff00000, 0, 0x3ff00000, 5, 0xfff00000, 0, 0x40000000, 0x1234, 0x7ff80000, 0, 0x40080000,
                0x5678, 0xfff80000, 0, 0x40100000], dtype=np.uint32)
words = lambda x: np.frombuffer(x.tobytes(), dtype=np.uint32).tolist()
for dtype, bits in ((np.float32, b32), (np.complex64, b32), (np.float64, b64), (np.complex128, b64)):
    for kind in ("legacy", "generator"):
        for stride in (1, -1):
            base = np.frombuffer(bits.tobytes(), dtype=dtype).copy()
            a = base[::stride]
            if kind == "legacy":
                np.random.seed(7)
                np.random.shuffle(a)
                nxt = np.random.randint(0, 1000)
            else:
                g = np.random.default_rng(7)
                g.shuffle(a)
                nxt = g.integers(0, 1000)
            print(np.dtype(dtype).name, kind, stride, words(base), int(nxt))
    pool = np.frombuffer(bits.tobytes(), dtype=dtype).copy()
    if pool.dtype.kind == "c":
        continue
    np.random.seed(3)
    print(words(np.random.choice(pool, 300)[:16]), np.random.randint(0, 1000))
    g = np.random.default_rng(3)
    print(words(g.choice(pool, 300)[:16]), int(g.integers(0, 1000)))
    print(words(pool[np.array([0, 2, -2, -8, 6, 4])]), words(pool[::-1][np.array([1, 3, -1])]), words(pool.take([2, 0])))
    print(words(np.random.RandomState(5).permutation(pool)), words(np.random.default_rng(5).permutation(pool)))
# (review witnesses: a refused choice draws nothing; signalling NaN bytes through shuffle; bool sums of raw bytes,
# shuffled or not; integer arange with a huge step; how often a size's __index__ is read)
for mk, draw in ((lambda: np.random.RandomState(3), lambda g: g.randint(1_000_000)),
                 (lambda: np.random.default_rng(3), lambda g: int(g.integers(1_000_000)))):
    for pool in (np.arange(8), np.array(["a", "b"]), np.arange(4.0)):
        g = mk()
        try:
            g.choice(pool, (1,) * 65)
        except ValueError as e:
            print("ValueError")
        print(draw(g))
for hx, dt in (("0100807f0000803f00000080770780ff", np.float32), ("0100807f770780ff0000803f00000080", np.complex64)):
    a = np.frombuffer(bytearray.fromhex(hx), dt)
    np.random.RandomState(3).shuffle(a)
    print(a.tobytes().hex())
    a = np.frombuffer(bytearray.fromhex(hx), dt)
    np.random.default_rng(3).shuffle(a)
    print(a.tobytes().hex())
for shuf in (None, np.random.RandomState(3).shuffle, np.random.default_rng(3).shuffle):
    b = np.frombuffer(bytearray([2, 128, 0, 1]), dtype=bool)
    if shuf is not None:
        shuf(b)
    print(b.sum(), np.sum(b), np.count_nonzero(b))
print(np.frombuffer(b"\x02\x00\xff\x01", dtype=bool).sum())
for args in ((1, 2, 10**400), (1, 2, -10**400), (5, 0, -10**400), (0, 3, 2**60), (2**52, 2**53, 2**53)):
    show(lambda: np.arange(*args, dtype=np.int64))
# (a size at 2**53 kept exactly; one past int64 refused before any draw, in NumPy's words)
for mk, draw in ((lambda: np.random.RandomState(3), lambda g: g.randint(1_000_000)),
                 (lambda: np.random.default_rng(3), lambda g: int(g.integers(1_000_000)))):
    g = mk()
    print(g.choice(np.arange(8), size=(0, 2**53)).shape, draw(g))
    g = mk()
    try:
        g.choice(np.arange(8), size=(0, 10**400))
    except OverflowError as e:
        print("OverflowError", e)
    print(draw(g))
