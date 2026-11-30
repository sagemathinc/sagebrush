"""numpy's helpers that few programs reach, imported on first use (not at `import numpy`): string promotion
checks, sort kind and search side checks, comparison signature=, lexsort, repeat's counts, isin(kind=),
NumPy 2's unique wrappers, and the refusal of np.strings."""
import builtins as _b
import collections as _collections
import operator as _operator
import numpy as np

UniqueAllResult = _collections.namedtuple("UniqueAllResult", ["values", "indices", "inverse_indices", "counts"])
UniqueCountsResult = _collections.namedtuple("UniqueCountsResult", ["values", "counts"])
UniqueInverseResult = _collections.namedtuple("UniqueInverseResult", ["values", "inverse_indices"])
for _c in (UniqueAllResult, UniqueCountsResult, UniqueInverseResult):
    _c.__module__ = "numpy"


class NotImplementedError(_b.NotImplementedError, AttributeError):
    """np.strings refused: a NotImplementedError naming it that is an AttributeError too, so hasattr(np, 'strings')
    is False for code that detects the feature (as pandas refuses a name outside its subset)."""


NotImplementedError.__module__ = "numpy"


def __getattr__(name):
    if name == "strings":
        raise NotImplementedError("numpy.strings (NumPy's string functions) is not supported by sagebrush's numpy yet: "
                                  "string arrays have creation, astype, shape and indexing, comparisons, sort, unique, "
                                  "where, isin and printing")
    raise AttributeError("module 'numpy._strfuncs' has no attribute %r" % name)


# (NumPy 2's array API wrappers: NaNs each their own value)
def unique_values(x):
    return np.unique(x, sorted=False, equal_nan=False)


def unique_counts(x):
    return UniqueCountsResult(*np.unique(x, return_counts=True, equal_nan=False))


def unique_inverse(x):
    return UniqueInverseResult(*np.unique(x, return_inverse=True, equal_nan=False))


def unique_all(x):
    return UniqueAllResult(*np.unique(x, True, True, True, equal_nan=False))


def unsorted(u):
    # (NumPy's unsorted unique of integers, complex numbers and strings is its hash table's order; of the rest
    # sorted)
    if u.dtype.kind in "biucU" and u.size > 1:
        raise _b.NotImplementedError("np.unique(sorted=False) and np.unique_values of integers, complex numbers or "
                                  "strings (NumPy's hash table order) are not supported by sagebrush's numpy yet")
    return u


def sort_kind(kind, stable):
    # (kind read by its first letter, as NumPy's, then refused beside stable=: whether it asks for a stable sort)
    if not isinstance(kind, str):
        raise TypeError("sort kind must be str, not %s" % type(kind).__name__)
    if kind[:1].lower() not in ("q", "h", "m", "s"):
        raise ValueError("sort kind must be one of 'quick', 'heap', or 'stable' (got %r)" % kind)
    if stable is not None:
        raise ValueError("`kind` and keyword parameters can't be provided at the same time. Use only one of them.")
    return kind[:1].lower() in "ms"


def search_args(a, v, side):
    # (side checked as NumPy's; strings and numbers compared as strings, their common dtype)
    if not isinstance(side, str):
        raise TypeError("search side must be str, not %s" % type(side).__name__)
    if side[:1] not in ("l", "L", "r", "R"):
        raise ValueError("search side must be 'left' or 'right' (got %r)" % side)
    if side not in ("left", "right"):
        raise ValueError("search side must be one of 'left' or 'right'")
    vv = np.asarray(v)
    if "U" in (a.dtype.kind, vv.dtype.kind) and "O" not in (a.dtype.kind, vv.dtype.kind):
        return a.astype(str), vv.astype(str)
    return a, vv


def no_common(*xs):
    # (a Python number beside a string has no common dtype: NumPy's DTypePromotionError)
    u = [z if type(z) in np._PYNUM else np.asarray(z) for z in xs]
    if _b.any(isinstance(z, np.ndarray) and z.dtype.kind == "U" for z in u):
        np.result_type(*u)


def select_check(choicelist, default):
    choices = [np.asarray(c) for c in choicelist]
    if _b.any(c.dtype.kind == "U" for c in choices):
        try:
            np.result_type(*choices, default)
        except TypeError as e:
            raise TypeError("Choicelist and default value do not have a common dtype: %s" % e) from None


def no_str_loop(name, a, b):
    # (an integer ufunc has no loop for strings: NumPy's UFuncTypeError)
    if "U" in (a.dtype.kind, b.dtype.kind):
        raise np._UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types (%r, %r) -> None"
                                 % (name, a.dtype, b.dtype))


def isin_kind(kind, element, test_elements):
    if kind not in ("sort", "table"):
        raise ValueError("Invalid kind: '%s'. Please use None, 'sort' or 'table'." % (kind,))
    if kind == "table" and not (np.asarray(element).dtype.kind in "biu" and np.asarray(test_elements).dtype.kind in "biu"):
        raise ValueError("The 'table' method is only supported for boolean or integer arrays. Please select 'sort' or None for kind.")


def repeat_counts(repeats, n):
    # (as NumPy's: one count for every element, else one each, never negative)
    r = np.asarray(repeats)
    if isinstance(repeats, np.ndarray) and not np.can_cast(r.dtype, np.int64):
        raise TypeError("Cannot cast %s from %r to dtype('int64') according to the rule 'safe'" % ("array data" if r.ndim else "scalar", r.dtype))
    if r.ndim > 1:
        raise ValueError("setting an array element with a sequence. The requested array would exceed the maximum number of dimension of 1.")
    reps = [int(x) for x in r.ravel().tolist()]
    if len(reps) == 1:
        if reps[0] < 0:
            raise ValueError("negative dimensions are not allowed")
        return reps * n
    if len(reps) != n:
        raise ValueError("operands could not be broadcast together with shape (%d,) (%d,)" % (n, len(reps)))
    if reps and _b.min(reps) < 0:
        raise ValueError("repeats may not contain negative values.")
    return reps


def signature(uf, sig, args, casting, dtype):
    """A comparison's signature= ('OO->O', a tuple of types or None): an object input or output is NumPy's object
    loop, each operand an object array, each pair by Python's operator; another input type checked as its cast;
    the output type, bool or object, is the result's dtype"""
    if dtype is not None:
        raise TypeError("cannot specify both 'signature' and 'dtype'")
    if isinstance(sig, str):
        if "->" not in sig:
            raise TypeError("Use `dtype` or  fill the tuple with more than one 'None'.")
        sig = tuple(sig.replace("->", ""))
    ts = [None if t is None else np.dtype(t) for t in sig]
    # (an object output with no input types: the object loop's inputs)
    if ts[2] is not None and ts[2].kind == "O" and ts[0] is ts[1] is None:
        ts[0] = ts[1] = ts[2]
    out = []
    for i, (x, t) in enumerate(zip(args, ts)):
        a = np.asarray(x)
        if t is not None and not np.can_cast(a.dtype, t, casting):
            raise np._UFuncTypeError("Cannot cast ufunc '%s' input %d from %r to %r with casting rule '%s'" % (uf.__name__, i, a.dtype, t, casting))
        # (each input in the loop's type: an object loop's elements as a U array holds them, NULs dropped)
        out.append(x if t is None or t.kind == "U" else a.astype(t))
    return tuple(out), ts[2]


def lexsort(keys, axis):
    # (NumPy's: an array's keys along its first axis, each a 0-d one for a 1-D array; keys of one shape; sorted
    # stably along axis by each key in turn, the last the primary one; 0-d keys a 0-d result, np.int64(0))
    if isinstance(keys, np.ndarray) and keys.ndim == 0:
        keys = ()
    keys = [np.asarray(k) for k in keys]
    if not keys:
        raise TypeError("need sequence of keys with len > 0 in lexsort")
    shape = keys[0].shape
    if _b.any(k.shape != shape for k in keys):
        raise ValueError("all keys need to be the same shape")
    if not shape:
        return np.int64(0)
    if 0 in shape:
        return np.zeros(shape, np.int64)
    axis = _operator.index(axis)
    ax = axis + len(shape) if axis < 0 else axis
    if not 0 <= ax < len(shape):
        raise np.exceptions.AxisError(axis, len(shape))
    keys = [np.moveaxis(k, ax, -1).reshape(-1, shape[ax]) for k in keys]
    out = np.empty(keys[0].shape, np.int64)
    for r in range(out.shape[0]):
        idx = np.arange(shape[ax])
        for k in keys:
            idx = idx[np.argsort(k[r][idx], kind="stable")]
        out[r] = idx
    return np.moveaxis(out.reshape(shape[:ax] + shape[ax + 1:] + (shape[ax],)), -1, ax)
