"""Resampling for Sagebrush's PIL: Image.resize and Image.reduce as Pillow
12.3.0 computes them, so that the pixels are the same.

Ported from Pillow 12.3.0 (HPND / MIT-CMU licence, PIL._pil_license):
src/libImaging/Resample.c (the filters, precompute_coeffs, the 8-bit fixed
point passes and ImagingResampleInner), src/libImaging/Geometry.c
(ImagingScaleAffine, the nearest neighbour scaling) and src/libImaging/Reduce.c
(ImagingReduce and its corners), with the box handling of _resize and _reduce
in src/_imaging.c.  The arithmetic is Pillow's: C float boxes, double
coefficients turned into 22-bit fixed point, sums in integers.

Pixels are NumPy uint8 arrays (h, w, bands)."""

import math
import struct

import numpy as np

PRECISION_BITS = 32 - 8 - 2


def f32(x):
    """x rounded to a C float."""
    return struct.unpack("<f", struct.pack("<f", x))[0]


_pil_054 = f32(0.54)
_pil_046 = f32(0.46)


def _pil_box(x):
    if x > -0.5 and x <= 0.5:
        return 1.0
    return 0.0


def _pil_bilinear(x):
    if x < 0.0:
        x = -x
    if x < 1.0:
        return 1.0 - x
    return 0.0


def _pil_hamming(x):
    if x < 0.0:
        x = -x
    if x == 0.0:
        return 1.0
    if x >= 1.0:
        return 0.0
    x = x * math.pi
    return math.sin(x) / x * (_pil_054 + _pil_046 * math.cos(x))


def _pil_bicubic(x):
    a = -0.5
    if x < 0.0:
        x = -x
    if x < 1.0:
        return ((a + 2.0) * x - (a + 3.0)) * x * x + 1
    if x < 2.0:
        return (((x - 5) * x + 8) * x - 4) * a
    return 0.0


def _pil_sinc(x):
    if x == 0.0:
        return 1.0
    x = x * math.pi
    return math.sin(x) / x


def _pil_lanczos(x):
    if -3.0 <= x and x < 3.0:
        return _pil_sinc(x) * _pil_sinc(x / 3)
    return 0.0


# Pillow's filter ids: BOX 4, BILINEAR 2, HAMMING 5, BICUBIC 3, LANCZOS 1
FILTERS = {4: (_pil_box, 0.5), 2: (_pil_bilinear, 1.0), 5: (_pil_hamming, 1.0), 3: (_pil_bicubic, 2.0),
           1: (_pil_lanczos, 3.0)}


def _pil_trunc(x):
    # (C's (int) cast: toward zero)
    return int(x)


def coeffs(in_size, in0, in1, out_size, filt, fixed=True):
    """precompute_coeffs (+ normalize_coeffs_8bpc when `fixed`): xmins,
    counts, kk (out_size, ksize) (int64 fixed point, or float64), ksize."""
    fn, fsupport = FILTERS[filt]
    scale = f32(in1 - in0) / out_size
    filterscale = scale
    if filterscale < 1.0:
        filterscale = 1.0
    support = fsupport * filterscale
    ksize = int(math.ceil(support)) * 2 + 1
    inv = 1.0 / filterscale
    kk = np.zeros((out_size, ksize), dtype=np.int64)
    xmins = np.zeros(out_size, dtype=np.int64)
    counts = np.zeros(out_size, dtype=np.int64)
    one = 1 << PRECISION_BITS
    rows = []
    for xx in range(out_size):
        center = in0 + (xx + 0.5) * scale
        xmin = _pil_trunc(center - support + 0.5)
        if xmin < 0:
            xmin = 0
        xmax = _pil_trunc(center + support + 0.5)
        if xmax > in_size:
            xmax = in_size
        xmax -= xmin
        ws = []
        ww = 0.0
        for x in range(xmax):
            w = fn((x + xmin - center + 0.5) * inv)
            ws.append(w)
            ww += w
        row = []
        for w in ws:
            if ww != 0.0:
                w = w / ww
            if not fixed:
                row.append(w)
            elif w < 0:
                row.append(_pil_trunc(-0.5 + w * one))
            else:
                row.append(_pil_trunc(0.5 + w * one))
        row.extend([0 if fixed else 0.0] * (ksize - len(row)))
        rows.append(row)
        xmins[xx] = xmin
        counts[xx] = xmax
    if out_size:
        kk = np.array(rows, dtype=np.int64 if fixed else np.float64).reshape((out_size, ksize))
    return xmins, counts, kk, ksize


# (the integer sums are carried in float64, where they are exact: every term
# is below 2**31 and a sum below 2**53; NumPy's int64 is slower in Sagebrush)
_pil_unit = 1.0 / (1 << PRECISION_BITS)


def _pil_clip8(ss):
    # clip8(ss): ss >> PRECISION_BITS, clipped to 0..255
    return np.minimum(np.maximum(np.floor(ss * _pil_unit), 0.0), 255.0).astype(np.uint8)


def _pil_horizontal(a, xmins, kk, ksize):
    # a: (h, w, b) uint8 -> (h, out_w, b); one tap at a time
    w = a.shape[1]
    idx = np.minimum(xmins[:, None] + np.arange(ksize, dtype=np.int64)[None, :], max(w - 1, 0))
    src = a.astype(np.float64)
    kf = kk.astype(np.float64)
    ss = np.full((a.shape[0], kk.shape[0], a.shape[2]), float(1 << (PRECISION_BITS - 1)), dtype=np.float64)
    for k in range(ksize):
        col = kf[:, k]
        if col.any():
            ss += src[:, idx[:, k], :] * col[None, :, None]
    return _pil_clip8(ss)


def _pil_vertical(a, ymins, kk, ksize):
    h = a.shape[0]
    idx = np.minimum(ymins[:, None] + np.arange(ksize, dtype=np.int64)[None, :], max(h - 1, 0))
    src = a.astype(np.float64)
    kf = kk.astype(np.float64)
    ss = np.full((kk.shape[0], a.shape[1], a.shape[2]), float(1 << (PRECISION_BITS - 1)), dtype=np.float64)
    for k in range(ksize):
        col = kf[:, k]
        if col.any():
            ss += src[idx[:, k], :, :] * col[:, None, None]
    return _pil_clip8(ss)


def resample(a, xsize, ysize, filt, box):
    """ImagingResampleInner for 8-bit images: a (h, w, b) uint8, box four C
    floats."""
    in_h, in_w = a.shape[0], a.shape[1]
    need_h = xsize != in_w or box[0] != 0 or box[2] != xsize
    need_v = ysize != in_h or box[1] != 0 or box[3] != ysize
    ymins, ycounts, kv, ksv = coeffs(in_h, box[1], box[3], ysize, filt)
    ybox_first = int(ymins[0])
    ybox_last = int(ymins[ysize - 1] + ycounts[ysize - 1])
    out = None
    if need_h:
        xmins, xcounts, kh, ksh = coeffs(in_w, box[0], box[2], xsize, filt)
        ymins = ymins - ybox_first
        out = _pil_horizontal(a[ybox_first:ybox_last], xmins, kh, ksh)
        a = out
    if need_v:
        out = _pil_vertical(a, ymins, kv, ksv)
    if out is None:
        out = a.copy()
    return out


def _pil_round16(ss):
    # CLIP16(ROUND_UP(ss))
    v = np.where(ss >= 0.0, ss + 0.5, ss - 0.5)
    return np.clip(np.trunc(v), 0, 65535).astype(np.uint16)


def resample16(a, xsize, ysize, filt, box):
    """ImagingResampleInner for I;16 images (the 16bpc passes: double
    coefficients, sums in order, CLIP16(ROUND_UP)): a (h, w) uint16."""
    in_h, in_w = a.shape[0], a.shape[1]
    need_h = xsize != in_w or box[0] != 0 or box[2] != xsize
    need_v = ysize != in_h or box[1] != 0 or box[3] != ysize
    ymins, ycounts, kv, ksv = coeffs(in_h, box[1], box[3], ysize, filt, False)
    ybox_first = int(ymins[0])
    ybox_last = int(ymins[ysize - 1] + ycounts[ysize - 1])
    out = None
    if need_h:
        xmins, xcounts, kh, ksh = coeffs(in_w, box[0], box[2], xsize, filt, False)
        ymins = ymins - ybox_first
        src = a[ybox_first:ybox_last].astype(np.float64)
        idx = np.minimum(xmins[:, None] + np.arange(ksh, dtype=np.int64)[None, :], max(in_w - 1, 0))
        ss = np.zeros((src.shape[0], xsize), dtype=np.float64)
        for k in range(ksh):
            ss = ss + src[:, idx[:, k]] * kh[None, :, k]
        out = _pil_round16(ss)
        a = out
    if need_v:
        src = a.astype(np.float64)
        idx = np.minimum(ymins[:, None] + np.arange(ksv, dtype=np.int64)[None, :], max(a.shape[0] - 1, 0))
        ss = np.zeros((ysize, a.shape[1]), dtype=np.float64)
        for k in range(ksv):
            ss = ss + src[idx[:, k], :] * kv[:, k][:, None]
        out = _pil_round16(ss)
    if out is None:
        out = a.copy()
    return out


def nearest_generic(a, xsize, ysize, box):
    """The NEAREST resize of an I;16 image: ImagingGenericTransform with
    affine_transform and nearest_filter16 (positions computed, not
    accumulated)."""
    in_h, in_w = a.shape[0], a.shape[1]
    a0 = f32(box[2] - box[0]) / xsize
    a4 = f32(box[3] - box[1]) / ysize
    xs, xok, ys, yok = [], [], [], []
    for x in range(xsize):
        v = a0 * (x + 0.5) + 0.0 + box[0]
        xin = -1 if v < 0.0 else int(v)
        xok.append(0 <= xin < in_w)
        xs.append(xin if 0 <= xin < in_w else 0)
    for y in range(ysize):
        v = 0.0 + a4 * (y + 0.5) + box[1]
        yin = -1 if v < 0.0 else int(v)
        yok.append(0 <= yin < in_h)
        ys.append(yin if 0 <= yin < in_h else 0)
    out = a[np.array(ys, dtype=np.int64)][:, np.array(xs, dtype=np.int64)].copy()
    if not all(yok):
        out[~np.array(yok, dtype=bool)] = 0
    if not all(xok):
        out[:, ~np.array(xok, dtype=bool)] = 0
    return np.ascontiguousarray(out)


def nearest(a, xsize, ysize, box):
    """The NEAREST resize: _resize's affine transform, ImagingScaleAffine
    (positions accumulated as there).  a (h, w, ...) of any dtype."""
    in_h, in_w = a.shape[0], a.shape[1]
    a0 = f32(box[2] - box[0]) / xsize
    a4 = f32(box[3] - box[1]) / ysize
    xo = box[0] + a0 * 0.5
    yo = box[1] + a4 * 0.5
    xs = []
    xok = []
    for x in range(xsize):
        xin = -1 if xo < 0.0 else int(xo)
        xok.append(0 <= xin < in_w)
        xs.append(xin if 0 <= xin < in_w else 0)
        xo += a0
    ys = []
    yok = []
    for y in range(ysize):
        yi = -1 if yo < 0.0 else int(yo)
        yok.append(0 <= yi < in_h)
        ys.append(yi if 0 <= yi < in_h else 0)
        yo += a4
    out = a[np.array(ys, dtype=np.int64)][:, np.array(xs, dtype=np.int64)]
    if not all(xok) or not all(yok):
        out = out.copy()
        if not all(yok):
            out[~np.array(yok, dtype=bool)] = 0
        if not all(xok):
            out[:, ~np.array(xok, dtype=bool)] = 0
    return np.ascontiguousarray(out)


def _pil_division(divider):
    # division_UINT32(divider, 8): (UINT32)((float)2**32 / (float)(256 * divider))
    return int(f32(4294967296.0 / f32(256 * divider)))


def _pil_mean(ss, n, fast):
    # (ss, sums of 8-bit values, in float64, exact; the products below 2**32)
    if fast:
        return np.floor((ss + n // 2) / n)
    m = _pil_division(n)
    return np.floor((ss + n // 2) * m / 16777216.0)


def reduce(a, xscale, yscale, box):
    """ImagingReduce for 8-bit images: a (h, w, b) uint8, box (x0, y0, x1, y1)
    integers."""
    x0, y0 = box[0], box[1]
    bw, bh = box[2] - box[0], box[3] - box[1]
    region = a[y0:y0 + bh, x0:x0 + bw].astype(np.float64)
    out_w = (bw + xscale - 1) // xscale
    out_h = (bh + yscale - 1) // yscale
    out = np.zeros((out_h, out_w, a.shape[2]), dtype=np.float64)
    fw, fh = bw // xscale, bh // yscale
    fast = (xscale, yscale) in ((1, 2), (2, 1), (2, 2), (4, 4))
    if fw and fh:
        full = region[:fh * yscale, :fw * xscale].reshape((fh, yscale, fw, xscale, a.shape[2]))
        ss = full.sum(axis=(1, 3))
        out[:fh, :fw] = _pil_mean(ss, xscale * yscale, fast)
    rx, ry = bw % xscale, bh % yscale
    if rx and fh:
        col = region[:fh * yscale, fw * xscale:].reshape((fh, yscale, rx, a.shape[2]))
        out[:fh, fw] = _pil_mean(col.sum(axis=(1, 2)), rx * yscale, False)
    if ry and fw:
        row = region[fh * yscale:, :fw * xscale].reshape((ry, fw, xscale, a.shape[2]))
        out[fh, :fw] = _pil_mean(row.sum(axis=(0, 2)), xscale * ry, False)
    if rx and ry:
        corner = region[fh * yscale:, fw * xscale:]
        out[fh, fw] = _pil_mean(corner.sum(axis=(0, 1)), rx * ry, False)
    return out.astype(np.uint8)
