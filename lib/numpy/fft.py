"""numpy.fft: NumPy 2.x's pocketfft transforms (src/runtime/pocketfft.ts and its WebAssembly twin
kernels/pocketfft, run row by row by src/runtime/numpy_fft.ts) with numpy's API: results as NumPy's, bit for bit, but where a twiddle
factor differs in its last bit (pocketfft takes them from the C library's cos and sin)."""

import numpy as _np
import array as _pyarray
import operator as _operator
import warnings as _warnings
from numpy.exceptions import DTypePromotionError as _DTypePromotionError
import _npfft
import _numpy as _array_core

__all__ = ["fft", "ifft", "rfft", "irfft", "fft2", "ifft2", "fftn", "ifftn", "rfft2", "irfft2", "rfftn", "irfftn",
           "hfft", "ihfft", "fftfreq", "rfftfreq", "fftshift", "ifftshift"]


_F32, _C64, _F64, _C128 = _np.dtype("float32"), _np.dtype("complex64"), _np.dtype("float64"), _np.dtype("complex128")


# NumPy's _swap_direction, a dict lookup (an unhashable norm is refused by it)
_SWAP_DIRECTION_MAP = {"backward": "forward", None: "forward", "ortho": "ortho", "forward": "backward"}


def _swap_direction(norm):
    try:
        return _SWAP_DIRECTION_MAP[norm]
    except KeyError:
        raise _bad_norm(norm, True) from None


# (a buffer's struct format, native, as NumPy reads it: the dtype of its items)
_BUFFER_FORMATS = {"c": "S1", "b": _np.int8, "B": _np.uint8, "h": _np.int16, "H": _np.uint16, "i": _np.int32,
                   "I": _np.uint32, "l": _np.int64, "L": _np.uint64, "q": _np.int64, "Q": _np.uint64, "n": _np.int64,
                   "N": _np.uint64, "f": _np.float32, "d": _np.float64, "?": _np.bool_}


def _asarray(a):
    # (a buffer: its items as NumPy reads them through the buffer protocol, which this runtime's asarray doesn't)
    if isinstance(a, (memoryview, bytearray, _pyarray.array)):
        m = memoryview(a)
        fmt = m.format[1:] if m.format[:1] == "@" else m.format
        if fmt == "?":
            # (a bool buffer's items as the buffer exposes them: any nonzero byte is True, not its raw value)
            return (_np.frombuffer(m.tobytes(), _np.uint8) != 0).reshape(m.shape)
        return _np.frombuffer(m.tobytes(), _BUFFER_FORMATS.get(fmt, fmt)).reshape(m.shape)
    return _np.asarray(a)


def _bad_norm(norm, inverse):
    # (NumPy words it with a space after the first comma for the inverse transforms only)
    return ValueError('Invalid norm value %s; should be "backward",%s"ortho" or "forward".' % (norm, " " if inverse else ""))


def _check_norm(norm, inverse):
    if norm is not None and norm != "backward" and norm != "ortho" and norm != "forward":
        raise _bad_norm(norm, inverse)


def _scale(norm, n, inverse, round_real):
    # NumPy's fct, from the requested length n (fractional too, as NumPy takes it), in the input's real type
    if inverse:
        norm = _swap_direction(norm)
    if norm is None or norm == "backward":
        return 1.0
    if norm == "ortho":
        return round_real(1.0 / round_real(_np.sqrt(round_real(n))))
    return round_real(1.0 / round_real(n))


def _length(n):
    # (NumPy's checks: n compared with 1 first, so an object with only __index__ is refused by the comparison)
    if n < 1:
        raise ValueError("Invalid number of FFT data points (%s) specified." % (n,))


def _index(n):
    # (the output length as NumPy's empty() reads it: a bool is not an integer there, nor an array with dimensions)
    if isinstance(n, (bool, _np.bool_)):
        raise TypeError("an integer is required")
    if isinstance(n, _np.ndarray) and n.ndim:
        raise TypeError("only integer scalar arrays can be converted to a scalar index")
    return _operator.index(n)


def _resize(a, n, axis):
    m = a.shape[axis]
    if n == m:
        return a
    if n < m:
        idx = [slice(None)] * a.ndim
        idx[axis] = slice(0, n)
        return a[tuple(idx)]
    pad = list(a.shape)
    pad[axis] = n - m
    return _np.concatenate([a, _np.zeros(pad, a.dtype)], axis=axis)


def _out_arg(out):
    # (a ufunc's out=: an array, or a tuple of one; a tuple of None, an output to allocate, is returned as it is)
    if isinstance(out, tuple):
        if len(out) != 1:
            raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
        if out[0] is not None:
            out = out[0]
    return out


def _shape_text(shape):
    return "(" + ",".join(str(k) for k in shape) + ")"


def _check_out(out, a, axis, m):
    if out is None:
        return
    if not isinstance(out, _np.ndarray):
        raise TypeError("return arrays must be of ArrayType")
    if out.ndim != a.ndim or out.shape[axis] != m:
        raise ValueError("output array has wrong shape.")
    # (NumPy's iterator: the loop dimensions, the core axis moved last; out's shape remapped is printed reversed)
    loop_a = [k for i, k in enumerate(a.shape) if i != axis]
    loop_o = [k for i, k in enumerate(out.shape) if i != axis]
    if any(k != 1 and j != 1 and k != j for k, j in zip(loop_a, loop_o)):
        raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: "
                         "%s->%s ()->() %s->%s  and requested shape (%d)"
                         % (_shape_text(a.shape), _shape_text(loop_a + ["newaxis"]), _shape_text(out.shape),
                            _shape_text(loop_o + [m]), m))
    if any(k != 1 and j == 1 for k, j in zip(loop_a, loop_o)):
        raise ValueError("non-broadcastable output operand with shape %s [remapped to %s] doesn't match the "
                         "broadcast shape %s" % (_shape_text(out.shape), _shape_text((loop_o + [m])[::-1]),
                                                 _shape_text(loop_a + [m])))


def _out(r, out, dtype, like):
    # (the cast's errors are _cast_flags', reported once the result is stored)
    if _np._fp_watch:
        with _np.errstate(all="ignore"):
            return _out(r, out, dtype, like)
    if out is not None:
        out[...] = r
        return out
    r = r if r.dtype == dtype else r.astype(dtype)
    # (a new result owns its data, as NumPy's: never a view of the transform's buffer, moved axes and all)
    if r.size == 0:
        return r if r.base is None else r.copy()
    # A new result is laid out in the input's memory order, as NumPy's: C or Fortran order for a contiguous input,
    # else its axes ordered by the input's strides.
    if like.flags.c_contiguous:
        order = list(range(r.ndim))
    elif like.flags.f_contiguous:
        order = list(range(r.ndim))[::-1]
    else:
        order = sorted(range(r.ndim), key=lambda i: -abs(like.strides[i]))
    strides, step = [0] * r.ndim, r.itemsize
    for i in reversed(order):
        strides[i] = step
        step *= r.shape[i]
    if tuple(strides) == r.strides:
        # (r: the transform's own buffer, or a view of it no one else holds)
        return r if r.base is None else _array_core._own(r)
    result = _np.empty(tuple(r.shape[i] for i in order), dtype).transpose(tuple(order.index(i) for i in range(r.ndim)))
    result[...] = r
    return _array_core._own(result)


def _cast_flags(r, dtype):
    # The IEEE flags of casting the float64 or complex128 result r to a single-precision dtype: overflow where a finite
    # part becomes infinite; underflow (looked for only when np.errstate reports it) where a part is tiny, below the
    # smallest normal float32 once rounded to float32's precision (x86's tininess, after rounding), and inexact.
    if dtype not in (_F32, _C64):
        return 0
    if _np._fp_watch:
        under = _np.geterr()["under"] != "ignore"
        with _np.errstate(all="ignore"):
            return _flags_of_cast(r, under)
    return _flags_of_cast(r, _np.geterr()["under"] != "ignore")


def _flags_of_cast(r, under):
    flags = 0
    for part in ((r.real, r.imag) if r.dtype.kind == "c" else (r,)):
        p32 = part.astype(_np.float32)
        if bool(_np.any(_np.isfinite(part) & ~_np.isfinite(p32))):
            flags |= 1
        if under:
            a = _np.abs(part)
            near = (a != 0) & (a <= 2.0 ** -126) & (p32 != part)
            # (scaled by 2^200, exact, the part's float32 rounding at an unbounded exponent)
            if bool(_np.any(near & ((a * 2.0 ** 200).astype(_np.float32) < 2.0 ** 74))):
                flags |= 2
    return flags


def _check_text(a):
    # (NumPy's real dtype for the norm, which a string or void input has none of)
    kind = a.dtype.kind
    if kind in "USV":
        dtype = {"U": "StrDType", "S": "BytesDType", "V": "VoidDType"}[kind]
        t = "<class 'numpy.dtypes.%s'>" % dtype
        f = "<class 'numpy.dtypes._PyFloatDType'>"
        raise _DTypePromotionError(
            "The DType %s could not be promoted by %s. This means that no common DType exists "
            "for the given inputs. For example they cannot be stored in a single array unless "
            "the dtype is `object`. The full list of DTypes is: (%s, %s)" % (t, f, t, f))


def _check_input(a, name, real_forward):
    kind = a.dtype.kind
    if kind == "O" or (real_forward and kind == "c"):
        raise TypeError("ufunc '%s' not supported for the input types, and the inputs could not "
                        "be safely coerced to any supported types according to the casting rule ''safe''" % name)


def _report_flags(name, flags):
    # (the IEEE flags a transform raised, bit 0 overflow, 1 underflow, 2 invalid, reported in NumPy's order)
    for bit, kind in ((1, "over"), (2, "under"), (4, "invalid")):
        if flags & bit:
            _report_error(name, kind)


def _report_error(name, kind):
    mode = _np.geterr()[kind]
    msg = {"over": "overflow", "under": "underflow", "invalid": "invalid value"}[kind] + " encountered in " + name
    if mode == "warn":
        _warnings.warn(msg, RuntimeWarning, stacklevel=3)
    elif mode == "raise":
        raise FloatingPointError(msg)
    elif mode == "print":
        import sys
        print("Warning: " + msg, file=sys.stderr)
    elif mode == "call":
        raise NameError("python callback specified for %s (in  %s) but no function found." % (_kind_word(kind), name))
    elif mode == "log":
        raise NameError("log specified for %s (in %s) but no object with write method found." % (_kind_word(kind), name))


def _kind_word(kind):
    return {"over": "overflow", "under": "underflow", "invalid": "invalid value"}[kind]


def _snan(v):
    # Whether the float or complex array v holds a signaling NaN, read by its bits (a conversion to float64 would quiet it)
    if v.dtype.kind not in "fc" or v.size == 0:
        return False
    swapped = not v.dtype.isnative
    u = _np.frombuffer(v.tobytes(), ">u4" if swapped else _np.uint32)
    if v.dtype.name in ("float32", "complex64"):
        return bool(_np.any(((u & 0x7fc00000) == 0x7f800000) & ((u & 0x003fffff) != 0)))
    lo, hi = (u[1::2], u[0::2]) if swapped else (u[0::2], u[1::2])
    return bool(_np.any(((hi & 0x7ff80000) == 0x7ff00000) & (((hi & 0x0007ffff) | lo) != 0)))


# (the kernels' bit 3: some row read a value not finite; bit 4: an irfft row's unread imaginary part, its DC bin's or
# an even length's Nyquist bin's, is a NaN)
_NONFINITE_INPUT, _NAN_UNREAD = 8, 16


def _snan_read(s, N, real, inverse):
    # Whether s (the input, its axis last) has a signaling NaN where NumPy's loop reads it: within the transform's
    # length, and not an irfft's imaginary part of the DC bin or of an even length's Nyquist bin
    k = min(N // 2 + 1 if real and inverse else N, s.shape[-1])
    if not (real and inverse and s.dtype.kind == "c"):
        return _snan(s[..., :k])
    kk = min(k, N // 2 if N % 2 == 0 else k)
    return _snan(s[..., :k].real) or (kk > 1 and _snan(s[..., 1:kk].imag))


def _transform(a, n, axis, norm, out, inverse=False, real=False, conjugate=False, like=None, src=None, scale=None):
    a = _asarray(a)
    # (src: the input before hfft's conjugate, whose bits tell a signaling NaN)
    src = a if src is None else src
    like = a if like is None else like
    if n is None:
        n = a.shape[axis]
        if real and inverse:
            n = (n - 1) * 2
    _length(n)
    # (in NumPy's order: an inverse transform's norm, the input's real dtype, a forward transform's norm)
    if inverse:
        _swap_direction(norm)
    _check_text(a)
    if not inverse:
        _check_norm(norm, inverse)
    axis = _np._normalize_axis_index(axis, a.ndim)
    # (out= read after the axis, as NumPy's ufunc reads it: a tuple's arity refused only then)
    out = _out_arg(out)
    allocate = isinstance(out, tuple)
    if allocate:
        out = None
    # NumPy's length along the axis: the output's, through out= when it is given
    m = n // 2 + 1 if real and not inverse else n
    _check_out(out, a, axis, m)
    m = _index(m) if out is None else out.shape[axis]
    N = (2 * (m - 1) if n % 2 == 0 else 2 * m - 1) if real and not inverse else m
    if real:
        name = "irfft" if inverse else ("rfft_n_even" if N % 2 == 0 else "rfft_n_odd")
    else:
        name = "ifft" if inverse else "fft"
    # The input's real type (NumPy's result_type(a.real.dtype, 1.0)) gives the norm factor's type and the result's.
    # NumPy computes in single precision only for float32 input to rfft or complex64 input to the complex
    # transforms, and only with a norm factor (a float32 one: without one, the double loop is chosen); float16 input
    # is computed in double. A float32, complex64 or float16 input gives a single-precision (complex) result, cast
    # from double where it computes in double, as an irfft of float16 input gives float16.
    # (a byte-swapped input is its native type's)
    adt = a.dtype if a.dtype.isnative else a.dtype.newbyteorder("=")
    if adt == _F32 or adt == _C64:
        real_type = _F32
    elif adt.name == "float16":
        real_type = adt
    else:
        real_type = _F64
    unit = (norm == "forward") if inverse else (norm is None or norm == "backward")
    # scipy.fft passes the scale for the entire transform on one axis, and
    # uses the single-precision kernel even when that scale is unity.
    single = (not unit or scale is not None) and adt == (_F32 if real and not inverse else _C64)
    if real and inverse:
        loop = _F32 if single else _F64
        dtype = real_type
    else:
        loop = _C64 if single else _C128
        dtype = _C128 if real_type == _F64 else _C64
    # (a float32 or complex64 input cast to the double loop)
    cast = adt in (_F32, _C64) and not single
    snan_cast = False
    round_real = real_type.type if real_type != _F64 else float
    s = float(_scale(norm, n, inverse, round_real) if scale is None else round_real(scale))
    # (the ufunc's checks, in NumPy's order: out writeable, the input's type, then the result's cast to out)
    if out is not None:
        _np._out_writeable(out)
    _check_input(a, name, real and not inverse)
    if allocate:
        # (out=(None,): the ufunc allocates an output whose core length it cannot tell)
        raise ValueError("%s: Output operand 0 has core dimension 0 unspecified, with gufunc signature %s"
                         % (name, "(m),()->(n)" if inverse else "(n),()->(m)"))
    # (an out sharing the input's memory, but as another view: NumPy's ufunc computes into a copy, and reports its
    # errors before out is written)
    overlap = out is not None and _npfft.overlaps(a, out)
    if out is not None:
        dtype = out.dtype
        if out.dtype.kind not in "OUS":
            # (NumPy names the double loop when a complex result cannot be cast to out)
            _np._out_cast(name, loop if real and inverse else _np.dtype("complex128"), out, "same_kind")
        if 0 in out.shape[:axis] + out.shape[axis + 1:]:
            # (an empty batch, the input broadcast to it: nothing computed, nothing written)
            return out
    last = axis == a.ndim - 1
    if not last:
        a = _np.moveaxis(a, axis, -1)
    flags = 0
    under = _np.geterr()["under"] != "ignore"
    if 0 in a.shape[:-1]:
        # (no rows: NumPy's empty result, with no transform planned)
        r = _np.zeros(a.shape[:-1] + (N // 2 + 1 if real and not inverse else N,),
                      _np.float64 if real and inverse else _np.complex128)
    elif real and not inverse:
        # (the length admitted by the resize first: contiguous rows of N reals)
        x = _resize(_np.asarray(a, _np.float64), N, -1).copy()
        r = _np.empty(x.shape[:-1] + (N // 2 + 1,), _np.complex128)
        flags = _npfft.rfft_rows(x, x.size // N, N, r, s, single, under)
    elif real:
        # (NumPy's result admitted first, as its own dtype and shape: a length past the limit is NumPy's MemoryError,
        # naming that output, before the input is converted or any buffer is filled; then the N-point result buffer,
        # before the half spectrum it is computed from)
        if out is None:
            shape = list(a.shape[:-1])
            shape.insert(axis, N)
            _array_core._admit_array(tuple(shape), dtype)
        r = _np.empty(a.shape[:-1] + (N,), _np.float64)
        # (the spectrum's first N // 2 + 1 bins, as NumPy's loop reads them: zeros past the input's end)
        k = N // 2 + 1
        x = _resize(_np.asarray(a, _np.complex128), k, -1).copy()
        flags = _npfft.irfft_rows(x, x.size // k, N, r, s, single, under)
    else:
        # (the kernel transforms its contiguous rows in place)
        r = _resize(_np.asarray(a, _np.complex128), N, -1).copy()
        flags = _npfft.rows(r, r.size // N, N, inverse, s, single, under)
    nan_in, flags = flags & (_NONFINITE_INPUT | _NAN_UNREAD), flags & 7
    # A signaling NaN, found by its bits only where the input has a value not finite (or is cut short): NumPy's cast of
    # a float32 or complex64 input to the double loop raises invalid as it quiets it (the whole input cast, read or
    # not); in the loop's own type, invalid where an operation reads it.
    if nan_in and adt.kind in "fc":
        s_ = src if last else _np.moveaxis(src, axis, -1)
        if cast:
            snan_cast = _snan(s_)
        elif nan_in & _NONFINITE_INPUT and _snan_read(s_, N, real, inverse):
            flags |= 4
    elif cast and src.shape[axis] > (N // 2 + 1 if real and inverse else N):
        # (the part past the transform's length, cast and not read)
        s_ = src if last else _np.moveaxis(src, axis, -1)
        snan_cast = _snan(s_[..., N // 2 + 1 if real and inverse else N:])
    if snan_cast:
        _report_error("cast", "invalid")
    if single:
        # (the single-precision loop's result, exactly)
        r = r.astype(loop)
    if not last:
        r = _np.moveaxis(r, -1, axis)
    if flags and (dtype != loop or overlap):
        # (NumPy computes into a buffer when the result is cast or out overlaps the input, and reports before
        # anything is written)
        _report_flags(name, flags)
        flags = 0
    cast = 0 if single else _cast_flags(r, dtype)
    result = _out(r, out, dtype, like)
    _report_flags(name, flags)
    _report_flags("cast", cast)
    if conjugate:
        # (ihfft: NumPy conjugates the result in place, which a string array refuses)
        if dtype.kind in "US":
            raise TypeError("ufunc 'conjugate' not supported for the input types, and the inputs could not be "
                            "safely coerced to any supported types according to the casting rule ''safe''")
        result = _out(_np.conjugate(r), out, dtype, like)
    return result


@_npfft.dispatch
def fft(a, n=None, axis=-1, norm=None, out=None):
    return _transform(a, n, axis, norm, out)


@_npfft.dispatch
def ifft(a, n=None, axis=-1, norm=None, out=None):
    return _transform(a, n, axis, norm, out, inverse=True)


@_npfft.dispatch
def rfft(a, n=None, axis=-1, norm=None, out=None):
    return _transform(a, n, axis, norm, out, real=True)


@_npfft.dispatch
def irfft(a, n=None, axis=-1, norm=None, out=None):
    return _transform(a, n, axis, norm, out, inverse=True, real=True)


@_npfft.dispatch
def hfft(a, n=None, axis=-1, norm=None, out=None):
    a = _asarray(a)
    # (the default length before the norm, as NumPy's: a missing axis is reported first)
    if n is None:
        n = (a.shape[axis] - 1) * 2
    # (laid out as the input, as NumPy's conjugate leaves it, but a broadcast one, which it lays out in C order)
    return _transform(a.conj(), n, axis, _swap_direction(norm), out, inverse=True, real=True,
                      like=None if 0 in a.strides else a, src=a)


@_npfft.dispatch
def ihfft(a, n=None, axis=-1, norm=None, out=None):
    a = _asarray(a)
    if n is None:
        n = a.shape[axis]
    return _transform(a, n, axis, _swap_direction(norm), out, real=True, conjugate=True)


def _take_shape(shape, axes):
    # NumPy's take(a.shape, axes), axes read as an intp array: a sequence's items (a list subclass's too, iterated as
    # a list) each converted by int(), as NumPy's integer setitem converts them (a bool is 0 or 1, a float truncated,
    # None refused); anything else not a sequence (a set, a dict, an iterator) converted whole by int()
    if isinstance(axes, _np.ndarray):
        # (a bool array cast to intp, same_kind: no mask; a float or complex one refused by that rule)
        if axes.dtype.kind in "fc":
            raise TypeError("Cannot cast %s from dtype('%s') to dtype('int64') according to the rule 'same_kind'"
                            % ("array data" if axes.ndim else "scalar", axes.dtype.name))
        return _np.take(shape, axes.astype(_np.intp) if axes.dtype.kind == "b" else axes)
    t = type(axes)
    if isinstance(axes, (str, bytes, dict)) or not (hasattr(t, "__getitem__") and hasattr(t, "__len__")):
        return _np.take(shape, _np.array(_c_long(axes), _np.intp))
    items = list(axes)
    if any(isinstance(v, (_np.ndarray, list, tuple)) for v in items):
        return _np.take(shape, _np.array(items, _np.intp))
    return _np.take(shape, _np.array([_c_long(v) for v in items], _np.intp))


def _c_long(v):
    v = int(v)
    if not -2 ** 63 <= v < 2 ** 63:
        raise OverflowError("Python int too large to convert to C long")
    return v


def _axes(a, s, axes, inverse_real=False):
    # NumPy's _cook_nd_args
    if s is None:
        shapeless = True
        if axes is None:
            s = list(a.shape)
        elif isinstance(axes, (tuple, list)) and not axes:
            s = []
        else:
            s = _take_shape(a.shape, axes)
    else:
        shapeless = False
    s = list(s)
    if axes is None:
        if not shapeless:
            _warnings.warn("`axes` should not be `None` if `s` is not `None` (Deprecated in NumPy 2.0). In a future "
                           "version of NumPy, this will raise an error and `s[i]` will correspond to the size along "
                           "the transformed axis specified by `axes[i]`. To retain current behaviour, pass a sequence "
                           "[0, ..., k-1] to `axes` for an array of dimension k.", DeprecationWarning, stacklevel=4)
        axes = list(range(-len(s), 0))
    if len(s) != len(axes):
        raise ValueError("Shape and axes have different lengths.")
    if inverse_real and shapeless:
        s[-1] = (a.shape[axes[-1]] - 1) * 2
    if None in s:
        _warnings.warn("Passing an array containing `None` values to `s` is deprecated in NumPy 2.0 and will raise "
                       "an error in a future version of NumPy. To use the default behaviour of the corresponding 1-D "
                       "transform, pass the value matching the default for its `n` parameter. To use the default "
                       "behaviour for every axis, the `s` argument can be omitted.", DeprecationWarning, stacklevel=4)
    return [a.shape[ax] if n == -1 else n for n, ax in zip(s, axes)], axes


def _transform_nd(transform, a, s, axes, norm, out):
    a = _asarray(a)
    explicit = s is not None
    s, axes = _axes(a, s, axes)
    if transform is rfft:
        # rfftn indexes the last axis separately, even for custom sequences.
        last = (s[-1], axes[-1])
        steps = list(zip(s[:-1], axes[:-1])) + [last]
    else:
        steps = list(zip(s, axes))
    # A later resize makes out unsuitable as scratch space. Broadcasting
    # into it would repeat singleton axes instead of padding them with zeros.
    resize = False
    if explicit and out is not None and len(steps) > 1:
        lengths = {}
        for i in reversed(range(len(steps))):
            n, ax = steps[i]
            ax = _np._normalize_axis_index(ax, a.ndim)
            previous = lengths.get(ax, a.shape[ax])
            length = previous if n is None else n
            if i == len(steps) - 1:
                if transform is rfft:
                    length = length // 2 + 1
            elif length != previous:
                resize = True
            lengths[ax] = length
        if resize:
            dest = _out_arg(out)
            # A resized singleton is still a transform dimension. The
            # final one-dimensional call would allow it to broadcast.
            if isinstance(dest, _np.ndarray) and (dest.ndim != a.ndim or
                    any(dest.shape[ax] != n for ax, n in lengths.items())):
                raise ValueError("output array has wrong shape.")
    for i in reversed(range(len(steps))):
        n, ax = steps[i]
        a = transform(a, n, ax, norm, None if resize and i else out)
        if transform is rfft:
            transform = fft
    return a


@_npfft.dispatch
def fftn(a, s=None, axes=None, norm=None, out=None):
    return _transform_nd(fft, a, s, axes, norm, out)


@_npfft.dispatch
def ifftn(a, s=None, axes=None, norm=None, out=None):
    return _transform_nd(ifft, a, s, axes, norm, out)


@_npfft.dispatch
def fft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return fftn(a, s, axes, norm, out)


@_npfft.dispatch
def ifft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return ifftn(a, s, axes, norm, out)


@_npfft.dispatch
def rfftn(a, s=None, axes=None, norm=None, out=None):
    return _transform_nd(rfft, a, s, axes, norm, out)


@_npfft.dispatch
def irfftn(a, s=None, axes=None, norm=None, out=None):
    a = _asarray(a)
    s, axes = _axes(a, s, axes, inverse_real=True)
    for n, ax in zip(s[:-1], axes[:-1]):
        a = ifft(a, n, ax, norm)
    return irfft(a, s[-1], axes[-1], norm, out)


@_npfft.dispatch
def rfft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return rfftn(a, s, axes, norm, out)


@_npfft.dispatch
def irfft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return irfftn(a, s, axes, norm, out)


# (NumPy's integer_types; a NumPy bool is none of them)
_integer_types = (int, _np.integer)


def fftfreq(n, d=1.0, device=None):
    if not isinstance(n, _integer_types) or isinstance(n, _np.bool_):
        raise ValueError("n should be an integer")
    val = 1.0 / (n * d)
    results = _np.empty(n, int)
    N = (n - 1) // 2 + 1
    results[:N] = _np.arange(0, N, dtype=int)
    results[N:] = _np.arange(-(n // 2), 0, dtype=int)
    return results * val


def rfftfreq(n, d=1.0, device=None):
    if not isinstance(n, _integer_types) or isinstance(n, _np.bool_):
        raise ValueError("n should be an integer")
    val = 1.0 / (n * d)
    return _np.arange(0, n // 2 + 1, dtype=int) * val


def _shift(x, axes, direction):
    x = _asarray(x)
    if axes is None:
        axes = tuple(range(x.ndim))
    elif isinstance(axes, (int, _np.integer)):
        return _np.roll(x, direction * (x.shape[axes] // 2), axes)
    # (any other axes, an array too, is iterated once for the shifts, and then passed to roll as it is, as NumPy's:
    # an iterator, its own iter(), reaches roll empty; a list or a list subclass is iterated afresh)
    shift = [direction * (x.shape[ax] // 2) for ax in axes]
    if x.ndim == 0:
        raise ValueError("not enough values to unpack (expected 2, got 0)")
    axes = () if iter(axes) is axes else tuple(axes)
    return _np.roll(x, shift, axes)


@_npfft.dispatch
def fftshift(x, axes=None):
    return _shift(x, axes, 1)


@_npfft.dispatch
def ifftshift(x, axes=None):
    return _shift(x, axes, -1)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
