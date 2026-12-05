"""Sagebrush's numba 0.x: numba 0.68.1 as it runs with its JIT disabled
(NUMBA_DISABLE_JIT=1, one thread), so that a program written for numba runs
unchanged, as plain Python over Sagebrush's numpy.  jit and njit return the
function itself and check their options as numba does then; prange is range
and pndindex numpy's ndindex; vectorize (which numba compiles even with its
JIT disabled) applies the Python function elementwise with its signatures'
types, where that gives numba's compiled results.  What Sagebrush can't do
as numba does (cfunc, stencil, guvectorize, vectorize without signatures, a
GPU target, typeof, ...) raises
NotImplementedError naming it; a name numba doesn't have raises
AttributeError, as there."""

import types as _nb_pytypes
import warnings as _nb_warnings
from contextlib import nullcontext as _nb_nullcontext

import numpy as _nb_np

_nb_builtin_bool = bool

from . import config, typed, experimental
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
from .types import _nb_named, Signature as _nb_Signature, Type as _nb_Type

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
    """@jit, @jit(...) or @jit(signature, ...): numba's jit with its JIT disabled, the function itself.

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
    if signature_or_function is None or isinstance(signature_or_function, (list, str, tuple, _nb_Signature)):
        return _nb_function
    return _nb_function(signature_or_function)


def _nb_function(func):
    """jit's decorator: the function itself (numba's, with its JIT disabled)."""
    if not isinstance(func, _nb_pytypes.FunctionType):
        raise TypeError("The decorated object is not a function (got type %s)." % type(func))
    return func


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
    """numba's jit_module(**options), which jit-wraps the calling module's
    functions: with numba's JIT disabled that leaves them as they are, so it
    only checks the options, as jit does (numba checks them once per function)."""
    jit(**kwargs)


class prange:
    """numba's parallel range: range(*args) (the loop runs in order)."""

    def __new__(cls, *args):
        return range(*args)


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


# --- vectorize ---------------------------------------------------------------

# (the loop types vectorize can run as numba does: int64, float64 and
# complex128 arithmetic is NumPy's own; numba compiles narrower integers,
# float32, complex64, unsigned and boolean arguments with typing rules of its
# own (an int16 sum wraps, an int32 square is int64) that the Python function,
# run over NumPy scalars, does not follow)
_nb_arg_ok = ("int64", "float64", "complex128")
_nb_ret_ok = ("bool", "int64", "float32", "float64", "complex128")
# (the NumPy scalar types a callback can return: one of another type was
# computed in a narrower type, which numba types by its own rules (np.int32(x)
# ** 2 is int64 there, np.float32(x) + 1.0 float64))
_nb_value_ok = ("bool", "int64", "float64", "complex128")
_nb_kind_rank = {"b": 0, "u": 1, "i": 2, "f": 3, "c": 4}
_nb_ufunc_kwargs = ("where", "axes", "axis", "keepdims", "casting", "order", "dtype", "subok", "signature")


def _nb_parse_signature(sig):
    """A vectorize signature (its text or a Signature) as (return dtype, [argument dtypes])."""
    if isinstance(sig, _nb_Signature):
        ret, args = sig.return_type, list(sig.args)
        text = repr(sig)
    elif isinstance(sig, str):
        text = sig
        s = sig.strip()
        i = s.find("(")
        if i <= 0 or not s.endswith(")"):
            raise _nb_no_compiler("vectorize's signature %r" % (sig,), "write it as 'float64(float64, int64)'")
        names = [s[:i].strip()] + [a.strip() for a in s[i + 1:-1].split(",")]
        if names[1:] == [""]:
            names = names[:1]
        for n in names:
            if n not in _nb_named:
                if n.isidentifier():
                    raise NameError("name '%s' is not defined" % n)
                raise _nb_no_compiler("vectorize's signature %r" % (sig,), "write it as 'float64(float64, int64)'")
        ret, args = _nb_named[names[0]], [_nb_named[n] for n in names[1:]]
    else:
        raise TypeError("invalid signature: %r (type: %r) evaluates to %r instead of tuple or Signature"
                        % (sig, type(sig).__name__, type(sig).__name__))
    if not all(isinstance(t, _nb_Type) for t in [ret] + args):
        raise _nb_no_compiler("vectorize's signature %r" % (text,), "its types are numba's scalar types")
    if ret.name not in _nb_ret_ok or any(a.name not in _nb_arg_ok for a in args) or not args:
        raise _nb_no_compiler("vectorize's signature %s" % (text,),
                              "Sagebrush's vectorize has the signatures whose arguments are int64, float64 or "
                              "complex128 and whose result is one of those, bool or float32 (numba compiles "
                              "narrower integers and float32 with typing rules of its own)")
    return _nb_np.dtype(ret.name), [_nb_np.dtype(a.name) for a in args]


def _nb_arg_dtype(x):
    # (numba's type for an argument: Python's bool, int, float and complex are bool, int64, float64, complex128)
    if isinstance(x, _nb_np.generic):
        # (first: Sagebrush's NumPy integer and float scalars are also int and float)
        return x.dtype
    if isinstance(x, _nb_builtin_bool):
        return _nb_np.dtype("bool")
    if isinstance(x, int):
        # (past int64 NumPy's uint64, then no loop's: numba's TypeError rather than a wrapped value)
        if -2 ** 63 <= x < 2 ** 63:
            return _nb_np.dtype("int64")
        return _nb_np.dtype("uint64") if 0 <= x < 2 ** 64 else _nb_np.dtype("O")
    if isinstance(x, float):
        return _nb_np.dtype("float64")
    if isinstance(x, complex):
        return _nb_np.dtype("complex128")
    return _nb_np.asarray(x).dtype


def _nb_same_kind(a, b):
    # (NumPy's same_kind casting rule, between numeric dtypes)
    return _nb_np.can_cast(a, b, "safe") or _nb_kind_rank.get(a.kind, 9) <= _nb_kind_rank.get(b.kind, -1)


def _nb_shape_text(s):
    return "(" + ",".join(str(n) for n in s) + ("," if len(s) == 1 else "") + ")"


class _nb_UFunc:
    """vectorize's result: numba's ufunc (its DUFunc) for the signatures, the
    Python function applied to each element of its broadcast arguments."""

    def __init__(self, func, loops):
        self.__name__ = func.__name__
        self.__qualname__ = func.__qualname__
        self.__doc__ = func.__doc__
        self.__wrapped__ = func
        self._nb_func = func
        self._nb_loops = loops
        self.nin = len(loops[0][1])
        self.nout = 1

    def __repr__(self):
        return "<numba._DUFunc '%s'>" % self.__name__

    def __getattr__(self, name):
        if name in ("reduce", "accumulate", "reduceat", "outer", "at", "types", "ntypes", "identity", "signature"):
            raise NotImplementedError("the ufunc's %s is not supported by Sagebrush's numba.vectorize, which applies "
                                      "the function elementwise" % name)
        raise AttributeError("'DUFunc' object has no attribute %r" % name)

    def __call__(self, *args, **kwargs):
        name = self.__name__
        nin = self.nin
        if not nin <= len(args) <= nin + 1:
            raise TypeError("%s() takes from %d to %d positional arguments but %d %s given"
                            % (name, nin, nin + 1, len(args), "was" if len(args) == 1 else "were"))
        for k in kwargs:
            if k in _nb_ufunc_kwargs:
                raise NotImplementedError("the ufunc keyword %s= is not supported by Sagebrush's numba.vectorize"
                                          % k)
            if k != "out":
                raise TypeError("%s() got an unexpected keyword argument '%s'" % (name, k))
        out = None
        if len(args) > nin:
            if "out" in kwargs:
                raise TypeError("cannot specify 'out' as both a positional and keyword argument")
            out = args[nin]
            args = args[:nin]
        elif "out" in kwargs:
            out = kwargs["out"]
            if isinstance(out, tuple):
                if len(out) != 1:
                    raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
                out = out[0]
        if out is not None and not isinstance(out, _nb_np.ndarray):
            raise TypeError("return arrays must be of ArrayType")
        # (the first loop every argument's type can be cast to safely, as NumPy chooses)
        dts = [_nb_arg_dtype(a) for a in args]
        loop = None
        for ret, ins in self._nb_loops:
            if all(_nb_np.can_cast(d, t, "safe") for d, t in zip(dts, ins)):
                loop = (ret, ins)
                break
        if loop is None:
            raise TypeError("ufunc '%s' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''" % name)
        ret, ins = loop
        # (with several signatures NumPy's choice also depends on how it types
        # Python's numbers, weakly: an int16 array plus 1 takes an int16(int16,
        # int16) loop; Sagebrush chooses only when the arguments' types are one
        # signature's exactly)
        if len(self._nb_loops) > 1 and not any(list(ins2) == dts for _, ins2 in self._nb_loops):
            raise _nb_no_compiler("vectorize with several signatures called with arguments of types (%s), none "
                                  "of the signatures' exactly" % ", ".join(str(d) for d in dts),
                                  "convert the arguments to one signature's types, or give one signature")
        arrs = [_nb_np.asarray(a).astype(t) for a, t in zip(args, ins)]
        shapes = [a.shape for a in arrs] + ([out.shape] if out is not None else [])
        try:
            shape = _nb_np.broadcast_shapes(*shapes)
        except ValueError:
            raise ValueError("operands could not be broadcast together with shapes %s "
                             % " ".join(_nb_shape_text(s) for s in shapes)) from None
        if out is not None:
            if shape != out.shape:
                full = shape
                bad = max(k for k in range(len(full))
                          if k < len(full) - len(out.shape) or out.shape[k - (len(full) - len(out.shape))] != full[k])
                raise ValueError("output operand requires a reduction along dimension %d, but the reduction is not "
                                 "enabled. The dimension size of 1 does not match the expected output shape."
                                 % (len(full) - 1 - bad))
            if not out.flags.writeable:
                raise ValueError("output array is read-only")
            if not _nb_same_kind(ret, out.dtype):
                raise _nb_UFuncTypeError("Cannot cast ufunc '%s' output from %r to %r with casting rule 'same_kind'"
                                         % (name, ret, out.dtype))
        shape = _nb_np.broadcast_shapes(*[a.shape for a in arrs])
        flat = [_nb_np.broadcast_to(a, shape).ravel() for a in arrs]
        with _nb_np.errstate(all="ignore"):
            values = [self._nb_func(*xs) for xs in zip(*flat)]
            result = self._nb_result(values, ret).reshape(shape)
        if out is not None:
            out[...] = result
            return out
        if result.ndim == 0:
            return result[()]
        return result

    def _nb_result(self, values, ret):
        # (the function's results converted to the signature's return type, as numba converts them)
        if not values:
            return _nb_np.empty(0, dtype=ret)
        for v in values:
            if not isinstance(v, (_nb_builtin_bool, int, float, complex, _nb_np.bool_, _nb_np.number)):
                raise _nb_no_compiler("vectorize of a function returning %s" % type(v).__name__,
                                      "a vectorized function returns one number")
            if isinstance(v, _nb_np.generic) and v.dtype.name not in _nb_value_ok:
                raise _nb_no_compiler("vectorize of a function returning numpy.%s" % v.dtype.name,
                                      "numba compiles the function's arithmetic on %s with typing rules of its "
                                      "own; compute with the signature's types" % v.dtype.name)
        a = _nb_np.array(values)
        if a.dtype.kind == "c" and ret.kind != "c":
            raise _nb_no_compiler("vectorize of a function returning a complex number for a %s signature" % ret,
                                  "return a real number, or declare complex128")
        return a.astype(ret)


class _nb_UFuncTypeError(TypeError):
    """NumPy's UFuncTypeError: a ufunc's result its out array's casting rule refuses."""


_nb_UFuncTypeError.__name__ = _nb_UFuncTypeError.__qualname__ = "UFuncTypeError"

_nb_vectorize_options = ("boundscheck", "fastmath", "forceobj", "nopython", "writable_args")


def vectorize(ftylist_or_function=(), **kws):
    """@vectorize(signatures, ...): numba's ufunc for the signatures, the Python
    function applied elementwise to the broadcast arguments with each signature's
    types (the first one the arguments can be cast to safely, as NumPy chooses;
    with several signatures, only for arguments whose types are one signature's
    exactly), with out= (as a keyword or positionally).  The arguments' types are
    int64, float64 or complex128, and a function returning a NumPy scalar of a
    narrower type (np.float32(x) + 1.0, np.int32(x) ** 2) is refused: numba
    compiles their arithmetic with typing rules of its own.  target "cpu" and
    "parallel" run as Python.  vectorize without signatures (numba's DUFunc, which compiles a loop
    for each new argument type by type inference) and the ufunc methods (reduce,
    accumulate, outer, at) aren't provided: NotImplementedError."""
    if (ftylist_or_function is None or isinstance(ftylist_or_function, _nb_pytypes.FunctionType)
            or (isinstance(ftylist_or_function, (tuple, list)) and len(ftylist_or_function) == 0)):
        raise _nb_no_compiler("numba.vectorize without signatures",
                              "give them, as in @vectorize(['float64(float64)']): Sagebrush can't infer the result's "
                              "type, which numba does for each argument type")
    ftylist = [ftylist_or_function] if isinstance(ftylist_or_function, str) else ftylist_or_function

    def wrap(func):
        if not isinstance(func, _nb_pytypes.FunctionType):
            raise TypeError("The decorated object is not a function (got type %s)." % type(func))
        opts = dict(kws)
        target = opts.pop("target", "cpu")
        opts.pop("identity", None)
        opts.pop("cache", None)
        if target not in ("cpu", "parallel"):
            if target in ("cuda", "gpu", "npyufunc", "dppl"):
                raise _nb_no_compiler("vectorize(target=%r)" % (target,), "leave the target out")
            raise ValueError("Unsupported target: %s" % (target,))
        unknown = set(opts) - set(_nb_vectorize_options)
        if unknown:
            raise KeyError("Unrecognized options: %s. Known options are dict_keys(%s)"
                           % (unknown, list(_nb_vectorize_options)))
        if isinstance(ftylist, _nb_Signature):
            raise TypeError("'Signature' object is not iterable")
        loops = [_nb_parse_signature(s) for s in ftylist]
        if not loops:
            raise _nb_no_compiler("numba.vectorize without signatures", "give them")
        if len(set(len(ins) for _, ins in loops)) > 1:
            raise _nb_no_compiler("vectorize with signatures of different lengths", "give each the same arguments")
        return _nb_UFunc(func, loops)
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
