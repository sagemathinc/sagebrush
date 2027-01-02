"""Adapted from SciPy 1.18.1 signal/_signaltools.py, _savitzky_golay.py, _upfirdn.py, _upfirdn_apply.pyx (BSD-3-Clause, see NOTICE.md)."""

import cmath
import math
import numbers
import operator
import warnings
from math import prod as _prod

import numpy as np
from _numpy import _admit_work, _lfilter, _running_median, _sosfilt, _upfirdn_loop
from numpy import fft as sp_fft

from scipy import linalg

from . import _real
from ._arraytools import axis_reverse, axis_slice, const_ext, even_ext, odd_ext
from ._design import _validate_sos, cheby1, firwin, zpk2sos
from ._support import (
    _atleast, _axis_len, _check_backend, _fast_len, _fft, _index_check, _int_axis, _isdtype,
    _numpy_axis, _unsupported, xp_promote,
)
from .windows import get_window

_modedict = {"valid": 0, "same": 1, "full": 2}


_boundarydict = {"fill": 0, "pad": 0, "wrap": 2, "circular": 2, "symm": 1, "symmetric": 1, "reflect": 4}


def _valfrommode(mode):
    try:
        return _modedict[mode]
    except KeyError as e:
        raise ValueError("Acceptable mode flags are 'valid', 'same', or 'full'.") from e


def _bvalfromboundary(boundary):
    try:
        return _boundarydict[boundary] << 2
    except KeyError as e:
        raise ValueError(
            "Acceptable boundary flags are 'fill', 'circular' (or 'wrap'), and 'symmetric' (or 'symm')."
        ) from e


def _inputs_swap_needed(mode, shape1, shape2, axes=None):
    if mode != "valid":
        return False
    if not shape1:
        return False
    if axes is None:
        axes = range(len(shape1))
    ok1 = all((shape1[i] >= shape2[i] for i in axes))
    ok2 = all((shape2[i] >= shape1[i] for i in axes))
    if not (ok1 or ok2):
        raise ValueError("For 'valid' mode, one must be at least as large as the other in every dimension")
    return not ok1


def correlate(in1, in2, mode="full", method="auto"):
    """Cross-correlate two N-dimensional arrays."""
    in1 = np.asarray(in1)
    in2 = np.asarray(in2)
    if in1.ndim == in2.ndim == 0:
        in2_conj = np.conj(in2) if _isdtype(in2.dtype, "complex floating") else in2
        return in1 * in2_conj
    elif in1.ndim != in2.ndim:
        raise ValueError("in1 and in2 should have the same dimensionality")
    try:
        _modedict[mode]
    except KeyError as e:
        raise ValueError("Acceptable mode flags are 'valid', 'same', or 'full'.") from e
    if method in ("fft", "auto"):
        return convolve(in1, _reverse_and_conj(in2), mode, method)
    elif method == "direct":
        if _np_conv_ok(in1, in2, mode):
            a_in1 = np.asarray(in1)
            a_in2 = np.asarray(in2)
            out = np.correlate(a_in1, a_in2, mode)
            return np.asarray(out)
        swapped_inputs = (
            mode == "full" and np.size(in2) > np.size(in1) or _inputs_swap_needed(mode, in1.shape, in2.shape)
        )
        if swapped_inputs:
            in1, in2 = (in2, in1)
        z = _direct(in1, in2.conj(), mode, False)
        if swapped_inputs:
            z = _reverse_and_conj(z)
        return z
    else:
        raise ValueError("Acceptable method flags are 'auto', 'direct', or 'fft'.")


def correlation_lags(in1_len, in2_len, mode="full"):
    """The lag of each value of correlate(in1, in2, mode), from the two lengths: how far in2 is shifted to the right."""
    if mode == "full":
        return np.arange(1 - in2_len, in1_len)
    if mode == "same":
        # (as correlate centres it, whichever lengths are even)
        return np.arange(-(in2_len // 2), in1_len - in2_len // 2)
    if mode == "valid":
        most = in1_len - in2_len
        return np.arange(most + 1) if most >= 0 else np.arange(most, 1)
    raise ValueError(f"Mode {mode} is invalid")


def _centered(arr, newshape):
    newshape = np.asarray(newshape)
    currshape = np.array(arr.shape)
    startind = (currshape - newshape) // 2
    endind = startind + newshape
    myslice = [slice(startind[k], endind[k]) for k in range(len(endind))]
    return arr[tuple(myslice)]


def _init_freq_conv_axes(in1, in2, mode, axes, sorted_axes=False):
    s1 = in1.shape
    s2 = in2.shape
    noaxes = axes is None
    try:
        if noaxes:
            axes = range(in1.ndim)
        elif isinstance(axes, numbers.Number):
            axes = (axes,)
        axes = [int(operator.index(a)) for a in axes]
    except TypeError:
        raise ValueError("axes must be a scalar or iterable of integers") from None
    if any(a >= in1.ndim or a < -in1.ndim for a in axes):
        raise ValueError("axes exceeds dimensionality of input")
    axes = [a % in1.ndim for a in axes]
    if len(set(axes)) != len(axes):
        raise ValueError("all axes must be unique")
    if not noaxes and (not len(axes)):
        raise ValueError("when provided, axes cannot be empty")
    axes = [a for a in axes if s1[a] != 1 and s2[a] != 1]
    if sorted_axes:
        axes.sort()
    if not all((s1[a] == s2[a] or s1[a] == 1 or s2[a] == 1 for a in range(in1.ndim) if a not in axes)):
        raise ValueError(f"incompatible shapes for in1 and in2: {s1} and {s2}")
    if _inputs_swap_needed(mode, s1, s2, axes=axes):
        in1, in2 = (in2, in1)
    return (in1, in2, axes)


def _multiply_add(a, b, c):
    # NumPy's vector complex product fuses the first multiply with the
    # addition. Recover the rounding errors with Dekker splitting and
    # Knuth TwoSum, then round the corrected sum.
    splitter = 2.0**27 + 1
    ax = splitter * a
    bx = splitter * b
    ah = ax - (ax - a)
    bh = bx - (bx - b)
    al = a - ah
    bl = b - bh
    p = a * b
    err = (((ah * bh - p) + ah * bl) + al * bh) + al * bl
    total = p + c
    z = total - p
    return total + (err + ((p - (total - z)) + (c - z)))


def _spectrum_product(x, y):
    if x.dtype != np.complex128 or y.dtype != np.complex128:
        return x * y
    # The split requires finite operands and room for 27 more exponent bits.
    limit = np.finfo(float).max / (2.0**27 + 1)
    if not (np.all(abs(x) < limit) and np.all(abs(y) < limit)):
        return x * y
    out = np.empty(np.broadcast_shapes(x.shape, y.shape), dtype=np.complex128)
    out.real[...] = _multiply_add(x.real, y.real, -(x.imag * y.imag))
    out.imag[...] = _multiply_add(x.real, y.imag, x.imag * y.real)
    return out


def _freq_domain_conv(in1, in2, axes, shape, calc_fast_len=False):
    if not len(axes):
        return in1 * in2
    complex_result = _isdtype(in1.dtype, "complex floating") or _isdtype(in2.dtype, "complex floating")
    if calc_fast_len:
        fshape = [_fast_len(shape[a], not complex_result) for a in axes]
    else:
        fshape = shape
    if not complex_result:
        fft, ifft = (sp_fft.rfftn, sp_fft.irfftn)
    else:
        fft, ifft = (sp_fft.fftn, sp_fft.ifftn)
    if _isdtype(in1.dtype, "integral"):
        in1 = in1.astype(np.float64)
    if _isdtype(in2.dtype, "integral"):
        in2 = in2.astype(np.float64)
    sp1 = fft(in1, fshape, axes=axes)
    sp2 = fft(in2, fshape, axes=axes)
    ret = ifft(_spectrum_product(sp1, sp2), fshape, axes=axes)
    if calc_fast_len:
        fslice = tuple([slice(sz) for sz in shape])
        ret = ret[fslice]
    return ret


def _apply_conv_mode(ret, s1, s2, mode, axes):
    if mode == "full":
        return np.copy(ret)
    elif mode == "same":
        return np.copy(_centered(ret, s1))
    elif mode == "valid":
        shape_valid = [ret.shape[a] if a not in axes else s1[a] - s2[a] + 1 for a in range(ret.ndim)]
        return np.copy(_centered(ret, shape_valid))
    else:
        raise ValueError("acceptable mode flags are 'valid', 'same', or 'full'")


def fftconvolve(in1, in2, mode="full", axes=None):
    """Convolve two N-dimensional arrays using FFT."""
    in1 = np.asarray(in1)
    in2 = np.asarray(in2)
    if in1.ndim == in2.ndim == 0:
        return in1 * in2
    elif in1.ndim != in2.ndim:
        raise ValueError("in1 and in2 should have the same dimensionality")
    elif np.size(in1) == 0 or np.size(in2) == 0:
        return np.asarray([])
    in1, in2, axes = _init_freq_conv_axes(in1, in2, mode, axes, sorted_axes=False)
    s1 = in1.shape
    s2 = in2.shape
    shape = [max((s1[i], s2[i])) if i not in axes else s1[i] + s2[i] - 1 for i in range(in1.ndim)]
    ret = _freq_domain_conv(in1, in2, axes, shape, calc_fast_len=True)
    return _apply_conv_mode(ret, s1, s2, mode, axes)


def _calc_oa_lens(s1, s2):
    fallback = (s1 + s2 - 1, None, s1, s2)
    if s1 == s2 or s1 == 1 or s2 == 1:
        return fallback
    if s2 > s1:
        s1, s2 = (s2, s1)
        swapped = True
    else:
        swapped = False
    if s2 >= s1 / 2:
        return fallback
    overlap = s2 - 1
    # Solve w exp(w) = -1/(2e overlap) on Lambert W's lower branch.
    c = math.log(2 * math.e * overlap)
    w = c
    while True:
        nxt = c + math.log(w)
        if nxt == w:
            break
        w = nxt
    opt_size = overlap * w
    block_size = _fast_len(math.ceil(opt_size))
    if block_size >= s1:
        return fallback
    if not swapped:
        in1_step = block_size - s2 + 1
        in2_step = s2
    else:
        in1_step = s2
        in2_step = block_size - s2 + 1
    return (block_size, overlap, in1_step, in2_step)


def _split(x, indices_or_sections, axis):
    Ntotal = x.shape[axis]
    Nsections = len(indices_or_sections) + 1
    div_points = [0] + list(indices_or_sections) + [Ntotal]
    sub_arys = []
    sary = np.swapaxes(x, axis, 0)
    for i in range(Nsections):
        st = div_points[i]
        end = div_points[i + 1]
        sub_arys.append(np.swapaxes(sary[st:end, ...], axis, 0))
    return sub_arys


def oaconvolve(in1, in2, mode="full", axes=None):
    """Convolve two N-dimensional arrays using the overlap-add method."""
    in1 = np.asarray(in1)
    in2 = np.asarray(in2)
    if in1.ndim == in2.ndim == 0:
        return in1 * in2
    elif in1.ndim != in2.ndim:
        raise ValueError("in1 and in2 should have the same dimensionality")
    elif in1.size == 0 or in2.size == 0:
        return np.asarray([])
    elif in1.shape == in2.shape:
        return fftconvolve(in1, in2, mode=mode, axes=axes)
    in1, in2, axes = _init_freq_conv_axes(in1, in2, mode, axes, sorted_axes=True)
    s1 = in1.shape
    s2 = in2.shape
    if not axes:
        ret = in1 * in2
        return _apply_conv_mode(ret, s1, s2, mode, axes)
    shape_final = [None if i not in axes else s1[i] + s2[i] - 1 for i in range(in1.ndim)]
    optimal_sizes = (
        (-1, -1, s1[i], s2[i]) if i not in axes else _calc_oa_lens(s1[i], s2[i]) for i in range(in1.ndim)
    )
    block_size, overlaps, in1_step, in2_step = zip(*optimal_sizes)
    if in1_step == s1 and in2_step == s2:
        return fftconvolve(in1, in2, mode=mode, axes=axes)
    nsteps1 = []
    nsteps2 = []
    pad_size1 = []
    pad_size2 = []
    for i in range(in1.ndim):
        if i not in axes:
            pad_size1 += [(0, 0)]
            pad_size2 += [(0, 0)]
            continue
        if s1[i] > in1_step[i]:
            curnstep1 = math.ceil((s1[i] + 1) / in1_step[i])
            if (block_size[i] - overlaps[i]) * curnstep1 < shape_final[i]:
                curnstep1 += 1
            curpad1 = curnstep1 * in1_step[i] - s1[i]
        else:
            curnstep1 = 1
            curpad1 = 0
        if s2[i] > in2_step[i]:
            curnstep2 = math.ceil((s2[i] + 1) / in2_step[i])
            if (block_size[i] - overlaps[i]) * curnstep2 < shape_final[i]:
                curnstep2 += 1
            curpad2 = curnstep2 * in2_step[i] - s2[i]
        else:
            curnstep2 = 1
            curpad2 = 0
        nsteps1 += [curnstep1]
        nsteps2 += [curnstep2]
        pad_size1 += [(0, curpad1)]
        pad_size2 += [(0, curpad2)]
    if not all((curpad == (0, 0) for curpad in pad_size1)):
        in1 = np.pad(in1, pad_size1, mode="constant", constant_values=0)
    if not all((curpad == (0, 0) for curpad in pad_size2)):
        in2 = np.pad(in2, pad_size2, mode="constant", constant_values=0)
    split_axes = [iax + i for i, iax in enumerate(axes)]
    fft_axes = [iax + 1 for iax in split_axes]
    reshape_size1 = list(in1_step)
    reshape_size2 = list(in2_step)
    for i, iax in enumerate(split_axes):
        reshape_size1.insert(iax, nsteps1[i])
        reshape_size2.insert(iax, nsteps2[i])
    in1 = np.reshape(in1, tuple(reshape_size1))
    in2 = np.reshape(in2, tuple(reshape_size2))
    fft_shape = [block_size[i] for i in axes]
    ret = _freq_domain_conv(in1, in2, fft_axes, fft_shape, calc_fast_len=False)
    for ax, ax_fft, ax_split in zip(axes, fft_axes, split_axes):
        overlap = overlaps[ax]
        if overlap is None:
            continue
        ret, overpart = _split(ret, [-overlap], ax_fft)
        overpart = _split(overpart, [-1], ax_split)[0]
        overlap_slice = [slice(None)] * ret.ndim
        overlap_slice[ax_fft] = slice(0, overlap)
        overlap_slice[ax_split] = slice(1, None)
        ret[tuple(overlap_slice)] += overpart
    shape_ret = [
        ret.shape[i] if i not in fft_axes else ret.shape[i] * ret.shape[i - 1]
        for i in range(ret.ndim)
        if i not in split_axes
    ]
    ret = np.reshape(ret, tuple(shape_ret))
    slice_final = tuple([slice(islice) for islice in shape_final])
    ret = ret[slice_final]
    return _apply_conv_mode(ret, s1, s2, mode, axes)


def _numeric_arrays(arrays, kinds="buifc"):
    if type(arrays) is np.ndarray:
        return arrays.dtype.kind in kinds
    for array_ in arrays:
        if array_.dtype.kind not in kinds:
            return False
    return True


def _conv_ops(x_shape, h_shape, mode):
    if mode == "full":
        out_shape = [n + k - 1 for n, k in zip(x_shape, h_shape)]
    elif mode == "valid":
        out_shape = [abs(n - k) + 1 for n, k in zip(x_shape, h_shape)]
    elif mode == "same":
        out_shape = x_shape
    else:
        raise ValueError(f"Acceptable mode flags are 'valid', 'same', or 'full', not mode={mode}")
    s1, s2 = (x_shape, h_shape)
    if len(x_shape) == 1:
        s1, s2 = (s1[0], s2[0])
        if mode == "full":
            direct_ops = s1 * s2
        elif mode == "valid":
            direct_ops = (s2 - s1 + 1) * s1 if s2 >= s1 else (s1 - s2 + 1) * s2
        elif mode == "same":
            direct_ops = s1 * s2 if s1 < s2 else s1 * s2 - s2 // 2 * ((s2 + 1) // 2)
    elif mode == "full":
        direct_ops = min(_prod(s1), _prod(s2)) * _prod(out_shape)
    elif mode == "valid":
        direct_ops = min(_prod(s1), _prod(s2)) * _prod(out_shape)
    elif mode == "same":
        direct_ops = _prod(s1) * _prod(s2)
    full_out_shape = [n + k - 1 for n, k in zip(x_shape, h_shape)]
    N = _prod(full_out_shape)
    fft_ops = 3 * N * np.log(N)
    return (fft_ops, direct_ops)


def _fftconv_faster(x, h, mode):
    fft_ops, direct_ops = _conv_ops(x.shape, h.shape, mode)
    offset = -0.001 if x.ndim == 1 else -0.0001
    constants = (
        {
            "valid": (1.89095737e-09, 2.1364985e-10, offset),
            "full": (1.764907e-09, 2.1414831e-10, offset),
            "same": (3.2646654e-09, 2.8478277e-10, offset)
            if h.size <= x.size
            else (3.21635404e-09, 1.1773253e-08, -1e-05),
        }
        if x.ndim == 1
        else {
            "valid": (1.85927e-09, 2.11242e-08, offset),
            "full": (1.99817e-09, 1.66174e-08, offset),
            "same": (2.04735e-09, 1.55367e-08, offset),
        }
    )
    O_fft, O_direct, O_offset = constants[mode]
    return O_fft * fft_ops < O_direct * direct_ops + O_offset


def _reverse_and_conj(x):
    x_rev = np.flip(x)
    if _isdtype(x.dtype, "complex floating"):
        return np.conj(x_rev)
    else:
        return x_rev


def _np_conv_ok(volume, kernel, mode):
    if volume.ndim == kernel.ndim == 1:
        if mode in ("full", "valid"):
            return True
        elif mode == "same":
            return np.size(volume) >= np.size(kernel)
    else:
        return False


def choose_conv_method(in1, in2, mode="full", measure=False):
    """Find the fastest convolution/correlation method."""
    volume = np.asarray(in1)
    kernel = np.asarray(in2)
    if measure:
        _unsupported("choose_conv_method(measure=True)")
    if any([_numeric_arrays([x], kinds="ui") for x in [volume, kernel]]):
        max_value = int(np.max(np.abs(volume))) * int(np.max(np.abs(kernel)))
        max_value *= int(min(np.size(volume), np.size(kernel)))
        if max_value > 2**52 - 1:
            return "direct"
    if _numeric_arrays([volume, kernel], kinds="b"):
        return "direct"
    if _numeric_arrays([volume, kernel]):
        if _fftconv_faster(volume, kernel, mode):
            return "fft"
    return "direct"


def convolve(in1, in2, mode="full", method="auto"):
    """Convolve two N-dimensional arrays."""
    volume = np.asarray(in1)
    kernel = np.asarray(in2)
    if volume.ndim == kernel.ndim == 0:
        return volume * kernel
    elif volume.ndim != kernel.ndim:
        raise ValueError("volume and kernel should have the same dimensionality")
    if _inputs_swap_needed(mode, volume.shape, kernel.shape):
        volume, kernel = (kernel, volume)
    if method == "auto":
        method = choose_conv_method(volume, kernel, mode=mode)
    if method == "fft":
        out = fftconvolve(volume, kernel, mode=mode)
        result_type = np.result_type(volume, kernel)
        if _isdtype(result_type, ("bool", "integral")):
            # (booleans too: SciPy 1.18.1 rounds integers only, and the
            # rounding error of a transform that should be 0 casts to True)
            out = np.round(out)
        if not np.isfinite(np.reshape(out, (-1,))[0]):
            warnings.warn(
                "Use of fft convolution on input with NAN or inf results in NAN or inf output. Consider using method='direct' instead.",
                category=RuntimeWarning,
                stacklevel=2,
            )
        return out.astype(result_type)
    elif method == "direct":
        if _np_conv_ok(volume, kernel, mode):
            a_volume = np.asarray(volume)
            a_kernel = np.asarray(kernel)
            out = np.convolve(a_volume, a_kernel, mode)
            return np.asarray(out)
        return correlate(volume, _reverse_and_conj(kernel), mode, "direct")
    else:
        raise ValueError("Acceptable method flags are 'auto', 'direct', or 'fft'.")


def medfilt(volume, kernel_size=None):
    """Perform a median filter on an N-dimensional array."""
    volume = np.asarray(volume)
    if volume.ndim == 0:
        volume = _atleast(volume, ndim=1)
    if not (_isdtype(volume.dtype, "integral") or volume.dtype in [np.float32, np.float64]):
        raise ValueError(f"dtype={volume.dtype} is not supported by medfilt")
    if kernel_size is None:
        kernel_size = [3] * volume.ndim
    kernel_size = np.asarray(kernel_size)
    if kernel_size.shape == ():
        kernel_size = np.repeat(kernel_size, volume.ndim)
    for k in range(volume.ndim):
        if kernel_size[k] % 2 != 1:
            raise ValueError("Each element of kernel_size should be odd.")
    if any((k > s for k, s in zip(kernel_size, volume.shape))):
        warnings.warn("kernel_size exceeds volume extent: the volume will be zero-padded.", stacklevel=2)
    boolean = kernel_size.dtype.kind == "b"
    sizes = () if boolean else tuple(map(operator.index, kernel_size))
    if len(kernel_size) != volume.ndim:
        raise RuntimeError("sequence argument must have length equal to input rank")
    if boolean:
        raise TypeError("an integer is required")
    if any(k < 0 for k in sizes):
        raise ValueError("negative dimensions are not allowed")
    sliding = volume.ndim == 1 and volume.size and sizes[0] > 1
    if sliding:
        # (the padded copy, the result, and the kernel's two index arrays and its window of doubles)
        _admit_work((2 * volume.size + sizes[0]) * volume.itemsize + 16 * sizes[0], "scipy.signal.medfilt")
    padded = np.pad(volume, [(k // 2, k // 2) for k in sizes])
    if sliding:
        return _running_median(padded, sizes[0])  # (padded: a dense copy)
    out = np.empty_like(volume)
    select = None
    if volume.dtype.kind == "f" and np.isnan(volume).any():
        # A NaN takes its place in the window as in SciPy's rank filter; it does not make the whole window NaN.
        from scipy.ndimage import _select as select
    for i in _indices(volume.shape):
        region = padded[tuple(slice(j, j + k) for j, k in zip(i, sizes))]
        if select is not None and np.isnan(region).any():
            out[i] = select(region.ravel().tolist(), region.size // 2)
        else:
            out[i] = np.median(region)
    return out


def _native(a):
    """a in this machine's byte order, as SciPy's compiled filters give their results."""
    return a if a.dtype.isnative else a.astype(a.dtype.newbyteorder("="))


def medfilt2d(input, kernel_size=3):
    """The median of the kernel_size (one odd number, or rows and columns) values around each one of a 2-D array, with zeros
    outside it."""
    image = _native(np.asarray(input))
    if image.dtype.type not in (np.uint8, np.float32, np.float64):
        return medfilt(image, kernel_size)
    sizes = np.asarray(3 if kernel_size is None else kernel_size)
    if sizes.shape == ():
        sizes = np.repeat(sizes, 2)
    if any(size % 2 != 1 for size in sizes):
        raise ValueError("Each element of kernel_size should be odd.")
    if image.ndim != 2:
        raise ValueError(f"object {'of too small depth' if image.ndim < 2 else 'too deep'} for desired array")
    from scipy.ndimage import rank_filter
    rows, columns = map(operator.index, sizes)
    return rank_filter(image, rows * columns // 2, size=(rows, columns), mode="constant")


def order_filter(a, domain, rank):
    """The value of the given rank, 0 for the least, among those around each one of a that lie where domain isn't 0.  The
    domain has an odd number of places in each direction, and outside a there are zeros."""
    domain = np.asarray(domain)
    if any(size % 2 != 1 for size in domain.shape):
        raise ValueError("Each dimension of domain argument should have an odd number of elements.")
    a = np.asarray(a)
    if not (_isdtype(a.dtype, "integral") or a.dtype in (np.float32, np.float64)):
        raise ValueError(f"dtype={a.dtype} is not supported by order_filter")
    a = _native(a)
    if not a.size and domain.ndim == a.ndim and -np.count_nonzero(domain) <= rank < np.count_nonzero(domain):
        return a.copy()
    from scipy.ndimage import rank_filter
    return rank_filter(a, rank, footprint=domain, mode="constant")


def wiener(im, mysize=None, noise=None):
    """Perform a Wiener filter on an N-dimensional array."""
    im = np.asarray(im)
    if mysize is None:
        mysize = [3] * im.ndim
    mysize_arr = np.asarray(mysize)
    if mysize_arr.shape == ():
        mysize = [mysize] * im.ndim
    size = math.prod(mysize)
    lMean = correlate(im, np.ones(mysize), "same")
    lsize = float(size)
    lMean = lMean / lsize
    lVar = correlate(im**2, np.ones(mysize), "same") / lsize - lMean**2
    if noise is None:
        noise = np.mean(np.reshape(lVar, (-1,)), axis=0)
    res = im - lMean
    res *= 1 - noise / lVar
    res += lMean
    out = np.where(lVar < noise, lMean, res)
    return out


def convolve2d(in1, in2, mode="full", boundary="fill", fillvalue=0):
    """Convolve two 2-dimensional arrays."""
    in1 = np.asarray(in1)
    in2 = np.asarray(in2)
    if not in1.ndim == in2.ndim == 2:
        raise ValueError("convolve2d inputs must both be 2-D arrays")
    if _inputs_swap_needed(mode, in1.shape, in2.shape):
        in1, in2 = (in2, in1)
    _valfrommode(mode)
    bval = _bvalfromboundary(boundary)
    out = _direct(in1, in2, mode, True, bval, fillvalue, True)
    return np.asarray(out)


def correlate2d(in1, in2, mode="full", boundary="fill", fillvalue=0):
    """Cross-correlate two 2-dimensional arrays."""
    in1 = np.asarray(in1)
    in2 = np.asarray(in2)
    if not in1.ndim == in2.ndim == 2:
        raise ValueError("correlate2d inputs must both be 2-D arrays")
    swapped_inputs = _inputs_swap_needed(mode, in1.shape, in2.shape)
    if swapped_inputs:
        in1, in2 = (in2, in1)
    _valfrommode(mode)
    bval = _bvalfromboundary(boundary)
    out = _direct(in1, in2.conj(), mode, False, bval, fillvalue, True)
    if swapped_inputs:
        out = out[::-1, ::-1]
    return np.asarray(out)


def lfilter(b, a, x, axis=-1, zi=None):
    """Filter data along one-dimension with an IIR or FIR filter."""
    b = np.atleast_1d(b)
    a = np.atleast_1d(a)
    x = np.asarray(x)
    if zi is not None:
        zi = np.asarray(zi)
    if not (b.ndim == 1 and np.size(b) > 0):
        raise ValueError(f"Parameter b is not a non-empty 1d array, since b.shape={b.shape!r}!")
    if not (a.ndim == 1 and np.size(a) > 0):
        raise ValueError(f"Parameter a is not a non-empty 1d array, since a.shape={a.shape!r}!")
    fir = len(a) == 1
    n = max(len(a), len(b)) - 1
    if fir:
        x = _validate_x(x)
        if zi is not None:
            if zi.ndim != x.ndim:
                raise ValueError(
                    f"Dimensions of parameters x and zi must match, but x.ndim={x.ndim}, zi.ndim={zi.ndim}!"
                )
            _index_check(axis, "list")
            list(x.shape)[axis] = n
    else:
        axis = _int_axis(axis, "signed integer is greater than maximum", "signed integer is less than minimum")
        if not -x.ndim <= axis < x.ndim:
            raise ValueError("selected axis is out of range")
    dtype = np.result_type(b, a, x) if zi is None else np.result_type(b, a, x, zi)
    if dtype.char not in "fdgFDG":
        if fir:
            raise NotImplementedError(
                f"Parameter's dtypes produced result type '{dtype}', which is not supported!"
            )
        raise NotImplementedError(f"input type '{dtype}' not supported\n")
    if fir:
        axis = _numpy_axis(axis, x.ndim)
    elif a[0] == 0:
        raise ValueError("BUG: filter coefficient a[0] == 0 not supported yet")
    b = np.pad(b.astype(dtype) / a[0], (0, n + 1 - len(b)))
    a = np.pad(a.astype(dtype) / a[0], (0, n + 1 - len(a)))
    shape = list(x.shape)
    shape[axis] = n
    if zi is not None:
        if zi.ndim < x.ndim:
            raise ValueError("object of too small depth for desired array")
        if zi.ndim > x.ndim:
            raise ValueError("object too deep for desired array")
        if zi.shape[axis] != n or any(i != 1 and i != j for i, j in zip(zi.shape, shape)):
            expected, found = tuple(shape), zi.shape
            if fir:
                raise ValueError(f"Unexpected shape for parameter zi: expected {expected}, found {found}.")
            if x.ndim > 1:
                expected, found = (",".join(map(str, s)) for s in (expected, found))
                raise ValueError(f"Unexpected shape for zi:  expected ({expected}), found ({found}).")
            raise ValueError(f"Unexpected shape for zi: expected {expected}, found {found}.")
        zi = np.broadcast_to(zi, tuple(shape))
    last = axis % x.ndim == x.ndim - 1
    # (dense copies with the axis last, filtered in place, and the results' own copies: C-ordered as SciPy's; an FIR
    # filter's rows are convolved one at a time, their results left as views, as apply_along_axis leaves them)
    held = x.size + math.prod(shape)
    held += 4 * (x.shape[axis] + n + 1) if fir else 0 if last else held
    _admit_work((held + 4 * (n + 1)) * dtype.itemsize, "scipy.signal.lfilter")
    state = np.zeros(shape[:axis % x.ndim] + shape[axis % x.ndim + 1:] + [n], dtype)
    if zi is not None:
        state[...] = np.moveaxis(zi, axis, -1)
    x = np.array(np.moveaxis(x, axis, -1), dtype=dtype, order="C")
    if fir and not x.size:
        if 0 in x.shape[:-1]:
            raise ValueError("Cannot apply_along_axis when any iteration dimensions are 0")
        raise ValueError("v cannot be empty")
    if not fir:
        _lfilter(b, a, x, state)
    for index in _indices(x.shape[:-1]) if fir else ():
        z = state[index]
        row = x[index]
        full = np.convolve(b, row)
        if zi is not None:
            full[:n] += z
            z[:] = full[len(row) :]
        row[:] = full[: len(row)]
    y = np.moveaxis(x, -1, axis)
    if fir:
        return y if zi is None else (y, np.moveaxis(state, -1, axis))
    y = np.ascontiguousarray(y)
    return y if zi is None else (y, np.ascontiguousarray(np.moveaxis(state, -1, axis)))


def deconvolve(signal, divisor):
    """The quotient and the remainder of the division of polynomials, highest power first: signal is
    convolve(divisor, quotient) + remainder."""
    num, den = np.atleast_1d(signal), np.atleast_1d(divisor)
    for name, given in ("signal", num), ("divisor", den):
        if given.ndim != 1 or not given.size:
            raise ValueError(f"Parameter {name} must be non-empty 1d array, but its shape is {given.shape}!")
    more = len(num) - len(den)
    if more < 0:
        return [], num  # (SciPy's empty quotient is a list)
    impulse = np.zeros(more + 1)
    impulse[0] = 1
    quotient = lfilter(num, den, impulse)
    return quotient, num - convolve(den, quotient, mode="full")


def vectorstrength(events, period):
    """How well the times `events` keep to a period, from 0 (not at all) to 1, and the phase in radians at which they come.  For
    an array of periods each result is an array."""
    events, period = np.asarray(events), np.asarray(period)
    if events.ndim > 1:
        raise ValueError("events cannot have dimensions more than 1")
    if period.ndim > 1:
        raise ValueError("period cannot have dimensions more than 1")
    if np.any(period <= 0):
        raise ValueError("periods must be positive")
    turns = np.atleast_1d(events).astype(np.float64) / np.atleast_1d(period).astype(np.float64)[:, None]
    mean = np.mean(np.exp(2j * np.pi * turns), axis=1)
    strength, phase = np.abs(mean), np.angle(mean)
    return (strength, phase) if period.ndim else (strength[0], phase[0])


def lfiltic(b, a, y, x=None):
    """Construct initial conditions for lfilter given input and output vectors."""
    a = _atleast(np.asarray(a), ndim=1)
    b = _atleast(np.asarray(b), ndim=1)
    if a.ndim > 1:
        raise ValueError("Filter coefficients `a` must be 1-D.")
    if b.ndim > 1:
        raise ValueError("Filter coefficients `b` must be 1-D.")
    N = a.shape[0] - 1
    M = b.shape[0] - 1
    K = max(M, N)
    y = np.asarray(y)
    if N < 0:
        raise ValueError("There must be at least one `a` coefficient.")
    if x is None:
        result_type = np.result_type(b, a, y)
        if _isdtype(result_type, ("bool", "integral")):
            result_type = np.float64
        x = np.zeros(M, dtype=result_type)
    else:
        x = np.asarray(x)
        result_type = np.result_type(b, a, y, x)
        if _isdtype(result_type, ("bool", "integral")):
            result_type = np.float64
        x = x.astype(result_type)
        L = np.size(x)
        if L < M:
            x = np.concatenate((x, np.zeros(M - L)))
    y = y.astype(result_type)
    zi = np.zeros(K, dtype=result_type)
    L = np.size(y)
    if L < N:
        y = np.concatenate((y, np.zeros(N - L)))
    for m in range(M):
        zi[m] = np.sum(b[m + 1 :] * x[: M - m], axis=0)
    for m in range(N):
        zi[m] -= np.sum(a[m + 1 :] * y[: N - m], axis=0)
    if a[0] != 1.0:
        if a[0] == 0.0:
            raise ValueError("First `a` filter coefficient must be non-zero.")
        zi /= a[0]
    return zi


def hilbert(x, N=None, axis=-1):
    """FFT-based computation of the analytic signal."""
    x = np.asarray(x)
    if _isdtype(x.dtype, "complex floating"):
        raise ValueError("x must be real.")
    if N is None:
        N = _axis_len(x, axis)
    if N <= 0:
        raise ValueError("N must be positive.")
    _axis_len(x, axis)
    axis = int(operator.index(axis))
    Xf = _fft(x, N, axis=axis)
    Xf = np.moveaxis(Xf, axis, -1)
    if N % 2 == 0:
        Xf[..., 1 : N // 2] *= 2.0
        Xf[..., N // 2 + 1 : N] = 0.0
    else:
        Xf[..., 1 : (N + 1) // 2] *= 2.0
        Xf[..., (N + 1) // 2 : N] = 0.0
    Xf = np.moveaxis(Xf, -1, axis)
    x = sp_fft.ifft(Xf, axis=axis)
    return x


def resample(x, num, t=None, axis=0, window=None, domain="time"):
    """Resample `x` to `num` samples using the Fourier method along the given `axis`."""
    if domain not in ("time", "freq"):
        raise ValueError(f"Parameter domain={domain!r} not in ('time', 'freq')!")
    x = np.asarray(x)
    if x.ndim > 1:
        x = np.moveaxis(x, axis, -1)
    n_x = x.shape[-1]
    s_fac = n_x / num
    m = min(num, n_x)
    m2 = m // 2 + 1
    if window is None:
        W = None
    elif callable(window):
        W = window(sp_fft.fftfreq(n_x))
    elif hasattr(window, "shape"):
        if window.shape != (n_x,):
            raise ValueError(
                f"window.shape={window.shape!r} != ({n_x},), i.e., window length "
                + "is not equal to number of frequency bins!"
            )
        W = np.asarray(window, copy=True)
    else:
        W = sp_fft.fftshift(get_window(window, n_x))
        W = W.astype(np.float64)
    if domain == "time" and n_x == 0:
        raise ValueError("invalid number of data points (0) specified")
    if domain == "time" and (not _isdtype(x.dtype, "complex floating")):
        X = sp_fft.rfft(x)
        if W is not None:
            n_X = X.shape[-1]
            W[1:n_X] += np.flip(W[-n_X + 1 :])
            W[1:n_X] /= 2
            X *= W[:n_X]
        X = X[..., :m2]
        if m % 2 == 0 and num != n_x:
            X[..., m // 2] *= 2 if num < n_x else 0.5
        x_r = sp_fft.irfft(X / s_fac, n=num)
    else:
        X = sp_fft.fft(x) if domain == "time" else x
        if W is not None:
            X = X * W
        Y = np.zeros(X.shape[:-1] + (num,), dtype=X.dtype)
        Y[..., :m2] = X[..., :m2]
        if m2 < m:
            Y[..., m2 - m :] = X[..., m2 - m :]
        if m % 2 == 0:
            if num < n_x:
                Y[..., -m // 2] += X[..., -m // 2]
            elif n_x < num:
                Y[..., m // 2] /= 2
                Y[..., num - m // 2] = Y[..., m // 2]
        x_r = sp_fft.ifft(Y / s_fac, n=num)
    if x_r.ndim > 1:
        x_r = np.moveaxis(x_r, -1, axis)
    if t is not None:
        return (x_r, t[0] + (t[1] - t[0]) * s_fac * np.arange(num))
    return x_r


def resample_poly(x, up, down, axis=0, window=("kaiser", 5.0), padtype="constant", cval=None):
    """Resample `x` along the given axis using polyphase filtering."""
    x = np.asarray(x)
    if up != int(up):
        raise ValueError("up must be an integer")
    if down != int(down):
        raise ValueError("down must be an integer")
    up = int(up)
    down = int(down)
    if up < 1 or down < 1:
        raise ValueError("up and down must be >= 1")
    if cval is not None and padtype != "constant":
        raise ValueError("cval has no effect when padtype is ", padtype)
    g_ = math.gcd(up, down)
    up //= g_
    down //= g_
    if up == down == 1:
        return np.asarray(x, copy=True)
    n_in = _axis_len(x, axis)
    n_out = n_in * up
    n_out = n_out // down + bool(n_out % down)
    if not isinstance(axis, bool):
        axis % x.ndim  # (as upfirdn's axis: an object with __index__ alone is refused)
        axis = operator.index(axis)
    if isinstance(window, list) or isinstance(window, np.ndarray):
        window = np.asarray(window, copy=True)
        if window.ndim > 1:
            raise ValueError("window must be 1-D")
        half_len = (np.size(window) - 1) // 2
        h = window
    else:
        max_rate = max(up, down)
        f_c = 1.0 / max_rate
        half_len = 10 * max_rate
        if _isdtype(x.dtype, ("real floating", "complex floating")):
            h = firwin(2 * half_len + 1, f_c, window=window)
            h = np.asarray(h, dtype=x.dtype)
        else:
            h = firwin(2 * half_len + 1, f_c, window=window)
            h = np.asarray(h)
    h *= up
    n_pre_pad = down - half_len % down
    n_post_pad = 0
    n_pre_remove = (half_len + n_pre_pad) // down
    while _output_len(h.shape[0] + n_pre_pad + n_post_pad, n_in, up, down) < n_out + n_pre_remove:
        n_post_pad += 1
    h = np.concatenate((np.zeros(n_pre_pad, dtype=h.dtype), h, np.zeros(n_post_pad, dtype=h.dtype)))
    n_pre_remove_end = n_pre_remove + n_out

    def _median(x, *args, **kwds):
        return np.asarray(np.median(np.asarray(x), *args, **kwds))

    funcs = {"mean": np.mean, "median": _median, "minimum": np.min, "maximum": np.max}
    upfirdn_kwargs = {"mode": "constant", "cval": 0}
    if padtype in funcs:
        background_values = funcs[padtype](x, axis=axis, keepdims=True)
    elif padtype in _upfirdn_modes:
        upfirdn_kwargs = {"mode": padtype}
        if padtype == "constant":
            if cval is None:
                cval = 0
            upfirdn_kwargs["cval"] = cval
        elif n_in == 0:
            # No sample to extend, and no output to keep either.
            upfirdn_kwargs = {"mode": "constant"}
    else:
        raise ValueError("padtype must be one of: maximum, mean, median, minimum, " + ", ".join(_upfirdn_modes))
    if padtype in funcs:
        x = x - background_values
    y = upfirdn(h, x, up, down, axis=axis, **upfirdn_kwargs)
    keep = [slice(None)] * x.ndim
    keep[axis] = slice(n_pre_remove, n_pre_remove_end)
    y_keep = y[tuple(keep)]
    if padtype in funcs:
        y_keep += background_values
    return y_keep


def detrend(data, axis=-1, type="linear", bp=0, overwrite_data=False):
    """Subtract a constant or a piecewise least-squares line along an axis."""
    if type not in ("linear", "l", "constant", "c"):
        raise ValueError("Trend type must be 'linear' or 'constant'.")
    data = np.asarray(data)
    if type in ("constant", "c"):
        if axis is not None and not isinstance(axis, (bool, tuple)):
            axis = _numpy_axis(axis, data.ndim)
        return data - np.mean(data, axis=axis, keepdims=True)
    from scipy.linalg import lstsq
    n = np.asarray(_axis_len(data, axis))
    breaks = np.unique(np.concatenate((np.atleast_1d(0), np.atleast_1d(bp), np.atleast_1d(n))))
    if np.any(breaks > n):
        raise ValueError("Breakpoints must be less than length of data along given axis.")
    axis = int(operator.index(axis + data.ndim if axis < 0 else axis))
    x = np.moveaxis(data, axis, 0)
    shape = x.shape
    x = x.reshape(len(x), -1)
    if x.dtype.kind not in "fc" or x.dtype.name == "float16":
        x = x.astype(float)
    elif not overwrite_data:
        x = x.copy()
    for start, stop in zip(breaks, breaks[1:]):
        # Solve for the line on (0, 1] for all series at once. The solver
        # checks finiteness before the write and scales large right sides.
        n = stop - start
        design = np.ones((n, 2), dtype=x.dtype)
        design[:, 0] = np.arange(1, n + 1, dtype=x.real.dtype) / n
        y = x[start:stop]
        if y.shape[1]:
            coef = lstsq(design, y)[0]
            y -= design @ coef
    return np.moveaxis(x.reshape(shape), 0, axis)


def lfilter_zi(b, a):
    """Construct initial conditions for `lfilter` for step response steady-state."""
    b, a = xp_promote(b, a, force_floating=True)
    b = _atleast(b, ndim=1)
    a = _atleast(a, ndim=1)
    if not b.ndim == a.ndim == 1:
        raise ValueError(
            "Numerator `b` and Denominator `a` must be 1-D arrays, "
            + f"but b.shape = {b.shape!r}, a.shape = {a.shape!r}!"
        )
    if a[0] == 0:
        raise ValueError("First coefficient of parameter `a` must be non-zero!")
    if a[0] != 1:
        b, a = (b / a[0], a / a[0])
    if (sum_a := np.sum(a)) == 0:
        raise ValueError("Filter not stable due to sum(a) == 0, i.e., " + "having a pole at z = 1!")
    y_inf = np.sum(b) / sum_a
    n_a, n_b = (a.shape[0], b.shape[0])
    n = max(n_a, n_b)
    b = np.pad(b, (0, n - n_b))
    a = np.pad(a, (0, n - n_a))
    return np.flip(np.cumsum(np.flip(b - y_inf * a)))[1:]


def sosfilt_zi(sos):
    """Construct initial conditions for sosfilt for step response steady-state."""
    sos = np.asarray(sos)
    if sos.ndim != 2 or sos.shape[1] != 6:
        raise ValueError("sos must be shape (n_sections, 6)")
    if _isdtype(sos.dtype, ("integral", "bool")):
        sos = sos.astype(np.float64)
    n_sections = sos.shape[0]
    zi = np.empty((n_sections, 2), dtype=sos.dtype)
    scale = 1.0
    for section in range(n_sections):
        b = sos[section, :3]
        a = sos[section, 3:]
        zi[section, ...] = scale * lfilter_zi(b, a)
        scale *= np.sum(b) / np.sum(a)
    return zi


def filtfilt(b, a, x, axis=-1, padtype="odd", padlen=None, method="pad", irlen=None):
    """Apply a digital filter forward and backward to a signal."""
    b = np.atleast_1d(np.asarray(b))
    a = np.atleast_1d(np.asarray(a))
    x = np.asarray(x)
    if method not in ["pad", "gust"]:
        raise ValueError("method must be 'pad' or 'gust'.")
    if method == "gust":
        _unsupported("filtfilt(method=gust)")
    edge, ext = _validate_pad(padtype, padlen, x, axis, ntaps=max(len(a), len(b)))
    zi = lfilter_zi(b, a)
    zi_shape = [1] * x.ndim
    zi_shape[axis] = zi.size
    zi = np.reshape(zi, zi_shape)
    x0 = axis_slice(ext, stop=1, axis=axis)
    y, zf = lfilter(b, a, ext, axis=axis, zi=zi * x0)
    y0 = axis_slice(y, start=-1, axis=axis)
    y, zf = lfilter(b, a, axis_reverse(y, axis=axis), axis=axis, zi=zi * y0)
    y = axis_reverse(y, axis=axis)
    if edge > 0:
        y = axis_slice(y, start=edge, stop=-edge, axis=axis)
    return np.asarray(y)


def _validate_pad(padtype, padlen, x, axis, ntaps):
    if padtype not in ["even", "odd", "constant", None]:
        raise ValueError(
            f"Unknown value '{padtype}' given to padtype. padtype must be 'even', 'odd', 'constant', or None."
        )
    if padtype is None:
        padlen = 0
    if padlen is None:
        edge = ntaps * 3
    else:
        edge = padlen
    if _axis_len(x, axis) <= edge:
        raise ValueError(f"The length of the input vector x must be greater than padlen, which is {edge}.")
    if padtype is not None and edge > 0:
        if padtype == "even":
            ext = even_ext(x, edge, axis=axis)
        elif padtype == "odd":
            ext = odd_ext(x, edge, axis=axis)
        else:
            ext = const_ext(x, edge, axis=axis)
    else:
        ext = x
    return (edge, ext)


def _validate_x(x):
    x = np.asarray(x)
    if x.ndim == 0:
        raise ValueError("x must be at least 1-D")
    return x


def sosfilt(sos, x, axis=-1, zi=None):
    """Filter data along one dimension using cascaded second-order sections."""
    x = _validate_x(x)
    sos, n_sections = _validate_sos(sos)
    _index_check(axis, "list")
    x_zi_shape = list(x.shape)
    x_zi_shape[axis] = 2
    x_zi_shape = tuple([n_sections] + x_zi_shape)
    inputs = [sos, x]
    if zi is not None:
        inputs.append(np.asarray(zi))
    dtype = np.result_type(*inputs)
    if dtype.char not in "fdgFDGO":
        raise NotImplementedError(f"input type '{dtype}' not supported")
    if zi is not None:
        zi = np.asarray(zi)
        if zi.shape != x_zi_shape:
            raise ValueError(
                f"Invalid zi shape. With axis={axis!r}, an input with shape {x.shape!r}, and an sos array with {n_sections} sections, zi must have shape {x_zi_shape!r}, got {zi.shape!r}."
            )
        return_zi = True
    else:
        return_zi = False
    if dtype.kind == "O":
        raise TypeError("No matching signature found")
    # (dense copies: the signal, the states as made and with their axes last, the sections)
    _admit_work((x.size + 2 * _prod(x_zi_shape) + sos.size) * dtype.itemsize, "scipy.signal.sosfilt")
    zi = np.zeros(x_zi_shape, dtype=dtype) if zi is None else np.array(zi, dtype)
    axis = axis % x.ndim
    x = np.array(np.moveaxis(x, axis, -1), dtype, order="C")
    zi = np.moveaxis(zi, (0, axis + 1), (-2, -1))
    x_shape, zi_shape = (x.shape, zi.shape)
    x = np.reshape(x, (-1, x.shape[-1]))
    zi = np.ascontiguousarray(np.reshape(zi, (-1, n_sections, 2)))
    _sosfilt(np.array(sos, dtype, order="C"), x, zi)
    x = x.reshape(x_shape)
    x = np.moveaxis(x, -1, axis)
    if return_zi:
        zi = zi.reshape(zi_shape)
        zi = np.moveaxis(zi, (-2, -1), (0, axis + 1))
        out = (np.asarray(x), np.asarray(zi))
    else:
        out = np.asarray(x)
    return out


def sosfiltfilt(sos, x, axis=-1, padtype="odd", padlen=None):
    """A forward-backward digital filter using cascaded second-order sections."""
    sos, n_sections = _validate_sos(sos)
    x = _validate_x(x)
    ntaps = 2 * n_sections + 1
    ntaps -= min((sos[:, 2] == 0).sum(), (sos[:, 5] == 0).sum())
    edge, ext = _validate_pad(padtype, padlen, x, axis, ntaps=ntaps)
    zi = sosfilt_zi(sos)
    zi_shape = [1] * x.ndim
    zi_shape[axis] = 2
    zi = zi.reshape([n_sections] + zi_shape)
    x_0 = axis_slice(ext, stop=1, axis=axis)
    y, zf = sosfilt(sos, ext, axis=axis, zi=zi * x_0)
    y_0 = axis_slice(y, start=-1, axis=axis)
    y, zf = sosfilt(sos, axis_reverse(y, axis=axis), axis=axis, zi=zi * y_0)
    y = axis_reverse(y, axis=axis)
    if edge > 0:
        y = axis_slice(y, start=edge, stop=-edge, axis=axis)
    return np.asarray(y)


def decimate(x, q, n=None, ftype="iir", axis=-1, zero_phase=True):
    """Downsample the signal after applying an anti-aliasing filter."""
    x = np.asarray(x)
    from ._systems import dlti

    q = operator.index(q)
    if n is not None:
        n = operator.index(n)
    result_type = x.dtype
    if not np.issubdtype(result_type, np.inexact) or result_type.type == np.float16:
        result_type = np.float64
    if ftype == "fir":
        if n is None:
            half_len = 10 * q
            n = 2 * half_len
        b, a = (firwin(n + 1, 1.0 / q, window="hamming"), 1.0)
        b = np.asarray(b, dtype=result_type)
        a = np.asarray(a, dtype=result_type)
    elif ftype == "iir":
        iir_use_sos = True
        if n is None:
            n = 8
        sos = cheby1(n, 0.05, 0.8 / q, output="sos")
        sos = np.asarray(sos, dtype=result_type)
    elif isinstance(ftype, dlti):
        system = ftype._as_zpk()
        if system.poles.shape[0] == 0:
            system = ftype._as_tf()
            b, a = (system.num, system.den)
            ftype = "fir"
        elif np.any(system.poles.imag != 0) or np.any(system.zeros.imag != 0) or np.imag(system.gain) != 0:
            iir_use_sos = False
            system = ftype._as_tf()
            b, a = (system.num, system.den)
        else:
            iir_use_sos = True
            sos = zpk2sos(system.zeros, system.poles, system.gain)
            sos = np.asarray(sos, dtype=result_type)
    else:
        raise ValueError("invalid ftype")
    sl = [slice(None)] * x.ndim
    if ftype == "fir":
        b = b / a
        if zero_phase:
            y = resample_poly(x, 1, q, axis=axis, window=b)
        else:
            n_out = _axis_len(x, axis) // q + bool(x.shape[axis] % q)
            y = upfirdn(b, x, up=1, down=q, axis=axis)
            sl[axis] = slice(None, n_out, None)
    else:
        if zero_phase:
            if iir_use_sos:
                y = sosfiltfilt(sos, x, axis=axis)
            else:
                y = filtfilt(b, a, x, axis=axis)
        elif iir_use_sos:
            y = sosfilt(sos, x, axis=axis)
        else:
            y = lfilter(b, a, x, axis=axis)
        sl[axis] = slice(None, None, q)
    return y[tuple(sl)]


def savgol_coeffs(window_length, polyorder, deriv=0, delta=1.0, pos=None, use="conv", *, xp=None, device=None):
    """Compute the coefficients for a 1-D Savitzky-Golay FIR filter."""
    _check_backend(xp, device)
    coeffs = _savgol_coeffs(window_length, polyorder, deriv, delta, pos, use)
    # The centre of a symmetric window has no weight in an odd derivative
    # (SciPy 1.18.1 returns the fit's rounding error, such as 2.1e-16)
    if deriv % 2 and window_length % 2 == 1 and pos in (None, window_length // 2):
        coeffs[len(coeffs) // 2] = 0.0  # (window_length may be 15.0)
    return coeffs


def _savgol_coeffs(window_length, polyorder, deriv, delta, pos, use):
    if polyorder >= window_length:
        raise ValueError("polyorder must be less than window_length.")
    halflen, rem = divmod(window_length, 2)
    if pos is None:
        if rem == 0:
            pos = halflen - 0.5
        else:
            pos = halflen
    if not 0 <= pos < window_length:
        raise ValueError("pos must be nonnegative and less than window_length.")
    if use not in ["conv", "dot"]:
        raise ValueError("`use` must be 'conv' or 'dot'")
    if deriv > polyorder:
        coeffs = np.zeros(window_length, dtype=np.float64)
        return coeffs
    x = np.arange(-pos, window_length - pos, dtype=np.float64)
    if use == "conv":
        x = np.flip(x)
    order = np.reshape(np.arange(polyorder + 1, dtype=np.float64), (-1, 1))
    A = x**order
    y = np.zeros(polyorder + 1, dtype=np.float64)
    y[deriv] = float(math.factorial(deriv)) / delta**deriv
    coeffs, _, rank, singular = linalg.lstsq(A, y)
    # A poorly conditioned Vandermonde system can lose even the DC
    # response. Refuse when rounding can cost half the significant digits.
    if rank < len(y) or singular[-1] <= math.sqrt(np.finfo(float).eps) * singular[0]:
        _unsupported("Savitzky-Golay with an ill-conditioned polynomial fit")
    return coeffs


def _polyder(p, m):
    if m == 0:
        result = p
    else:
        n = p.shape[0]
        if n <= m:
            result = np.zeros_like(p[:1, ...])
        else:
            dp = np.asarray(p[:-m, ...], copy=True)
            for k in range(m):
                rng = np.arange(n - k - 1, m - k - 1, -1, dtype=p.dtype)
                dp *= np.reshape(rng, (n - m,) + (1,) * (p.ndim - 1))
            result = dp
    return result


def _fit_edge(x, window_start, window_stop, interp_start, interp_stop, axis, polyorder, deriv, delta, y):
    x_edge = axis_slice(x, start=window_start, stop=window_stop, axis=axis)
    if axis == 0 or axis == -x.ndim:
        xx_edge = x_edge
        swapped = False
    else:
        xx_edge = np.swapaxes(x_edge, axis, 0)
        swapped = True
    xx_edge = np.reshape(xx_edge, (xx_edge.shape[0], -1))
    poly_coeffs = np.polyfit(np.arange(0, window_stop - window_start, dtype=x.dtype), xx_edge, polyorder)
    if deriv > 0:
        poly_coeffs = _polyder(poly_coeffs, deriv)
    i = np.arange(interp_start - window_start, interp_stop - window_start, dtype=poly_coeffs.dtype)
    values = np.polyval(poly_coeffs, np.reshape(i, (-1, 1))) / delta**deriv
    shp = list(y.shape)
    shp[0], shp[axis] = (shp[axis], shp[0])
    values = np.reshape(values, (interp_stop - interp_start, *shp[1:]))
    if swapped:
        values = np.swapaxes(values, 0, axis)
    y_slice = [slice(None)] * y.ndim
    y_slice[axis] = slice(interp_start, interp_stop)
    y[tuple(y_slice)] = values
    return y


def _fit_edges_polyfit(x, window_length, polyorder, deriv, delta, axis, y):
    halflen = window_length // 2
    y = _fit_edge(x, 0, window_length, 0, halflen, axis, polyorder, deriv, delta, y)
    n = x.shape[axis]
    y = _fit_edge(x, n - window_length, n, n - halflen, n, axis, polyorder, deriv, delta, y)
    return y


def savgol_filter(x, window_length, polyorder, deriv=0, delta=1.0, axis=-1, mode="interp", cval=0.0):
    """Apply a Savitzky-Golay filter to an array."""
    if mode not in ["mirror", "constant", "nearest", "interp", "wrap"]:
        raise ValueError("mode must be 'mirror', 'constant', 'nearest' 'wrap' or 'interp'.")
    x = np.asarray(x)
    if x.dtype != np.float64 and x.dtype != np.float32:
        x = x.astype(np.float64)
    coeffs = _savgol_coeffs(window_length, polyorder, deriv, delta, None, "conv")
    if mode == "interp":
        if window_length > _axis_len(x, axis):
            raise ValueError("If mode is 'interp', window_length must be less than or equal to the size of x.")
        # (convolve1d compares the axis: an object with __index__ alone is refused)
        y = convolve1d(x, coeffs, axis=axis, mode="constant")
        axis = int(operator.index(axis))
        if deriv <= polyorder:
            y = _fit_edges_polyfit(x, window_length, polyorder, deriv, delta, axis, y)
    else:
        y = convolve1d(x, coeffs, axis=axis, mode=mode, cval=cval)
    return y


def _indices(shape):
    if not shape:
        yield ()
    else:
        for prefix in _indices(shape[:-1]):
            for i in range(shape[-1]):
                yield prefix + (i,)


def _discard_imag(x):
    warnings.warn("Casting complex values to real discards the imaginary part", np.exceptions.ComplexWarning, stacklevel=4)
    return x.real


def _refuse_fill(dtype, value=0.0):
    if dtype.kind != "c":
        _discard_imag(np.complex128(0))
        try:
            np.float64(value).astype(dtype)  # (warns of a value no integer type holds)
        except NotImplementedError:  # (a uint64 past 2**53)
            pass
    raise ValueError("could not cast `fillvalue` directly to the output type (it was first converted to complex).")


def _fill_scalar(fill, dtype):
    # A NumPy number as astype casts it: integers wrap
    if dtype.kind != "c" and isinstance(fill, np.complexfloating):
        fill = _discard_imag(fill)
    return np.asarray(fill).astype(dtype)


def _fill_item(fill, dtype):
    # One element of a list, or a Python scalar: a real number is truncated
    # toward zero and must fit, a string is read as a number, Python's complex
    # is refused, and a NumPy one loses its imaginary part with a warning.
    if dtype.kind == "u" and isinstance(fill, np.generic) and not isinstance(fill, (str, bytes)):
        return _fill_scalar(fill, dtype)  # (NumPy checks the range for signed types only)
    if fill is None:
        fill = np.nan
    if isinstance(fill, bytes):
        fill = fill.decode("latin-1")
    if isinstance(fill, str):
        fill = str(fill)
        try:
            fill = (int if dtype.kind in "iu" else float if dtype.kind == "f" else complex)(fill)
        except ValueError:
            complex(fill)  # (no number at all: this error)
            _refuse_fill(dtype)
    if dtype.kind == "c":
        return fill if isinstance(fill, complex) or np.iscomplexobj(fill) else _fill_float(fill)
    if isinstance(fill, np.complexfloating):
        fill = _discard_imag(fill)
    elif isinstance(fill, complex):
        _refuse_fill(dtype)
    if dtype.kind == "f":
        return _fill_float(fill)
    if not isinstance(fill, int):
        fill = _fill_float(fill)
    info = np.iinfo(dtype)
    if not math.isfinite(fill) or not info.min <= int(fill) <= info.max:
        _refuse_fill(dtype, fill)
    return int(fill)


def _fill_float(x):
    if isinstance(x, (int, float)) or hasattr(type(x), "__float__") or hasattr(type(x), "__index__"):
        return float(x)
    raise TypeError("must be real number, not " + type(x).__name__)


def _fill_value(fill, dtype):
    # SciPy's cast to the output type, checked before the size: an array must
    # cast safely, a NumPy number is cast as astype casts it (integers wrap),
    # and anything else goes element by element.
    if isinstance(fill, (bytearray, memoryview)):
        fill = np.asarray(fill)
    if isinstance(fill, np.ndarray):
        if fill.dtype.kind in "OSU":
            what = "array data" if fill.ndim else "scalar"
            raise TypeError(f"Cannot cast {what} from {fill.dtype!r} to dtype('complex128') according to the rule 'safe'")
        if not np.can_cast(fill.dtype, dtype):
            _refuse_fill(dtype)
        values = fill.ravel()
    elif isinstance(fill, np.generic) and not isinstance(fill, (str, bytes)):
        return _fill_scalar(fill, dtype)
    elif isinstance(fill, (list, tuple, range)):
        np.shape(fill)  # (refuses rows of unequal length)
        values = [_fill_item(x, dtype) for x in np.asarray(fill, dtype=object).ravel().tolist()]
    else:
        return _fill_item(fill, dtype)
    if len(values) > 1:
        raise ValueError("`fillvalue` must be scalar or an array with one element.")
    if not len(values):
        raise ValueError("`fillvalue` cannot be an empty array.")
    return values[0]


def _direct(x, kernel, mode, flip, boundary=0, fill=0, two_d=False):
    # Correlation traverses the template in index order. The two-dimensional
    # convolution loop instead traverses it from its leading coefficient.
    dtype = np.result_type(x, kernel)
    if dtype.kind == "b":
        raise ValueError("convolve2d not available for this type." if two_d else "Unsupported type")
    if boundary == 0:
        fill = _fill_value(fill, dtype)
    x = x.astype(dtype)
    kernel = kernel.astype(dtype)
    pads = []
    for k in kernel.shape:
        left = k - 1 if mode == "full" else 0
        right = left
        if mode == "same":
            left = (k - 1) // 2 if two_d and not flip else k // 2
            right = k - 1 - left
        pads.append((left, right))
    if boundary == 0:
        x = np.pad(x, pads, constant_values=fill)
    elif boundary in (4, 8):
        for axis, (lo, hi) in enumerate(pads):
            n = x.shape[axis]
            ix = np.arange(-lo, n + hi)
            ix = ix % n if boundary == 8 else np.minimum(ix % (2 * n), 2 * n - 1 - ix % (2 * n))
            x = np.take(x, ix, axis=axis)
    else:
        raise ValueError("Invalid boundary type.")
    shape = tuple(n - k + 1 for n, k in zip(x.shape, kernel.shape))
    result = np.zeros(shape, dtype=dtype)
    for ij in _indices(kernel.shape):
        offsets = [k - 1 - i for k, i in zip(kernel.shape, ij)] if flip else ij
        region = tuple(slice(i, i + n) for i, n in zip(offsets, shape))
        result += x[region] * kernel[ij]
    return result


_upfirdn_modes = [
    "constant",
    "wrap",
    "edge",
    "smooth",
    "symmetric",
    "reflect",
    "antisymmetric",
    "antireflect",
    "line",
]


def _output_len(nh, nx, up, down):
    return ((nx - 1) * up + nh - 1) // down + 1


def _product(a, b):
    # NumPy's vector loop fuses a complex product's multiply and add; SciPy's
    # compiled one rounds each.
    if a.dtype.kind != "c":
        return a * b
    out = np.empty(np.broadcast_shapes(a.shape, b.shape), dtype=a.dtype)
    out.real[...] = a.real * b.real - a.imag * b.imag
    out.imag[...] = a.real * b.imag + a.imag * b.real
    return out


def _extend(x, left, right, mode, cval):
    """x with left samples before its last axis and right ones after it."""
    n = x.shape[-1]
    if not left and not right:
        return x
    dtype = x.dtype
    l, r = np.arange(-left, 0), np.arange(n, n + right)
    if mode == "constant":
        lo, hi = (np.full(x.shape[:-1] + (k,), cval, dtype=dtype) for k in (left, right))
        return np.concatenate((lo, x, hi), axis=-1)
    if n == 0:
        raise ValueError(f"mode {mode!r} cannot extend an empty signal")
    first, last = x[..., :1], x[..., -1:]
    # One sample has no neighbour to give a slope or to reflect.
    if mode == "edge" or n == 1 and mode in ("smooth", "reflect", "antireflect"):
        lo, hi = x[..., 0 * l], x[..., 0 * r + n - 1]
    elif mode == "wrap":
        lo, hi = x[..., l % n], x[..., r % n]
    elif mode in ("symmetric", "antisymmetric"):
        ends = []
        for j in (l, r):
            i = j % (2 * n)
            end = x[..., np.minimum(i, 2 * n - 1 - i)]
            ends.append(np.where(i < n, end, -end) if mode == "antisymmetric" else end)
        lo, hi = ends
    elif mode == "smooth":
        lo = first + _product(l.astype(dtype), x[..., 1:2] - first)
        hi = last + _product((r - n + 1).astype(dtype), last - x[..., -2:-1])
    elif mode == "line":
        slope = last - first
        if dtype.kind == "c":
            slope.real[...] = slope.real / (n - 1)
            slope.imag[...] = slope.imag / (n - 1)
        else:
            slope = slope / (n - 1)
        lo = first + _product(l.astype(dtype), slope)
        hi = last + _product((r - n + 1).astype(dtype), slope)
    else:
        m = n - 1
        i, j = l % (2 * m), r % (2 * m)
        lo, hi = x[..., np.minimum(i, 2 * m - i)], x[..., np.minimum(j, 2 * m - j)]
        if mode == "antireflect":
            # Each reflection adds the signal's whole rise. The nearest one is
            # taken alone, so that an infinite rise times 0 does not enter.
            base = first + _product(first - last, ((-l - 1) // m).astype(dtype))
            lo = np.where(
                -l < n, first - (lo - first), np.where((-l - 1) % (2 * m) < m, base - (lo - first), base - (last - lo))
            )
            base = last + _product(last - first, (r // m - 1).astype(dtype))
            hi = np.where(r < 2 * n - 1, last - (hi - last), np.where(j < m, base + (hi - first), base + (last - hi)))
    return np.concatenate((lo, x, hi), axis=-1)


_slope_modes = ("smooth", "line", "antireflect")


def _extend_list(x, left, right, mode, cval, length):
    """_extend for one row, a list: the samples before it and after it.

    x may leave out the middle of a row of the given length, if it has more
    samples than the extension on each side."""
    n = len(x)
    if mode == "constant":
        return [cval] * left, [cval] * right
    if not left and not right:
        return [], []
    if n == 0:
        raise ValueError(f"mode {mode!r} cannot extend an empty signal")
    first, last = x[0], x[-1]
    if mode == "edge" or n == 1 and mode in ("smooth", "reflect", "antireflect"):
        return [first] * left, [last] * right
    before, after = range(-left, 0), range(n, n + right)
    if mode in ("smooth", "line"):
        if mode == "smooth":
            rise, fall = x[1] - first, last - x[-2]
        else:
            rise = fall = (last - first) / (length - 1) if n > 1 else math.nan
        return [first + j * rise for j in before], [last + (j - n + 1) * fall for j in after]
    if mode == "antireflect":
        m = n - 1
        lo, hi = [], []
        for j in before:
            if -j < n:
                lo.append(first - (x[-j] - first))
                continue
            base, i = first + (first - last) * ((-j - 1) // m), (-j - 1) % (2 * m)
            lo.append(base - (x[i + 1] - first) if i < m else base - (last - x[2 * m - 1 - i]))
        for j in after:
            if j < 2 * n - 1:
                hi.append(last - (x[2 * n - 2 - j] - last))
                continue
            base, i = last + (last - first) * (j // m - 1), j % (2 * m)
            hi.append(base + (x[i] - first) if i < m else base + (last - x[2 * m - i]))
        return lo, hi
    if mode == "symmetric":
        x = x + x[::-1]
    elif mode == "antisymmetric":
        x = x + [-u for u in x[::-1]]
    elif mode == "reflect":
        x = x + x[-2:0:-1]
    n = len(x)
    return [x[j % n] for j in before], [x[j % n] for j in after]


def _upfirdn_cval(cval, dtype):
    """cval read as a C double, or as a C double complex."""
    if type(cval) is int or type(cval) is float:
        return float(cval)
    wide = dtype.kind == "c"
    if isinstance(cval, np.ndarray):
        if cval.ndim:
            raise TypeError("only 0-dimensional arrays can be converted to Python scalars")
        value = cval.item()
        if not wide:
            return float(value)
        if value is None:
            raise TypeError("complex() argument must be a string or a number, not NoneType")
        if isinstance(value, (str, bytes)) and cval.dtype.kind != "O":
            raise TypeError(f"Unable to convert {cval.dtype!r} to complex")
        return complex(value)
    if wide:
        if isinstance(cval, (complex, np.complexfloating)):
            return complex(cval.real, cval.imag)
        convert = None if isinstance(cval, np.generic) else getattr(type(cval), "__complex__", None)
        if convert is not None:
            value = convert(cval)
            if not isinstance(value, complex):
                raise TypeError(f"__complex__ returned non-complex (type {type(value).__name__})")
            return value
    return _real(cval)


def upfirdn(h, x, up=1, down=1, axis=-1, mode="constant", cval=0):
    """Upsample, apply an FIR filter, and downsample along an axis."""
    x, h = np.asarray(x), np.asarray(h)
    if h.ndim != 1 or not h.size:
        raise ValueError("h must be 1-D with non-zero length")
    dtype = np.result_type(h, x, np.float32)
    up, down = int(up), int(down)
    if up < 1 or down < 1:
        raise ValueError("Both up and down must be >= 1")
    # (SciPy pads h to a multiple of up; these are that array's refusals)
    held = -(-len(h) // up) * up
    if held >= 2**63:
        raise ValueError("Maximum allowed dimension exceeded")
    if held * dtype.itemsize >= 2**63:
        raise ValueError(
            "array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size."
        )
    n_x = _axis_len(x, axis)
    if isinstance(n_x, tuple):
        raise TypeError("an integer is required")
    if down >= 2**63:
        raise OverflowError("Python int too large to convert to C long")
    n = _output_len(len(h), n_x, up, down)
    shape = list(x.shape)
    given = axis
    if axis is True:
        # SciPy sets the output's shape through a boolean index: True sets
        # every length and False none, so that False keeps the input's.
        shape = [n] * x.ndim
    elif axis is not False:
        axis = operator.index(axis)
        shape[axis] = n
    if n < 0 and axis is not False:
        raise ValueError("negative dimensions are not allowed")
    given % x.ndim  # (SciPy's axis takes %: an object with __index__ alone is refused)
    mode = mode.lower()
    if mode not in _upfirdn_modes:
        raise ValueError("Unknown mode: " + mode)
    if dtype.char not in "fdFD":
        raise TypeError("No matching signature found")
    cval = _upfirdn_cval(cval, dtype)
    if dtype.char in "fF" and cval:
        # (in the loop's own precision, where 1e-60 is 0 and 1e60 infinite)
        with np.errstate(all="ignore"):
            cval = dtype.type(cval).item()
    if 0 in shape:
        return np.zeros(shape, dtype=dtype)
    if axis is True:
        if any(size < n for i, size in enumerate(x.shape) if i != 1):
            raise ValueError(f"axis=True needs {n} samples or more along every other axis")
        x = x[tuple(slice(None) if i == 1 else slice(n) for i in range(x.ndim))]
    axis = int(axis)
    if x.ndim > 1:
        x = np.moveaxis(x, axis, -1)
    n = shape[axis]
    lead = x.shape[:-1]
    taps = -(-len(h) // up)
    # Where the last taps of a phase would pass the signal's extension, SciPy
    # leaves zeros. Only an output longer than its due gets there.
    used = min(n, -(-(x.shape[-1] + taps - 1) * up // down))
    h = h.astype(dtype)
    converted = x.dtype != dtype
    if converted:
        x = x.astype(dtype)
    out = None
    size = n * _prod(lead)
    if size * taps <= 600 if dtype.char == "f" else dtype.char in "dD" and (size <= 100 or size * taps <= 2000):
        # Lists of the whole signal cost by its length: take a longer one's
        # ends and the samples its few outputs use, or keep to arrays.
        whole = x.size <= max(1000, size * taps // 8)
        right = max((used - 1) * down // up - n_x + 1, 0)
        if whole or size <= 200 and n_x > 2 * (taps + right + 1):
            build = _upfirdn_single if dtype.char == "f" else _upfirdn_lists
            out = build(h, x.reshape(_prod(lead), n_x), up, down, mode, cval, used, taps, right, whole)
    if out is not None:
        out = np.array([row + [0.0] * (n - used) for row in out], dtype=dtype)
        if len(shape) == 1:
            return out[0]
        out = out.reshape(lead + (n,))
    else:
        # (the filter and the signal converted, and the results once more if their axes move back)
        held = len(h) + (x.size if converted else 0) + (size if x.ndim > 1 and axis % x.ndim != x.ndim - 1 else 0)
        with np.errstate(all="ignore"):
            out = _upfirdn(h, x, up, down, mode, cval, taps, n, used, held)
    return np.ascontiguousarray(np.moveaxis(out, -1, axis)) if out.ndim > 1 else out


def _windows(x, left, right, mode, cval, spans, whole):
    """For each row of x, extended, its samples from lo to hi for each of spans."""
    n = x.shape[-1]
    # A slope is worked out on NumPy's scalars in single precision, so that
    # each step rounds to it.
    read = list if x.dtype.char == "f" and mode in _slope_modes else np.ndarray.tolist
    result = []
    for row in x:
        if whole:
            samples = read(row)
            before, after = _extend_list(samples, left, right, mode, cval, n)
            samples = before + samples + after
            result.append([samples[lo:hi] for lo, hi in spans])
            continue
        # A window is shorter than either end with its extension.
        size = left + right + 2
        head, tail = read(row[:size]), read(row[-size:])
        before, after = _extend_list(head + tail, left, right, mode, cval, n)
        head, tail, start = before + head, tail + after, left + n - size
        result.append([
            head[lo:hi] if lo < left else tail[lo - start : hi - start] if hi > left + n
            else row[lo - left : hi - left].tolist()
            for lo, hi in spans
        ])
    return result


def _upfirdn_lists(h, x, up, down, mode, cval, n, taps, right, whole):
    # _upfirdn on Python floats: a short signal costs less than one array
    # operation. A complex signal is two real ones, unless an infinite sample
    # or slope would meet the zero imaginary part of a distance.
    h = h.tolist()
    finite = all(map(cmath.isfinite, h))
    wide = x.dtype.kind == "c"
    n_x = x.shape[-1]
    lead = taps - 1
    if wide and mode in _slope_modes:
        # An extension is less than this many times the largest sample.
        size = lead + right + 2
        bound = 1e300 / (8 * (n_x + size))
        for end in (x[:, :size], x[:, -size:]):
            for part in (end.real, end.imag):
                if not all(-bound < value < bound for row in part.tolist() for value in row):
                    return None
    phases = {}
    skip = mode == "constant" and cval == 0
    spans, plan = [], []
    for i in range(n):
        end, phase = divmod(i * down, up)
        # The zeros around the signal are left out, except that an infinite
        # coefficient meets those after it, and once it ends those before it.
        lo = max(lead - end, 0) if skip and (finite or end < n_x) else 0
        hi = max(min(taps, n_x + lead - end), lo) if skip and finite else taps
        if phase not in phases:
            coefficients = h[phase::up]
            coefficients = [0.0] * (taps - len(coefficients)) + coefficients[::-1]
            if wide:
                coefficients = [c.real for c in coefficients], [c.imag for c in coefficients]
            phases[phase] = coefficients
        phase = phases[phase]
        if lo or hi < taps:
            phase = tuple(c[lo:hi] for c in phase) if wide else phase[lo:hi]
        spans.append((end + lo, end + hi))
        plan.append(phase)
    result = []
    if not wide:
        for windows in _windows(x, lead, right, mode, cval, spans, whole):
            sums = []
            for window, phase in zip(windows, plan):
                total = 0.0
                for u, c in zip(window, phase):
                    total += u * c
                sums.append(total)
            result.append(sums)
        return result
    real_rows = _windows(x.real, lead, right, mode, cval.real, spans, whole)
    imag_rows = _windows(x.imag, lead, right, mode, cval.imag, spans, whole)
    for real_row, imag_row in zip(real_rows, imag_rows):
        sums = []
        for a, b, (c, d) in zip(real_row, imag_row, plan):
            real = imag = 0.0
            for u, v, p, q in zip(a, b, c, d):
                real += u * p - v * q
                imag += u * q + v * p
            sums.append(complex(real, imag))
        result.append(sums)
    return result


def _upfirdn_single(h, x, up, down, mode, cval, n, taps, right, whole):
    # _upfirdn for a short single-precision signal: lists gather the operands,
    # and the arithmetic, which rounds each step to single, is NumPy's.
    scalars, h, count = h, h.tolist(), len(h)
    if mode == "constant" and cval == 0 and not all(map(math.isfinite, h)):
        return None
    plan = [divmod(i * down, up) for i in range(n)]
    with np.errstate(all="ignore"):
        if cval != 0:
            cval = float(np.float32(cval))
        rows = _windows(x, taps - 1, right, mode, cval, [(end, end + taps) for end, _ in plan], whole)
        if len(rows) * n * taps <= 12:
            # So few products cost less one by one.
            h = list(scalars)
            result = []
            for windows in rows:
                sums = []
                for window, (_, phase) in zip(windows, plan):
                    total = 0.0
                    for k, u in enumerate(window):
                        i = (taps - 1 - k) * up + phase
                        total = total + (h[i] if i < count else 0.0) * u
                    sums.append(total)
                result.append(sums)
            return result
        samples = [window[k] for k in range(taps) for windows in rows for window in windows]
        coefficients = [
            h[i] if (i := (taps - 1 - k) * up + phase) < count else 0.0
            for k in range(taps) for _ in rows for _, phase in plan
        ]
        terms = np.array(samples, dtype=np.float32) * np.array(coefficients, dtype=np.float32)
        size = len(rows) * n
        # (0 + a term: a negative zero becomes 0)
        total = 0 + terms[:size]
        for k in range(1, taps):
            total += terms[k * size : (k + 1) * size]
    total = total.tolist()
    return [total[i * n : (i + 1) * n] for i in range(len(rows))]


def _upfirdn(h, x, up, down, mode, cval, taps, n, used, held):
    # Output i sums the taps of one phase of h against as many consecutive
    # samples, the earliest first; the last taps of a short phase are zeros.
    # Outputs from used on are zeros. held: the numbers the caller holds.
    rows, n_x = x.shape[:-1], x.shape[-1]
    count = _prod(rows)
    left, right = taps - 1, max((used - 1) * down // up - n_x + 1, 0)
    direct = used * down + taps * up < 2**53 and (mode != "constant" or cval != 0 or bool(np.all(np.isfinite(h))))
    copied = left or right or not x.flags.c_contiguous
    held += taps * up + count * (n + (n_x + left + right if copied else 0) + (used if used < n else 0))
    # (NumPy's loop: the samples, the coefficients and the products of one tap, and three index arrays)
    _admit_work(
        held * h.itemsize if direct else (held + (2 * count + 1) * used) * h.itemsize + 24 * used,
        "scipy.signal.upfirdn",
    )
    phases = np.zeros(taps * up, dtype=h.dtype)
    phases[: len(h)] = h
    x = _extend(x, left, right, mode, cval)
    if direct:
        sums = _upfirdn_loop(phases, np.ascontiguousarray(x), left, used, up, down)
        if used == n:
            return sums
    whole = np.zeros(rows + (n,), dtype=h.dtype)
    out = whole[..., :used]
    if direct:
        out[...] = sums
        return whole
    phases = phases.reshape(taps, up)[::-1]
    position = np.arange(used) * down
    end, phase = position // up, position % up
    # Zeros before the signal are left out while its samples last: they would
    # turn an infinite coefficient into a NaN.
    skip = mode == "constant" and cval == 0 and not np.all(np.isfinite(h))
    for k in range(taps):
        if up == 1:
            term = _product(x[..., k : k + (used - 1) * down + 1 : down], phases[k, :1])
        else:
            term = _product(x[..., end + k], phases[k, phase])
        if skip:
            term = np.where((end + k < taps - 1) & (end < n_x), 0, term)
        out += term
    return whole


def convolve1d(x, coeffs, axis, mode, cval=0):
    if axis < -x.ndim or axis >= x.ndim:
        # (SciPy's own error, its message alone)
        raise np.exceptions.AxisError(f"axis {axis} is out of bounds for array of dimension {x.ndim}")
    axis = int(operator.index(axis))
    if not x.size:
        return x.copy()
    mode = {"mirror": "reflect", "nearest": "edge"}.get(mode, mode)
    start = len(coeffs) // 2
    y = upfirdn(coeffs, x, axis=axis, mode=mode, cval=cval)
    return axis_slice(y, start, start + x.shape[axis], axis=axis).astype(x.dtype)
