# RandomState.randint with a zero-length size (#6428): an empty array of the dtype, whatever the bounds (equal,
# reversed, out of the dtype's range, floats or arrays), and no draw from the stream; an unsupported dtype is
# refused first, and an empty size () or None still checks the bounds.
import warnings
import numpy as np

warnings.simplefilter("ignore")


def show(name, f):
    try:
        r = f()
        print(name, repr(r), r.shape, r.dtype)
    except Exception as e:
        print(name, "!!", type(e).__name__, e)


rs = np.random.RandomState
z = type("IndexedZero", (), {"__index__": lambda self: 0})()
for name, f in [
    ("equal", lambda: rs(3).randint(3, 3, 0)),
    ("reversed", lambda: rs(3).randint(5, 3, 0)),
    ("high-none", lambda: rs(3).randint(3, size=0)),
    ("high-none-zero", lambda: rs(3).randint(0, size=0)),
    ("high-none-negative", lambda: rs(3).randint(-1, size=0)),
    ("tuple", lambda: rs(3).randint(3, 3, (2, 0))),
    ("list", lambda: rs(3).randint(3, 3, [0, 2])),
    ("one-tuple", lambda: rs(3).randint(3, 3, (0,))),
    ("numpy-size", lambda: rs(3).randint(3, 3, np.int64(0))),
    ("dtype-int", lambda: rs(3).randint(3, 3, 0, dtype=int)),
    ("dtype-int8", lambda: rs(3).randint(3, 3, 0, dtype=np.int8)),
    ("dtype-uint8", lambda: rs(3).randint(3, 3, 0, dtype=np.uint8)),
    ("dtype-uint64", lambda: rs(3).randint(3, 3, 0, dtype=np.uint64)),
    ("dtype-bool", lambda: rs(3).randint(3, 3, 0, dtype=bool)),
    ("uint8-negative", lambda: rs(3).randint(-5, -5, 0, dtype=np.uint8)),
    ("int8-beyond", lambda: rs(3).randint(300, 300, 0, dtype=np.int8)),
    ("beyond-int64", lambda: rs(3).randint(2**70, 2**70, 0)),
    ("float-bounds", lambda: rs(3).randint(3.5, 3.5, 0)),
    ("array-bounds", lambda: rs(3).randint(np.array([3, 4]), 3, 0)),
    ("random_integers", lambda: rs(3).random_integers(3, 2, 0)),
    ("module", lambda: np.random.randint(3, 3, 0)),
    ("nonempty", lambda: rs(3).randint(3, 6, (2, 2))),
    # refused
    ("equal-empty-tuple", lambda: rs(3).randint(3, 3, ())),
    ("equal-nonempty", lambda: rs(3).randint(3, 3, 2)),
    ("negative-dim", lambda: rs(3).randint(3, 3, (0, -1))),
    ("dtype-float", lambda: rs(3).randint(3, 3, 0, dtype=float)),
    ("dtype-float-draw", lambda: rs(3).randint(3, 6, 5, dtype=float)),
    ("dtype-complex", lambda: rs(3).randint(3, 6, 0, dtype=complex)),
    # (review of #8627: sequence sizes, sizes whose product is not 0, NumPy's dtype refusals, type codes)
    ("array-size", lambda: rs(3).randint(3, 3, np.array([2, 0]))),
    ("range-size", lambda: rs(3).randint(3, 3, range(2))),
    ("memoryview-size", lambda: rs(3).randint(3, 3, memoryview(bytes([2, 0])))),
    ("negative-size", lambda: rs(3).randint(3, 3, -1)),
    ("negative-pair", lambda: rs(3).randint(3, 3, (-1, -1))),
    ("range-one", lambda: rs(3).randint(3, 3, range(1, 2))),
    ("index-only", lambda: rs(3).randint(3, 3, z)),
    ("index-only-pair", lambda: rs(3).randint(3, 3, (2, z))),
    ("dtype-float16", lambda: rs(3).randint(3, 3, 0, dtype="float16")),
    ("dtype-longdouble", lambda: rs(3).randint(3, 3, 0, dtype="longdouble")),
    ("dtype-clongdouble", lambda: rs(3).randint(0, 2, dtype="G")),
    ("dtype-big-endian", lambda: rs(3).randint(0, 2, 0, dtype=">i2")),
    ("dtype-big-endian-u4", lambda: rs(3).randint(0, 2, (2, 0), dtype=">u4")),
    ("dtype-big-endian-byte", lambda: rs(3).randint(0, 2, 0, dtype=">b")),
    ("dtype-little-endian", lambda: rs(3).randint(0, 2, 0, dtype="<i8")),
] + [("code-" + c, lambda c=c: rs(3).randint(0, 2, 0, dtype=c)) for c in "bBhHiIlLqQpP?"]:
    show(name, f)

for name, f in [
    ("equal-scalar", lambda: rs(3).randint(3, 3)),
    ("float32-scalar", lambda: rs(3).randint(3, 6, dtype=np.float32)),
]:
    try:
        print(name, f())
    except Exception as e:
        print(name, "!!", type(e).__name__, e)

# (a non-native byte order is read as native, with NumPy's DeprecationWarning; a one-byte type has no byte order)
for d in [">i2", ">u4", ">b", "<i2"]:
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        r = rs(3).randint(0, 2, dtype=d)
        print("warn", d, int(r), [(c.category.__name__, str(c.message)) for c in w])
    print("warn-draw", d, rs(3).randint(0, 2, 3, dtype=d).dtype)

# (random_integers reads high as one integer: an array is refused, a float truncated)
for name, f in [
    ("ri-array-high", lambda: rs(3).random_integers(3, np.array([2, 3]), 0)),
    ("ri-array-only", lambda: rs(3).random_integers(np.array([2, 3]), None, 0)),
    ("ri-array-low", lambda: rs(3).random_integers(np.array([2, 3]), 3, 0)),
    ("ri-float-high", lambda: rs(3).random_integers(3, 2.7, 3)),
    ("ri-float-empty", lambda: rs(3).random_integers(3, 2.5, 0)),
]:
    try:
        print(name, repr(f()))
    except Exception as e:
        print(name, "!!", type(e).__name__)

# (the empty draw takes nothing from the stream)
r = rs(3)
r.randint(3, 3, 0)
r.randint(0, 10, (3, 0))
print("stream", r.randint(10), r.randint(0, 100, 4).tolist(), rs(3).randint(10))
