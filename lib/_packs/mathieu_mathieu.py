"""The Mathieu functions of scipy.special for Sagebrush, over the kernels of engine/algo-mathieu-mathieu.

The names, arguments, types and errors are those of SciPy 1.18.1's ufuncs, and so are the lengths of the two functions'
lists of Fourier coefficients (a formula in scipy/special/_basic.py, BSD 3-Clause, see NOTICE.md).  Where the values differ
from SciPy's on purpose, `scipy.special`'s docstrings say it.
"""

import math

import numpy as np
import _algos

from scipy.special import _admit_work, _loop, _unsupported, _weak

# (as the kernel numbers them)
_NAMES = ("mathieu_a", "mathieu_b", "mathieu_cem", "mathieu_sem",
          "mathieu_modcem1", "mathieu_modcem2", "mathieu_modsem1", "mathieu_modsem2")
_WHY = {1: "the order is above 2**26, where the squares of the frequencies are no longer exact",
        2: "|q| is above 2**49, or for a modified function below 1e-250, where the arithmetic has too few digits",
        3: "sqrt(q)*exp(|x|) is above 1e13, where the phase of the function has too few digits",
        4: "no sum was found that keeps enough digits"}


def _refusal(name, args, why):
    return NotImplementedError("scipy.special.%s(%s): %s" % (name, ", ".join(repr(float(a)) for a in args), _WHY[why]))


def _outputs(name, nout, out):
    """out= as a list of arrays or None, one for each result"""
    if out is None:
        return [None] * nout
    if not isinstance(out, tuple):
        if nout > 1:
            raise TypeError("'out' must be a tuple of arrays")
        out = (out,)
    if len(out) != nout:
        raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
    for a in out:
        if a is not None and not isinstance(a, np.ndarray):
            raise TypeError("return arrays must be of ArrayType")
        if a is not None and not a.flags.writeable:
            raise ValueError("output array is read-only")
    return list(out)


def _shape(shape):
    return "(" + ",".join(str(n) for n in shape) + ("," if len(shape) == 1 else "") + ")"


def call(f, args, kw):
    name = f.__name__
    which = _NAMES.index(name)
    nin, nout = (2, 1) if which < 2 else (3, 2)
    if not nin <= len(args) <= nin + nout:
        raise TypeError("%s() takes from %d to %d positional arguments but %d %s given"
                        % (name, nin, nin + nout, len(args), "was" if len(args) == 1 else "were"))
    if len(args) > nin:
        if "out" in kw:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        kw["out"] = args[nin:] + (None,) * (nin + nout - len(args))
        args = args[:nin]
    outs = _outputs(name, nout, kw.pop("out", None))
    where, dtype, subok = kw.pop("where", True), kw.pop("dtype", None), np._check_subok(kw.pop("subok", True))
    for key, plain in (("casting", "same_kind"), ("order", "K"), ("signature", None)):
        if kw.pop(key, plain) != plain:
            raise NotImplementedError("scipy.special.%s: %s= is not supported in Sagebrush" % (name, key))
    for key in kw:
        raise TypeError("%s() got an unexpected keyword argument '%s'" % (name, key))

    # (a Python int that no integer type holds is a float here, as in NumPy)
    args = tuple(float(a) if type(a) is int and not -2 ** 63 <= a < 2 ** 63 else a for a in args)
    c, arrays = _loop(name, args, False) if dtype is None else (np.dtype(dtype).char, [np.asarray(a) for a in args])
    if dtype is not None:
        if c not in "fd":
            raise TypeError("No loop matching the specified signature and casting was found for ufunc " + name)
        for i, a in enumerate(arrays):
            if not np.can_cast(a.dtype, c, "same_kind"):
                raise np._UFuncTypeError("Cannot cast ufunc '%s' input %d from %r to %r with casting rule 'same_kind'"
                                % (name, i, a.dtype, np.dtype(c)))
    elif c == "f" and any(type(a) is int for a in args) and all(a.dtype.kind == "b" for x, a in zip(args, arrays) if not _weak(x)):
        c = "d"  # (a Python int makes booleans the default integer)
    for a in outs:
        if a is not None and not np.can_cast(np.dtype(c), a.dtype, "same_kind"):
            raise np._UFuncTypeError("Cannot cast ufunc '%s' output from %r to %r with casting rule 'same_kind'" % (name, np.dtype(c), a.dtype))
    mask = None
    if where is not True:
        mask = np.asarray(where) if isinstance(where, (np.ndarray, np.generic)) else np.asarray(where, bool)
        if mask.dtype.kind != "b":
            raise TypeError("Cannot cast array data from %r to dtype('bool') according to the rule 'safe'" % (mask.dtype,))
    # (an array given for the results takes part in the broadcast, but isn't stretched)
    shapes = [a.shape for a in arrays] + [a.shape for a in (*outs, mask) if a is not None]
    try:
        shape = np.broadcast_shapes(*shapes)
    except ValueError:
        raise ValueError("operands could not be broadcast together with shapes %s " % " ".join(_shape(s) for s in shapes)) from None
    for a in outs:
        if a is not None and a.shape != shape:
            raise ValueError("non-broadcastable output operand with shape %s doesn't match the broadcast shape %s" % (_shape(a.shape), _shape(shape)))

    size = math.prod(shape)
    _admit_work(size * (nin + nout + 1) * 8, "scipy.special." + name)
    # (through c: a float64 given to a float32 loop is rounded first)
    cols = [np.broadcast_to(a.astype(c).astype("d"), shape) for a in arrays]
    # (what where= leaves out isn't computed, so it can't be refused either)
    kept = None if mask is None else np.broadcast_to(mask, shape)
    cols = [np.ascontiguousarray(a).ravel() if kept is None else a[kept] for a in cols]
    results = [r.astype(c) for r in _values(name, which, cols)]
    if kept is None:
        results = [r.reshape(shape) for r in results]
    else:
        whole = [np.empty(shape, c) for _ in results]
        for w, r in zip(whole, results):
            w[kept] = r
        results = whole
    given = []
    for i, (r, a) in enumerate(zip(results, outs)):
        if a is None:
            given.append(np._ufunc_result(f, args, r, subok, index=i))
        else:
            if kept is None:
                a[...] = r
            else:
                a[kept] = r[kept]
            given.append(a)
    return given[0] if nout == 1 else tuple(given)


def _values(name, which, cols):
    m, q = cols[:2]
    # the largest order and |q| that are solved: what the kernel's memory goes by
    # (beyond its range the kernel refuses a pair before it takes any memory; NaN is in none)
    solved = (m >= 0) & (m <= 2.0 ** 26) & (np.abs(q) <= 2.0 ** 49)
    orders, params = m[solved], np.abs(q[solved])
    most = (float(orders.max()), float(params.max())) if orders.size else (0.0, 0.0)
    # arrays: m, q, x (None for a and b); numbers: which function, the largest order and |q|; gives the values, for all but a and
    # b the derivatives, and [place, reason] of a value that can't be given, or [-1, 0]
    got = _algos.call("mathieu", "mathieu", (m, q, cols[2] if which >= 2 else None), (which, *most))
    place, why = got[-1].tolist()
    if place >= 0:
        raise _refusal(name, [a[int(place)] for a in cols], int(why))
    return got[:-1]


def coefficients(name, m, q):
    odd = name == "mathieu_odd_coef"
    if not (np.isscalar(m) and np.isscalar(q)):
        raise ValueError("m and q must be scalars.")
    if q < 0:
        raise ValueError("q >=0")
    if isinstance(m, (str, bytes, complex, np.complexfloating)):
        raise _unsupported("floor")
    if m != np.floor(m) or m < odd:
        if odd:
            raise ValueError("m must be an integer > 0")
        raise ValueError("m must be an integer >=0.")
    m, q = float(m), float(q)
    # SciPy's number of coefficients
    r = math.sqrt(q)
    if q <= 1:
        count = 7.5 + 56.1 * r - 134.7 * q + 90.7 * r * q
    else:
        count = 17.0 + 3.1 * r - .126 * q + .0037 * r * q
    count = int(count + 0.5 * m)
    if count > 251:
        count = 0  # (beyond, SciPy's are NaN: as many as matter)
    # numbers: 1 for the odd functions, m, q, how many (0: all above 2**-125 of the largest)
    if max(m / 2.0 ** 26, q / 2.0 ** 49) > 1:
        raise _refusal(name, (m, q), 1 if m > 2.0 ** 26 else 2)
    got = _algos.call("mathieu", "mathieu_coefficients", (), (odd, m, q, count))
    if type(got) is int:
        raise _refusal(name, (m, q), -10 - got)
    return got[0] + 0.0  # (no -0)
