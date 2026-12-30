"""The object loops of the ufuncs (dtype=object): a call, reduce, accumulate and at whose loop NumPy's rules resolve to
one of Python objects, and the statistics made of them. numpy imports this module at the first such call that the
runtime's plain loops don't answer (out=, where=, casting=, dtype=, initial= ...), so that numpy's start loads none of it.

One path for every ufunc: what NumPy checks, in its order (the loop, the casts under casting=, the shapes), is here;
the elements are visited by the runtime's three loops (obj_loop, obj_reduce, obj_accumulate in src/runtime/numpy.ts), by
each element's own operators and methods. The rules are those of NumPy's manual, "Universal functions (ufunc)", and of
answers printed by NumPy 2.5.1 (numpy-tests/test_object_arithmetic.py)."""
import builtins as _builtins
import math

import numpy as np
from numpy import _np, asarray, generic, ndarray

# (the ufuncs with no loop of objects)
_NO_LOOP = frozenset(["float_power", "copysign", "nextafter", "logaddexp", "logaddexp2", "ldexp", "heaviside", "isnan", "isinf",
                      "isfinite", "signbit", "spacing"])
_LOGICAL = ("logical_and", "logical_or", "logical_xor")
_WEAK = (_builtins.int, _builtins.float, _builtins.complex)


def _objects(dtype):
    """whether dtype= names the object dtype"""
    return dtype is _builtins.object or np._dtype_of(dtype).kind == "O"


def _no_loop(name):
    raise TypeError("No loop matching the specified signature and casting was found for ufunc %s" % name)


def unsupported(name):
    raise TypeError("ufunc '%s' not supported for the input types, and the inputs could not be safely coerced to any "
                    "supported types according to the casting rule ''safe''" % name)


def _write(out, r, where, name):
    """the objects r written into out, of any dtype, where the mask holds"""
    if where is None:
        np._store(out, r, name)
        return
    m = np.broadcast_to(where, out.shape)
    if m.any():
        if out.ndim:
            out[m] = r[m].astype(out.dtype)
        else:
            np._store(out, r, name)


def operands(name, inputs, args, casting):
    """a call's operands as arrays, for a loop of objects"""
    xs = [np.array(x, dtype=object) if type(x) in _WEAK or x is None else asarray(x) for x in args]
    if casting in ("no", "equiv"):
        for i, (x, a) in enumerate(zip(args, xs)):
            # (a Python number is weak, made an object under any rule,
            # beside another operand)
            dt = asarray(x).dtype if len(xs) == 1 and type(x) in _WEAK else a.dtype
            if dt.kind != "O":
                raise np._UFuncTypeError("Cannot cast ufunc '%s' input %sfrom %r to dtype('O') with casting rule '%s'"
                                         % (name, "" if len(xs) == 1 else "%d " % i, dt, casting))
    return xs


def call(uf, inputs, args, out, where, casting, order="K", subok=True, scalar=True, given=False, op=None, name=None):
    """A ufunc's call in its object loop: args the operands (inputs before their conversion), out an array of any dtype
    or None, where True or a bool array; given where dtype= or signature= chose the loop"""
    op, name = op or uf._op, name or uf.__name__
    if op in _NO_LOOP:
        (_no_loop if given else unsupported)(name)
    xs = operands(name, inputs, args, casting)
    np._out_cast(name, np._dtype_of(_builtins.object), out, casting)
    m = None if where is True else asarray(where)
    np._float_out_shape([x.shape for x in xs], out, m)
    if out is None:
        return np._ufunc_result(uf, inputs, _np.obj_loop(op, xs, m, None, order), subok, scalar)
    if subok:
        np._ufunc_wrap(inputs)  # (NumPy looks up the hook even when out takes its place)
    if out.dtype.kind == "O":
        _np.obj_loop(op, xs, m, out, order)
    else:
        r = _np.obj_loop(op, xs, m, None, order)
        _write(out, r if r.shape == out.shape else np.broadcast_to(r, out.shape), m, name)
    return out


def _resolved(uf, a, dtype, out):
    """the loop of a reduction or an accumulation: "objects"; "cast" where dtype= names another dtype, into which the
    objects a are cast first; None for a loop that is numpy's own business"""
    if dtype is not None:
        if _objects(dtype):
            if uf._op in _NO_LOOP:
                _no_loop(uf.__name__)
            return "objects"
        return "cast" if a.dtype.kind == "O" else None
    if a.dtype.kind != "O" and (out is None or out.dtype.kind != "O"):
        return None
    if uf._op in np._BOOL_OUT and uf._op not in _LOGICAL:
        if a.dtype.kind == "b":
            return None
        # (a comparison's bool output is not its operands' dtype)
        _no_loop(uf.__name__)
    if uf._op in _NO_LOOP:
        unsupported(uf.__name__)
    return "objects"


def gcd(a, b):
    """np.gcd of two objects: math.gcd, else Euclid's algorithm with the objects' own %"""
    try:
        return math.gcd(a, b)
    except TypeError:
        pass
    if not (math.isfinite(a) and math.isfinite(b)):
        raise ValueError("Can only find greatest common divisor of finite arguments, found \"%s\" and \"%s\"" % (a, b))
    while b:
        a, b = b, a % b
    return abs(a)


def lcm(a, b):
    g = gcd(a, b)
    return abs(a // g * b) if g else g


def wide_gcd(uf, a, b):
    """gcd or lcm where a Python integer or a result is past 2**53, in Python's integers; None in no 64-bit loop"""
    from numpy._ufunc_loops import _LOOP_NAMES, _default_loop
    a, b = np._default_operands((a, b))
    loop = _default_loop(uf._op, uf.__name__, (a, b), uniform=True)
    dt = None if loop is None or loop[2] == "O" else np._dtype_of(_LOOP_NAMES[loop[2]])
    if dt is None or dt.itemsize < 8:
        return None
    step = uf._wide_step(dt)
    if not isinstance(a, ndarray) and not isinstance(b, ndarray):
        for x in (a, b):
            # (two Python integers: the loop's type is the first one's, and may not hold the second)
            if not 0 <= int(x) + (2 ** 63 if dt.kind == "i" else 0) < 2 ** 64:
                raise OverflowError("Python int too large to convert to C long")
        v = step(int(a), int(b))
        return dt.type(v % 2 ** 64 if dt.kind == "u" else (v + 2 ** 63) % 2 ** 64 - 2 ** 63)
    shape = np.broadcast_shapes(*[x.shape if isinstance(x, ndarray) else () for x in (a, b)])
    a, b = [np.broadcast_to(x, shape).ravel().tolist() if isinstance(x, ndarray) else [int(x)] * math.prod(shape) for x in (a, b)]
    return np.array([np._scalar_cast(step(x, y), dt) for x, y in zip(a, b)], dt).reshape(shape)


def reduce(uf, a, axis, dtype, out, keepdims, initial, where):
    """ufunc.reduce with objects as operand, out or dtype=; NotImplemented where its loop isn't one of objects"""
    if out is not None:
        out = np._one_out(out)
    axes = np._reduce_axes(a, axis)
    how = _resolved(uf, a, dtype, out)
    if how is None:
        return NotImplemented
    if how == "cast":
        uf._loop(dtype)
        if out is not None:
            np._reduce_out_check(uf.__name__, a, axis, keepdims, out, where)
        return uf._reduce(a.astype(dtype), axis, dtype, out, keepdims, initial, where)
    name = uf.__name__
    if uf._op not in np._REORDERABLE and len(axes) > 1 and not getattr(uf, "_any_order", False):
        raise ValueError("reduction operation '%s' is not reorderable, so at most one axis may be specified" % name)
    if out is not None:
        np._reduce_out_check(name, a, axis, keepdims, out, where)
    mask = None if where is True else np._where_mask(a, where, axis)
    # (initial= is an object as it is given; without it, the identity only where there is no element)
    start = (None if initial is None else (initial,) if initial is not np._NoValue else None if a.size else
             _np.obj_identity(uf._op) if isinstance(uf._op, str) else None if uf.identity is None else (uf.identity,))
    if start is None and mask is not None:
        raise ValueError("reduction operation '%s' does not have an identity, so to use a where mask one has to specify "
                         "'initial'" % name)
    if out is not None and out.dtype.kind == "O" and _np.same_data(a, out):
        a = a.copy()
    r = _np.obj_reduce(uf._op, name, a, axes, keepdims, start, mask, out)
    if out is not None:
        np._store(out, r, "reduce")
        return out
    return r if r.ndim else r[()]


def accumulate(uf, a, axis, dtype, out):
    """ufunc.accumulate, as reduce; axis an int"""
    if out is not None:
        out = np._one_out(out)
    how = _resolved(uf, a, dtype, out)
    if how is None:
        return NotImplemented
    if how == "cast":
        uf._loop(dtype)
        return uf._accumulate(a.astype(dtype), axis, dtype, out)
    if out is not None and out.shape != a.shape:
        raise ValueError("provided out is the wrong size for the accumulation.")
    r = _np.obj_accumulate(uf._op, a, axis)
    if out is None:
        return r
    np._store(out, r, "accumulate")
    return out


def at(uf, a, pos, b):
    """ufunc.at of objects: pos the flat positions selected, b the second operand broadcast to them, or None"""
    if uf._op in _NO_LOOP:
        unsupported(uf.__name__)
    _np.obj_at(uf._op, a, pos, b)


# ------------------------------------------------------------------ mean, var, average

def _quotient(r, n):
    """r by the count n, the last step of NumPy's mean and var: an array divided in place, in its object loop; else the
    element by n as NumPy's integer (or float) scalar divides it, so that a Python number gives a NumPy one"""
    if isinstance(n, ndarray) and not n.ndim:
        n = n[()]
    if isinstance(r, ndarray):
        return np.true_divide(r, n if isinstance(n, ndarray) else n.item() if isinstance(n, generic) else n, out=r, casting="unsafe")
    n = n.item() if isinstance(n, generic) else n
    if hasattr(r, "dtype"):
        return r.dtype.type(r / n)
    if not n and isinstance(r, _WEAK):
        # (0 by 0 a NaN, any other number an infinity, with NumPy's warnings)
        return (np.complex128 if isinstance(r, _builtins.complex) else np.float64)(r) / np.float64(n)
    q = _np.obj_loop("true_divide", [np._object0(r), np._object0(n)])[()]
    return np.float64(q) if type(q) is _builtins.float else np.complex128(q) if type(q) is _builtins.complex else q


def _counted(a, axis, keepdims, where):
    return np._count(a, axis) if where is True else np._count_where(a, axis, keepdims, where)


def mean(a, axis, dtype, out, keepdims, where):
    if out is not None and not isinstance(out, ndarray):
        raise TypeError("return arrays must be of ArrayType")
    n = _counted(a, axis, keepdims, where)
    return _quotient(np.add.reduce(a, axis, dtype, out, keepdims, where=where), n)


def var(a, axis, dtype, out, ddof, keepdims, where, mean):
    n = _counted(a, axis, keepdims, where)
    if mean is None:
        mean = np.add.reduce(a, axis, dtype, None, True, where=where)
        if isinstance(mean, ndarray):
            mean = _quotient(mean, np.asarray(n).reshape(mean.shape) if np.ndim(n) else n)
        else:
            # (of a 0-d operand)
            mean = _quotient(mean, n)
    x = np.subtract(a, mean)
    if not isinstance(x, ndarray):
        x = np._object0(x)
    if x.dtype.kind == "O":
        x = _np.obj_real(_np.obj_loop("multiply", [x, _np.obj_loop("conjugate", [x])]))
    else:
        x = np.multiply(x, np.conjugate(x)).real
    r = np.add.reduce(x, axis, dtype, out, keepdims, where=where)
    return _quotient(r, np.maximum(n - ddof, 0))


def average(a, axis, w, returned, keepdims):
    """np.average with an object among the values or the weights (w broadcast to a's shape, or None), axis normalized"""
    if w is None:
        avg = np._mean0(a, axis, keepdims=keepdims)
        size = avg.size if isinstance(avg, (ndarray, generic)) else 1
        total = a.size / size
        dt = avg.dtype if isinstance(avg, (ndarray, generic)) else None
        total = total if dt is None or dt.kind == "O" else dt.type(total)
    else:
        total = np.add.reduce(np.broadcast_to(w, a.shape), axis, _builtins.object, None, keepdims)
        if np._any0(asarray(np.equal(total, 0.0) if isinstance(total, ndarray) else total == 0.0)):
            raise ZeroDivisionError("Weights sum to zero, can't be normalized")
        avg = np.add.reduce(np.multiply(a, w, dtype=_builtins.object), axis, _builtins.object, None, keepdims)
        avg = np.true_divide(avg, total) if isinstance(avg, ndarray) else \
            _np.obj_loop("true_divide", [np._object0(avg), np._object0(total)])[()]
    if returned:
        if isinstance(avg, ndarray) and np.shape(total) != avg.shape:
            total = np.full(avg.shape, total, dtype=avg.dtype)
        return avg, total
    return avg


def clip(a, r, lo, hi, out, where, casting, order="K"):
    """np.clip of a (r its array) between lo and hi, None for no bound, in the object loop: the ternary clip ufunc's with
    both bounds, maximum's or minimum's with one, positive's copy with none"""
    np._out_writeable(out)
    if lo is not None and hi is not None:
        return call(None, (a, lo, hi), [r, lo, hi], out, where, casting, order, op="clip", name="clip")
    uf, args = (np.maximum, [r, lo]) if lo is not None else (np.minimum, [r, hi]) if hi is not None else (np.positive, [r])
    return call(uf, (a,) + tuple(args[1:]), args, out, where, casting, order)
