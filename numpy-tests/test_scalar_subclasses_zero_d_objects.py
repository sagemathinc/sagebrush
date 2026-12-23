# classes derived from the NumPy scalar types; a 0-d array with an object that is no array; 0-d elements put into object
# arrays; np.bool_'s operators with an __array__ object; matmul's axes= counted in out='s dimensions
import datetime
import warnings
import numpy as np

warnings.simplefilter("ignore")


class I(np.int64):
    pass


class U(np.uint8):
    pass


class F(np.float64):
    pass


class T(np.float64):
    def __new__(cls, x, tag):
        self = super().__new__(cls, x)
        self.tag = tag
        return self


class L(list):
    __array_priority__ = 100.0

    def __radd__(self, other):
        return "radd"


class W:
    def __array__(self, dtype=None, copy=None):
        return np.array([True, False])


class M:
    def __rmul__(self, other):
        return "rmul", type(other).__name__


def show(f):
    try:
        r = f()
    except Exception as e:
        print(type(e).__name__)
        return
    for x in r if isinstance(r, tuple) else (r,):
        print(type(x).__name__, repr(x).replace("\n", ""), end="; ")
    print()


for s in (I(3), U(200), F(1.5)):
    for f in (lambda: s.item(), lambda: s.tolist(), lambda: round(s), lambda: round(s, 1), lambda: s.dtype, lambda: s.nbytes,
              lambda: s.itemsize, lambda: s.imag, lambda: s.conjugate(), lambda: s + 255, lambda: s * np.uint8(100), lambda: -s,
              lambda: np.arange(3) + s, lambda: np.array([s]).dtype, lambda: divmod(s, 7)):
        show(f)
show(lambda: T(1.5, "t").imag)
show(lambda: U(7) + 255)

a, day = np.array([2, 3]), datetime.timedelta(1)
for z in (a[0, ...], np.array(2), np.array(2.5)):
    for f in (lambda: day * z, lambda: z * day, lambda: day / z, lambda: day // z, lambda: z * M(), lambda: z + None,
              lambda: divmod(z, object()), lambda: divmod(None, z)):
        show(f)
show(lambda: np.float64(2) + L([1, 2]))
show(lambda: np.array([2.0, 3.0]) + L([1, 2]))
show(lambda: np.bool_(True) | W())
show(lambda: np.bool_(True) & W())
show(lambda: np.bool_(True) ^ W())

z = np.array([1.5, 2.0])
for key in ((..., 0), (0, ...), 0, slice(None)):
    o = np.array([1, "a", None], dtype=object)
    o[key] = z[..., 1]
    z[1] = 99
    print(key, [type(x).__name__ for x in o], [str(x) for x in o])
    z[1] = 2.0

m = np.arange(6).reshape(2, 3)
show(lambda: np.interp(np.array(True), [0, 1, 5], [0, 1, 5]))
show(lambda: np.interp((m > 1)[0, ..., 0], [0, 1, 5], [0, 1, 5]))
show(lambda: np.interp(np.array(True), [0, 1, 5], [0, 1, 5], period=4))
show(lambda: np.histogram([1, 2, 3], np.array(True)))
show(lambda: np.percentile([1, 2, 3], np.array(1j)))
show(lambda: np.bincount([1, 2], minlength=np.array(4)))
show(lambda: np.bincount([1, 2], minlength=1j))
show(lambda: np.tile(m.flat, np.bool_(True)))
show(lambda: np.union1d(np.array([3, 1], dtype=object), [2**53, 2**53 + 1]))

s = np.arange(9.0).reshape(3, 3)
for axes, out in (([(-2, -1), -1, -1], (3, 3)), ([(-2, -1), -1, 0], (3, 3)), ([(-2, -1), -1, -1], (3,))):
    show(lambda: np.matmul(s, s[0], axes=axes, out=np.zeros(out)))
for last in ((-2, -1), (-1, -2), (0, 1)):
    show(lambda: np.matmul(s, s, axes=[(-2, -1), (-2, -1), last], out=np.zeros((2, 3, 3))))

for x in (m.flat, m.T.flat, np.array([1.5, 2.5]).flat):
    first = next(x)
    print(first, x.index, list(x), x.index, next(x, "end"))
rs, g = np.random.RandomState(3), np.random.default_rng(3)
print(rs.randint(5), rs.randint(-3, 4), rs.randint(2**40), rs.randint(7, size=3), type(rs.randint(5)).__name__)
print(g.integers(5), g.integers(-3, 4, endpoint=True), g.integers(2**40), g.integers(7, size=3), type(g.integers(5)).__name__)
print(g.integers(0, 100, 9, dtype=np.int32), rs.randint(0, 100, 9, dtype=np.uint32), g.integers(2**32, dtype=np.uint32))
for f in (lambda: rs.randint(0), lambda: rs.randint(5, 5), lambda: g.integers(3, 2), lambda: g.integers(0, 2**63 + 1)):
    show(f)


# (list subclasses that defer or take the operation, objects with __array__, buffers in divmod, a bool with a subclass)
class Refuses(list):
    __array_ufunc__ = None

    def __radd__(self, o):
        return "radd"


class Takes(list):
    def __array_ufunc__(self, ufunc, method, *args, **kw):
        return ufunc.__name__, method, len(args)


class Reflected:
    def __array__(self, dtype=None, copy=None):
        return np.array([True, False])

    def __ror__(self, o):
        return "ror"

    __rand__ = __rxor__ = __ror__


class Wide(np.int64):
    pass


f = np.float64(2)
for x in (Refuses([1, 2]), Takes([1, 2])):
    for v in (f, np.int64(2), np.array([1.5, 2])):
        show(lambda: v + x)
        show(lambda: v == x)
for op in (lambda: f - Refuses([1, 2]), lambda: f < Refuses([1, 2]), lambda: Refuses([1, 2]) - f):
    try:
        print(op())
    except TypeError:
        print("TypeError")
show(lambda: np.bool_(True) | Reflected())
show(lambda: np.bool_(True) & Reflected())
show(lambda: np.bool_(False) ^ Reflected())
v = np.array([2, 3])
for x in (range(2, 4), bytearray(b"ab"), memoryview(b"ab"), v.flat, [2, 3]):
    show(lambda: divmod(v, x))
    show(lambda: divmod(x, v))
for x in (True, False, 1, 2.5, 1j):
    show(lambda: [x == Wide(1), x != Wide(1)])
    if x != 1j:
        show(lambda: [x < Wide(1), x <= Wide(1), x > Wide(1), x >= Wide(1)])
show(lambda: ~(True == Wide(3)))
show(lambda: np.union1d(np.array([1, 2], dtype=object), np.float32(1.5)))
show(lambda: np.union1d(np.array([1, 2], dtype=object), [np.float32(1.5)]))
for x in (np.arange(1).flat, np.array([7]), np.array([[7]]), np.array(7), [7]):
    o = np.array([None, None], dtype=object)
    o[..., 0] = x
    print(type(o[0]).__name__, o[0])
