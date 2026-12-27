# numpy.random.Generator's argument contracts (test/stats_oracle_gen.py records NumPy's results into
# test/stats-oracle.json): integers' dtype and its bounds, uniform's interval, and the axis of shuffle,
# permutation, permuted and choice.
DATA = ""
PRELUDE = """import numpy as np
g = lambda: np.random.default_rng(0)
def kind(r):
    return [type(r).__name__, str(getattr(r, 'dtype', '')), list(np.shape(r)), bool(np.all((np.asarray(r) >= 0) & (np.asarray(r) < 300)))]
"""
CASES = [
    ("int-uint8-low", "out = g().integers(-1, 255, size=3, dtype=np.uint8)"),
    ("int-uint8-high", "out = g().integers(0, 257, size=3, dtype=np.uint8)"),
    ("int-uint8-full", "out = kind(g().integers(0, 256, size=3, dtype=np.uint8))"),
    ("int-uint8-endpoint-ok", "out = kind(g().integers(0, 255, endpoint=True, dtype=np.uint8))"),
    ("int-uint8-endpoint-high", "out = g().integers(0, 256, endpoint=True, dtype=np.uint8)"),
    ("int-uint8-scalar", "out = kind(g().integers(0, 2, dtype=np.uint8))"),
    ("int-float64", "out = g().integers(0, 2, dtype=np.float64)"),
    ("int-float", "out = g().integers(0, 2, dtype=float)"),
    ("int-float-empty", "out = g().integers(0, 2, size=0, dtype=float)"),
    ("int-complex", "out = g().integers(0, 2, dtype=np.complex128)"),
    ("int-object", "out = g().integers(0, 2, size=2, dtype='O')"),
    ("int-str", "out = g().integers(0, 2, dtype='U')"),
    ("int-bool-type", "r = g().integers(0, 2, dtype=bool); out = [type(r).__name__, r in (True, False)]"),
    ("int-bool-high", "out = g().integers(0, 3, dtype=bool)"),
    ("int-bool-low", "out = g().integers(-1, 1, dtype=bool)"),
    ("int-bool-array-high", "out = g().integers(0, 3, size=2, dtype=bool)"),
    ("int-bool-one", "out = kind(g().integers(0, 1, dtype=bool))"),
    ("int-int8-low", "out = g().integers(-129, 0, dtype='i1')"),
    ("int-int8-full", "r = g().integers(-128, 128, size=4, dtype='i1'); out = [str(r.dtype), bool(np.all((r >= -128) & (r < 128)))]"),
    ("int-int8-equal", "out = g().integers(3, 3, dtype='i1')"),
    ("int-int8-reversed", "out = g().integers(300, 3, dtype='i1')"),
    ("int-int16-npint", "out = kind(g().integers(np.int64(3), dtype=np.int16))"),
    ("int-int32", "out = kind(g().integers(0, 2, dtype='int32'))"),
    ("int-python-int", "r = g().integers(0, 2, dtype=int); out = [type(r).__name__, r]"),
    ("int-dtype-int", "r = g().integers(3, dtype=np.dtype(int)); out = [type(r).__name__, int(r)]"),
    ("int-int64", "r = g().integers(0, 10, dtype=np.int64); out = [type(r).__name__, int(r)]"),
    ("int-uint64-high", "out = g().integers(0, 2**64 + 1, dtype=np.uint64)"),
    ("int-float-high", "out = kind(g().integers(2.5, dtype=np.uint8))"),
    ("int-size-empty-tuple", "out = kind(g().integers(0, 2, size=(), dtype=np.uint8))"),
    ("int-empty-out-of-bounds", "r = g().integers(-1, 2, size=0, dtype=np.uint8); out = [str(r.dtype), list(r.shape)]"),
    ("int-empty-2d", "r = g().integers(0, 300, size=(2, 0), dtype=np.uint8); out = [str(r.dtype), list(r.shape)]"),
    ("int-empty-reversed", "r = g().integers(5, 1, size=0); out = [str(r.dtype), list(r.shape)]"),
    ("int-stream", "r = g(); out = r.integers(0, 1000, size=5).tolist() + [int(r.integers(10**6))]"),
    ("int-uint8-stream", "out = np.random.default_rng(42).integers(0, 100, 5, dtype=np.uint8).tolist()"),
    ("int-legacy-stream", "out = np.random.RandomState(42).randint(0, 100, 5, dtype=np.uint8).tolist()"),
    ("int-interleaved", """
r = np.random.default_rng(42)
out = [int(r.integers(100, dtype=np.uint8)), int(r.integers(100, dtype=np.uint8)),
       r.integers(-100, 100, 3, dtype=np.int16).tolist(), r.random(),
       r.integers(2, size=7, dtype=bool).tolist(), r.integers(2**32, size=3, dtype=np.uint32).tolist()]
"""),
    ("int-legacy-interleaved", """
r = np.random.RandomState(42)
out = [int(r.randint(100, dtype=np.uint8)), int(r.randint(100, dtype=np.uint8)),
       r.randint(-100, 100, 3, dtype=np.int16).tolist(), r.random_sample(),
       r.randint(2, size=7, dtype=bool).tolist(), r.randint(2**32, size=3, dtype=np.uint32).tolist()]
"""),
    ("int-array-bounds", """
r = g()
out = [r.integers(np.array([0, 127, 255])[::-1], dtype=np.uint8, endpoint=True).tolist(),
       r.integers([0.2, 1, 0], [0.9, 2, 256], dtype=np.uint8).tolist(),
       r.integers(np.array(0), np.array(1), size=(), dtype=bool, endpoint=True).tolist()]
"""),
    ("int-broadcast-invalid", """
r = g()
try:
    r.integers([0, 1], [100, 1], dtype=np.uint8)
except ValueError:
    out = r.bit_generator.state == g().bit_generator.state
"""),
    ("int-wide-scalar", """
r = g()
s = np.random.RandomState(0)
out = [[str(f(-2**63, 2**63)), str(f(2**64, dtype=np.uint64)), str(f(2**60 + 1, 2**60 + 99))]
       for f in (r.integers, s.randint)]
"""),
    ("int-nan-bound", """
out = [np.random.default_rng(42).integers(0, [np.nan], dtype=np.uint8).tolist(), np.random.RandomState(42).randint([np.nan], 5, dtype=np.int32).tolist(),
       np.random.default_rng(42).integers([np.nan], [np.nan], dtype=np.uint32).tolist()]
"""),
    ("int-nan-bound-64", "out = g().integers(0, [np.nan])"),
    ("int-inf-bound-64", "out = g().integers(0, [np.inf])"),
    ("int-inf-bound", "out = g().integers(0, [np.inf], dtype=np.uint8)"),
    ("int-fraction-endpoint", "out = g().integers([-0.5, 0], [127.9, 1.5], (3, 2), dtype=np.int8, endpoint=True).tolist()"),
    ("int-fraction-endpoint-high", "out = g().integers(0, [128.0], dtype=np.int8, endpoint=True)"),
    ("int-fraction-low", "out = g().integers([-0.5], 5, dtype=np.uint8)"),
    ("int-object-bounds", """
r = g()
out = [r.integers(np.array([0, 3], object), np.array([5.5, 9], object), dtype=np.int16).tolist(),
       r.integers(0, np.array([7, '9'], object)).tolist(), r.random()]
"""),
    ("int-object-none", "out = g().integers(0, np.array([None], object))"),
    ("int-wide-array-bounds", """
out = []
for f in (np.random.default_rng(42).integers, np.random.RandomState(42).randint):
    out += [[str(x) for x in f([0, 0, 2**60], [2**53 + 1, 5, 2**60 + 1])], int(f(100))]
"""),
    ("int-dtypes", """
out = []
for dt, lo, hi in ((np.bool_, 0, 1), (np.int8, -128, 32), (np.uint8, 0, 128),
                   (np.int16, -32768, 1), (np.uint16, 0, 32768), (np.int32, -2**31, 0),
                   (np.uint32, 0, 2**32-1), (np.int64, -2**39, 0), (np.uint64, 0, 2**40)):
    r = np.random.default_rng(7)
    s = np.random.RandomState(7)
    for f in (r.integers, s.randint):
        a = f(lo, hi+1, (2, 3), dt)
        x = f(lo, hi+1, dtype=dt)
        b = f([[lo], [0]], [1, hi+1], dtype=dt)
        out.append([str(a.dtype), a.tolist(), type(x).__name__, int(x), b.tolist()])
    out.append(r.integers([[lo], [0]], [0, hi], (2, 2, 2), dt, endpoint=True).tolist())
"""),
    ("uni-reversed", "out = g().uniform(2, 1, 3)"),
    ("uni-reversed-scalar", "out = g().uniform(2, 1)"),
    ("uni-reversed-empty", "out = g().uniform(2, 1, size=0)"),
    ("uni-reversed-array", "out = g().uniform([0, 2], [1, 1])"),
    ("uni-reversed-0d", "out = g().uniform(np.array(2), np.array(1))"),
    ("uni-equal", "out = g().uniform(1, 1, 2).tolist()"),
    ("uni-inf", "out = g().uniform(0, np.inf)"),
    ("uni-neg-inf", "out = g().uniform(-np.inf, 0, 2)"),
    ("uni-inf-low", "out = g().uniform(np.inf, 0)"),
    ("uni-nan", "out = g().uniform(0, np.nan)"),
    ("uni-nan-low", "out = g().uniform(np.nan, 1)"),
    ("uni-overflow", "out = g().uniform(-1e308, 1e308)"),
    ("uni-array-inf", "out = g().uniform([0, np.inf], [1, np.inf])"),
    ("uni-stream", "out = g().uniform(1, 2, 3).tolist()"),
    ("shuf-row", "a = np.arange(6).reshape(1, 6); g().shuffle(a, axis=1); out = a.tolist()"),
    ("shuf-axis1", "a = np.arange(12).reshape(3, 4); g().shuffle(a, axis=1); out = a.tolist()"),
    ("shuf-axis-neg", "a = np.arange(12).reshape(3, 4); g().shuffle(a, axis=-1); out = a.tolist()"),
    ("shuf-axis0", "a = np.arange(12).reshape(3, 4); g().shuffle(a, axis=0); out = a.tolist()"),
    ("shuf-3d-axis2", "a = np.arange(24).reshape(2, 3, 4); g().shuffle(a, axis=2); out = a.tolist()"),
    ("shuf-1d", "a = np.arange(8); g().shuffle(a, axis=-1); out = a.tolist()"),
    ("shuf-axis-out", "g().shuffle(np.arange(6).reshape(1, 6), axis=50); out = 0"),
    ("shuf-list-axis", "g().shuffle([1, 2, 3], axis=1); out = 0"),
    ("shuf-list", "a = [1, 2, 3, 4]; g().shuffle(a, axis=0); out = a"),
    ("perm-axis1", "out = g().permutation(np.arange(6).reshape(2, 3), axis=1).tolist()"),
    ("perm-axis-neg", "out = g().permutation(np.arange(6).reshape(2, 3), axis=-1).tolist()"),
    ("perm-axis0", "out = g().permutation(np.arange(12).reshape(4, 3)).tolist()"),
    ("perm-3d-axis1", "out = g().permutation(np.arange(24).reshape(2, 3, 4), axis=1).tolist()"),
    ("perm-axis-out", "out = g().permutation(np.arange(6).reshape(2, 3), axis=2)"),
    ("perm-0d", "out = g().permutation(np.array(3))"),
    ("perm-list-axis1", "out = g().permutation([[1, 2], [3, 4]], axis=1).tolist()"),
    ("perm-int-axis", "out = g().permutation(5, axis=1).tolist()"),
    ("perm-copy", "a = np.arange(5); b = g().permutation(a); out = [a.tolist(), b.tolist()]"),
    ("pmd-axis1", "out = g().permuted(np.arange(12).reshape(3, 4), axis=1).tolist()"),
    ("pmd-axis0", "out = g().permuted(np.arange(12).reshape(3, 4), axis=0).tolist()"),
    ("pmd-none", "out = g().permuted(np.arange(12).reshape(3, 4)).tolist()"),
    ("pmd-3d-axis1", "out = g().permuted(np.arange(24).reshape(2, 3, 4), axis=1).tolist()"),
    ("pmd-3d-axis0", "out = g().permuted(np.arange(24).reshape(2, 3, 4), axis=0).tolist()"),
    ("pmd-axis-out", "out = g().permuted(np.arange(12).reshape(3, 4), axis=3)"),
    ("pmd-out-list", "out = g().permuted([1, 2, 3], out=[0, 0, 0])"),
    ("pmd-out-shape", "out = g().permuted([1, 2, 3], out=np.zeros(2))"),
    ("pmd-out-cast", "out = g().permuted([1, 2, 3], out=np.zeros(3, np.int32))"),
    ("pmd-out", "o = np.zeros(3); r = g().permuted([1, 2, 3], out=o); out = [r is o, o.tolist()]"),
    ("pmd-x-unchanged", "a = np.arange(6); g().permuted(a); out = a.tolist()"),
    ("ch-row", "r = g().choice(np.arange(6).reshape(1, 6), size=2, axis=1); out = [list(r.shape), r.tolist()]"),
    ("ch-axis1-none", "out = g().choice(np.arange(6).reshape(2, 3), axis=1).tolist()"),
    ("ch-axis1-2d-size", "out = g().choice(np.arange(6).reshape(2, 3), size=(2, 2), axis=1).tolist()"),
    ("ch-axis1-noreplace", "out = g().choice(np.arange(6).reshape(2, 3), size=2, axis=1, replace=False).tolist()"),
    ("ch-axis-out", "out = g().choice(np.arange(6).reshape(2, 3), size=2, axis=2)"),
    ("ch-axis-neg-p", "out = g().choice(np.arange(6).reshape(2, 3), size=2, axis=-1, p=[0.2, 0.3, 0.5]).tolist()"),
    ("ch-axis1-too-many", "out = g().choice(np.arange(6).reshape(2, 3), size=4, axis=1, replace=False)"),
    ("ch-int-axis", "out = g().choice(5, size=2, axis=1).tolist()"),
    ("ch-list-axis", "out = g().choice([1, 2, 3], size=2, axis=1)"),
    ("ch-axis0-2d", "out = g().choice(np.arange(12).reshape(4, 3), size=3).tolist()"),
    ("ch-1d", "out = g().choice(np.arange(10, 20), size=4).tolist()"),
    ("ch-0d", "out = g().choice(np.array(5), 2).tolist()"),
    ("ch-0d-scalar", "r = g().choice(np.array(5)); out = [type(r).__name__, int(r)]"),
    ("ch-0d-axis", "out = g().choice(np.array(5), 2, axis=1).tolist()"),
    ("ch-0d-float", "out = g().choice(np.array(2.5), 2)"),
    ("ch-0d-zero", "out = g().choice(np.array(0), 2)"),
    ("ch-npint", "out = g().choice(np.int64(5), 2).tolist()"),
    ("ch-negative", "out = g().choice(-1)"),
    ("ch-zero-empty", "r = g().choice(0, size=(2, 0)); out = [str(r.dtype), list(r.shape)]"),
    ("ch-empty", "out = g().choice([], 2)"),
    ("ch-empty-none", "r = g().choice([], 0); out = [str(r.dtype), list(r.shape)]"),
    ("ch-empty-axis", "r = g().choice(np.zeros((2, 0)), 0, axis=1); out = [str(r.dtype), list(r.shape)]"),
    ("ch-str", "out = g().choice('abc')"),
    ("ch-float", "out = g().choice(2.5)"),
    ("ch-noreplace-int", "out = g().choice(3, 2, replace=False).tolist()"),
    ("ch-int-types", "out = [type(g().choice(5)).__name__, type(g().choice(5, replace=False)).__name__, type(g().choice(5, p=[0.2] * 5)).__name__, type(g().choice([1, 2, 3])).__name__, type(g().choice(5, size=())).__name__]"),
    ("ch-int-huge", "r = g(); out = [r.choice(10**10), r.choice(10**10, 3).tolist(), g().choice(10**10, 2, replace=False).tolist(), str(r.choice(10**10, 2).dtype)]"),
]
