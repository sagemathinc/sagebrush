import sys
import warnings
sys.tracebacklimit = 0
import numpy as np
for a in [np.array([1, 2, 3]), np.array([1.0, 2, 3]), np.array([[1, 2], [3, 4]]), np.array([True, False]),
          np.array([1, 2.5]), np.array([1 + 2j, 3]), np.array(5), np.array(2.5), np.array([]), np.zeros((2, 0)),
          np.array([[1.5, -2.25], [1e3, 0.125]]), np.array([0.1, 0.2, 0.3]), np.array([1/3, 2/3])]:
    print(repr(a), a.dtype, a.shape, a.ndim, a.size)
    print(a)
print(repr(np.arange(5)), repr(np.arange(1, 10, 2)), repr(np.arange(0, 1, 0.25)), repr(np.arange(5.0)))
print(repr(np.linspace(0, 1, 11)), repr(np.linspace(-1, 1, 4)), repr(np.linspace(0, 10, 5, endpoint=False)))
print(repr(np.zeros(3)), repr(np.ones((2, 3), dtype=int)), repr(np.full((2, 2), 7)), repr(np.full(3, 1.5)))
print(repr(np.eye(3)), repr(np.eye(2, 3, k=1)), repr(np.identity(2, dtype=int)))
print(repr(np.zeros_like(np.arange(4))), repr(np.ones_like(np.array([1.5, 2]))), repr(np.full_like(np.arange(3), 9)))
print(repr(np.array([1, 2, 3], dtype=np.float32)), repr(np.array([1, 2, 3], dtype="int8")), repr(np.array([200, 5], dtype=np.uint8)))
for bad in ([300, -5], [-1]):
    try:
        np.array(bad, dtype=np.uint8)
    except OverflowError as err:
        print("OverflowError:", err)
try:
    np.array([1, 2], dtype=np.int8) + 300
except OverflowError as err:
    print("OverflowError:", err)
print(repr(np.array([[1, 2], [3, 4]], dtype=float)), repr(np.array([1.7, -1.7]).astype(int)), repr(np.arange(3).astype(bool)))
print(repr(np.array(range(4))), repr(np.array((1, 2))), repr(np.array([np.arange(2), np.arange(2)])))
print(repr(np.logspace(0, 2, 3)), repr(np.diag([1, 2, 3])), repr(np.diag(np.arange(9).reshape(3, 3))))
print(repr(np.tri(3)), repr(np.tril(np.ones((3, 3)))), repr(np.triu(np.arange(9).reshape(3, 3), 1)))
X, Y = np.meshgrid(np.arange(3), np.arange(2))
print(repr(X), repr(Y))
print(np.array([1, 2]).dtype == np.int64, np.dtype("float64"), repr(np.dtype(float)), np.dtype("i4").name, np.float64 is np.double)
print(np.array([1, 2], dtype=np.float32).dtype, np.empty(3).shape, np.array(3.0).item(), type(np.array([1]).tolist()[0]).__name__)
# ascontiguousarray / asfortranarray: a copy unless already in that order (writes through reshape(-1) land)
a = np.arange(16.).reshape(4, 4)
b = np.ascontiguousarray(a.T)
r = b.reshape(-1)
r[0] = 99
print(b[0, 0], repr(b), np.ascontiguousarray(a) is a, repr(np.ascontiguousarray(5)), np.ascontiguousarray([1, 2], dtype=float).dtype)
f = np.asfortranarray(a)
print(f.strides, repr(f), np.asfortranarray(a.T) is not None, repr(np.ascontiguousarray(a[:, ::2])))
# a list of arrays of different ranks (or an array beside a scalar or a list) is an inhomogeneous shape, never
# broadcast or stacked; arrays of one rank stack (PR #8516)
for v in ([np.array([2.]), np.array(3.)], [np.array(3.), np.array([2.])], [[2.], np.array(3.)], [np.array([2.]), 3.0],
          [np.array([[2.]]), np.array([3.])], [np.array([1., 2.]), [3., 4.]], [np.array(1.), 2.0], [np.zeros((1, 2)), [[1, 2]]]):
    for kw in ({}, {"dtype": float}):
        try:
            print(repr(np.array(v, **kw)))
        except ValueError as e:
            print("ValueError", e)


# Complex spacing, including the partitioning guide example. Compare
# repr of the pair too: the step has its own dtype, independent of a cast.
def show_spacing(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__, str(e))


show_spacing(lambda: np.linspace(1+1.j, 4, 5, dtype=np.complex64))
show_spacing(lambda: np.linspace(1, 3-2j, 4, retstep=True))
show_spacing(lambda: np.linspace(1+2j, 4-3j, 4, endpoint=False, retstep=True, dtype=np.complex128))
show_spacing(lambda: np.linspace(1j, 4, 4, retstep=True, dtype=np.complex64))
show_spacing(lambda: np.linspace(np.complex64(1j), 4, 4, retstep=True, dtype=np.complex128))
show_spacing(lambda: np.linspace(np.array([1j, 2j]), 4+1j, 3, axis=-1, retstep=True))
for n in (0, 1):
    for ep in (False, True):
        show_spacing(lambda: np.linspace(1+1j, 3-2j, n, endpoint=ep, retstep=True))
show_spacing(lambda: np.linspace([1j, 2j], 4, 3))
show_spacing(lambda: np.linspace(1j, 2j, -1))
show_spacing(lambda: np.linspace(1j, 2j, 3, dtype=int))
show_spacing(lambda: np.arange(5+0j))
show_spacing(lambda: np.arange(5+3j))
show_spacing(lambda: np.arange(1+1j, 5+5j, 1+1j))
show_spacing(lambda: np.arange(1+2j, 10+3j, 2-1j, dtype=np.complex64))
show_spacing(lambda: np.arange(0, 5, 1-1j))
with warnings.catch_warnings():
    warnings.simplefilter("ignore", np.exceptions.ComplexWarning)
    show_spacing(lambda: np.arange(np.complex64(5+3j)))
    warnings.simplefilter("error", np.exceptions.ComplexWarning)
    show_spacing(lambda: np.arange(np.complex64(5+3j)))
show_spacing(lambda: np.arange(0, 5, 0j))
show_spacing(lambda: np.arange(1j, 5+6j, dtype=float))
show_spacing(lambda: np.logspace(1+1j, 4, 4))
show_spacing(lambda: np.logspace(0, 1j, 3, endpoint=False, base=2, dtype=np.complex64))
show_spacing(lambda: np.logspace(np.complex64(1j), 4, 4))
show_spacing(lambda: np.geomspace(1j, 8j, 4))
show_spacing(lambda: np.geomspace(1+1j, 4, 5))
show_spacing(lambda: np.geomspace(np.complex64(1+1j), np.complex64(4), 4, dtype=np.complex64))
show_spacing(lambda: np.geomspace(1, -1+0j, 5, dtype=np.complex64))
show_spacing(lambda: np.geomspace(1j, -1j, 4, endpoint=False))
show_spacing(lambda: np.geomspace(0j, 2j, 3))


class Endpoint:
    def __array__(self, dtype=None, copy=None):
        return np.array([1j, 2j])


show_spacing(lambda: np.linspace(Endpoint(), 3j, 3))
show_spacing(lambda: np.linspace(3j, Endpoint(), 3, axis=-1, retstep=True))
show_spacing(lambda: np.linspace([1j, 2j], 3, 3).flags.owndata)
show_spacing(lambda: np.linspace([1j, 2j], 3, 3, axis=-1, dtype=bool).strides)
for dt in ('c8', 'c16'):
    show_spacing(lambda: np.linspace([1j, 2j], 3, 3, axis=-1, dtype=dt).flags.owndata)
show_spacing(lambda: np.logspace(np.complex64(0j), 1, 2, base=2j))
for count in (2, 3):
    show_spacing(lambda: np.logspace(0j, 1+0j, count, base=[2, 3]))
show_spacing(lambda: np.logspace(1j, 0j, 3, base=[2, 3]).tolist())
show_spacing(lambda: np.logspace(0j, 1+0j, 3, base=[[2], [3]], axis=-1))
show_spacing(lambda: np.logspace([0j, 1j], 1+0j, 3, base=[2, 3, 4]))


# The length and each initial value are separate scalar conversions.
def show_range(start, stop, dtype, action="always"):
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter(action)
        show_spacing(lambda: np.arange(start, stop, dtype=dtype))
        print([(w.category.__name__, w.lineno, str(w.message)) for w in caught])


for dt in (bool, float, np.int8):
    show_range(np.complex64(1j), np.complex64(2+2j), dt)
show_range(1j, np.complex64(1+2j), float)
show_range(-1, np.complex64(1+2j), np.uint8)
show_range(127, np.complex64(129+1j), np.int8)
show_range(1j, np.complex64(0j), float)
show_range(np.float32(-1.5), np.complex64(2+2j), np.uint8)
show_range(np.array(1j), np.complex64(2+2j), float)
show_range(np.complex64(1j), np.complex64(2+2j), float, "default")


# Complex steps sample along a new axis even when endpoints broadcast.
show_spacing(lambda: np.r_[[[1j], [3j]]:(1j, 5j):3j])
show_spacing(lambda: np.c_[range(2):[1j, 2j]:3j].strides)
show_spacing(lambda: np.r_[[1j, 2j]::3j])
show_spacing(lambda: np.r_[range(0)::3j])


# Count validation precedes endpoint conversion. Subtract precedes the
# axis move, which precedes the integer floor and output cast.
class RefusedEndpoint:
    def __array__(self, dtype=None, copy=None):
        raise RuntimeError("converted endpoint")


show_spacing(lambda: np.linspace(RefusedEndpoint(), 1j, -1, axis=2))
show_spacing(lambda: np.linspace(RefusedEndpoint(), 1j, 2.5, axis=2))
show_spacing(lambda: np.linspace(1j, 2**64, 3, axis=2))
show_spacing(lambda: np.linspace(2**64, 1j, 3, dtype=""))
show_spacing(lambda: np.linspace(np.complex64(1j), 2**64, 3))
show_spacing(lambda: np.linspace(np.float32(1), 2**64, 3, retstep=True))
show_spacing(lambda: np.linspace(Endpoint(), [1j, 2j, 3j], 3, axis=4))
show_spacing(lambda: np.linspace(Endpoint(), 3j, 3, axis=4, dtype=int))
show_spacing(lambda: np.linspace(Endpoint(), 3j, 3, axis=4, dtype=">f4"))
show_spacing(lambda: np.linspace([-1., 0.], 0, 4, axis=-1, dtype=int, retstep=True))


class Twice:
    def __init__(self):
        self.calls = 0

    def __bool__(self):
        self.calls += 1
        return self.calls == 1


flag = Twice()
show_spacing(lambda: np.linspace(1j, 3j, 3, endpoint=flag, retstep=True, dtype=bool))
print(flag.calls)


# Scalar object power still applies elementwise to complex array exponents.
from fractions import Fraction
show_spacing(lambda: np.logspace([0j, 1j], 1j, 2, base=Fraction(2), axis=1))
show_spacing(lambda: np.logspace([0, 1], 1, 2, base=[2, 3]))
show_spacing(lambda: np.geomspace(1, -1, 3, dtype=complex))
for start in ([1j, 2j], [1., 2.]):
    show_spacing(lambda: np.geomspace(start, start, 3, dtype=complex, axis=1).flags.owndata)
with np.errstate(over="raise"):
    show_spacing(lambda: np.geomspace(1j, 1e40j, 3, dtype=np.complex64))
