"""Sagebrush's numba 0.x: numba 0.68.1's decorators as no-ops, so that a
program written for numba runs unchanged, as plain Python over Sagebrush's
numpy.  Sagebrush has no JIT compiler: jit and njit return the function
itself, as numba does with its JIT disabled (NUMBA_DISABLE_JIT=1), with
numba's .py_func; prange is range; vectorize makes a NumPy-style ufunc from
the Python function.  Their options are checked as numba checks them, then
ignored.  What can't be a no-op (cfunc, stencil, guvectorize, a GPU target)
raises NotImplementedError naming it; a name numba doesn't have raises
AttributeError, as there."""

import itertools
import types as _nb_pytypes
import warnings
from contextlib import nullcontext

import numpy as np

from . import config, typed, experimental
from . import types
from .core import errors
from .core.errors import *  # noqa: F401,F403 (numba's top level has its errors, as here)
from .core.errors import NumbaDeprecationWarning, DeprecationError
from .types import (  # noqa: F401 (numba's top level has its type names)
    int8, int16, int32, int64, uint8, uint16, uint32, uint64, intp, uintp, intc, uintc, ssize_t, size_t,
    boolean, float32, float64, complex64, complex128, bool_, byte, char, uchar, short, ushort, int_, uint,
    long_, ulong, longlong, ulonglong, double, void, none,
    b1, i1, i2, i4, i8, u1, u2, u4, u8, f4, f8, c8, c16,
)
from .types import _nb_return_dtype

__version__ = "0.1.0"

__all__ = [
    "jit", "njit", "jit_module", "prange", "pndindex", "vectorize", "guvectorize", "cfunc", "stencil",
    "objmode", "literal_unroll", "get_num_threads", "set_num_threads", "get_thread_id",
    "config", "typed", "experimental", "types", "errors",
] + types.__all__ + errors.__all__

# (numba's jit options, numba.core.cpu.CPUTargetOptions; jit's own keywords are its parameters)
_nb_options = ("nopython", "forceobj", "looplift", "_nrt", "debug", "boundscheck", "nogil", "no_rewrites",
               "no_cpython_wrapper", "no_cfunc_wrapper", "parallel", "fastmath", "error_model", "inline",
               "forceinline", "_dbg_extend_lifetimes", "_dbg_optnone")


def _nb_no_compiler(what, instead):
    return NotImplementedError("%s is not supported by Sagebrush's numba: Sagebrush has no compiler, and numba's "
                               "decorators run as no-ops; %s" % (what, instead))


def _nb_check_target(target, allowed):
    if target not in allowed:
        raise _nb_no_compiler("target=%r" % (target,), "leave the target out to run the function as Python")


def _nb_is_signature(x):
    # (numba's signature forms: its text, a signature object, or a tuple of argument types)
    return isinstance(x, (str, types.Signature)) or (isinstance(x, tuple) and all(isinstance(t, types.Type) for t in x))


def _nb_signatures(x):
    """The signatures given as the first argument (one, or a list of them), checked."""
    sigs = list(x) if isinstance(x, list) else [x]
    for s in sigs:
        if not _nb_is_signature(s):
            raise TypeError("expected a signature (its text, such as 'float64(float64)', or a numba type's call, "
                            "such as float64(float64)), got %s" % type(s).__name__)
    return sigs


def _nb_function(func):
    """The function itself, with numba's .py_func: the original Python function."""
    if not isinstance(func, _nb_pytypes.FunctionType):
        raise TypeError("The decorated object is not a function (got type %s)." % type(func))
    func.py_func = func
    return func


def jit(signature_or_function=None, locals=None, cache=False, pipeline_class=None, boundscheck=None, **options):
    """@jit, @jit(...) or @jit(signature, ...): the function itself, run as Python.

    The options numba takes (nopython, parallel, fastmath, cache, nogil, ...)
    are checked as numba checks them and have no effect; a signature is
    accepted and neither checks nor converts the arguments."""
    if "argtypes" in options or "restype" in options:
        name = "argtypes" if "argtypes" in options else "restype"
        raise DeprecationError("Deprecated keyword argument `%s`. Signatures should be passed as the first "
                               "positional argument." % name)
    target = options.pop("_target", options.pop("target", "cpu"))
    _nb_check_target(target, ("cpu",))
    unknown = set(options) - set(_nb_options)
    if unknown:
        raise KeyError("Unrecognized options: %s. Known options are dict_keys(%s)" % (unknown, list(_nb_options)))
    nopython = options.get("nopython")
    if nopython is not None and not isinstance(nopython, bool):
        raise TypeError("nopython option must be a bool")
    if nopython and options.get("forceobj"):
        raise ValueError("Only one of 'nopython' or 'forceobj' can be True.")
    if nopython is False:
        warnings.warn("The keyword argument 'nopython=False' was supplied. From Numba 0.59.0 the default is True "
                      "and supplying this argument has no effect.", NumbaDeprecationWarning, stacklevel=2)
    if signature_or_function is None:
        return _nb_function
    if isinstance(signature_or_function, list) or _nb_is_signature(signature_or_function):
        _nb_signatures(signature_or_function)
        return _nb_function
    return _nb_function(signature_or_function)


def njit(*args, **kws):
    """@njit, @njit(...) or @njit(signature, ...): jit's, with nopython=True (numba's
    default, and its only mode since 0.59)."""
    if "nopython" in kws:
        warnings.warn("nopython is set for njit and is ignored", RuntimeWarning, stacklevel=2)
    if "forceobj" in kws:
        warnings.warn("forceobj is set for njit and is ignored", RuntimeWarning, stacklevel=2)
        del kws["forceobj"]
    kws["nopython"] = True
    return jit(*args, **kws)


def jit_module(**kwargs):
    """numba's jit_module(**options), which compiles the calling module's
    functions: their options are checked, and the functions stay as they are."""
    jit(**kwargs)


def prange(*args):
    """numba's parallel range: range(*args) (the loop runs in order)."""
    return range(*args)


def pndindex(*shape):
    """numba's parallel ndindex: every index tuple of an array of this shape, in C order."""
    if len(shape) == 1 and isinstance(shape[0], tuple):
        shape = shape[0]
    return itertools.product(*[range(n) for n in shape])


def literal_unroll(container):
    """numba's hint to unroll a loop over a heterogeneous tuple: the container itself."""
    return container


def objmode(*args, **kwargs):
    """numba's `with objmode(name='type', ...):` block, which runs as Python in
    a compiled function: here the whole function is Python, so it does nothing."""
    return nullcontext()


def get_num_threads():
    """The number of threads numba's parallel code uses: 1."""
    return config.NUMBA_NUM_THREADS


def set_num_threads(n):
    """Set the number of threads parallel code uses: 1 is the only one."""
    if not isinstance(n, (int, np.integer)) or isinstance(n, bool):
        raise TypeError("The number of threads specified must be an integer")
    if not 1 <= n <= config.NUMBA_NUM_THREADS:
        raise ValueError("The number of threads must be between 1 and %d" % config.NUMBA_NUM_THREADS)


def get_thread_id():
    """The id of the thread running parallel code: 0."""
    return 0


class _nb_UFunc:
    """vectorize's result: the Python function applied to each element of its
    (broadcast) arguments, a NumPy scalar for scalar arguments."""

    def __init__(self, func, sigs):
        self.__name__ = func.__name__
        self.__qualname__ = func.__qualname__
        self.__doc__ = func.__doc__
        self.__wrapped__ = func
        dtype = _nb_return_dtype(sigs[0]) if sigs else None
        self._nb_vec = np.vectorize(func, otypes=[np.dtype(dtype)] if dtype is not None else None)

    def __repr__(self):
        return "<numba vectorize %s>" % self.__name__

    def __call__(self, *args):
        out = self._nb_vec(*args)
        if isinstance(out, np.ndarray) and out.ndim == 0:
            out = out[()]
        return out


def vectorize(ftylist_or_function=(), **kws):
    """@vectorize or @vectorize(signatures, ...): numba's ufunc, as the Python function
    applied elementwise (np.vectorize), with the first signature's return dtype.

    target "cpu" and "parallel" run as Python; the other options are accepted and
    ignored.  The ufunc methods (reduce, accumulate, outer, at) aren't provided."""
    _nb_check_target(kws.get("target", "cpu"), ("cpu", "parallel"))
    if isinstance(ftylist_or_function, _nb_pytypes.FunctionType):
        return _nb_UFunc(ftylist_or_function, [])
    sigs = _nb_signatures(ftylist_or_function) if ftylist_or_function != () else []

    def wrap(func):
        if not isinstance(func, _nb_pytypes.FunctionType):
            raise TypeError("The decorated object is not a function (got type %s)." % type(func))
        return _nb_UFunc(func, sigs)
    return wrap


def guvectorize(*args, **kwargs):
    """numba's generalized ufunc: not supported (NotImplementedError)."""
    raise _nb_no_compiler("numba.guvectorize", "call the function with its output array as the last argument, "
                          "looping over the leading dimensions in Python, or write it with NumPy")


def cfunc(*args, **kwargs):
    """numba's C callback: not supported (NotImplementedError)."""
    raise _nb_no_compiler("numba.cfunc", "a C callback needs a compiled function's address")


def stencil(*args, **kwargs):
    """numba's stencil kernels: not supported (NotImplementedError)."""
    raise _nb_no_compiler("numba.stencil", "write the neighborhood computation with array slices")


# (numba's other top-level names: each raises NotImplementedError naming it)
_nb_absent = frozenset([
    "typeof", "from_dtype", "carray", "farray", "gdb", "gdb_breakpoint", "gdb_init", "literally",
    "threading_layer", "set_parallel_chunksize", "get_parallel_chunksize", "parallel_chunksize",
    "version_info", "test", "extending", "np", "misc",
])


def __getattr__(name):
    if name in _nb_absent:
        raise NotImplementedError("numba.%s is not in Sagebrush's numba 0.x, whose decorators are no-ops "
                                  "(Sagebrush has no JIT compiler)" % name)
    raise AttributeError("module 'numba' has no attribute %r" % name)
