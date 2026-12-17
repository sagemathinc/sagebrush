import numba
import _njit


def twice(x):
    return x * 2


before = twice
numba.jit_module(nopython=True)
print(twice.py_func is before, twice(9), _njit.stats(twice))
numba.config.DISABLE_JIT = 1
print(numba.njit(before) is before)
