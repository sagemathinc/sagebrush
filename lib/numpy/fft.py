"""numpy.fft: radix-2 and Bluestein transforms (src/runtime/numpy_fft.ts)
with numpy's API.  Results agree with NumPy's pocketfft to rounding error."""

import numpy as _np
import operator as _operator
import warnings as _warnings
from numpy.exceptions import DTypePromotionError as _DTypePromotionError
import _npfft

__all__ = ["fft", "ifft", "rfft", "irfft", "fft2", "ifft2", "fftn", "ifftn", "rfft2", "irfft2", "rfftn", "irfftn",
           "hfft", "ihfft", "fftfreq", "rfftfreq", "fftshift", "ifftshift"]


def _bad_norm(norm, inverse):
    # (NumPy words it with a space after the first comma for the inverse transforms only)
    return ValueError('Invalid norm value %s; should be "backward",%s"ortho" or "forward".' % (norm, " " if inverse else ""))


def _scale(norm, n, inverse, round_real):
    if norm in (None, "backward"):
        return round_real(1.0 / round_real(n)) if inverse else 1.0
    if norm == "ortho":
        return round_real(1.0 / round_real(_np.sqrt(round_real(n))))
    if norm == "forward":
        return 1.0 if inverse else round_real(1.0 / round_real(n))
    raise _bad_norm(norm, inverse)


def _length(n, default):
    n = default if n is None else _operator.index(n)
    if n < 1:
        raise ValueError("Invalid number of FFT data points (%d) specified." % n)
    return n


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


def _prepare_out(out, a, axis, n, dtype, name):
    if out is None:
        return
    if not isinstance(out, _np.ndarray):
        raise TypeError("return arrays must be of ArrayType")
    if out.ndim != a.ndim or out.shape[axis] != n:
        raise ValueError("output array has wrong shape.")
    for i, (m, k) in enumerate(zip(a.shape, out.shape)):
        if i != axis and m != 1 and m != k:
            raise ValueError("FFT input cannot be broadcast to the output shape")
    if out.dtype.kind not in "OUS":
        _np._out_cast(name, dtype, out, "same_kind")
    _np._out_writeable(out)


def _out(r, out, dtype):
    if r.dtype != dtype:
        r = r.astype(dtype)
    if out is None:
        return r
    out[...] = r
    return out


def _check_input(a, name, real_forward):
    kind = a.dtype.kind
    if kind in "USV":
        dtype = {"U": "StrDType", "S": "BytesDType", "V": "VoidDType"}[kind]
        t = "<class 'numpy.dtypes.%s'>" % dtype
        f = "<class 'numpy.dtypes._PyFloatDType'>"
        raise _DTypePromotionError(
            "The DType %s could not be promoted by %s. This means that no common DType exists "
            "for the given inputs. For example they cannot be stored in a single array unless "
            "the dtype is `object`. The full list of DTypes is: (%s, %s)" % (t, f, t, f))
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


def _transform(a, n, axis, norm, out, inverse=False, real=False):
    a = _np.asarray(a)
    default = None
    if n is None:
        default = a.shape[axis]
        if real and inverse:
            default = 2 * (default - 1)
    N = _length(n, default)
    if type(n) is bool and (inverse or not real):
        raise TypeError("an integer is required")
    axis = _np._normalize_axis_index(axis, a.ndim)
    if real:
        name = "irfft" if inverse else ("rfft_n_even" if N % 2 == 0 else "rfft_n_odd")
    else:
        name = "ifft" if inverse else "fft"
    source_single = a.dtype in (_np.dtype("float32"), _np.dtype("complex64"))
    single = source_single
    if isinstance(out, _np.ndarray):
        if real and inverse:
            single = single and out.dtype.kind not in "OUS"
        else:
            single = single and out.dtype == _np.dtype("complex64")
    if real and inverse:
        dtype = _np.dtype("float32" if single else "float64")
    else:
        dtype = _np.dtype("complex64" if single else "complex128")
    round_real = _np.float32 if source_single else float
    s = float(_scale(norm, N, inverse, round_real))
    _prepare_out(out, a, axis, N // 2 + 1 if real and not inverse else N, dtype, name)
    _check_input(a, name, real and not inverse)
    a = _np.moveaxis(a, axis, -1)
    if real and not inverse and N % 2 == 0:
        x = _resize(_np.asarray(a, _np.float64), N, -1).copy()
        r = _np.empty(x.shape[:-1] + (N // 2 + 1,), _np.complex128)
        overflow = _npfft.rfft_rows(x, x.size // N, N, r, s, single)
    else:
        a = _np.asarray(a, _np.complex128)
        if real and inverse:
            # Rebuild the Hermitian spectrum, ignoring imaginary endpoints.
            k = N // 2 + 1
            head = _resize(a, k, -1).copy()
            head[..., 0] = head[..., 0].real
            if N % 2 == 0:
                head[..., -1] = head[..., -1].real
            tail = _np.flip(head[..., 1:1 + N - k], -1).conj()
            x = _np.concatenate([head, tail], axis=-1)
        else:
            # The kernel overwrites its contiguous input.
            x = _resize(a, N, -1).copy()
        overflow = _npfft.rows(x, x.size // N, N, inverse, s, single, real)
        if real and inverse:
            r = x.real
        elif real:
            r = x[..., :N // 2 + 1]
        else:
            r = x
    r = _out(_np.moveaxis(r, -1, axis), out, dtype)
    if overflow:
        _report_overflow(name)
    return r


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
    return irfft(_np.asarray(a).conj(), n, axis, _swap_norm(norm), out)


@_npfft.dispatch
def ihfft(a, n=None, axis=-1, norm=None, out=None):
    r = rfft(a, n, axis, _swap_norm(norm), out)
    return _out(_np.conjugate(r), out, r.dtype)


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
    else:
        try:
            axis = _operator.index(axes)
        except TypeError:
            pass
        else:
            return _np.roll(x, direction * (x.shape[axis] // 2), axis)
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
