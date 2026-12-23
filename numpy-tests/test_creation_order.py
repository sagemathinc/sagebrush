# The creation functions' errors in NumPy's order, each object converted once, sequences of any class, their
# inhomogeneous shapes; DType classes, NumPy integers at the ends of their types, np.vectorize of ufuncs and instances
import array, warnings
from collections import deque, UserList
from fractions import Fraction
import numpy as np

warnings.simplefilter("always")
warnings.showwarning = lambda m, *a, **k: print("  warning:", m)


class Once:
    calls = 0
    def __float__(self): Once.calls += 1; return 1.5
class Index:
    calls = 0
    def __index__(self): Index.calls += 1; return 3
class Add5:
    def __call__(self, x): return x + 5
class Bad:
    def __len__(self): return 3
    def __getitem__(self, i): raise ZeroDivisionError("item")
class Seq:
    def __init__(self, v): self.v = v
    def __len__(self): return len(self.v)
    def __getitem__(self, i): return self.v[i]
    def __repr__(self): return "Seq(%r)" % (self.v,)


def show(name, f):
    try:
        r = f()
        print(name, repr(r).replace("\n", ""), getattr(r, "dtype", ""), getattr(r, "shape", ""))
    except Exception as e:
        print(name, type(e).__name__, e)


# np.vectorize of functions with other or no docstrings
show("instance", lambda: np.vectorize(Add5())([1, 2]))
show("sin", lambda: np.vectorize(np.sin)([1., 2]))
show("add", lambda: np.vectorize(np.add)([1., 2], 1))
show("decorated", lambda: np.vectorize(otypes="d")(np.negative)([1, 2]))
show("no outputs", lambda: np.vectorize(abs, otypes="")([1, 2]))
show("text", lambda: np.vectorize(lambda x: (x, x), otypes="U")([1, 2]))
seen = []
np.vectorize(seen.append, otypes="O")(np.asfortranarray(np.arange(6).reshape(2, 3)))
print("memory order", seen)
for a in (np.asfortranarray(np.ones((2, 3))), np.ones((2, 3)), np.ones((2, 3))[::-1], np.ones((2, 3, 4)).transpose(1, 0, 2), np.array(3.)):
    r = np.vectorize(lambda x: x + 1)(a)
    print("flags", r.shape, r.strides, r.flags.c_contiguous, r.flags.f_contiguous, r.flags.owndata)

# one conversion of each object
z = np.zeros(2, complex)
for name, f in (("array", lambda x: np.array([x], complex)), ("item", lambda x: z.__setitem__(0, x)), ("full", lambda x: np.full(2, x, complex)),
                ("float", lambda x: np.array([x], float)), ("asarray", lambda x: np.asarray([[x]], "c8"))):
    for c in (Once, Index):
        c.calls = 0
        f(c())
        print("calls", name, c.__name__, c.calls)

# NumPy integers and DType classes in arange
low = np.int64(-2 ** 63)
for dt in ("c8", "f8", "f4"):
    show("arange " + dt, lambda: np.arange(0, low, dtype=dt))
    show("arange 1 " + dt, lambda: np.arange(low, dtype=dt))
show("out of bounds", lambda: np.arange(np.int32(-100), 10, np.uint8(1), dtype="u8"))
for a in ((np.uint8(255), 7, 5), (np.uint8(3), 0, -1), (np.uint8(5), np.uint8(3), 300), (np.uint8(250), 255, 5),
          (np.int8(-100), np.int8(100), np.int8(50)), (np.int8(100), np.int8(120), np.int8(100)), (np.uint8(0), np.uint8(255), 100)):
    show("wrap %r" % (a,), lambda: np.arange(*a))
for f in (lambda t: np.arange(3, dtype=t), lambda t: np.arange(Fraction(1, 3), dtype=t), lambda t: np.linspace(1, 10, 2, dtype=t),
          lambda t: np.logspace(1, 2, 2, dtype=t), lambda t: np.geomspace(1, 10, 2, dtype=t), lambda t: np.eye(2, dtype=t)):
    for t in (np.dtypes.Float32DType, np.dtypes.Int16DType):
        show(t.__name__, lambda: f(t))
show("object and complex", lambda: np.arange(np.array(Fraction(1, 3), object), 1 + 2j))

# the order of the refusals
for dt in ("bad", 5):
    for x in (Bad(), [Bad()], deque([Bad()])):
        show("dtype first", lambda: np.array(x, dtype=dt))
A = np.arange(3)
show("full negative", lambda: np.full(-1, object(), "i8"))
show("full large", lambda: np.full((2 ** 40, 2 ** 40), range(3), complex))
show("eye", lambda: np.eye(2.5, dtype=A))
show("promote", lambda: np.promote_types("bad", None))
show("promote None", lambda: np.promote_types("i4", None))
for f in (np.array, np.asarray, np.asanyarray):
    show("like", lambda: f([1], like=5))
    show("like, order", lambda: f([1], order="X", like=5))
    show("like, dtype", lambda: f([1], dtype="bad", like=5))
    show("like, abstract", lambda: f([1], dtype=np.floating, like=5))
show("like, ndmin", lambda: np.array([1], ndmin=65, like=5))
show("like, copy", lambda: np.array([1], copy="x", like=5))
show("arange like", lambda: np.arange(3, dtype="bad", like=5))

# ndmax= of any sequence
for x in ([[1, 2], [3, 4]], Seq([Seq([1, 2]), Seq([3, 4])]), deque([deque([1, 2]), deque([3, 4])]), bytearray(b"ab"), np.ones((2, 2)), [bytearray(b"ab")]):
    for n in (0, 1, 2, 3):
        show("ndmax %d" % n, lambda: (lambda r: (r.dtype, r.shape))(np.array(x, ndmax=n)))
show("ndmax", lambda: np.array([1], ndmax=65))

# shapes of nested sequences, the misfits' too
state = [7]
def rnd(n):
    state[0] = (state[0] * 1103515245 + 12345) % 2 ** 31
    return (state[0] >> 8) % n
leaves = [1, 2, 3, 4, 5, 2.5, "a", None, np.arange(2), np.arange(3), np.float32(2), bytearray(b"xy"), 1j]
kinds = [list, tuple, deque, UserList, Seq]
def nest(depth, regular):
    if depth == 0 or rnd(12 if regular else 5) == 0:
        return leaves[rnd(5 if plain else len(leaves))]
    n = 2 if rnd(8) else rnd(4)
    return kinds[rnd(5)]([nest(depth - 1, regular) for _ in range(n)])
for i in range(800):
    plain = i % 4 < 2
    x = [nest(1 + rnd(3), i % 2) for _ in range(1 + rnd(3))]
    kw = ({}, {}, {"dtype": float}, {"dtype": complex}, {"dtype": str}, {"dtype": object})[rnd(6)]
    try:
        r = np.array(x, **kw)
        print(i, kw, r.shape, r.dtype, r.tolist())
    except Exception as e:
        print(i, type(e).__name__, e)
show("wide scalar", lambda: np.array([[object], np.int64(2 ** 62 + 1)]))
show("deques", lambda: np.array([deque([1, 2, 3]) for _ in range(3000)]).sum(axis=0))
