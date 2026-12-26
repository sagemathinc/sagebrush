"""Carlson's elliptic integrals of scipy.special (elliprc, elliprd, elliprf, elliprg, elliprj), over the kernel of
engine/algo-elliptic-carlson.

Arguments, result types and special values are those of SciPy 1.18.1's ufuncs.  A finite value is within 1/2 + 2^-16
units in the last place of the exact one, each part of a complex value for itself.  Where this differs from SciPy:
- A nan argument gives nan (SciPy has 0 or inf for some, as elliprc(inf, nan)).
- For arguments of 1e-300 or less or 1e300 or more SciPy has some infinities, zeros, nans and wrong values: here the
  value, or inf where it is beyond the doubles.
- elliprj of complex arguments has the value wherever Carlson's conditions hold (SciPy: nan at some of them).
- elliprg with a 0, a complex dtype and an argument on the negative real axis raises NotImplementedError, as do the
  options casting=, order= and signature=.
"""

import numpy as np
import _algos

from _numpy import _admit_work
from scipy.special import _loop, _weak

_NUMBER = {"elliprc": 0, "elliprd": 1, "elliprf": 2, "elliprg": 3, "elliprj": 4}
_FIRST, _SECOND = 5, 6


def evaluate(ufunc, nin, args, kw):
    """The ufunc's value: `ufunc` is the public function, `nin` its number of arguments."""
    name = ufunc.__name__
    if not kw and len(args) == nin and all(type(x) is float or type(x) is int and -2**63 <= x < 2**64 for x in args):
        # (Python numbers: the double loop on one element, without the choices below)
        return _algos.call("elliptic", "carlson", [np.array([float(x)]) for x in args], (_NUMBER[name], False, 1))[0][0]
    subok = np._check_subok(kw.pop("subok", True))
    if not nin <= len(args) <= nin + 1:
        raise TypeError("%s() takes from %d to %d positional arguments but %d %s given"
                        % (name, nin, nin + 1, len(args), "was" if len(args) == 1 else "were"))
    out = kw.pop("out", None)
    if len(args) > nin:
        if out is not None:
            raise TypeError("cannot specify 'out' as both a positional and keyword argument")
        out, args = args[nin], args[:nin]
    if type(out) is tuple:
        if len(out) != 1:
            raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        out = out[0]
    if out is not None and not isinstance(out, np.ndarray):
        raise TypeError("return arrays must be of ArrayType")
    if out is not None and not out.flags.writeable:
        raise ValueError("output array is read-only")
    where, dtype = kw.pop("where", True), kw.pop("dtype", None)
    for key in kw:
        if key in ("casting", "order", "signature"):
            raise NotImplementedError("scipy.special.%s: %s= is not supported in Sagebrush" % (name, key))
        raise TypeError("%s() got an unexpected keyword argument '%s'" % (name, key))

    kind, arrays = _loop(name, args, True)
    if kind == "f" and any(type(x) is int for x in args) and all(a.dtype.kind == "b" for x, a in zip(args, arrays) if not _weak(x)):
        kind = "d"  # (a Python integer makes booleans alone the default integer)
    if dtype is not None:
        asked = np.dtype(dtype).char
        if asked not in "fdFD":
            raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % name)
        for i, a in enumerate(arrays):
            if not np.can_cast(a.dtype, asked, "same_kind"):
                raise np._UFuncTypeError("Cannot cast ufunc '%s' input %d from %r to %r with casting rule 'same_kind'" % (name, i, a.dtype, np.dtype(asked)))
        kind = asked
    if out is not None and not np.can_cast(np.dtype(kind), out.dtype, "same_kind"):
        raise np._UFuncTypeError("Cannot cast ufunc '%s' output from %r to %r with casting rule 'same_kind'" % (name, np.dtype(kind), out.dtype))

    masked = where is not True
    shaped = arrays + ([np.asarray(where, dtype=bool)] if masked else [])
    try:
        shape = np.broadcast_shapes(*[a.shape for a in shaped], *([] if out is None else [out.shape]))
    except ValueError:
        shape = None
    if shape is None or out is not None and shape != out.shape:
        shapes = " ".join(str(a.shape) for a in shaped + ([] if out is None else [out]))
        raise ValueError("operands could not be broadcast together with shapes %s " % shapes)
    size = 1
    for d in shape:
        size *= d
    wide = 2 if kind in "FD" else 1
    _admit_work(size * (2 * nin + 2) * 8 * wide, "scipy.special." + name)
    chosen = np.broadcast_to(shaped[-1], shape) if masked else None
    count = int(np.count_nonzero(chosen)) if masked else size

    columns = []
    for a in arrays:
        if a.size != 1:
            a = np.broadcast_to(a, shape)
            if masked:
                a = a[chosen]
        # (through the loop's own type: a double in a float32 loop is rounded first)
        columns.append(a.astype(kind).astype("D" if wide == 2 else "d").ravel())
    if count and wide == 2:
        parts = [np.ascontiguousarray(c.real) for c in columns] + [np.ascontiguousarray(c.imag) for c in columns]
        real, imag, refused = _algos.call("elliptic", "carlson", parts, (_NUMBER[name], True, count))
        if refused[0] >= 0:
            i = int(refused[0])
            at = ", ".join(repr(complex(c[0 if c.size == 1 else i])) for c in columns)
            raise NotImplementedError("scipy.special.%s(%s): Sagebrush has no value there" % (name, at))
        values = np.empty(count, "D")
        values.real, values.imag = real, imag
    elif count:
        values = _algos.call("elliptic", "carlson", columns, (_NUMBER[name], False, count))[0]
    else:
        values = np.zeros(0, kind)
    if kind in "fF":
        with np.errstate(over="ignore", under="ignore"):
            values = values.astype(kind)
    if out is not None:
        if masked:
            out[chosen] = values
        else:
            out[...] = values.reshape(shape)
        return out
    if masked:
        # (the others are left as they come, in SciPy too)
        result = np.zeros(shape, kind)
        result[chosen] = values
    else:
        result = values.reshape(shape)
    return np._ufunc_result(ufunc, args, result, subok, index=0)


def incomplete(phi, m, second):
    """F(phi | m), or E(phi | m), of two floats."""
    columns = [np.array([phi]), np.array([m])]
    return float(_algos.call("elliptic", "carlson", columns, (_SECOND if second else _FIRST, False, 1))[0][0])
