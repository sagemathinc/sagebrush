"""numba for Sagebrush: @njit and @jit (a prototype, #4191).

A decorated function becomes a dispatcher (src/njit.ts). Called with arguments it can type (int, float, bool, NumPy's
float64/int64/bool_ scalars, 1-d and 2-d float64/int64/bool arrays), it compiles the function's body for those types
once, as JavaScript over the arrays' own storage, and runs that; anything else, and any function using what the
compiler doesn't support, runs as plain Python. Either way the results, the errors and np.random's stream are the
plain Python run's: what the compiled code can't answer exactly, it hands back to Python, undoing what it did.

    numba._sagebrush_report()   # each function's signatures: compiled, or why not; its deopts and their reasons

The keyword arguments of numba's decorators (cache, nopython, fastmath, parallel, boundscheck, ...) are accepted and
have no effect; signatures given as the first argument are ignored too (the arguments' own types are used).
"""

import _njit

__version__ = "0.0.0+sagebrush"
__all__ = ["njit", "jit", "prange", "vectorize", "int64", "float64", "boolean", "config"]


def _decorate(args, kwargs):
    # @njit, @njit(), @njit(cache=True), @njit("float64(float64[:])") and @njit(sig, **kw)
    if len(args) == 1 and not kwargs and callable(args[0]) and not isinstance(args[0], (str, list, tuple)):
        return _njit.dispatcher(args[0])
    if len(args) > 1:
        raise TypeError("njit() takes at most one positional argument (a function or a signature)")
    return _njit.dispatcher


def njit(*args, **kwargs):
    """Compile a function for the types it is called with (numba.njit's interface; see the module's docstring)."""
    return _decorate(args, kwargs)


def jit(*args, **kwargs):
    """numba.jit: as njit here (there is no object mode to fall back to but plain Python, which every call may use)."""
    return _decorate(args, kwargs)


generated_jit = jit
prange = range


class _Type:
    def __init__(self, name):
        self.name = name

    def __repr__(self):
        return self.name

    def __call__(self, *args):
        # (a signature such as float64(float64[:]): accepted, unused)
        return self

    def __getitem__(self, key):
        return self


int64 = _Type("int64")
float64 = _Type("float64")
boolean = _Type("bool")
int32 = _Type("int32")
float32 = _Type("float32")


def vectorize(*args, **kwargs):
    """numba.vectorize: the function itself, called as NumPy calls a Python function (np.vectorize), unchanged."""
    import numpy as _np

    def deco(f):
        return _np.vectorize(f)

    if len(args) == 1 and callable(args[0]) and not kwargs:
        return deco(args[0])
    return deco


class config:
    DISABLE_JIT = False


def _sagebrush_report(show=True):
    """Each @njit function's signatures (compiled, or why not), its calls and deopts; printed, or returned with
    show=False."""
    text = _njit.report()
    if show:
        print(text)
        return None
    return text


def _sagebrush_enable(on=True):
    """Turn the compiler on or off for this session (SAGEBRUSH_NJIT=0 starts with it off); returns the old setting."""
    return _njit.enable(on)
