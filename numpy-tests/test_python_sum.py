# Python's own sum() of NumPy's scalars among floats and complex numbers: a float subclass (np.float64 too) joins the
# compensated sum of complex numbers, not the one of floats; NumPy's other scalars are added as they are.
import numpy as np
class F(float): pass
class I(int): pass
class C(complex): pass
class Adds(float):
    def __add__(self, other): return "add"
    def __radd__(self, other): return "radd"
for one in (np.float64(1), F(1), I(1), C(1), True, 1, 1.0, 1 + 0j, np.int64(1), np.float32(1), np.uint8(1), np.bool_(True), np.complex64(1), np.complex128(1), Adds(1)):
    for big in (1e16, 1e16 + 0j, np.float64(1e16), np.complex128(1e16)):
        for xs in ([big, one, -1e16], [one, big, -1e16], [0.5, big, one, one, -1e16], [big, 1j, one, -1e16]):
            try:
                r = sum(xs)
            except TypeError as e:
                r = type(e).__name__
            print(type(one).__name__, type(big).__name__, type(r).__name__, r)
print(sum([1j, F("inf"), 1.0]), sum([1j, np.float64("nan")]), sum([np.float64(0.1)] * 10, 0j), sum([0.1] * 10, 0j))
# an int subclass with an attribute named dtype is no NumPy scalar; an integer past 2**53 among floats
class N(int): dtype = "count"
print(sum([1e16, N(1), -1e16]), repr(sum([1.0, np.int64(2**53 + 1), np.float64(1)])), repr(sum([1.0, np.uint64(2**53 + 1), 2.0])))
print(repr(sum([np.uint8(2), np.int64(2**53 + 1), np.complex128(1e308 + 2j)], 0j)))
