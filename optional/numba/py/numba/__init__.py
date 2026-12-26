"""Sagebrush's numba 0.x: numba 0.68.1's API, one thread, so that a program
written for numba runs unchanged over Sagebrush's numpy.  jit and njit check
their options as numba does and return a dispatcher from Sagebrush's compiler
(the core's _njit, src/jit/dispatch.ts): it compiles a function for the
types it is called with when the function is in the subset it knows, and runs
it as plain Python otherwise, with the same results either way.  With
NUMBA_DISABLE_JIT=1 (config.DISABLE_JIT when a function is decorated) they
return the function itself, as numba does then.  prange is range and pndindex
numpy's ndindex.  What Sagebrush can't do as numba does
(vectorize, whose compiled ufuncs numba makes even with its JIT disabled,
guvectorize, cfunc, stencil, a GPU target, typeof, ...) raises
NotImplementedError naming it; a name numba doesn't have raises
AttributeError, as there."""

import types as _nb_pytypes
import warnings as _nb_warnings
from contextlib import nullcontext as _nb_nullcontext

import numpy as _nb_np

_nb_builtin_bool = bool

from . import config, typed, experimental

try:
    import _njit as _nb_compiler  # (Sagebrush's compiler: the core's, src/jit/dispatch.ts)
except ImportError:
    _nb_compiler = None
from . import types
from .core import errors
from .core.errors import *  # noqa: F401,F403 (numba's top level has its errors, as here)
from .core.errors import NumbaDeprecationWarning as _nb_NumbaDeprecationWarning
from .core.errors import DeprecationError as _nb_DeprecationError
from .types import (  # noqa: F401 (numba's top level has its type names)
    int8, int16, int32, int64, uint8, uint16, uint32, uint64, intp, uintp, intc, uintc, ssize_t, size_t,
    boolean, float32, float64, complex64, complex128, bool_, byte, char, uchar, short, ushort, int_, uint,
    long_, ulong, longlong, ulonglong, double, void, none,
    b1, i1, i2, i4, i8, u1, u2, u4, u8, f4, f8, c8, c16,
    optional, ffi_forced_object, ffi, deferred_type,
)
from .types import Signature as _nb_Signature

__version__ = "0.1.0"

# (numba 0.68.1's __all__, every name of which is bound here)
__all__ = [
    "cfunc", "from_dtype", "guvectorize", "jit", "experimental", "njit", "stencil", "jit_module", "typeof",
    "prange", "gdb", "gdb_breakpoint", "gdb_init", "vectorize", "objmode", "literal_unroll",
    "get_num_threads", "set_num_threads", "set_parallel_chunksize", "get_parallel_chunksize", "parallel_chunksize",
] + types.__all__ + errors.__all__


def _nb_no_compiler(what, instead):
    return NotImplementedError("%s is not supported by Sagebrush's numba: Sagebrush has no compiler, and numba's "
                               "decorators run as with NUMBA_DISABLE_JIT=1; %s" % (what, instead))


class _nb_Refused:
    """One of numba's names that Sagebrush's numba doesn't have: calling it raises NotImplementedError."""

    def __init__(self, name):
        self._nb_name = name

    def __repr__(self):
        return "<numba.%s: not supported by Sagebrush's numba>" % self._nb_name

    def __call__(self, *args, **kwargs):
        raise NotImplementedError("numba.%s is not supported by Sagebrush's numba, which has no JIT compiler "
                                  "(its decorators run as numba's with NUMBA_DISABLE_JIT=1)" % self._nb_name)


typeof = _nb_Refused("typeof")
from_dtype = _nb_Refused("from_dtype")
gdb = _nb_Refused("gdb")
gdb_breakpoint = _nb_Refused("gdb_breakpoint")
gdb_init = _nb_Refused("gdb_init")
set_parallel_chunksize = _nb_Refused("set_parallel_chunksize")
get_parallel_chunksize = _nb_Refused("get_parallel_chunksize")
parallel_chunksize = _nb_Refused("parallel_chunksize")


def jit(signature_or_function=None, *args, **options):
    """@jit, @jit(...) or @jit(signature, ...): numba decorator, specialized at call time.

    numba's parameters are jit(signature_or_function=None, locals={}, cache=False,
    pipeline_class=None, boundscheck=None, **options).  The options are checked
    as numba checks them then (argtypes and restype are its DeprecationError, a
    nopython that isn't a bool its AssertionError, nopython=True with forceobj
    its ValueError, nopython=False its NumbaDeprecationWarning); the others, and
    the signatures, are not looked at."""
    names = ("locals", "cache", "pipeline_class", "boundscheck")
    if len(args) > len(names):
        raise TypeError("jit() takes from 0 to 5 positional arguments but %d were given" % (len(args) + 1))
    for k, v in zip(names, args):
        if k in options:
            raise TypeError("jit() got multiple values for argument '%s'" % k)
        options[k] = v
    dict(options.pop("locals", {}))
    for k in names[1:]:
        options.pop(k, None)
    forceobj = options.get("forceobj", False)
    if "argtypes" in options:
        raise _nb_DeprecationError("Deprecated keyword argument `argtypes`. Signatures should be passed as the "
                                   "first positional argument.")
    if "restype" in options:
        raise _nb_DeprecationError("Deprecated keyword argument `restype`. Signatures should be passed as the "
                                   "first positional argument.")
    nopython = options.get("nopython", None)
    if nopython is not None:
        if type(nopython) is not _nb_builtin_bool:
            raise AssertionError("nopython option must be a bool")
    if nopython is True and forceobj:
        raise ValueError("Only one of 'nopython' or 'forceobj' can be True.")
    target = options.pop("_target", "cpu")
    if target != "cpu":
        raise _nb_no_compiler("jit(_target=%r)" % (target,), "leave _target out to run the function as Python")
    if nopython is False:
        _nb_warnings.warn("The keyword argument 'nopython=False' was supplied. From Numba 0.59.0 the default is "
                          "True and supplying this argument has no effect.", _nb_NumbaDeprecationWarning,
                          stacklevel=2)
    fast = options.get("fastmath", False)
    if signature_or_function is None or isinstance(signature_or_function, (list, str, tuple, _nb_Signature)):
        return lambda func: _nb_function(func, fast)
    return _nb_function(signature_or_function, fast)


def _nb_fastmath(value):
    """Whether numba's option permits other functions: LLVM's flag "afn" does, and "fast", which is all of them.
    (numba says that a value is wrong at the first call, here the decorator does.)"""
    if value is True or value is False:
        return value
    if not isinstance(value, (set, dict)):
        raise ValueError("Expected fastmath option(s) to be either a bool, dict or set")
    wrong = set(value) - {"fast", "nnan", "ninf", "nsz", "arcp", "contract", "afn", "reassoc"}
    if wrong:
        raise ValueError("Unrecognized fastmath flags: %s" % wrong)
    return any(value[k] if isinstance(value, dict) else True for k in ("afn", "fast") if k in value)


def _nb_function(func, fast=False):
    """jit's decorator: a dispatcher from Sagebrush's compiler, or the function itself with the JIT disabled
    (config.DISABLE_JIT, NUMBA_DISABLE_JIT=1), as numba's."""
    if not isinstance(func, _nb_pytypes.FunctionType):
        raise TypeError("The decorated object is not a function (got type %s)." % type(func))
    if _nb_compiler is not None and not config.DISABLE_JIT:
        made = _nb_compiler.dispatcher(func)
        # (not one: os.environ has NUMBA_DISABLE_JIT since)
        if made is not func and _nb_fastmath(fast):
            try:
                _nb_compiler.fastmath(made, True)
            except AttributeError:  # (an older Sagebrush: Python's own results)
                pass
        return made
    return func


def _sagebrush_report(show=True):
    """Sagebrush's compiler: each decorated function's signatures (compiled, or why not), its calls and the calls
    it handed back to Python; printed, or returned with show=False."""
    text = _nb_compiler.report() if _nb_compiler is not None else "no compiler"
    if show:
        print(text)
        return None
    return text


def njit(*args, **kws):
    """@njit, @njit(...) or @njit(signature, ...): jit's, with nopython=True."""
    if "nopython" in kws:
        _nb_warnings.warn("nopython is set for njit and is ignored", RuntimeWarning, stacklevel=2)
    if "forceobj" in kws:
        _nb_warnings.warn("forceobj is set for njit and is ignored", RuntimeWarning, stacklevel=2)
        del kws["forceobj"]
    kws["nopython"] = True
    return jit(*args, **kws)


def jit_module(**kwargs):
    """Apply jit to functions defined in the calling module."""
    jit(**kwargs)
    if not config.DISABLE_JIT:
        _nb_compiler.jit_module(*[True] if _nb_fastmath(kwargs.get("fastmath", False)) else [])


class prange:
    """numba's parallel range: range(*args) (the loop runs in order)."""

    def __new__(cls, *args):
        return range(*args)


if _nb_compiler is not None:
    # (a compiled loop over prange(...) is one over range(...))
    _nb_compiler.register_range(prange)


class _nb_ndindex:
    """numpy's ndindex, which numba's pndindex is outside compiled code: every
    index tuple of an array of the given shape, in C order, one at a time."""

    def __init__(self, shape):
        self._nb_shape = shape
        self._nb_next = [0] * len(shape) if all(n > 0 for n in shape) else None

    def __iter__(self):
        return self

    def __next__(self):
        cur = self._nb_next
        if cur is None:
            raise StopIteration
        out = tuple(cur)
        k = len(cur) - 1
        while k >= 0:
            cur[k] += 1
            if cur[k] < self._nb_shape[k]:
                break
            cur[k] = 0
            k -= 1
        if k < 0:
            self._nb_next = None
        return out


def pndindex(*args):
    """numba's parallel ndindex: numpy's ndindex(*shape), every index tuple in C order."""
    shape = args[0] if len(args) == 1 and isinstance(args[0], tuple) else args
    # (numpy's checks, in its order: negative sizes, then sizes that aren't integers)
    for n in shape:
        if n < 0:
            raise ValueError("negative dimensions are not allowed")
    return _nb_ndindex(tuple(_nb_index(n) for n in shape))


def _nb_index(n):
    # (a size as numpy takes it: an integer, not a bool_)
    if isinstance(n, (int, _nb_np.integer)) and not isinstance(n, _nb_np.bool_):
        return int(n)
    name = type(n).__name__
    if isinstance(n, _nb_np.generic):
        name = "numpy." + name
    raise TypeError("'%s' object cannot be interpreted as an integer" % name)


def literal_unroll(container):
    """numba's hint to unroll a loop over a heterogeneous tuple: the container itself."""
    return container


def objmode(*args, **kwargs):
    """numba's `with objmode(name='type', ...):` block, which runs as Python in
    a compiled function: here the whole function is Python, so it does nothing."""
    return _nb_nullcontext()


# (numba's thread count is fixed when it starts: NUMBA_NUM_THREADS, here 1)
_nb_threads = 1


def get_num_threads():
    """The number of threads numba's parallel code uses: 1."""
    return _nb_threads


def set_num_threads(n):
    """Set the number of threads parallel code uses: 1 is the only one."""
    # (numpy's bool_ is neither an int nor a numpy integer)
    if not isinstance(n, (int, _nb_np.integer)) or isinstance(n, _nb_np.bool_):
        raise TypeError("The number of threads specified must be an integer")
    if n > _nb_threads or n < 1:
        raise ValueError("The number of threads must be between 1 and %s" % _nb_threads)


def get_thread_id():
    """The id of the thread running parallel code: 0."""
    return 0


def vectorize(*args, **kwargs):
    """numba's vectorize: not supported (NotImplementedError), with or without
    signatures, any target, as a decorator or called."""
    raise NotImplementedError("numba.vectorize is not supported by Sagebrush's numba: Sagebrush runs numba code "
                              "without compiling it, and can't reproduce vectorize's compiled ufuncs (their "
                              "loop selection, typing and casting); write the loop over the array elements, "
                              "or a NumPy expression, and decorate it with @njit")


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


# (numba's other top-level names, its submodules among them: each raises NotImplementedError naming it)
_nb_absent = frozenset([
    "carray", "farray", "literally", "threading_layer", "version_info", "test", "extending", "np", "misc",
])


def __getattr__(name):
    if name in _nb_absent:
        raise NotImplementedError("numba.%s is not in Sagebrush's numba 0.x, which has numba's decorators as they "
                                  "run with NUMBA_DISABLE_JIT=1 (Sagebrush has no JIT compiler)" % name)
    raise AttributeError("module 'numba' has no attribute %r" % name)


bool = types.bool  # (numba's name for boolean with NumPy 2; last, as it hides the builtin in this module)
