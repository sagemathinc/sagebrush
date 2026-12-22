"""PIL.ImageDraw in Sagebrush: Pillow 12.3.0's ImageDraw for points, lines, rectangles, ellipses, circles,
polygons, bitmaps and text, pixel for pixel as Pillow draws them. The primitives are ported from Pillow's
libImaging/Draw.c (and the coordinate and ink parsing from _imaging.c and path.c), with C's float arithmetic
where Pillow uses floats. Text uses Pillow's bitmap default font (ImageFont.load_default_imagefont): see
PIL.ImageFont. Arcs, chords, pie slices, rounded rectangles, regular polygons, curved joints, shapes and
flood fills are not in Sagebrush yet.

Ported from Pillow 12.3.0 (HPND / MIT-CMU licence): see PIL._pil_license and NOTICE.md.
"""

import array
import math
import operator
import struct

import numpy as np

from . import Image, ImageColor
from .Image import _pil_absent, _pil_clip8, _pil_ink

_pil_modes = ("1", "L", "LA", "RGB", "RGBA", "I;16")


def _pil_f32(v):
    # (a C float: the value rounded to single precision)
    return struct.unpack("f", struct.pack("f", v))[0]


def _pil_round_up_f(f):
    # (ROUND_UP of a float: away from zero; f + 0.5F in float, fabs(f) + 0.5F in double, as C promotes them;
    # then C's (int) cast)
    return _pil_cint(math.floor(_pil_f32(f + 0.5)) if f >= 0.0 else -math.floor(abs(f) + 0.5))


def _pil_round_down_f(f):
    return _pil_cint(math.ceil(_pil_f32(f - 0.5)) if f >= 0.0 else -math.ceil(abs(f) - 0.5))


def _pil_round_up_d(f):
    # (ROUND_UP of a double)
    return _pil_cint(math.floor(f + 0.5) if f >= 0.0 else -math.floor(abs(f) + 0.5))


def _pil_round_down_d(f):
    return _pil_cint(math.ceil(f - 0.5) if f >= 0.0 else -math.ceil(abs(f) - 0.5))


def _pil_roundf(f):
    # (C's roundf: halfway cases away from zero)
    return float(math.floor(f + 0.5)) if f >= 0 else -float(math.floor(-f + 0.5))


_PIL_INT_MIN = -2147483648


def _pil_wrap32(v):
    # (a C int's value after an operation that overflows: wrapped, as the compiled code does)
    return ((v + 2147483648) % 4294967296) - 2147483648


def _pil_cint(v):
    # (C's (int) cast of a double, as x86-64 makes it: towards zero; NaN, an infinity or a value out of the
    # int's range is INT_MIN, so a point there is off the image)
    if v != v or not -2147483649.0 < v < 2147483648.0:
        return _PIL_INT_MIN
    return int(v)


def _pil_cdiv(a, b):
    # (C's integer division: towards zero)
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def _pil_item(op, out):
    # (path.c assign_item_to_array)
    if isinstance(op, float):
        out.append(op)
    elif isinstance(op, int):
        out.append(_pil_f32(float(op)))
    elif isinstance(op, list):
        if len(op) != 2:
            raise ValueError("coordinate list must contain exactly 2 coordinates")
        for v in op:
            if not _pil_is_number(v):
                raise ValueError("coordinate list must contain numbers")
            _pil_item(v, out)
    elif _pil_is_number(op):
        out.append(float(op))
    else:
        # (PyArg_ParseTuple(op, "dd"): a tuple of two numbers, not of strings)
        if not isinstance(op, tuple) or len(op) != 2 or not _pil_is_number(op[0]) or not _pil_is_number(op[1]):
            raise ValueError("incorrect coordinate type")
        try:
            x, y = float(op[0]), float(op[1])
        except (TypeError, ValueError, OverflowError):
            raise ValueError("incorrect coordinate type") from None
        out.append(x)
        out.append(y)


def _pil_is_number(v):
    # (PyNumber_Check: an int, a float, or an object that converts to one)
    if isinstance(v, (int, float)):
        return True
    if isinstance(v, (str, bytes, bytearray, list, tuple, dict)):
        return False
    try:
        float(v)
    except (TypeError, ValueError):
        return False
    return True


def _pil_buffer_bytes(data):
    # (the bytes of an object with the buffer protocol that a simple, contiguous view can take: bytes, bytearray,
    # memoryview, array.array, a C-contiguous NumPy array; None for anything else, which is read as a sequence)
    if isinstance(data, (bytes, bytearray)):
        return bytes(data)
    if isinstance(data, np.ndarray):
        # (a non-contiguous array's simple view is NumPy's ValueError, which Pillow passes on)
        if not data.flags["C_CONTIGUOUS"]:
            raise ValueError("ndarray is not C-contiguous")
        return data.tobytes()
    if isinstance(data, array.array):
        return data.tobytes()
    if isinstance(data, memoryview):
        return bytes(data.cast("B")) if data.c_contiguous else None
    return None


def _pil_flatten(data):
    """PyPath_Flatten: a flat sequence of numbers, or of (x, y) pairs, as a list of (x, y) doubles."""
    raw = _pil_buffer_bytes(data)
    if raw is not None:
        # (a buffer is read as C floats, two to a coordinate, whatever it holds: path.c's PyImaging_GetBuffer)
        n = len(raw) // 8
        vals = struct.unpack("<%df" % (2 * n), raw[:8 * n])
        return [(vals[2 * i], vals[2 * i + 1]) for i in range(n)]
    out = []
    if isinstance(data, (list, tuple)):
        for op in data:
            _pil_item(op, out)
    else:
        # (PySequence_Check, then items by index until an IndexError: an object with __len__ and __getitem__)
        if isinstance(data, (dict, set, frozenset)):
            raise TypeError("argument must be sequence")
        try:
            n = len(data)
        except TypeError:
            raise TypeError("argument must be sequence") from None
        for i in range(n):
            try:
                op = data[i]
            except IndexError:
                break
            except TypeError:
                raise TypeError("argument must be sequence") from None
            _pil_item(op, out)
    if len(out) & 1:
        raise ValueError("wrong number of coordinates")
    return [(out[i], out[i + 1]) for i in range(0, len(out), 2)]


class _PilEdge:
    __slots__ = ("d", "x0", "y0", "xmin", "ymin", "xmax", "ymax", "dx")


def _pil_add_edge(x0, y0, x1, y1):
    e = _PilEdge()
    e.xmin, e.xmax = (x0, x1) if x0 <= x1 else (x1, x0)
    e.ymin, e.ymax = (y0, y1) if y0 <= y1 else (y1, y0)
    if y0 == y1:
        e.d = 0
        e.dx = 0.0
    else:
        # (((float)(x1 - x0)) / (y1 - y0): the int divisor converted to float first)
        e.dx = _pil_f32(_pil_f32(float(_pil_wrap32(x1 - x0))) / _pil_f32(float(_pil_wrap32(y1 - y0))))
        e.d = 1 if y0 == e.ymin else -1
    e.x0 = x0
    e.y0 = y0
    return e


def _pil_edge_x(e, y):
    # ((y - e->y0) * e->dx + e->x0, in float: each int converted to float before its operation)
    return _pil_f32(_pil_f32(_pil_f32(float(_pil_wrap32(y - e.y0))) * e.dx) + _pil_f32(float(e.x0)))


class _PilCanvas:
    """The image's pixels as Draw.c writes them: points, horizontal spans and Bresenham lines with one ink,
    replaced, or blended into RGB for Draw(im, "RGBA")."""

    def __init__(self, a, size, blend):
        self.a = a
        self.w, self.h = size
        self.blend = blend
        self.nb = 1 if self.a.ndim == 2 else self.a.shape[2]

    def set_ink(self, ink):
        # (ink: the draw object's int, getink's four bytes little-endian, as Pillow's draw_ink returns it)
        b = struct.pack("<i", _pil_int_arg(ink))
        ink = (b[0], b[1], b[2], b[3])
        self.ink = ink
        if self.nb == 1:
            self.val = ink[0] | (ink[1] << 8) if self.a.dtype == np.uint16 else ink[0]
        elif self.nb == 2:
            self.val = np.array([ink[0], ink[3]], dtype=np.uint8)
        else:
            self.val = np.array(ink[:self.nb], dtype=np.uint8)

    def _blend_span(self, y, x0, x1, sel=None):
        # (BLEND(a, out, in): DIV255(out * (255 - a) + in * a))
        a = self.ink[3]
        seg = self.a[y, x0:x1 + 1, :3].astype(np.int64)
        ink = np.array(self.ink[:3], dtype=np.int64)
        t = seg * (255 - a) + ink * a + 128
        res = (((t >> 8) + t) >> 8).astype(np.uint8)
        if sel is None:
            self.a[y, x0:x1 + 1, :3] = res
        else:
            view = self.a[y, x0:x1 + 1, :3]
            view[sel] = res[sel]

    def point(self, x, y):
        if 0 <= x < self.w and 0 <= y < self.h:
            if self.blend:
                self._blend_span(y, x, x)
            else:
                self.a[y, x] = self.val

    def hline(self, x0, y0, x1, mask=None):
        if 0 <= y0 < self.h:
            if x0 < 0:
                x0 = 0
            elif x0 >= self.w:
                return
            if x1 < 0:
                return
            elif x1 >= self.w:
                x1 = self.w - 1
            if x0 <= x1:
                sel = None if mask is None else mask[y0, x0:x1 + 1]
                if self.blend:
                    self._blend_span(y0, x0, x1, sel)
                elif sel is None:
                    self.a[y0, x0:x1 + 1] = self.val
                else:
                    self.a[y0, x0:x1 + 1][sel] = self.val

    def line(self, x0, y0, x1, y1, check=False):
        # (line8 / line32: Bresenham, the last point not drawn, in C's int arithmetic. check: only whether it would
        # be refused, raising as drawing it would, so that a refusal comes before anything is drawn)
        W = _pil_wrap32
        dx, dy = W(x1 - x0), W(y1 - y0)
        clean = dx == x1 - x0 and dy == y1 - y0
        xs = ys = 1
        if dx < 0:
            dx, xs = W(-dx), -1
        if dy < 0:
            dy, ys = W(-dy), -1
        if dx < 0 or dy < 0 or (dx and dy and 2 * max(dx, dy) > 2147483647):
            clean = False
        if clean:
            if not check:
                self._pil_line_closed(x0, y0, dx, dy, xs, ys)
            return
        # (C's variables wrapped somewhere: its own loop where that is short, else the cases that stay exact)
        if dx == 0:
            n = dy
        elif dy == 0:
            n = dx
        else:
            n = dx if dx > dy else dy
        if n <= 0:
            return
        if n <= 4000000:
            if not check:
                self._pil_line_loop(x0, y0, dx, dy, xs, ys)
        elif dx == 0 or dy == 0:
            if check:
                return
            # (one coordinate moves: step i is at c0 + s i mod 2**32, so each pixel's step is known)
            horiz = dx != 0
            c0, sgn, size = (x0, xs, self.w) if horiz else (y0, ys, self.h)
            other = y0 if horiz else x0
            if not 0 <= other < (self.h if horiz else self.w):
                return
            for t in range(size):
                if ((t - c0) * sgn) % (1 << 32) < n:
                    self.point(t, other) if horiz else self.point(other, t)
        else:
            # (a long sloped line whose doubled differences wrap: exact while the minor coordinate hasn't moved,
            # the steps before the error term first reaches 0)
            x_major = dx > dy
            dmaj, dmin = (dx, dy) if x_major else (dy, dx)
            d2 = W(dmin + dmin)
            e0 = W(d2 - dmaj)
            if d2 != 2 * dmin or e0 != d2 - dmaj or d2 <= 0:
                raise _pil_absent("ImageDraw lines whose integer arithmetic overflows",
                                  " (Pillow's Draw.c wraps its ints there)")
            k1 = 0 if e0 >= 0 else -(e0 // d2) if -e0 % d2 == 0 else -e0 // d2 + 1
            m0, ms, size = (x0, xs, self.w) if x_major else (y0, ys, self.h)
            lo, hi = (-m0, size - 1 - m0) if ms == 1 else (m0 - (size - 1), m0)
            lo, hi = max(lo, 0), min(hi, n - 1)
            if lo > hi:
                return
            if hi > k1:
                raise _pil_absent("ImageDraw lines whose integer arithmetic overflows",
                                  " (Pillow's Draw.c wraps its ints there)")
            if check:
                return
            for k in range(lo, hi + 1):
                self.point(x0 + xs * k, y0) if x_major else self.point(x0, y0 + ys * k)

    def _pil_line_loop(self, x0, y0, dx, dy, xs, ys):
        # (Draw.c's loop, every int wrapped as C's)
        W = _pil_wrap32
        point = self.point
        if dx == 0:
            for _ in range(dy):
                point(x0, y0)
                y0 = W(y0 + ys)
        elif dy == 0:
            for _ in range(dx):
                point(x0, y0)
                x0 = W(x0 + xs)
        elif dx > dy:
            n = dx
            dy = W(dy + dy)
            e = W(dy - dx)
            dx = W(dx + dx)
            for _ in range(n):
                point(x0, y0)
                if e >= 0:
                    y0 = W(y0 + ys)
                    e = W(e - dx)
                e = W(e + dy)
                x0 = W(x0 + xs)
        else:
            n = dy
            dx = W(dx + dx)
            e = W(dx - dy)
            dy = W(dy + dy)
            for _ in range(n):
                point(x0, y0)
                if e >= 0:
                    x0 = W(x0 + xs)
                    e = W(e - dy)
                e = W(e + dx)
                y0 = W(y0 + ys)

    def _pil_line_closed(self, x0, y0, dx, dy, xs, ys):
        # (Bresenham's points in closed form: after k steps along the major axis the minor one has moved
        # floor((2 k d_minor + d_major) / (2 d_major)), as the error term with Draw.c's e >= 0 test gives; only
        # the steps whose major coordinate is on the image, at most its width or height)
        n = max(dx, dy)
        if n == 0:
            return
        x_major = dx != 0 and dx > dy
        m0, ms, size = (x0, xs, self.w) if x_major else (y0, ys, self.h)
        lo, hi = (-m0, size - 1 - m0) if ms == 1 else (m0 - (size - 1), m0)
        lo, hi = max(lo, 0), min(hi, n - 1)
        if lo > hi:
            return
        k = np.arange(lo, hi + 1, dtype=np.int64)
        if dx == 0:
            X, Y = np.full(len(k), x0, dtype=np.int64), y0 + ys * k
        elif dy == 0:
            X, Y = x0 + xs * k, np.full(len(k), y0, dtype=np.int64)
        elif dx > dy:
            X, Y = x0 + xs * k, y0 + ys * ((2 * k * dy + dx) // (2 * dx))
        else:
            X, Y = x0 + xs * ((2 * k * dx + dy) // (2 * dy)), y0 + ys * k
        keep = (X >= 0) & (X < self.w) & (Y >= 0) & (Y < self.h)
        X, Y = X[keep], Y[keep]
        if len(X) == 0:
            return
        if self.blend:
            a = self.ink[3]
            seg = self.a[Y, X, :3].astype(np.int64)
            t = seg * (255 - a) + np.array(self.ink[:3], dtype=np.int64) * a + 128
            self.a[Y, X, :3] = (((t >> 8) + t) >> 8).astype(np.uint8)
        else:
            self.a[Y, X] = self.val

    # -- polygons

    def _horizontal_lines(self, edges, x_pos, y, mask):
        # (draw_horizontal_lines)
        for e in edges:
            if e.ymin == y and e.ymin == e.ymax:
                xmin = e.xmin
                if x_pos != -1 and x_pos < xmin:
                    continue
                xmax = e.xmax
                if x_pos > xmin:
                    xmin = x_pos
                    if xmax < xmin:
                        continue
                self.hline(xmin, e.ymin, xmax, mask)
                x_pos = _pil_wrap32(xmax + 1)
        return x_pos

    def polygon_generic(self, edges, mask=None):
        # (polygon_generic: a scan line fill, as Draw.c's, its floats C floats)
        n = len(edges)
        if n <= 0:
            return
        ymin = self.h - 1
        ymax = 0
        has_alpha = self.blend
        table = []
        for e in edges:
            if ymin > e.ymin:
                ymin = e.ymin
            if ymax < e.ymax:
                ymax = e.ymax
            if e.ymin == e.ymax:
                if not has_alpha:
                    self.hline(e.xmin, e.ymin, e.xmax, mask)
                continue
            table.append(e)
        if ymin < 0:
            ymin = 0
        if ymax > self.h:
            ymax = self.h
        while ymin <= ymax:
            xx = []
            for i, cur in enumerate(table):
                if cur.ymin <= ymin <= cur.ymax:
                    xx.append(_pil_edge_x(cur, ymin))
                    if ymin == cur.ymax and ymin < ymax:
                        xx.append(xx[-1])
                    elif (ymin == cur.ymin or ymin == cur.ymax) and cur.dx != 0:
                        # (connect discontiguous corners)
                        for k in range(i):
                            other = table[k]
                            if (ymin != other.ymin and ymin != other.ymax) or other.dx == 0:
                                continue
                            if _pil_roundf(xx[-1]) == _pil_roundf(_pil_edge_x(other, ymin)):
                                offset = -1 if ymin == cur.ymax else 1
                                adj = _pil_edge_x(cur, ymin + offset)
                                if other.ymin <= ymin + offset <= other.ymax:
                                    adj_other = _pil_edge_x(other, ymin + offset)
                                    # (adjacent_line_x + 1 in float, as C adds an int to a float)
                                    if xx[-1] > _pil_f32(adj + 1) and xx[-1] > _pil_f32(adj_other + 1):
                                        xx[-1] = _pil_f32(_pil_roundf(max(adj, adj_other)) + 1)
                                    elif xx[-1] < _pil_f32(adj - 1) and xx[-1] < _pil_f32(adj_other - 1):
                                        xx[-1] = _pil_f32(_pil_roundf(min(adj, adj_other)) - 1)
                                    break
            xx.sort()
            j = len(xx)
            if has_alpha:
                x_pos = -1 if j == 0 else 0
                for i in range(1, j, 2):
                    x_end = _pil_round_down_f(xx[i])
                    if x_end < x_pos:
                        continue
                    x_pos = self._horizontal_lines(edges, x_pos, ymin, mask)
                    if x_end < x_pos:
                        continue
                    x_start = _pil_round_up_f(xx[i - 1])
                    if x_pos > x_start:
                        x_start = x_pos
                        if x_end < x_start:
                            continue
                    self.hline(x_start, ymin, x_end, mask)
                    x_pos = _pil_wrap32(x_end + 1)
                self._horizontal_lines(edges, x_pos, ymin, mask)
            else:
                for i in range(1, j, 2):
                    self.hline(_pil_round_up_f(xx[i - 1]), ymin, _pil_round_down_f(xx[i]), mask)
            ymin += 1

    def wide_line(self, x0, y0, x1, y1, width, mask=None):
        # (ImagingDrawWideLine)
        W = _pil_wrap32
        dx = W(x1 - x0)
        dy = W(y1 - y0)
        if dx == 0 and dy == 0:
            self.point(x0, y0)
            return
        big = math.hypot(dx, dy)
        small = W(width - 1) / 2.0
        ratio_max = _pil_round_up_d(small) / big
        ratio_min = _pil_round_down_d(small) / big
        dxmin = _pil_round_down_d(ratio_min * dy)
        dxmax = _pil_round_down_d(ratio_max * dy)
        dymin = _pil_round_down_d(ratio_min * dx)
        dymax = _pil_round_down_d(ratio_max * dx)
        v = [(W(x0 - dxmin), W(y0 + dymax)), (W(x1 - dxmin), W(y1 + dymax)), (W(x1 + dxmax), W(y1 - dymin)),
             (W(x0 + dxmax), W(y0 - dymin))]
        edges = [_pil_add_edge(v[i][0], v[i][1], v[(i + 1) % 4][0], v[(i + 1) % 4][1]) for i in range(4)]
        self.polygon_generic(edges, mask)

    def polygon(self, xy, fill, width, mask=None):
        # (ImagingDrawPolygon, xy the integer vertices)
        count = len(xy)
        if count <= 0:
            return
        if fill:
            edges = []
            i = 0
            for i in range(count - 1):
                x0, y0 = xy[i]
                x1, y1 = xy[i + 1]
                if y0 == y1 and i != 0 and y0 == xy[i - 1][1]:
                    last = edges[-1]
                    if x1 > x0 and x0 > xy[i - 1][0]:
                        last.xmax = x1
                        continue
                    elif x1 < x0 and x0 < xy[i - 1][0]:
                        last.xmin = x1
                        continue
                edges.append(_pil_add_edge(x0, y0, x1, y1))
            last_i = count - 1
            if xy[last_i] != xy[0]:
                edges.append(_pil_add_edge(xy[last_i][0], xy[last_i][1], xy[0][0], xy[0][1]))
            self.polygon_generic(edges, mask)
        elif width == 1:
            for i in range(count - 1):
                self.line(xy[i][0], xy[i][1], xy[i + 1][0], xy[i + 1][1])
            self.line(xy[count - 1][0], xy[count - 1][1], xy[0][0], xy[0][1])
        else:
            for i in range(count - 1):
                self.wide_line(xy[i][0], xy[i][1], xy[i + 1][0], xy[i + 1][1], width, mask)
            self.wide_line(xy[count - 1][0], xy[count - 1][1], xy[0][0], xy[0][1], width, mask)

    # -- rectangles and ellipses

    def rectangle(self, x0, y0, x1, y1, fill, width):
        if y0 > y1:
            y0, y1 = y1, y0
        if fill:
            if y0 < 0:
                y0 = 0
            elif y0 >= self.h:
                return
            if y1 < 0:
                return
            elif y1 > self.h:
                y1 = self.h
            for y in range(y0, y1 + 1):
                self.hline(x0, y, x1)
        else:
            if width == 0:
                width = 1
            # (only the i whose rows (y0 + i, y1 - i) or columns (x1 - i, x0 + i), as C's wrapping ints give them,
            # are on the image: the others draw nothing, so a huge width doesn't loop over them)
            W = _pil_wrap32
            cand = set()
            for t in range(self.h):
                cand.add((t - y0) % (1 << 32))
                cand.add((y1 - t) % (1 << 32))
            for t in range(self.w):
                cand.add((x1 - t) % (1 << 32))
                cand.add((t - x0) % (1 << 32))
            ya, yb = W(y0 + width), W(y1 - width + 1)
            for i in sorted(c for c in cand if c < width):
                self.hline(x0, W(y0 + i), x1)
                self.hline(x0, W(y1 - i), x1)
                self.line(W(x1 - i), ya, W(x1 - i), yb)
                self.line(W(x0 + i), ya, W(x0 + i), yb)

    def ellipse(self, x0, y0, x1, y1, fill, width):
        # (ellipseNew: quarter_* and ellipse_* of Draw.c, on the doubled grid)
        W = _pil_wrap32
        a = W(x1 - x0)
        b = W(y1 - y0)
        if a < 0 or b < 0:
            return
        if fill:
            width = W(a + b)
        for X0, Y, X1 in _pil_ellipse_spans(a, b, width):
            self.hline(W(x0 + _pil_cdiv(W(X0 + a), 2)), W(y0 + _pil_cdiv(W(Y + b), 2)),
                       W(x0 + _pil_cdiv(W(X1 + a), 2)))

    def bitmap(self, x0, y0, mask):
        # (ImagingFill2 with a mode 1 or L mask, mask a 2-D uint8 array)
        mh, mw = mask.shape
        xsize, ysize = mw, mh
        sx0 = sy0 = 0
        if x0 < 0:
            xsize += x0
            if xsize <= 0:
                return
            sx0, x0 = -x0, 0
        if x0 + xsize > self.w:
            xsize = self.w - x0
        if y0 < 0:
            ysize += y0
            if ysize <= 0:
                return
            sy0, y0 = -y0, 0
        if y0 + ysize > self.h:
            ysize = self.h - y0
        if xsize <= 0 or ysize <= 0:
            return
        if mask is self.a:
            # (the bitmap is the image itself: fill_mask_1 reads each mask pixel after the writes before it,
            # row by row, left to right)
            a = self.a
            for r in range(ysize):
                for c in range(xsize):
                    if a[sy0 + r, sx0 + c]:
                        a[y0 + r, x0 + c] = self.val
            return
        sel = mask[sy0:sy0 + ysize, sx0:sx0 + xsize] != 0
        if self.a.dtype == np.uint16:
            # (fill_mask_1 steps an I;16 row a byte at a time, as Pillow's does: the ink's low byte goes to the
            # row's bytes x0 to x0 + xsize, not its pixels)
            v = self.ink[0] & 0xFF
            rows, cols = np.nonzero(sel)
            for r, c in zip(rows.tolist(), cols.tolist()):
                bpos = x0 + c
                cur = int(self.a[y0 + r, bpos // 2])
                cur = (cur & 0xFF00) | v if bpos % 2 == 0 else (cur & 0x00FF) | (v << 8)
                self.a[y0 + r, bpos // 2] = cur
            return
        self.a[y0:y0 + ysize, x0:x0 + xsize][sel] = self.val


class _PilQuarter:
    __slots__ = ("a", "b", "cx", "cy", "ex", "ey", "a2", "b2", "a2b2", "finished")

    def __init__(self, a, b):
        if a < 0 or b < 0:
            self.finished = True
        else:
            self.a, self.b = a, b
            self.cx = a
            self.cy = b % 2
            self.ex = a % 2
            self.ey = b
            self.a2 = a * a
            self.b2 = b * b
            self.a2b2 = self.a2 * self.b2
            self.finished = False

    def delta(self, x, y):
        return abs(self.a2 * y * y + self.b2 * x * x - self.a2b2)

    def next(self):
        if self.finished:
            return None
        ret = (self.cx, self.cy)
        if self.cx == self.ex and self.cy == self.ey:
            self.finished = True
        else:
            nx = self.cx
            ny = self.cy + 2
            ndelta = self.delta(nx, ny)
            if nx > 1:
                newdelta = self.delta(self.cx - 2, self.cy + 2)
                if ndelta > newdelta:
                    nx = self.cx - 2
                    ny = self.cy + 2
                    ndelta = newdelta
                newdelta = self.delta(self.cx - 2, self.cy)
                if ndelta > newdelta:
                    nx = self.cx - 2
                    ny = self.cy
            self.cx = nx
            self.cy = ny
        return ret


def _pil_ellipse_spans(a, b, w):
    # (ellipse_init / ellipse_next: the horizontal spans (x0, y, x1) of the ring, on the doubled grid)
    leftmost = a % 2
    st_o = _PilQuarter(a, b)
    first = st_o.next() if w >= 1 else None
    if first is None:
        return
    pr, py = first
    W = _pil_wrap32
    st_i = _PilQuarter(W(a - W(2 * W(w - 1))), W(b - W(2 * W(w - 1))))
    pl = leftmost
    finished = False
    while not finished:
        y, l, r = py, pl, pr
        while True:
            nxt = st_o.next()
            if nxt is None or nxt[1] > y:
                break
        if nxt is None:
            finished = True
        else:
            pr, py = nxt
        while True:
            nxt_i = st_i.next()
            if nxt_i is None or nxt_i[1] > y:
                break
            l = nxt_i[0]
        pl = leftmost if nxt_i is None else nxt_i[0]
        buf = []
        if (l > 0 or l < r) and y > 0:
            buf.append((2 if l == 0 else l, y, r))
        if y > 0:
            buf.append((-r, y, -l))
        if l > 0 or l < r:
            buf.append((2 if l == 0 else l, -y, r))
        buf.append((-r, -y, -l))
        # (taken from the buffer's end, as ellipse_next does)
        for span in reversed(buf):
            yield span


class ImageDraw:
    """Pillow's ImageDraw.ImageDraw: what Draw(im) returns."""

    font = None

    def __init__(self, im, mode=None):
        im._pil_pixels()
        if im.readonly:
            # (_ensure_mutable: a read-only image, from fromarray, gets pixels of its own first)
            im._pil_a = im._pil_a.copy()
            im.readonly = 0
        blend = 0
        if mode is None:
            mode = im.mode
        if mode != im.mode:
            if mode == "RGBA" and im.mode == "RGB":
                blend = 1
            else:
                raise ValueError("mode mismatch")
        if im.mode not in _pil_modes:
            raise _pil_absent("ImageDraw for mode %r" % im.mode,
                              " (Sagebrush's ImageDraw has it for modes 1, L, LA, RGB, RGBA and I;16)")
        self.palette = None
        self._image = im
        # (the pixels it draws on, as Pillow's draw object keeps the image core it was made on: a thumbnail()
        # or close() afterwards leaves it drawing there)
        self._pil_arr = im._pil_a
        self._pil_size = im.size
        self._pil_imode = im.mode
        self._pil_blend = blend
        self.mode = mode
        self.ink = self._pil_draw_ink(-1)
        self.fontmode = "1" if mode in ("1", "P", "I", "F") else "L"
        self.fill = False

    def __getattr__(self, name):
        if name.startswith("__") or name.startswith("_pil_"):
            raise AttributeError("'ImageDraw' object has no attribute %r" % name)
        if name in ("arc", "chord", "pieslice", "rounded_rectangle", "regular_polygon", "shape", "draw",
                    "im"):
            raise _pil_absent("ImageDraw.ImageDraw.%s" % name)
        raise AttributeError("'ImageDraw' object has no attribute %r" % name)

    # -- inks

    def _pil_draw_ink(self, color):
        # (draw_ink: getink in the image's own mode, its four bytes as one int, as Pillow's; an RGB image's
        # ink keeps its alpha, for blending)
        mode = self._pil_imode
        c = color[0] if isinstance(color, tuple) and len(color) == 1 else color
        if isinstance(c, int):
            # (an int: PyLong_AsLongLong first)
            _pil_ink_range(c)
        ink = _pil_ink(color, "RGBA" if mode == "RGB" else mode)
        if not isinstance(c, int):
            # (a tuple: its shape first, then PyArg_ParseTuple's ranges)
            _pil_ink_range(color)
        if mode in ("RGB", "RGBA"):
            b = bytes(ink)
        elif mode == "LA":
            if isinstance(c, int):
                # (an int is getink's ABGR bytes as they are)
                b = bytes(((c >> k) & 255) for k in (0, 8, 16, 24))
            else:
                # (a tuple: its gray a long long, copied into the C ints g and b, which keep its low 32 bits)
                g = _pil_wrap32(operator.index(color[0]))
                b = bytes((ink[0], _pil_clip8(g), _pil_clip8(g), ink[1]))
        elif mode == "I;16":
            b = bytes((ink[0] & 0xFF, ink[0] >> 8, 0, 0))
        else:
            b = bytes((ink[0], 0, 0, 0))
        return struct.unpack("<i", b)[0]

    def getfont(self):
        """The current default font (ImageFont.load_default())."""
        from . import ImageFont
        if not self.font:
            self.font = ImageFont.load_default()
        return self.font

    def _getfont(self, font_size):
        from . import ImageFont
        if font_size is not None:
            return ImageFont.load_default(font_size)
        return self.getfont()

    def _getink(self, ink, fill=None):
        result_ink = None
        result_fill = None
        if ink is None and fill is None:
            if self.fill:
                result_fill = self.ink
            else:
                result_ink = self.ink
        else:
            if ink is not None:
                if isinstance(ink, str):
                    ink = ImageColor.getcolor(ink, self.mode)
                result_ink = self._pil_draw_ink(ink)
            if fill is not None:
                if isinstance(fill, str):
                    fill = ImageColor.getcolor(fill, self.mode)
                result_fill = self._pil_draw_ink(fill)
        return result_ink, result_fill

    def _pil_canvas(self, ink):
        c = _PilCanvas(self._pil_arr, self._pil_size, self._pil_blend)
        c.set_ink(ink)
        return c

    # -- shapes

    def _pil_box(self, xy):
        pts = _pil_flatten(xy)
        if len(pts) != 2:
            raise TypeError("coordinate list must contain exactly 2 coordinates")
        (x0, y0), (x1, y1) = pts
        if x1 < x0:
            raise ValueError("x1 must be greater than or equal to x0")
        if y1 < y0:
            raise ValueError("y1 must be greater than or equal to y0")
        return _pil_cint(x0), _pil_cint(y0), _pil_cint(x1), _pil_cint(y1)

    def bitmap(self, xy, bitmap, fill=None):
        """Draw a bitmap: the ink where a mode 1 or L image is nonzero."""
        bitmap.load()
        ink, fill = self._getink(fill)
        if ink is None:
            ink = fill
        if ink is not None:
            if bitmap.mode not in ("1", "L"):
                raise _pil_absent("ImageDraw.ImageDraw.bitmap of a mode %r image" % bitmap.mode,
                                  " (Sagebrush's ImageDraw draws mode 1 bitmaps)")
            if bitmap.mode == "L":
                raise _pil_absent("ImageDraw.ImageDraw.bitmap of a mode 'L' image (blended)",
                                  " (Sagebrush's ImageDraw draws mode 1 bitmaps)")
            pts = _pil_flatten(xy)
            if len(pts) != 1:
                raise TypeError("coordinate list must contain exactly 1 coordinate")
            self._pil_canvas(ink).bitmap(_pil_cint(pts[0][0]), _pil_cint(pts[0][1]), bitmap._pil_pixels())

    def ellipse(self, xy, fill=None, outline=None, width=1):
        """Draw an ellipse."""
        ink, fill_ink = self._getink(outline, fill)
        if fill_ink is not None:
            box = self._pil_box(xy)
            self._pil_canvas(fill_ink).ellipse(*box, True, 0)
        if ink is not None and ink != fill_ink and width != 0:
            box = self._pil_box(xy)
            self._pil_canvas(ink).ellipse(*box, False, _pil_int_arg(width))

    def circle(self, xy, radius, fill=None, outline=None, width=1):
        """Draw a circle given center coordinates and a radius."""
        ellipse_xy = (xy[0] - radius, xy[1] - radius, xy[0] + radius, xy[1] + radius)
        self.ellipse(ellipse_xy, fill, outline, width)

    def line(self, xy, fill=None, width=1, joint=None):
        """Draw a line, or a connected sequence of line segments."""
        ink = self._getink(fill)[0]
        if ink is not None and width != 0:
            w = _pil_int_arg(width)
            pts = [(_pil_cint(x), _pil_cint(y)) for x, y in _pil_flatten(xy)]
            c = self._pil_canvas(ink)
            # (what is refused is refused before anything is drawn, so that a retry draws on the image as it was)
            if joint == "curve" and width > 4:
                # (Pillow's joints come after its lines and begin with xy[0]: no points is its IndexError)
                xy[0]
                if len(pts) > 2:
                    raise _pil_absent("ImageDraw.ImageDraw.line with joint='curve' (wider than 4)",
                                      " (its joints are pie slices)")
            if w == 1:
                for i in range(len(pts) - 1):
                    c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], check=True)
            if w == 1:
                for i in range(len(pts) - 1):
                    c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1])
                if len(pts) > 1:
                    c.point(pts[-1][0], pts[-1][1])
            else:
                for i in range(len(pts) - 1):
                    c.wide_line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w)

    def point(self, xy, fill=None):
        """Draw one or more individual pixels."""
        ink, fill = self._getink(fill)
        if ink is not None:
            c = self._pil_canvas(ink)
            for x, y in _pil_flatten(xy):
                c.point(_pil_cint(x), _pil_cint(y))

    def polygon(self, xy, fill=None, outline=None, width=1):
        """Draw a polygon."""
        ink, fill_ink = self._getink(outline, fill)
        if ink is not None and ink != fill_ink and width == 1:
            # (an outline that would be refused is refused before the fill is drawn)
            verts = self._pil_vertices(xy)
            c = self._pil_canvas(ink)
            for k in range(len(verts)):
                a, b = verts[k], verts[(k + 1) % len(verts)]
                c.line(a[0], a[1], b[0], b[1], check=True)
        if fill_ink is not None:
            self._pil_canvas(fill_ink).polygon(self._pil_vertices(xy), True, 0)
        if ink is not None and ink != fill_ink and width != 0:
            if width == 1:
                self._pil_canvas(ink).polygon(self._pil_vertices(xy), False, _pil_int_arg(width))
            else:
                # (to avoid expanding the polygon outwards, the fill is the mask)
                verts = self._pil_vertices(xy)
                mask = Image.new("1", self._pil_size)
                mc = _PilCanvas(mask._pil_a, mask.size, 0)
                mc.set_ink(self._getink(1)[0])
                mc.polygon(verts, True, 0)
                # (width * 2 - 1 in the width's own type, as Pillow computes it: a NumPy integer wraps)
                width = _pil_int_arg(width * 2 - 1)
                self._pil_canvas(ink).polygon(verts, False, width, mask._pil_a != 0)

    def _pil_vertices(self, xy):
        pts = _pil_flatten(xy)
        if len(pts) < 2:
            raise TypeError("coordinate list must contain at least 2 coordinates")
        return [(_pil_cint(x), _pil_cint(y)) for x, y in pts]

    def rectangle(self, xy, fill=None, outline=None, width=1):
        """Draw a rectangle."""
        ink, fill_ink = self._getink(outline, fill)
        if fill_ink is not None:
            box = self._pil_box(xy)
            self._pil_canvas(fill_ink).rectangle(*box, True, 0)
        if ink is not None and ink != fill_ink and width != 0:
            box = self._pil_box(xy)
            self._pil_canvas(ink).rectangle(*box, False, _pil_int_arg(width))

    # -- text

    def _pil_text_font(self, font, kwargs):
        from . import ImageFont
        if font is None:
            font = self._getfont(kwargs.get("font_size"))
        if not isinstance(font, ImageFont.ImageFont):
            raise _pil_absent("ImageDraw text with a %s font" % type(font).__name__,
                              " (Sagebrush's PIL has the bitmap default font, ImageFont.load_default())")
        return font

    def text(self, xy, text, fill=None, font=None, anchor=None, spacing=4, align="left", direction=None,
             features=None, language=None, stroke_width=0, stroke_fill=None, embedded_color=False, *args,
             **kwargs):
        """Draw text."""
        if not isinstance(text, (str, bytes, bytearray)):
            raise _pil_absent("ImageDraw.ImageDraw.text of a %s" % type(text).__name__,
                              " (give a str or bytes)")
        font = self._pil_text_font(font, kwargs)
        if embedded_color:
            if self.mode not in ("RGB", "RGBA"):
                raise ValueError("Embedded color supported only in RGB and RGBA modes")
            raise _pil_absent("ImageDraw.ImageDraw.text with embedded_color=True")
        layout = _PilText(text, font, self.mode, spacing, direction, stroke_width or 0)

        def getink(fill):
            ink, fill_ink = self._getink(fill)
            if ink is None:
                return fill_ink
            return ink

        ink = getink(fill)
        if ink is None:
            return
        stroke_ink = None
        if stroke_width:
            stroke_ink = getink(stroke_fill) if stroke_fill is not None else ink
        for x, y, _anchor, line in layout.split(xy, anchor, align):
            mask = font._pil_mask(line)

            def draw_text(ink):
                self._pil_canvas(ink).bitmap(int(x), int(y), mask)

            if stroke_ink is not None:
                draw_text(stroke_ink)
                if ink != stroke_ink:
                    draw_text(ink)
            else:
                draw_text(ink)

    def multiline_text(self, xy, text, fill=None, font=None, anchor=None, spacing=4, align="left",
                       direction=None, features=None, language=None, stroke_width=0, stroke_fill=None,
                       embedded_color=False, *, font_size=None):
        return self.text(xy, text, fill, font, anchor, spacing, align, direction, features, language,
                         stroke_width, stroke_fill, embedded_color, font_size=font_size)

    def textlength(self, text, font=None, direction=None, features=None, language=None, embedded_color=False,
                   *, font_size=None):
        """Get the length of a given string, in pixels."""
        font = self._pil_text_font(font, {"font_size": font_size})
        if embedded_color and self.mode not in ("RGB", "RGBA"):
            raise ValueError("Embedded color supported only in RGB and RGBA modes")
        multiline = ("\n" if isinstance(text, str) else b"\n") in text
        if multiline:
            raise ValueError("can't measure length of multiline text")
        return font.getlength(text)

    def textbbox(self, xy, text, font=None, anchor=None, spacing=4, align="left", direction=None, features=None,
                 language=None, stroke_width=0, embedded_color=False, *, font_size=None):
        """Get the bounding box of a given string, in pixels."""
        font = self._pil_text_font(font, {"font_size": font_size})
        if embedded_color and self.mode not in ("RGB", "RGBA"):
            raise ValueError("Embedded color supported only in RGB and RGBA modes")
        layout = _PilText(text, font, self.mode, spacing, direction, stroke_width or 0)
        bbox = None
        for x, y, _anchor, line in layout.split(xy, anchor, align):
            b = font.getbbox(line)
            b = (b[0] + x, b[1] + y, b[2] + x, b[3] + y)
            if bbox is None:
                bbox = b
            else:
                bbox = (min(bbox[0], b[0]), min(bbox[1], b[1]), max(bbox[2], b[2]), max(bbox[3], b[3]))
        return bbox

    def multiline_textbbox(self, xy, text, font=None, anchor=None, spacing=4, align="left", direction=None,
                           features=None, language=None, stroke_width=0, embedded_color=False, *,
                           font_size=None):
        return self.textbbox(xy, text, font, anchor, spacing, align, direction, features, language,
                             stroke_width, embedded_color, font_size=font_size)


def _pil_tp_name(v):
    # (the type's name as CPython's errors give it: a NumPy scalar's with its module)
    t = type(v)
    return "numpy." + t.__name__ if t.__module__ == "numpy" else t.__name__


def _pil_int_arg(v):
    # (an "i" argument of the C call: an int, or an object with __index__, within a C long and then a C int)
    if isinstance(v, float):
        raise TypeError("'%s' object cannot be interpreted as an integer" % _pil_tp_name(v))
    try:
        i = operator.index(v)
    except TypeError:
        raise TypeError("'%s' object cannot be interpreted as an integer" % _pil_tp_name(v)) from None
    if not -(1 << 63) <= i < (1 << 63):
        raise OverflowError("Python int too large to convert to C long")
    if i > 2147483647:
        raise OverflowError("signed integer is greater than maximum")
    if i < -2147483648:
        raise OverflowError("signed integer is less than minimum")
    return i


def _pil_ink_range(color):
    # (getink's integers: a long long first, the other bands C ints)
    vals = color if isinstance(color, tuple) else (color,)
    for k, v in enumerate(vals):
        if isinstance(v, int):
            if k == 0 and not -(1 << 63) <= v < (1 << 63):
                raise OverflowError("int too big to convert")
            if k > 0 and v > 2147483647:
                raise OverflowError("signed integer is greater than maximum")
            if k > 0 and v < -2147483648:
                raise OverflowError("signed integer is less than minimum")


class _PilText:
    """ImageText.Text's line layout (_split), for the bitmap font."""

    def __init__(self, text, font, mode, spacing, direction, stroke_width=0):
        self.text = text
        self.font = font
        self.mode = mode
        self.spacing = spacing
        self.direction = direction
        self.stroke_width = stroke_width

    def split(self, xy, anchor, align):
        if anchor is None:
            anchor = "lt" if self.direction == "ttb" else "la"
        elif len(anchor) != 2:
            raise ValueError("anchor must be a 2 character string")
        lines = self.text.split("\n") if isinstance(self.text, str) else self.text.split(b"\n")
        if len(lines) == 1:
            return [(xy[0], xy[1], anchor, lines[0])]
        if anchor[1] in "tb" and self.direction != "ttb":
            raise ValueError("anchor not supported for multiline text")
        line_spacing = self.font.getbbox("A")[3] + self.stroke_width + self.spacing
        top = xy[1]
        parts = []
        if self.direction == "ttb":
            left = xy[0]
            for line in lines:
                parts.append((left, top, anchor, line))
                left += line_spacing
            return parts
        widths = [self.font.getlength(line) for line in lines]
        max_width = max(widths) if widths else 0
        max_width = max(0, max_width)
        if anchor[1] == "m":
            top -= (len(lines) - 1) * line_spacing / 2.0
        elif anchor[1] == "d":
            top -= (len(lines) - 1) * line_spacing
        for idx, line in enumerate(lines):
            left = xy[0]
            width_difference = max_width - widths[idx]
            if align in ("left", "justify"):
                pass
            elif align == "center":
                left += width_difference / 2.0
            elif align == "right":
                left += width_difference
            else:
                raise ValueError('align must be "left", "center", "right" or "justify"')
            if align == "justify" and width_difference != 0 and idx != len(lines) - 1:
                words = line.split(" ") if isinstance(line, str) else line.split(b" ")
                if len(words) > 1:
                    if anchor[0] == "m":
                        left -= max_width / 2.0
                    elif anchor[0] == "r":
                        left -= max_width
                    word_widths = [self.font.getlength(word) for word in words]
                    word_anchor = "l" + anchor[1]
                    width_difference = max_width - sum(word_widths)
                    for i, word in enumerate(words):
                        parts.append((left, top, word_anchor, word))
                        left += word_widths[i] + width_difference / (len(words) - 1)
                    top += line_spacing
                    continue
            if anchor[0] == "m":
                left -= width_difference / 2.0
            elif anchor[0] == "r":
                left -= width_difference
            parts.append((left, top, anchor, line))
            top += line_spacing
        return parts


def Draw(im, mode=None):
    """A drawing object for `im` (Pillow's ImageDraw.Draw)."""
    return ImageDraw(im, mode)


def floodfill(image, xy, value, border=None, thresh=0):
    raise _pil_absent("ImageDraw.floodfill")


def getdraw(im=None, hints=None):
    raise _pil_absent("ImageDraw.getdraw (ImageDraw2)")
