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
]:
    show(name, f)

for name, f in [
    ("equal-scalar", lambda: rs(3).randint(3, 3)),
    ("float32-scalar", lambda: rs(3).randint(3, 6, dtype=np.float32)),
]:
    try:
        print(name, f())
    except Exception as e:
        print(name, "!!", type(e).__name__, e)

# (the empty draw takes nothing from the stream)
r = rs(3)
r.randint(3, 3, 0)
r.randint(0, 10, (3, 0))
print("stream", r.randint(10), r.randint(0, 100, 4).tolist(), rs(3).randint(10))
