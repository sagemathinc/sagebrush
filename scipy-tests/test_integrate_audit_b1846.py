# simpson, cumulative_trapezoid and romb (and trapezoid's like cases) against SciPy: the arithmetic in the
# operands' dtypes (a narrow integer spacing, integer samples that overflow),
# broadcasting of spacing that adds dimensions, sample conversion of objects
# with __array__ and __float__, empty batches, overflow to infinity, strict
# invalid accumulation, an object spacing, and romb with its table and
# errors.  Values, dtypes, shapes and warnings compared exactly.
import warnings
from fractions import Fraction

import numpy as np
from scipy.integrate import cumulative_trapezoid, romb, simpson, trapezoid


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
        except Exception as e:
            r = None
            print(label, "->", type(e).__name__, str(e).split("\n")[0])
    if r is not None:
        a = np.asarray(r)
        print(label, "->", repr(r), type(r).__name__, a.dtype, a.shape)
    for x in w:
        print("   warning", x.category.__name__, str(x.message))


class A:
    def __float__(self):
        return 100.0

    def __array__(self, dtype=None, copy=None):
        return np.asarray(2.0, dtype=dtype)


# Simpson's spacing dtype: the arithmetic in the promoted dtype
show("simpson int8 dx", lambda: simpson([0.0, 0.0, 1.0, 0.0], dx=np.int8(100)))
show("simpson int8 dx odd", lambda: simpson([0.0, 0.0, 1.0, 0.0, 2.0], dx=np.int8(100)))
show("simpson int8 y", lambda: simpson(np.array([127, 1], dtype="int8"), dx=1))
show("simpson int8 y 4", lambda: simpson(np.array([100, 100, 100, 100], dtype="int8"), dx=1))
show("simpson int8 y float dx", lambda: simpson(np.array([127, 1], dtype="int8"), dx=1.0))
show("simpson int16 y", lambda: simpson(np.array([1, 2, 3], dtype="int16"), dx=np.int16(2)))
show("simpson float32 y", lambda: simpson(np.array([1, 2, 3, 4], dtype="float32"), dx=0.1))
show("simpson float32 y f64 dx", lambda: simpson(np.array([1, 2, 3, 4], dtype="float32"), dx=np.float64(0.1)))
show("simpson int x", lambda: simpson([1, 2, 3, 5], x=[0, 1, 3, 4]))
show("simpson int8 x", lambda: simpson([1.0, 2.0, 3.0, 5.0], x=np.array([0, 1, 3, 4], dtype="int8")))
show("simpson ints", lambda: simpson([1, 2, 3]))
show("simpson ints 2", lambda: simpson([1, 2]))

# cumulative_trapezoid: spacing that broadcasts to more dimensions
show("cumtrapz dx column", lambda: cumulative_trapezoid([1, 1], dx=[[1], [1]]))
show("cumtrapz dx column 3", lambda: cumulative_trapezoid([1, 2, 4], dx=[[1], [2]]))
show("cumtrapz dx column initial", lambda: cumulative_trapezoid([1, 2, 4], dx=[[1], [2]], initial=0))
show("cumtrapz dx row", lambda: cumulative_trapezoid([1.0, 2.0, 4.0], dx=[1.0, 3.0]))
show("cumtrapz 2d axis0", lambda: cumulative_trapezoid([[1.0, 2.0], [3.0, 5.0]], axis=0))
show("cumtrapz 2d axis-2 dx", lambda: cumulative_trapezoid([[1.0, 2.0], [3.0, 5.0]], dx=[[[1.0]], [[2.0]]], axis=-2))
show("cumtrapz int8", lambda: cumulative_trapezoid(np.array([127, 1], dtype="int8")))
show("cumtrapz int8 dx", lambda: cumulative_trapezoid([1.0, 2.0, 3.0], dx=np.int8(100)))

# Objects with __float__ and __array__: NumPy packs them by __float__
show("simpson A", lambda: simpson([A(), A()]))
show("simpson A 3", lambda: simpson([A(), A(), A()]))
show("cumtrapz A", lambda: cumulative_trapezoid([A(), A()]))
show("asarray A list", lambda: np.asarray([A(), A()]))
show("asarray A nested", lambda: np.asarray([[A()], [A()]]))
show("asarray A mixed", lambda: np.asarray([A(), 1]))
show("asarray A float32", lambda: np.asarray([A()], dtype=np.float32))
show("asarray A top", lambda: np.asarray(A()))

# Empty batches
show("simpson empty x", lambda: simpson(np.empty((1, 0, 4)), x=[0, 1, 2, 3]))
show("simpson empty x 5", lambda: simpson(np.empty((1, 0, 5)), x=[0, 1, 2, 3, 4]))
show("simpson empty dx", lambda: simpson(np.empty((1, 0, 4))))
show("simpson empty 2", lambda: simpson(np.empty((2, 0, 2)), x=[0, 1]))

# Overflow to infinity and array spacing
show("simpson dx 1e110", lambda: simpson([1.0, 1.0, 1.0, 1.0], dx=1e110))
show("simpson dx 1e200", lambda: simpson([1.0, 1.0, 1.0], dx=1e200))
show("simpson dx list", lambda: simpson([1.0, 1.0], dx=[1.0]))
show("simpson dx list 3", lambda: simpson([1.0, 2.0, 4.0], dx=[1.0]))
show("simpson dx list 4", lambda: simpson([1.0, 2.0, 4.0, 3.0], dx=[0.5]))
show("simpson dx array 2", lambda: simpson([1.0, 1.0], dx=np.array([1.0, 2.0])))
show("simpson x zero spacing", lambda: simpson([1.0, 2.0, 3.0, 4.0], x=[0.0, 0.0, 1.0, 1.0]))

# Strict invalid accumulation
with np.errstate(invalid="raise"):
    show("cumtrapz invalid raise", lambda: cumulative_trapezoid([1.0, 1.0, -3.0], dx=float("inf")))
with np.errstate(invalid="ignore"):
    show("cumtrapz invalid ignore", lambda: cumulative_trapezoid([1.0, 1.0, -3.0], dx=float("inf")))
show("cumtrapz invalid warn", lambda: cumulative_trapezoid([1.0, 1.0, -3.0], dx=float("inf")))
show("cumtrapz nan no flag", lambda: cumulative_trapezoid([1.0, float("nan"), 1.0]))

# An object spacing: NumPy's object loop
show("cumtrapz Fraction dx", lambda: cumulative_trapezoid([1.0, 1.0], dx=Fraction(1, 2)))
show("cumtrapz Fraction dx 3", lambda: cumulative_trapezoid([1.0, 2.0, 4.0], dx=Fraction(1, 3)))
show("cumtrapz Fraction dx initial", lambda: cumulative_trapezoid([1.0, 1.0], dx=Fraction(1, 2), initial=0))
show("cumtrapz Fraction dx 2d", lambda: cumulative_trapezoid([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]], dx=Fraction(1, 2), axis=0))
show("simpson Fraction dx", lambda: simpson([1.0, 1.0], dx=Fraction(1, 2)))

# Errors
show("simpson x shape", lambda: simpson([1.0, 2.0, 3.0], x=[[0.0, 1.0, 2.0]]))
show("simpson x length", lambda: simpson([1.0, 2.0, 3.0], x=[0.0, 1.0]))
show("cumtrapz empty", lambda: cumulative_trapezoid([]))
show("cumtrapz initial 1", lambda: cumulative_trapezoid([1.0, 2.0], initial=1))
show("cumtrapz x length", lambda: cumulative_trapezoid([1.0, 2.0], x=[0.0, 1.0, 2.0]))

# romb
show("romb 3", lambda: romb([0.0, 1.0, 4.0]))
show("romb 2", lambda: romb([1.0, 3.0]))
show("romb 1", lambda: romb([5.0]))
show("romb ints", lambda: romb(np.arange(3, 12)))
show("romb dx", lambda: romb([0.0, 1.0, 4.0, 9.0, 16.0], dx=0.5))
show("romb 2d", lambda: romb([[1, 2, 3], [4, 5, 6]]))
show("romb 2d axis0", lambda: romb([[1.0, 2.0], [4.0, 5.0], [7.0, 9.0]], axis=0))
show("romb bad length", lambda: romb([1.0, 2.0, 3.0, 4.0]))
show("romb empty", lambda: romb([]))
show("romb int8", lambda: romb(np.array([100, 100, 100], dtype="int8")))
x = np.arange(10, 14.25, 0.25)
y = np.sin(np.power(x, 2.5))
show("romb sin", lambda: romb(y))
show("romb show", lambda: romb(y, show=True))
show("romb show precis", lambda: romb(y, show=(3, 10)))
show("romb show 2d", lambda: romb([[1, 2, 3], [4, 5, 6]], show=True))
show("romb complex", lambda: romb([1 + 1j, 2.0, 3 - 1j]))

# trapezoid: the same dtype and broadcasting rules
show("trapz dx column", lambda: trapezoid([1, 1], dx=[[1], [1]]))
show("trapz int8", lambda: trapezoid(np.array([127, 1], dtype="int8")))
show("trapz int8 dx", lambda: trapezoid([1.0, 2.0, 3.0], dx=np.int8(100)))
show("trapz x 2d", lambda: trapezoid([[1.0, 2.0, 4.0]], x=[[0.0, 1.0, 3.0], [0.0, 2.0, 3.0]]))
show("trapz float32", lambda: trapezoid(np.array([1, 2, 3], dtype="float32")))
show("trapz A", lambda: trapezoid([A(), A()]))


# Review round 2: elements whose __array__ is 0-d, nested in a list, stored by the final dtype's conversion
# of the element (float() for float, str() among strings, the element itself in an object array)
class Sample(list):
    def __array__(self, dtype=None, copy=None):
        return np.asarray(1.0)

    def __float__(self):
        return 5.0


class Measure:
    def __array__(self, dtype=None, copy=None):
        return np.asarray(2.0)

    def __float__(self):
        return 7.0

    def __str__(self):
        return "seven"


show("asarray list subclass leaf", lambda: np.asarray([Sample([11, 12]), 3.0]))
show("asarray list subclass leaf f32", lambda: np.asarray([Sample([11, 12]), 3.0], dtype=np.float32))
show("asarray leaf float", lambda: np.asarray([Measure(), 3.0]))
show("asarray leaf str", lambda: np.asarray([Measure(), "x"]))
show("asarray leaf str 2d", lambda: np.asarray([[Measure(), "x"], ["y", Measure()]]))
show("asarray leaf object", lambda: [type(v).__name__ for v in np.asarray([Measure(), 1, None]).tolist()])
show("trapz Measure", lambda: trapezoid([Measure(), 3.0]))

# simpson's dx=None with x, and without it
show("simpson dx None x", lambda: simpson([1.0, 2.0, 3.0], x=[0.0, 1.0, 2.0], dx=None))
show("simpson dx None", lambda: simpson([1.0, 2.0, 3.0], dx=None))
# simpson of a two-sample object array (the value; SciPy keeps an object array)
show("simpson object 2", lambda: float(simpson(np.array([1, 2], dtype=object), dx=np.array([2]))[0]))


# cumulative_trapezoid with an object spacing: an empty batch, and a computed None added, not restarted
show("cumtrapz Fraction empty batch", lambda: cumulative_trapezoid(np.empty((5, 0, 4)), dx=Fraction(1, 2)))


class Step:
    def __mul__(self, o):
        return NotImplemented if isinstance(o, np.ndarray) else self

    __rmul__ = __mul__

    def __truediv__(self, o):
        return None


show("cumtrapz None step", lambda: cumulative_trapezoid([1, 2, 3], dx=Step()))
