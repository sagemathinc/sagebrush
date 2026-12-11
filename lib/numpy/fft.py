"""numpy.fft: radix-2 and Bluestein transforms (src/runtime/numpy_fft.ts)
with numpy's API.  Results agree with NumPy's pocketfft to rounding error."""

import numpy as _np
import operator as _operator
import warnings as _warnings
from numpy.exceptions import DTypePromotionError as _DTypePromotionError
import _npfft
import _numpy as _array_core

__all__ = ["fft", "ifft", "rfft", "irfft", "fft2", "ifft2", "fftn", "ifftn", "rfft2", "irfft2", "rfftn", "irfftn",
           "hfft", "ihfft", "fftfreq", "rfftfreq", "fftshift", "ifftshift"]


def _bad_norm(norm, inverse):
    # (NumPy words it with a space after the first comma for the inverse transforms only)
    return ValueError('Invalid norm value %s; should be "backward",%s"ortho" or "forward".' % (norm, " " if inverse else ""))


def _check_norm(norm, inverse):
    if norm is not None and norm != "backward" and norm != "ortho" and norm != "forward":
        raise _bad_norm(norm, inverse)


def _scale(norm, n, inverse, round_real):
    if norm in (None, "backward"):
        return round_real(1.0 / round_real(n)) if inverse else 1.0
    if norm == "ortho":
        return round_real(1.0 / round_real(_np.sqrt(round_real(n))))
    return 1.0 if inverse else round_real(1.0 / round_real(n))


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


def _check_out(out, a, axis, m):
    if out is None:
        return
    if not isinstance(out, _np.ndarray):
        raise TypeError("return arrays must be of ArrayType")
    if out.ndim != a.ndim or out.shape[axis] != m:
        raise ValueError("output array has wrong shape.")
    for i, (k, j) in enumerate(zip(a.shape, out.shape)):
        if i != axis and k != 1 and k != j:
            raise ValueError("FFT input cannot be broadcast to the output shape")


def _out(r, out, dtype, like):
    if out is not None:
        out[...] = r
        return out
    r = r if r.dtype == dtype else r.astype(dtype)
    if r.size == 0:
        return r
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
        return r
    result = _np.empty(tuple(r.shape[i] for i in order), dtype).transpose(tuple(order.index(i) for i in range(r.ndim)))
    result[...] = r
    return result


def _cast_overflow(r, dtype):
    # Whether casting the float64 or complex128 result r to a single-precision dtype makes a finite part infinite.
    if dtype not in (_np.dtype("float32"), _np.dtype("complex64")):
        return False
    for part in ((r.real, r.imag) if r.dtype.kind == "c" else (r,)):
        if bool(_np.any(_np.isfinite(part) & ~_np.isfinite(part.astype(_np.float32)))):
            return True
    return False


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


def _report_overflow(name):
    mode = _np.geterr()["over"]
    msg = "overflow encountered in " + name
    if mode == "warn":
        _warnings.warn(msg, RuntimeWarning, stacklevel=3)
    elif mode == "raise":
        raise FloatingPointError(msg)
    elif mode == "print":
        import sys
        print("Warning: " + msg, file=sys.stderr)
    elif mode == "call":
        raise NameError("python callback specified for overflow (in  %s) but no function found." % name)
    elif mode == "log":
        raise NameError("log specified for overflow (in %s) but no object with write method found." % name)


def _transform(a, n, axis, norm, out, inverse=False, real=False, conjugate=False, like=None):
    a = _np.asarray(a)
    like = a if like is None else like
    if n is None:
        n = a.shape[axis]
        if real and inverse:
            n = (n - 1) * 2
    _length(n)
    # (in NumPy's order: an inverse transform's norm, the input's real dtype, a forward transform's norm)
    if inverse:
        _check_norm(norm, inverse)
    _check_text(a)
    if not inverse:
        _check_norm(norm, inverse)
    axis = _np._normalize_axis_index(axis, a.ndim)
    # NumPy's length along the axis: the output's, through out= when it is given
    m = n // 2 + 1 if real and not inverse else n
    _check_out(out, a, axis, m)
    m = _index(m) if out is None else out.shape[axis]
    N = (2 * (m - 1) if n % 2 == 0 else 2 * m - 1) if real and not inverse else m
    if real:
        name = "irfft" if inverse else ("rfft_n_even" if N % 2 == 0 else "rfft_n_odd")
    else:
        name = "ifft" if inverse else "fft"
    # NumPy computes in single precision only for float32 input to rfft or complex64 input to the complex
    # transforms, and only with a norm factor (a float32 one: without one, the double loop is chosen); float32 or
    # complex64 input gives a single-precision result, cast from double where it computes in double.
    source_single = a.dtype in (_np.dtype("float32"), _np.dtype("complex64"))
    unit = norm == "forward" if inverse else norm is None or norm == "backward"
    single = not unit and a.dtype == _np.dtype("float32" if real and not inverse else "complex64")
    if real and inverse:
        loop = _np.dtype("float32" if single else "float64")
        dtype = _np.dtype("float32" if source_single else "float64")
    else:
        loop = _np.dtype("complex64" if single else "complex128")
        dtype = _np.dtype("complex64" if source_single else "complex128")
    if out is not None:
        dtype = out.dtype
        if out.dtype.kind not in "OUS":
            # (NumPy names the double loop when a complex result cannot be cast to out)
            _np._out_cast(name, loop if real and inverse else _np.dtype("complex128"), out, "same_kind")
        _np._out_writeable(out)
    round_real = _np.float32 if source_single else float
    s = float(_scale(norm, N, inverse, round_real))
    _check_input(a, name, real and not inverse)
    a = _np.moveaxis(a, axis, -1)
    packed = False
    if 0 in a.shape[:-1]:
        # (no rows: NumPy's empty result, with no transform planned)
        r = _np.zeros(a.shape[:-1] + (N // 2 + 1 if real and not inverse else N,),
                      _np.float64 if real and inverse else _np.complex128)
        overflow = False
    elif real and not inverse and N % 2 == 0:
        # (the length admitted by the resize first; then a length NumPy transforms by Bluestein's algorithm takes the
        # complex kernel, as NumPy's real transform takes its complex one there)
        x = _resize(_np.asarray(a, _np.float64), N, -1).copy()
        packed = not _npfft.bluestein(N)
        a = x
    if packed:
        r = _np.empty(x.shape[:-1] + (N // 2 + 1,), _np.complex128)
        overflow = _npfft.rfft_rows(x, x.size // N, N, r, s, single)
    elif 0 not in a.shape[:-1]:
        if real and inverse:
            # (NumPy's result admitted first, as its own dtype and shape: a length past the limit is NumPy's
            # MemoryError, naming that output, before the input is converted or any buffer is filled)
            if out is None:
                shape = list(a.shape[:-1])
                shape.insert(axis, N)
                _array_core._admit_array(tuple(shape), dtype)
            # Rebuild the Hermitian spectrum, ignoring imaginary endpoints, in the N-point work buffer: allocated
            # first, so a length it cannot hold is refused with MemoryError before any of the spectrum is filled;
            # only the k points used are converted from the input.
            k = N // 2 + 1
            x = _np.empty(a.shape[:-1] + (N,), _np.complex128)
            c = min(k, a.shape[-1])
            x[..., :c] = a[..., :c]
            x[..., c:k] = 0
            x[..., 0] = x[..., 0].real
            if N % 2 == 0:
                x[..., k - 1] = x[..., k - 1].real
            x[..., k:] = _np.flip(x[..., 1:1 + N - k], -1).conj()
        else:
            # The kernel overwrites its contiguous input.
            x = _resize(_np.asarray(a, _np.complex128), N, -1).copy()
        overflow = _npfft.rows(x, x.size // N, N, inverse, s, single, real)
        if real and inverse:
            r = x.real
        elif real:
            r = x[..., :N // 2 + 1]
        else:
            r = x
    r = _np.moveaxis(r, -1, axis)
    if overflow and dtype != loop:
        # (NumPy computes into a buffer when the result is cast, and reports before anything is written)
        _report_overflow(name)
        overflow = False
    cast = not single and _cast_overflow(r, dtype)
    result = _out(r, out, dtype, like)
    if overflow:
        _report_overflow(name)
    if cast:
        _report_overflow("cast")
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


def _swap_norm(norm):
    # (hfft and ihfft: both inverse transforms in NumPy's message, though ihfft runs the forward rfft)
    if norm in (None, "backward"):
        return "forward"
    if norm == "forward":
        return "backward"
    if norm != "ortho":
        raise _bad_norm(norm, True)
    return norm


@_npfft.dispatch
def hfft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    # (the default length before the norm, as NumPy's: a missing axis is reported first)
    if n is None:
        n = (a.shape[axis] - 1) * 2
    # (laid out as the input, as NumPy's conjugate leaves it, but a broadcast one, which it lays out in C order)
    return _transform(a.conj(), n, axis, _swap_norm(norm), out, inverse=True, real=True,
                      like=None if 0 in a.strides else a)


@_npfft.dispatch
def ihfft(a, n=None, axis=-1, norm=None, out=None):
    a = _np.asarray(a)
    if n is None:
        n = a.shape[axis]
    return _transform(a, n, axis, _swap_norm(norm), out, real=True, conjugate=True)


def _axes(a, s, axes, inverse_real=False):
    if axes is None:
        axes = list(range(-len(s), 0)) if s is not None else list(range(a.ndim))
    else:
        axes = list(axes)
    if s is None:
        s = [a.shape[ax] for ax in axes]
        if inverse_real:
            s[-1] = 2 * (s[-1] - 1)
    if len(s) != len(axes):
        raise ValueError("Shape and axes have different lengths.")
    return [a.shape[ax] if n == -1 else n for n, ax in zip(s, axes)], axes


def _complex_nd(transform, a, s, axes, norm, out):
    a = _np.asarray(a)
    s, axes = _axes(a, s, axes)
    for n, ax in reversed(list(zip(s, axes))):
        a = transform(a, n, ax, norm, out)
    return a


@_npfft.dispatch
def fftn(a, s=None, axes=None, norm=None, out=None):
    return _complex_nd(fft, a, s, axes, norm, out)


@_npfft.dispatch
def ifftn(a, s=None, axes=None, norm=None, out=None):
    return _complex_nd(ifft, a, s, axes, norm, out)


@_npfft.dispatch
def fft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return fftn(a, s, axes, norm, out)


@_npfft.dispatch
def ifft2(a, s=None, axes=(-2, -1), norm=None, out=None):
    return ifftn(a, s, axes, norm, out)


@_npfft.dispatch
def rfftn(a, s=None, axes=None, norm=None, out=None):
    a = _np.asarray(a)
    s, axes = _axes(a, s, axes)
    a = rfft(a, s[-1], axes[-1], norm, out)
    for n, ax in reversed(list(zip(s[:-1], axes[:-1]))):
        a = fft(a, n, ax, norm, out)
    return a


@_npfft.dispatch
def irfftn(a, s=None, axes=None, norm=None, out=None):
    a = _np.asarray(a)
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


def fftfreq(n, d=1.0, device=None):
    val = 1.0 / (n * d)
    results = _np.empty(n, int)
    N = (n - 1) // 2 + 1
    results[:N] = _np.arange(0, N, dtype=int)
    results[N:] = _np.arange(-(n // 2), 0, dtype=int)
    return results * val


def rfftfreq(n, d=1.0, device=None):
    val = 1.0 / (n * d)
    return _np.arange(0, n // 2 + 1, dtype=int) * val


def _shift(x, axes, direction):
    x = _np.asarray(x)
    if axes is None:
        axes = tuple(range(x.ndim))
    elif isinstance(axes, (int, _np.integer)):
        return _np.roll(x, direction * (x.shape[axes] // 2), axes)
    else:
        # (any other axes, an array too, is iterated, as NumPy's)
        axes = tuple(axes)
    shift = [direction * (x.shape[ax] // 2) for ax in axes]
    if x.ndim == 0:
        raise ValueError("not enough values to unpack (expected 2, got 0)")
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
