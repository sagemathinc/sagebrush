# numba's decorators with Sagebrush's compiler (the core's _njit): a decorated function is a
# dispatcher, as numba's with its JIT enabled, with the function's name, docstring and py_func; its results are
# the plain function's. Sagebrush's own output (numba's dispatcher is a CPUDispatcher, its report its own).
import numpy as np
import numba
from numba import njit, jit, prange


@njit
def total(x):
    """The sum, by a loop."""
    s = 0.0
    for i in prange(len(x)):
        s += x[i]
    return s


def plain(x):
    return x * 2


x = np.arange(6.0) * 0.5
print(numba.config.DISABLE_JIT)
print(total(x), total.py_func(x), total.__name__, total.__doc__, type(total).__name__)
print(njit(plain) is plain, jit(plain).py_func is plain, njit(plain)(21), jit(nopython=True)(plain)(1.5))
print(total([1.0, 2.0]))
print(numba._sagebrush_report(show=False))


# fastmath: the browser's own functions, close to Python's; other flags than "afn" and "fast" change nothing
import math


def wave(n):
    s = 0.0
    for i in range(n):
        s += math.exp(-i * 0.01) * math.sin(i * 0.01)
    return s


for options in ({}, {"fastmath": False}, {"fastmath": True}, {"fastmath": {"afn"}}, {"fastmath": {"nnan"}}):
    f = njit(**options)(wave)
    print(abs(f(5000) - wave(5000)) < 1e-12 * wave(5000), "fastmath=True" in numba._sagebrush_report(show=False).split("wave:")[-1])
