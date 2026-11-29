"""numpy.fft as NumPy 2's (numpy/fft/_pocketfft.py and _helper.py): its argument handling, dtypes, errors and
warnings here, the transforms in src/runtime/numpy_fft.ts (pocketfft's own arithmetic, numpy_pocketfft.ts, for
single precision and for inf and nan; elsewhere transforms that agree with it to rounding)."""

import math as _math
import operator as _operator
import warnings as _warnings
import numpy as _np
import _npfft

__all__ = ["fft", "ifft", "rfft", "irfft", "fft2", "ifft2", "fftn", "ifftn", "rfft2", "irfft2", "rfftn", "irfftn",
           "hfft", "ihfft", "fftfreq", "rfftfreq", "fftshift", "ifftshift"]

_SWAP_DIRECTION_MAP = {"backward": "forward", None: "forward", "ortho": "ortho", "forward": "backward"}


def _swap_direction(norm):
    try:
        return _SWAP_DIRECTION_MAP[norm]
    except KeyError:
        raise ValueError(f'Invalid norm value {norm}; should be "backward", "ortho" or "forward".') from None


def _f32(x):
    return float(_np.float32(x))


def _real_kind(a):
    """result_type(a.real.dtype, 1.0), NumPy's precision for the transform: "f4" (float32 and complex64), "f8"
    (bool, integers, float64, complex128) or "O" (object, which no loop takes)"""
    dt = a.dtype
    if dt.kind in "US":
        names = ("StrDType",) * 2 if dt.kind == "U" else ("BytesDType",) * 2
        raise _np.exceptions.DTypePromotionError(
            "The DType <class 'numpy.dtypes.%s'> could not be promoted by <class 'numpy.dtypes._PyFloatDType'>. "
            "This means that no common DType exists for the given inputs. For example they cannot be stored in a "
            "single array unless the dtype is `object`. The full list of DTypes is: (<class 'numpy.dtypes.%s'>, "
            "<class 'numpy.dtypes._PyFloatDType'>)" % names)
    if (dt.kind == "f" and dt.itemsize == 4) or (dt.kind == "c" and dt.itemsize == 8):
        return "f4"
    if dt.kind in "biufc":
        return "f8"
    return "O"


def _raw_fft(a, n, axis, is_real, is_forward, norm, out=None):
    """NumPy's _raw_fft: one transform along axis, by its pocketfft ufuncs' rules.  Their loops take complex128 (or
    float64, for rfft) with a float64 factor, or complex64 (float32) with a float32 factor; a factor of 1 is a Python
    int, which selects the first.  So a complex64 array (float32 for rfft) is transformed in single precision where
    the normalization factor is a float32 ("ortho", "forward" for the forward transforms and "backward" for the
    inverse ones), any other array, or any other norm, in double precision; the result of a float32 or complex64
    array is complex64 (float32 from irfft) either way."""
    if n < 1:
        raise ValueError(f"Invalid number of FFT data points ({n}) specified.")
    if not is_forward:
        norm = _swap_direction(norm)
    rk = _real_kind(a)
    if norm is None or norm == "backward":
        fct = 1
    elif norm == "ortho":
        fct = _f32(1.0 / _f32(_math.sqrt(_f32(n)))) if rk == "f4" else 1.0 / _math.sqrt(n)
    elif norm == "forward":
        fct = _f32(1.0 / _f32(n)) if rk == "f4" else 1.0 / n
    else:
        # (NumPy 2.5.1's words here, with no space after the comma)
        raise ValueError(f'Invalid norm value {norm}; should be "backward","ortho" or "forward".')
    if is_real:
        kind = 1 if is_forward else 2
        name = ("rfft_n_even" if n % 2 == 0 else "rfft_n_odd") if is_forward else "irfft"
        n_out = n // 2 + 1 if is_forward else n
    else:
        kind, name, n_out = 0, "fft" if is_forward else "ifft", n
    axis = _np._normalize_axis_index(axis, a.ndim)
    o = out
    if out is not None:
        shape = getattr(out, "shape", None)
        if shape is not None and (len(shape) != a.ndim or shape[axis] != n_out):
            raise ValueError("output array has wrong shape.")
        # (out=(o,), as any ufunc takes it: o's length then is the transform's, unchecked, as NumPy's gufunc takes it)
        if isinstance(out, tuple):
            if len(out) != 1:
                raise ValueError("The 'out' tuple must have exactly one entry per ufunc output")
            o = out[0]
            if o is None:
                raise ValueError(f"{name}: Output operand 0 has core dimension 0 unspecified, with gufunc signature "
                                 "(n),()->(m)")
        if not isinstance(o, _np.ndarray):
            raise TypeError("return arrays must be of ArrayType")
        if o.ndim == a.ndim and o.shape[axis] != n_out:
            n_out = o.shape[axis]
            n = n_out if kind != 1 else 2 * n_out - (2 if name == "rfft_n_even" else 1)
        # (a float length that equals out's: the gufunc takes out's)
        n, n_out = int(n), int(n_out)
    else:
        # (NumPy's empty_like refuses a float length)
        n = _operator.index(n)
        n_out = _operator.index(n_out)
    # (no loop for an object array, nor for a complex array into rfft)
    if rk == "O" or (kind == 1 and a.dtype.kind == "c"):
        raise TypeError(f"ufunc '{name}' not supported for the input types, and the inputs could not be safely "
                        "coerced to any supported types according to the casting rule ''safe''")
    single = rk == "f4" and fct != 1 and a.dtype.char == ("f" if kind == 1 else "F")
    if out is not None:
        _np._out_writeable(o)
        if o.dtype.kind != "O":
            _np._out_cast(name, _np.dtype(("f" if kind == 2 else "F") if single else ("d" if kind == 2 else "D")), o,
                          "same_kind")
        other, mine = o.shape[:axis] + o.shape[axis + 1:], a.shape[:axis] + a.shape[axis + 1:]
        if other != mine:
            # (the input broadcast to out's other dimensions, as a ufunc's operands are; else refused in the words of
            # NumPy's iterator, which shows each operand's dimensions with the transformed one moved last)
            fmt = lambda sh: "(" + ",".join(str(d) for d in sh) + ")"
            try:
                b = _np.broadcast_shapes(other, mine)
            except ValueError:
                raise ValueError("operands could not be broadcast together with remapped shapes [original->remapped]: "
                                 "%s->%s ()->() %s->%s  and requested shape %s"
                                 % (fmt(a.shape), fmt(mine + ("newaxis",)), fmt(o.shape),
                                    fmt(other + (o.shape[axis],)), fmt((n_out,)))) from None
            if b != other:
                raise ValueError("non-broadcastable output operand with shape %s [remapped to %s] doesn't match the "
                                 "broadcast shape %s" % (fmt(o.shape), fmt((o.shape[axis],) + other[::-1]),
                                                         fmt(b + (n_out,))))
            a = _np.broadcast_to(a, other[:axis] + (a.shape[axis],) + other[axis:])
    src = _np.ascontiguousarray(_np.moveaxis(a, axis, -1), dtype=_np.float64 if kind == 1 else _np.complex128)
    nin = src.shape[-1]
    rows = 1
    for d in src.shape[:-1]:
        rows *= d
    dst = _np.empty(src.shape[:-1] + (n_out,), _np.float64 if kind == 2 else _np.complex128)
    _npfft.exec(src, dst, rows, nin, n, kind, is_forward, fct, 2 if single else 1 if rk == "f4" else 0)
    r = _np.moveaxis(dst, -1, axis)
    if out is not None:
        # (the loop's result cast into out: a single-precision loop's values are float32's already, a double one's
        # are rounded only if out is narrower)
        o[...] = r
        return o
    return r.astype(_np.float32 if kind == 2 else _np.complex64) if rk == "f4" else r


def fft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = a.shape[axis]
    return _raw_fft(a, n, axis, False, True, norm, out)


def ifft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = a.shape[axis]
    return _raw_fft(a, n, axis, False, False, norm, out=out)


def rfft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = a.shape[axis]
    return _raw_fft(a, n, axis, True, True, norm, out=out)


def irfft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = (a.shape[axis] - 1) * 2
    return _raw_fft(a, n, axis, True, False, norm, out=out)


def hfft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = (a.shape[axis] - 1) * 2
    new_norm = _swap_direction(norm)
    return irfft(_np.conjugate(a), n, axis, norm=new_norm, out=out)


def ihfft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = a.shape[axis]
    new_norm = _swap_direction(norm)
    out = rfft(a, n, axis, norm=new_norm, out=out)
    out[...] = _np.conjugate(out)
    return out


def _take_shape(shape, axes):
    # (np.take(a.shape, axes), in its words for an axis out of range)
    s = []
    for ax in axes:
        i = _operator.index(ax)
        if not -len(shape) <= i < len(shape):
            raise IndexError(f"index {i} is out of bounds for axis 0 with size {len(shape)}")
        s.append(shape[i])
    return s


def _cook_nd_args(a, s=None, axes=None, invreal=0):
    if s is None:
        shapeless = True
        if axes is None:
            s = list(a.shape)
        else:
            s = _take_shape(a.shape, axes)
    else:
        shapeless = False
    s = list(s)
    if axes is None:
        if not shapeless:
            msg = ("`axes` should not be `None` if `s` is not `None` "
                   "(Deprecated in NumPy 2.0). In a future version of NumPy, "
                   "this will raise an error and `s[i]` will correspond to "
                   "the size along the transformed axis specified by "
                   "`axes[i]`. To retain current behaviour, pass a sequence "
                   "[0, ..., k-1] to `axes` for an array of dimension k.")
            _warnings.warn(msg, DeprecationWarning, stacklevel=3)
        axes = list(range(-len(s), 0))
    if len(s) != len(axes):
        raise ValueError("Shape and axes have different lengths.")
    if invreal and shapeless:
        s[-1] = (a.shape[axes[-1]] - 1) * 2
    if None in s:
        msg = ("Passing an array containing `None` values to `s` is "
               "deprecated in NumPy 2.0 and will raise an error in "
               "a future version of NumPy. To use the default behaviour "
               "of the corresponding 1-D transform, pass the value matching "
               "the default for its `n` parameter. To use the default "
               "behaviour for every axis, the `s` argument can be omitted.")
        _warnings.warn(msg, DeprecationWarning, stacklevel=3)
    # (s[i] == -1: the whole input along axes[i])
    s = [a.shape[_a] if _s == -1 else _s for _s, _a in zip(s, axes)]
    return s, axes


def _raw_fftnd(a, s=None, axes=None, function=fft, norm=None, out=None):
    a = _np.asarray(a)
    s, axes = _cook_nd_args(a, s, axes)
    # (the last axis first, as NumPy: of an axis listed twice, its last entry is applied first)
    for ii in reversed(range(len(axes))):
        a = function(a, n=s[ii], axis=axes[ii], norm=norm, out=out)
    return a


def fftn(a, s=None, axes=None, norm=None, out=None):
    return _raw_fftnd(a, s, axes, fft, norm, out=out)


def ifftn(a, s=None, axes=None, norm=None, out=None):
    return _raw_fftnd(a, s, axes, ifft, norm, out=out)


def fft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return _raw_fftnd(a, s, axes, fft, norm, out=out)


def ifft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return _raw_fftnd(a, s, axes, ifft, norm, out=out)


def rfftn(a, s=None, axes=None, norm=None, out=None):
    a = _np.asarray(a)
    s, axes = _cook_nd_args(a, s, axes)
    a = rfft(a, s[-1], axes[-1], norm, out=out)
    for ii in range(len(axes) - 2, -1, -1):
        a = fft(a, s[ii], axes[ii], norm, out=out)
    return a


def rfft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return rfftn(a, s, axes, norm, out=out)


def irfftn(a, s=None, axes=None, norm=None, out=None):
    a = _np.asarray(a)
    s, axes = _cook_nd_args(a, s, axes, invreal=1)
    for ii in range(len(axes) - 1):
        a = ifft(a, s[ii], axes[ii], norm)
    return irfft(a, s[-1], axes[-1], norm, out=out)


def irfft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return irfftn(a, s, axes, norm, out=out)


def _device(device):
    # (as NumPy's array creation with device=: "cpu" only)
    if device not in (None, "cpu"):
        raise ValueError(f'Device not understood. Only "cpu" is allowed, but received: {device}')


def fftfreq(n, d=1.0, device=None):
    if not isinstance(n, (int, _np.integer)):
        raise ValueError("n should be an integer")
    val = 1.0 / (n * d)
    _device(device)
    if isinstance(n, bool):
        # (refused by NumPy's empty(n), as a shape)
        raise TypeError(f"expected a sequence of integers or a single integer, got '{n}'")
    results = _np.empty(n, int)
    N = (n - 1) // 2 + 1
    results[:N] = _np.arange(0, N, dtype=int)
    results[N:] = _np.arange(-(n // 2), 0, dtype=int)
    return results * val


def rfftfreq(n, d=1.0, device=None):
    if not isinstance(n, (int, _np.integer)):
        raise ValueError("n should be an integer")
    val = 1.0 / (n * d)
    N = n // 2 + 1
    _device(device)
    return _np.arange(0, N, dtype=int) * val


def fftshift(x, axes=None):
    x = _np.asarray(x)
    if axes is None:
        axes = tuple(range(x.ndim))
        shift = [dim // 2 for dim in x.shape]
    elif isinstance(axes, int):
        shift = x.shape[axes] // 2
        return _np.roll(x, shift, axes)
    else:
        shift = [x.shape[ax] // 2 for ax in axes]
    for ax, sh in zip(axes, shift):
        x = _np.roll(x, sh, ax)
    return x


def ifftshift(x, axes=None):
    x = _np.asarray(x)
    if axes is None:
        axes = tuple(range(x.ndim))
        shift = [-(dim // 2) for dim in x.shape]
    elif isinstance(axes, int):
        return _np.roll(x, -(x.shape[axes] // 2), axes)
    else:
        shift = [-(x.shape[ax] // 2) for ax in axes]
    for ax, sh in zip(axes, shift):
        x = _np.roll(x, sh, ax)
    return x
