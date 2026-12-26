"""Fourier, cosine and sine transforms using numpy.fft's pocketfft kernels.

SciPy 1.18.1 conventions. The transforms always allocate a result and run
serially, regardless of overwrite_x and workers. As in SciPy, precomputed
plans are not supported. See NOTICE.md for SciPy and duccfft.
"""
import math as _math
import operator as _operator
import os as _os
import sys as _sys
import numpy as _np
import numpy.fft as _fft

__all__ = ["fft", "ifft", "fft2", "ifft2", "fftn", "ifftn", "rfft", "irfft", "rfft2", "irfft2",
           "rfftn", "irfftn", "hfft", "ihfft", "hfft2", "ihfft2", "hfftn", "ihfftn",
           "dct", "idct", "dst", "idst", "dctn", "idctn",
           "dstn", "idstn", "fftfreq", "rfftfreq", "fftshift", "ifftshift", "next_fast_len", "prev_fast_len", "fht",
           "ifht", "fhtoffset"]


def _integers(arg, name):
    try:
        try:
            return [_operator.index(arg)]
        except TypeError:
            return [_operator.index(i) for i in arg]
    except TypeError:
        raise ValueError(name + " must be a scalar or iterable of integers") from None


def _dimensions(x, s, axes, nd, half_input=False):
    if not nd:
        m = x.shape[axes]
        axis = _operator.index(axes)
        if s is None:
            n = 2 * (m - 1) if half_input else m
        else:
            # The input is sliced for a crop, but a pad needs an array dimension.
            length = s // 2 + 1 if half_input else s
            if length < 1:
                raise ValueError(f"invalid number of data points ({length}) specified")
            if length <= m:
                slice(0, length).indices(m)
            n = _operator.index(s)
            if half_input and n == 0:
                n = 1
        if n < 1:
            prefix = "Invalid" if half_input and s is None else "invalid"
            raise ValueError(f"{prefix} number of data points ({n}) specified")
        return [n], [axis % x.ndim]

    if axes is not None:
        axes = [a + x.ndim if a < 0 else a for a in _integers(axes, "axes")]
        if any(a < 0 or a >= x.ndim for a in axes):
            raise ValueError("axes exceeds dimensionality of input")
        if len(set(axes)) != len(axes):
            raise ValueError("all axes must be unique")
    if s is None:
        if axes is None:
            axes = list(range(x.ndim))
        shape = [x.shape[a] for a in axes]
    else:
        shape = _integers(s, "shape")
        if axes is None:
            if len(shape) > x.ndim:
                raise ValueError("shape requires more axes than are present")
            axes = list(range(x.ndim - len(shape), x.ndim))
        elif axes and len(shape) != len(axes):
            raise ValueError("when given, axes and shape arguments have to be of the same length")
        shape = [x.shape[a] if n == -1 else n for a, n in zip(axes, shape)]
    if any(n < 1 for n in shape):
        raise ValueError(f"invalid number of data points ({shape}) specified")
    if half_input and s is None and axes:
        shape[-1] = max(1, 2 * (shape[-1] - 1))
    return shape, axes


def _options(norm, workers, plan=None):
    if plan is not None:
        raise NotImplementedError("Passing a precomputed plan is not yet supported by scipy.fft functions")
    if isinstance(norm, _np.ndarray):
        raise TypeError("cannot use 'numpy.ndarray' as a dict key (unhashable type: 'numpy.ndarray')")
    if norm not in _fft._SWAP_DIRECTION_MAP:
        raise ValueError('Invalid norm value %r, should be "backward", "ortho" or "forward"' % (norm,))
    if workers is not None:
        if workers < 0:
            minimum = -(_os.cpu_count() or 1)
            if workers < minimum:
                raise ValueError(f"workers value out of range; got {workers}, must not be less than {minimum}")
        elif workers == 0:
            raise ValueError("workers must not be zero")
        _operator.index(workers)


def _scale(norm, inverse, size):
    if norm == "ortho":
        return _math.sqrt(1.0 / size)
    return 1.0 / size if (norm == "forward") != inverse else 1.0


def _as_inexact(x):
    if x.dtype.kind not in "fc":
        return x.astype(_np.float64)
    if x.dtype.name == "float16":
        return x.astype(_np.float32)
    return x


def _reflect(x, axes):
    # Negate each frequency index modulo the corresponding length.
    for axis in axes:
        x = _np.roll(_np.flip(x, axis), 1, axis)
    return _np.conjugate(x)


def _full_spectrum(x, axes, n):
    # SciPy's real-input fft fills conjugate pairs in index order, including
    # self-paired bins (which therefore have a negative imaginary zero).
    axis = axes[-1]
    if not x.size:
        shape = list(x.shape)
        shape[axis] = n
        return _np.empty(shape, x.dtype)
    x = _np.moveaxis(x, axis, -1)
    others = sorted(a - (a > axis) for a in axes[:-1])
    tail = _reflect(x[..., (n - 1) // 2:0:-1], others)
    for edge in ([x[..., :1]] if n % 2 else [x[..., :1], x[..., -1:]]):
        # On these planes a conjugate partner also lies in the half
        # spectrum. Copy from the first unequal index in C order.
        for j, a in enumerate(others):
            m = edge.shape[a]
            k = (m - 1) // 2
            dest = [slice(None)] * edge.ndim
            if k:
                dest[a] = slice(-k, None)
                other = _reflect(edge, others[j:])
                edge[tuple(dest)] = other[tuple(dest)]
            dest[a] = slice(None, None, m if m % 2 else m // 2)
            edge = edge[tuple(dest)]
        edge[...] = _np.conjugate(edge)
    # Allocate in the original axis order, including singleton strides.
    return _np.concatenate((_np.moveaxis(x, -1, axis), _np.moveaxis(tail, -1, axis)), axis=axis)


def _c_result(x):
    # ascontiguousarray alone allows arbitrary strides on singleton axes,
    # including the negative stride of a reversed sine transform.
    return x.copy() if 1 in x.shape else _np.ascontiguousarray(x)


@_np.errstate(all="ignore")
def _fourier(x, s, axes, norm, workers, plan, inverse, kind, nd):
    _options(norm, workers, plan)
    x = _np.asarray(x)
    real = x.dtype.kind != "c"
    if kind == "r2c" and not real:
        raise TypeError("x must be a real sequence")
    shape, axes = _dimensions(x, s, axes, nd, kind == "c2r")
    if not axes:
        if kind != "full":
            raise ValueError("at least 1 axis must be transformed")
        return x
    x = _as_inexact(x)
    scale = _scale(norm, inverse, _math.prod(shape))
    last = axes[-1]
    n = shape[-1]
    if kind == "c2r":
        if real:
            # Addition promotes a real spectrum and clears its negative
            # zeros. Complex inputs retain both components' signs.
            x = x + 0j
        for m, axis in zip(shape[:-1], axes[:-1]):
            x = _fft._transform(x, m, axis, None, None, inverse=inverse, scale=1.0)
        if not inverse:  # hfft
            x = _np.conjugate(x)
        y = _fft._transform(x, n, last, None, None, inverse=True, real=True, scale=scale)
        return _c_result(y)
    if real:
        x = _fft._transform(x, n, last, None, None, real=True, scale=scale)
        if inverse:
            # The DC and Nyquist bins are real in either direction.
            y = _np.moveaxis(x, last, -1)
            y[..., 1:(n + 1) // 2] = _np.conjugate(y[..., 1:(n + 1) // 2])
        scale = 1.0
    for m, axis in zip(shape[:-1] if real else shape, axes[:-1] if real else axes):
        x = _fft._transform(x, m, axis, None, None, inverse=inverse, scale=scale)
        scale = 1.0
    if real and kind == "full":
        x = _full_spectrum(x, axes, n)
    return _c_result(x)


def fft(x, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, n, axis, norm, workers, plan, False, "full", False)


def ifft(x, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, n, axis, norm, workers, plan, True, "full", False)


def fft2(x, s=None, axes=(-2, -1), norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, False, "full", True)


def ifft2(x, s=None, axes=(-2, -1), norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, True, "full", True)


def fftn(x, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, False, "full", True)


def ifftn(x, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, True, "full", True)


def rfft(x, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, n, axis, norm, workers, plan, False, "r2c", False)


def irfft(x, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, n, axis, norm, workers, plan, True, "c2r", False)


def rfft2(x, s=None, axes=(-2, -1), norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, False, "r2c", True)


def irfft2(x, s=None, axes=(-2, -1), norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, True, "c2r", True)


def rfftn(x, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, False, "r2c", True)


def irfftn(x, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, True, "c2r", True)


def hfft(x, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, n, axis, norm, workers, plan, False, "c2r", False)


def ihfft(x, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, n, axis, norm, workers, plan, True, "r2c", False)


def hfft2(x, s=None, axes=(-2, -1), norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, False, "c2r", True)


def ihfft2(x, s=None, axes=(-2, -1), norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, True, "r2c", True)


def hfftn(x, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, False, "c2r", True)


def ihfftn(x, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, plan=None):
    return _fourier(x, s, axes, norm, workers, plan, True, "r2c", True)


def dct(x, type=2, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, n, axis, norm, workers, orthogonalize, False, False, False)


def idct(x, type=2, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, n, axis, norm, workers, orthogonalize, True, False, False)


def dst(x, type=2, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, n, axis, norm, workers, orthogonalize, False, True, False)


def idst(x, type=2, n=None, axis=-1, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, n, axis, norm, workers, orthogonalize, True, True, False)


def dctn(x, type=2, s=None, axes=None, norm=None, overwrite_x=False, workers=None, *, orthogonalize=None):
    return _trig(x, type, s, axes, norm, workers, orthogonalize, False, False, True)


def idctn(x, type=2, s=None, axes=None, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, s, axes, norm, workers, orthogonalize, True, False, True)


def dstn(x, type=2, s=None, axes=None, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, s, axes, norm, workers, orthogonalize, False, True, True)


def idstn(x, type=2, s=None, axes=None, norm=None, overwrite_x=False, workers=None, orthogonalize=None):
    return _trig(x, type, s, axes, norm, workers, orthogonalize, True, True, True)


def _twiddles(n, dtype):
    # duccfft's UnityRoots for cos(pi*k/(2*n)). Split the index into
    # high and low parts, reducing each angle to the first octant.
    step = 2
    while step * step < 2 * n + 1:
        step *= 2
    k = _np.arange(1, n)

    # pi/(2*n) rounded first to a 64-bit significand, then to double
    # (as in pocketfft.ts). Dividing double pi directly loses a bit at n=3.
    shift = n.bit_length()
    pi = 0xc90fdaa22168c235
    if (pi << shift) >= n << 64:
        shift -= 1
    q, r = divmod(pi << shift, n)
    if 2 * r > n or (2 * r == n and q % 2):
        q += 1
    unit = _math.ldexp(float(q), -63 - shift)

    def parts(j):
        angle = _np.minimum(j, n - j) * unit
        c, s = _np.cos(angle), _np.sin(angle)
        return _np.where(2*j < n, c, s), _np.where(2*j < n, s, c)
    a, b = parts(k % step)
    c, d = parts(k // step * step)
    return (a*c - b*d).astype(dtype)


def _real_fft(x, scale):
    return _fft._transform(x, None, -1, None, None, real=True, scale=scale)


def _type1(x, sine, ortho, scale):
    if sine:
        z = _np.zeros_like(x[..., :1])
        y = _np.concatenate((z, x, z, -x[..., ::-1]), axis=-1)
        return -_real_fft(y, scale).imag[..., 1:-1]
    if ortho:
        x[..., 0] *= _math.sqrt(2)
        x[..., -1] *= _math.sqrt(2)
    y = _np.concatenate((x, x[..., -2:0:-1]), axis=-1)
    y = _real_fft(y, scale).real
    if ortho:
        y[..., 0] *= _math.sqrt(0.5)
        y[..., -1] *= _math.sqrt(0.5)
    return y


def _type23(x, kind, sine, ortho, scale):
    # duccfft's T_dcst23 (BSD 3-Clause). A pair of adjacent samples
    # supplies the real and imaginary parts of one bin of an inverse FFT.
    # Type III runs these steps in reverse, with a forward FFT.
    n = x.shape[-1]
    h = (n + 1) // 2
    tw = _twiddles(n, x.dtype)
    c, s = tw[:h-1], tw[::-1][:h-1]
    if kind == 2:
        bins = _np.empty(x.shape[:-1] + (n // 2 + 1,),
                         _np.complex64 if x.dtype == _np.float32 else _np.complex128)
        bins[..., 0] = 2 * x[..., 0]
        a, b = x[..., 1:n-1:2], x[..., 2::2]
        if sine:
            a = -a
        bins.real[..., 1:h] = b + a
        bins.imag[..., 1:h] = b - a
        if n % 2 == 0:
            bins[..., -1] = (-2 if sine else 2) * x[..., -1]
        y = _fft._transform(bins, n, -1, None, None, inverse=True, real=True, scale=scale)
        a, b = y[..., 1:h], y[..., :n-h:-1]
        u, v = c*b + s*a, c*a - s*b
        y[..., 1:h], y[..., :n-h:-1] = 0.5*(u + v), 0.5*(u - v)
        if n % 2 == 0:
            y[..., h] *= tw[h-1]
        if ortho:
            y[..., 0] *= _math.sqrt(0.5)
        return y[..., ::-1] if sine else y

    if sine:
        x = x[..., ::-1]
    if ortho:
        x[..., 0] *= _math.sqrt(2)
    a, b = x[..., 1:h], x[..., :n-h:-1]
    u, v = a + b, a - b
    x[..., 1:h], x[..., :n-h:-1] = c*v + s*u, c*u - s*v
    if n % 2 == 0:
        x[..., h] *= 2 * tw[h-1]
    bins = _real_fft(x, scale)
    a, b = bins.real[..., 1:h], bins.imag[..., 1:h]
    x[..., 0] = bins.real[..., 0]
    x[..., 1:n-1:2] = b - a if sine else a - b
    x[..., 2::2] = a + b
    if n % 2 == 0:
        x[..., -1] = -bins.real[..., -1] if sine else bins.real[..., -1]
    return x


def _trig_axis(x, kind, sine, ortho, scale):
    if kind == 1:
        return _type1(x, sine, ortho, scale)
    if kind == 4:
        n = x.shape[-1]
        if n % 2:
            # Odd frequencies of a zero-padded 2N-point DCT-II have
            # the half-bin offset of DCT-IV. DST-II starts at one.
            # Reserve headroom for the unscaled sums and doubled endpoints.
            # Scale only large rows, by a power of two to avoid rounding.
            factor = 2.0 ** (n.bit_length() + 2)
            large = _np.max(_np.abs(x), axis=-1, keepdims=True) > _np.finfo(x.dtype).max / factor
            factors = None
            if large.any():
                factors = _np.where(large, factor, 1.0).astype(x.dtype)
                x = x / factors
            y = _np.concatenate((x, _np.zeros_like(x)), axis=-1)
            result = _type23(y, 2, sine, False, scale)[..., (0 if sine else 1)::2]
            return result * factors if factors is not None else result
        # Pair samples 2j and N-1-2j. A half-length complex FFT with
        # phase pi*(j+1/8)/N on each side gives the even coefficients
        # and reversed odd ones, without doubling the unscaled input.
        if sine:
            x = x[..., ::-1]
        angle = (_np.arange(n // 2) + 0.125) * (_np.pi / n)
        w = _np.empty(n // 2, _np.complex64 if x.dtype == _np.float32 else _np.complex128)
        w.real[:], w.imag[:] = _np.cos(angle), -_np.sin(angle)
        z = _np.empty(x.shape[:-1] + (n // 2,), w.dtype)
        z.real[...], z.imag[...] = x[..., ::2], x[..., ::-2]
        y = _fft._transform(z * w, None, -1, None, None, scale=1.0) * w * (2 * scale)
        result = _np.empty_like(x)
        result[..., ::2] = y.real
        result[..., ::-2] = y.imag if sine else -y.imag
        return result
    return _type23(x, kind, sine, ortho, scale)


@_np.errstate(all="ignore")
def _trig(x, kind, s, axes, norm, workers, ortho, inverse, sine, nd):
    _options(norm, workers)
    x = _np.asarray(x)
    shape, axes = _dimensions(x, s, axes, nd)
    if not axes:
        return x
    kind = _operator.index(kind)
    if kind not in (1, 2, 3, 4):
        raise ValueError("invalid DST type" if sine else "invalid DCT type")
    if inverse and kind in (2, 3):
        kind = 5 - kind
    # SciPy 1.18.1 passes only the norm to each component for complex input.
    if ortho is None or x.dtype.kind == "c":
        ortho = norm == "ortho"
    else:
        try:
            # The binding accepts boolean conversion, not a length fallback.
            ortho = bool(ortho.__bool__())
        except (AttributeError, TypeError, ValueError):
            raise RuntimeError(f"Unable to cast Python instance of type {type(ortho)} to C++ type '?' "
                               "(#define PYBIND11_DETAILED_ERROR_MESSAGES or compile in debug mode for details)") from None
    delta = (1 if sine else -1) if kind == 1 else 0
    if delta == -1 and 1 in shape:
        raise RuntimeError("no zero-sized FFTs")
    scale = _scale(norm, inverse, _math.prod(2 * (n + delta) for n in shape))
    original = x
    x = _as_inexact(x)
    # No transform or twiddle allocation for an empty batch.
    result_shape = list(x.shape)
    for n, axis in zip(shape, axes):
        result_shape[axis] = n
    if 0 in result_shape:
        return _np.empty(result_shape, x.dtype)
    # Without padding SciPy reuses the converted integer input, including
    # the original strides of a crop. Complex results use a fresh buffer.
    padded = any(n > original.shape[a] for n, a in zip(shape, axes))
    dest = None
    if not padded and x is not original:
        x = _fft._out(x, None, x.dtype, original)
        dest = x[tuple(slice(0, n) for n in result_shape)]
    for n, axis in zip(shape, axes):
        y = _fft._resize(_np.moveaxis(x, axis, -1), n, -1).copy()
        if y.dtype.kind == "c":
            y.real[...] = _trig_axis(y.real, kind, sine, ortho, scale)
            y.imag[...] = _trig_axis(y.imag, kind, sine, ortho, scale)
        else:
            y = _trig_axis(y, kind, sine, ortho, scale)
        x = _np.moveaxis(y, -1, axis)
        scale = 1.0
    if dest is not None:
        dest[...] = x
        return dest
    if not padded and original.dtype.kind == "c":
        return _fft._out(x, None, x.dtype, original)
    return _c_result(x)


def fht(a, dln, mu, offset=0.0, bias=0.0):
    """The fast Hankel transform int a(r) J_mu(kr) k dr of samples (the last axis) at r = r_c exp((j - (n-1)/2) dln), at
    k = exp(offset)/r_c exp((j - (n-1)/2) dln), for a periodic sequence a(r) (kr)^-bias.

    For mu = -1, -3, ... this is minus the transform of order -mu, since J_mu is minus J_-mu; SciPy 1.18.1 gets the mean wrong there."""
    from _packs import transforms_hankel_abel
    return transforms_hankel_abel.fht(a, dln, mu, offset, bias)


def ifht(A, dln, mu, offset=0.0, bias=0.0):
    """The inverse of `fht` with the same dln, mu, offset and bias."""
    from _packs import transforms_hankel_abel
    return transforms_hankel_abel.ifht(A, dln, mu, offset, bias)


def fhtoffset(dln, mu, initial=0.0, bias=0.0):
    """The offset nearest to `initial` with which `fht` rings least."""
    from _packs import transforms_hankel_abel
    return transforms_hankel_abel.fhtoffset(dln, mu, initial, bias)


def _freq(func, n, d, xp, device):
    if xp is not None and xp is not _np:
        raise NotImplementedError("only the NumPy namespace is supported")
    if device is not None:
        raise ValueError("device parameter is not supported for input array type")
    return func(n, d)


def fftfreq(n, d=1.0, *, xp=None, device=None):
    return _freq(_fft.fftfreq, n, d, xp, device)


def rfftfreq(n, d=1.0, *, xp=None, device=None):
    return _freq(_fft.rfftfreq, n, d, xp, device)


def fftshift(x, axes=None):
    return _fft.fftshift(x, axes)


def ifftshift(x, axes=None):
    return _fft.ifftshift(x, axes)


def _fast_len(target, real, up):
    # SciPy caches these calls, so both arguments have to be hashable.
    for arg in (target, real):
        if isinstance(arg, _np.ndarray):
            raise TypeError("unhashable type: 'numpy.ndarray'")
        hash(arg)
    target = _operator.index(target)
    if target > _sys.maxsize or target < -_sys.maxsize - 1:
        raise OverflowError("Python int too large to convert to C ssize_t")
    if target < 0:
        raise ValueError("Target length must be positive")
    # SciPy's size_t overflow check for its largest supported radix.
    if target - 1 > (2 * _sys.maxsize + 1) // 11:
        raise ValueError(f"Target length is too large to perform an FFT: {target}")
    if target == 0:
        return 0
    # Enumerate odd parts of smooth lengths, choosing the power of two
    # directly. Only products up to the next power of two can improve it.
    primes = (5, 3) if real else (11, 7, 5, 3)
    best = 1 << (target - 1).bit_length() if up else 1

    def visit(i, odd):
        nonlocal best
        while odd <= (best if up else target):
            if i + 1 < len(primes):
                visit(i + 1, odd)
            else:
                if up:
                    best = min(best, odd << ((target - 1) // odd).bit_length())
                else:
                    best = max(best, odd << ((target // odd).bit_length() - 1))
            if best == target:
                return
            odd *= primes[i]

    visit(0, 1)
    return best


def next_fast_len(target, real=False):
    return _fast_len(target, real, True)


def prev_fast_len(target, real=False):
    return _fast_len(target, real, False)


try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
