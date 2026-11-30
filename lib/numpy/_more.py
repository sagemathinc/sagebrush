"""numpy's less used edges, imported at their first use, not with numpy (its start stays small): ufunc.at, a ufunc's
operands cast to its dtype=, a reduction of an empty axis or into a narrower integer out, and astype's casting rules."""
import numpy as np
import _numpy as _rt
from numpy import ndarray, asarray, dtype

_BITS = ("bitwise_and", "bitwise_or", "bitwise_xor")
# (the integer ufuncs ufunc.at computes exactly on the Python ints, then wraps to a's width: the loop's results are
# congruent modulo 2**bits, which the runtime's int64 and uint64 (doubles) don't hold past 2**53)
_RING = {"add": lambda x, y: x + y, "subtract": lambda x, y: x - y, "multiply": lambda x, y: x * y}


def ufunc_at(uf, a, indices, b):
    """uf.at(a, indices, b), as NumPy's: b discovered as an array (a Python int int64, or uint64 past its range, not
    a's dtype), the loop the operands' promoted dtype, each result cast into a; a floating-point error (the loop's, the
    cast's) named "at", np.errstate's FloatingPointError raised after the loop has written a"""
    if not isinstance(a, ndarray):
        raise TypeError("first operand must be array")
    if uf.nin == 1 and b is not None:
        raise ValueError("second operand provided when ufunc is unary")
    if uf.nin == 2 and b is None:
        raise ValueError("second operand needed for ufunc")
    # (the flat positions that a[indices] selects, in its order and shape; an empty list selects none)
    if isinstance(indices, list) and not indices:
        indices = asarray([], dtype=np.intp)
    pos = asarray(np.arange(a.size).reshape(a.shape)[indices])
    shape = a.shape

    def index(p):
        # (the flat position's index in a, C order)
        i = []
        for n in reversed(shape):
            p, c = divmod(p, n)
            i.append(c)
        return tuple(reversed(i))
    idx = [index(p) for p in pos.ravel().tolist()]
    bdt = ys = None
    if type(b) is int:
        # (a Python int exactly, its dtype the one NumPy discovers for it)
        if not -2 ** 63 <= b < 2 ** 64:
            raise OverflowError("Python int too large to convert to C long")
        bdt = dtype("int64" if b < 2 ** 63 else "uint64")
    elif b is not None:
        bw = asarray(b)
        if bw.dtype.kind == "O":
            raise OverflowError("Python int too large to convert to C long")
        try:
            bw = np.broadcast_to(bw, pos.shape)
        except ValueError:
            raise ValueError("array is not broadcastable to correct shape") from None
        # (a copy: b may be a view of a, and NumPy takes its values before a changes)
        bdt, ys = bw.dtype, bw.ravel().copy()
    if not idx:
        return
    if bdt is not None and uf._op in _RING and a.dtype.kind in "biu" and np.result_type(a.dtype, bdt).kind in "iu":
        f, kind, bits = _RING[uf._op], a.dtype.kind, 8 * a.dtype.itemsize
        wide = 8 * np.result_type(a.dtype, bdt).itemsize
        for i, y in zip(idx, [b] * len(idx) if ys is None else ys.tolist()):
            v = f(int(a[i]), int(y))
            if kind == "b":
                a[i] = v % (1 << wide) != 0  # (the loop's result, then cast to bool)
                continue
            v &= (1 << bits) - 1
            a[i] = v - (1 << bits) if kind == "i" and v >> (bits - 1) else v
        return
    if ys is None and b is not None:
        # (a Python int: an array of its dtype, or the float64 it converts to for a float loop (2**64 - 1, uint64, with
        # int32))
        f = np.result_type(a.dtype, bdt).kind in "fc"
        ys = np.broadcast_to(asarray(float(b) if f else b), (len(idx),))
    # (the label defers the warnings, merged by name, and the error until the loop has written a)
    old = _rt._cast_label("at")
    _rt._fp_label("at")
    try:
        for k, i in enumerate(idx):
            r = uf(a[i]) if ys is None else uf(a[i], ys[k])
            a[i] = _rt.cast_checked(asarray(r), a.dtype)[()]
    finally:
        _rt._cast_label(old)
        _rt._fp_label(None)


def apply_cast(uf, pairs):
    """ufunc._apply_cast's casts: a block of np._CAST_BLOCK elements at a time (an overflow is the ufunc's _cast_over's)"""
    shape = np.broadcast_shapes(*[x.shape for x, _ in pairs])
    n = 1
    for d in shape:
        n *= d
    if n <= np._CAST_BLOCK:
        return uf._apply([x if x.dtype == t else x.astype(t) for x, t in pairs])
    views = [np.broadcast_to(x, shape) for x, _ in pairs]
    res = None
    for idx in np._blocks(shape, np._CAST_BLOCK):
        r = asarray(uf._apply([v[idx] if v.dtype == t else v[idx].astype(t) for v, (_, t) in zip(views, pairs)]))
        if res is None:
            res = np.empty(shape, r.dtype)
        res[idx] = r
    return res


def empty_reduce(uf, a, initial, idt):
    """uf.reduce over a's empty first axis: initial, or the ufunc's identity, in the loop's dtype idt (None: from a's)
    for each of the other axes"""
    initial, idt = _empty_init(uf, a, initial, idt)
    return np.full(a.shape[1:], initial, dtype=idt)


def _empty_init(uf, a, initial, idt):
    """an empty reduction's start and loop dtype: a bitwise loop's is a's own integer dtype (a float's NumPy's
    TypeError), initial converted to an int (a float truncated, as NumPy's) and outside it NumPy's OverflowError; a NumPy
    scalar into an unsigned loop cast as C casts it"""
    op = uf._op
    if idt is None and a.dtype.kind in "biu":
        if op in _BITS:
            idt = a.dtype
        elif op == "multiply":
            idt = dtype("u8" if a.dtype.kind == "u" else "i8")  # (as prod promotes)
    if idt is None and op not in ("add", "multiply") and op not in _BITS:
        idt = uf._acc_loop(a.dtype, a.dtype)  # (the loop's dtype: maximum's of int8 is int8)
    if op in _BITS:
        idt = idt if idt is not None else a.dtype
        if idt.kind not in "biu":
            raise TypeError("ufunc '%s' not supported for the input types, and the inputs could not be safely coerced "
                            "to any supported types according to the casting rule ''safe''" % uf.__name__)
        if initial is None:
            # (all ones for and: -1, or the unsigned maximum, or True)
            initial = 0 if op != "bitwise_and" else (True if idt.kind == "b" else
                                                     2 ** (8 * idt.itemsize) - 1 if idt.kind == "u" else -1)
        elif idt.kind == "u" and isinstance(initial, (np.integer, np.floating)):
            # (a NumPy scalar into an unsigned loop: the C cast, wrapped; a negative one into uint64's through int64)
            initial = int(np.full((), initial, "i8" if idt.itemsize == 8 and initial < 0 else idt)[()]) % 2 ** (8 * idt.itemsize)
        elif idt.kind != "b" and isinstance(initial, (int, float, np.integer, np.floating)):
            initial = int(initial)
            if not -2 ** 63 <= initial < 2 ** (64 if idt.kind == "u" and idt.itemsize > 2 else 63):  # (NumPy's C type)
                raise OverflowError("Python int too large to convert to C long")
            info = np.iinfo(idt)
            if not info.min <= initial <= info.max:
                raise OverflowError("Python integer %d out of bounds for %s" % (initial, idt.name))
    elif initial is None:
        initial = {"add": 0, "multiply": 1}.get(op)
        if initial is None:
            raise ValueError("zero-size array to reduction operation %s which has no identity" % uf.__name__)
    return initial, idt


def int_reduce_out(uf, a, axis, dt, out, keepdims, initial, where):
    """uf.reduce(a, ..., out=out) of an integer a into an integer out, in the loop dt: add's as np.sum's, exact and in
    out's width; an empty bitwise reduction's initial or identity checked in dt, then wrapped to out's width as the
    cast into out (all ones in uint64, which Sagebrush's arrays don't hold, is out's all ones); else None"""
    if uf._op == "add":
        return np.sum(a, axis, dt, out, keepdims, initial, where) if dt.kind in "iu" else None
    if a.size or dt.kind not in "biu":
        return None
    if where is not True:
        np._where_mask(a, where, axis)  # (a mask that doesn't broadcast: NumPy's ValueError, out untouched)
    v, _ = _empty_init(uf, a, None if initial is np._NoValue else initial, dt)
    bits = 8 * out.itemsize
    v = int(v) & ((1 << bits) - 1)
    out[...] = v - (1 << bits) if out.dtype.kind == "i" and v >> (bits - 1) else v
    return out


# (the C type names NumPy's casts name a dtype by in their errors)
_C_NAMES = {"bool": "bool", "int8": "byte", "int16": "short", "int32": "int", "int64": "long", "uint8": "ubyte",
            "uint16": "ushort", "uint32": "uint", "uint64": "ulong", "float32": "float", "float64": "double",
            "complex64": "cfloat", "complex128": "cdouble"}
# (the characters a number's text takes at most, by dtype: NumPy's safe cast to a string dtype needs that many)
_STR_LEN = {"b": 5, "i1": 4, "u1": 3, "i2": 6, "u2": 5, "i4": 11, "u4": 10, "i8": 21, "u8": 20, "f4": 32, "f8": 32,
            "c8": 64, "c16": 64}


def astype(self, dtype_, order, casting, copy):
    """ndarray.astype with a casting rule, as NumPy's, checked before any value is converted: 'same_value' converts
    as 'unsafe' would, then refuses with a ValueError if a value changed; copy=False gives the array itself where
    nothing would change"""
    if not isinstance(casting, str):
        raise TypeError("casting must be str, not %s" % type(casting).__name__)
    if casting not in np._CASTINGS and casting != "same_value":
        raise ValueError("casting must be one of 'no', 'equiv', 'safe', 'same_kind', 'unsafe', 'same_value' (got %r)"
                         % (casting,))
    src = self.dtype
    dt = dtype(dtype_)
    if dt.kind == "U" and dt.itemsize == 0 and (src.kind == "U" or src.kind in "biufc"):
        # (an unsized string dtype: the size the cast takes, the operand's own or its numbers' longest text)
        dt = src if src.kind == "U" else dtype("U%d" % _str_len(src))
    if casting != "unsafe" and not (casting == "same_value" and src.kind in "biufc" and dt.kind in "biufc"):
        if not _can_astype(src, dt, casting):
            raise TypeError("Cannot cast array data from %r to %r according to the rule %r" % (src, dt, casting))
    # (order in either case, None as 'K')
    order = "K" if order is None else order.upper() if isinstance(order, str) else order
    if not copy and dt == src and (order in ("K", "A") or (order == "C" and self.flags.c_contiguous)
                                   or (order == "F" and self.flags.f_contiguous)):
        return self
    if casting == "same_value" and src.kind in "biufc" and dt.kind in "iufc":
        return _cast_same_value(self, src, dt)
    return _rt.astype(self, dtype_)


def _can_astype(src, dt, casting):
    """astype's casting rule (not 'unsafe'), as NumPy's can_cast, for numeric, string (U) and object dtypes: a string
    dtype is cast to or from under 'same_value' never, under 'safe' only from a shorter one or a number whose text
    fits, under 'same_kind' from any string or number; never to a number"""
    if casting in ("no", "equiv"):
        return src == dt
    if src.kind in "biufc" and dt.kind in "biufc":
        return np._can_cast_rule(src, dt, casting)
    if casting == "same_value":
        return False
    if src == dt or dt.kind == "O":
        return True
    if dt.kind == "U" and src.kind in "Ubiufc":
        if casting == "same_kind" or dt.itemsize == 0:
            return True
        return dt.itemsize // 4 >= (src.itemsize // 4 if src.kind == "U" else _str_len(src))
    return False


def _str_len(src):
    return _STR_LEN["b" if src.kind == "b" else src.kind + str(src.itemsize)]


def _cast_same_value(a, src, dt):
    err = "could not cast 'same_value' %s to %s" % (_C_NAMES[src.name], _C_NAMES[dt.name])
    if dt.kind in "iu" and src.kind in "biu" and a.size:
        # (an integer outside dt's range refused before converting: uint64's wrap of -1 is past 2**53)
        info = np.iinfo(dt)
        if int(a.min()) < info.min or int(a.max()) > info.max:
            raise ValueError(err)
    # (the conversion's own 'invalid value' warning, or error: NumPy's same_value cast gives its ValueError instead;
    # its other warnings, ComplexWarning, as they are)
    _rt._set_invalid_mode("ignore")
    try:
        r = _rt.astype(a, dt)
    finally:
        _rt._set_invalid_mode(np._err["invalid"])
    if src.kind == "c" and dt.kind != "c":
        if (a.imag != 0).any():
            raise ValueError(err + (": imag is not 0" if dt.kind == "f" else ""))
        a = a.real

    # (each part compared, a NaN equal to a NaN: (0.1+nanj) to complex64 changes its real part)
    def differs(x, y):
        d = x != y
        if x.dtype.kind == "f" and y.dtype.kind == "f":
            d &= ~(np.isnan(x) & np.isnan(y))
        return d
    if src.kind == "c" and dt.kind == "c":
        changed = differs(r.real, a.real) | differs(r.imag, a.imag)
    else:
        changed = differs(r, a)
    if changed.any():
        raise ValueError(err)
    return r
