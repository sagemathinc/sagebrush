"""The outlines of matplotlib's box styles beside "square" and "round" (bbox=dict(boxstyle="circle")), loaded when a text
has one.  Ported from Matplotlib 3.11.1 (patches.BoxStyle), Matplotlib License (PSF-based)."""

import math


def outline(name, params, x0, y0, width, height, size):
    """the SVG path of the box style `name` about a text's box (its corner x0, y0, its width and height), the lengths in
    params times size, the font size, in pixels"""
    pad = size * params.get("pad", 0.3)
    if name in ("sawtooth", "roundtooth"):
        return _saw(x0, y0, width, height, pad, size * params.get("tooth_size", params.get("pad", 0.3) / 2), name == "roundtooth")
    if name == "round4":
        return _round4(x0, y0, width, height, pad, size * params.get("rounding_size", 0) or pad / 2)
    x0, y0, width, height = x0 - pad, y0 - pad, width + 2 * pad, height + 2 * pad
    cx, cy = x0 + width / 2, y0 + height / 2
    if name in ("circle", "ellipse"):
        a, b = (max(width, height) / 2,) * 2 if name == "circle" else (width / math.sqrt(2), height / math.sqrt(2))
        return "M%s %sA%s %s 0 1 0 %s %sA%s %s 0 1 0 %s %sZ" % tuple(
            _n(v) for v in (cx - a, cy, a, b, cx + a, cy, a, b, cx - a, cy))
    right = _arrow(x0, y0, width, height, params)
    if name == "rarrow":
        return _polygon(right)
    left = [(2 * cx - x, y) for x, y in right]
    if name == "larrow":
        return _polygon(left)
    # (darrow: each half of it, from the middle, the arrow that way; its reversed heads move back half the box at most)
    right = _arrow(cx, y0, width / 2, height, params)
    return _polygon(right[1:-1] + [(2 * cx - x, y) for x, y in reversed(right[1:-1])])


def _n(v):
    return "%.3f" % v


def _polygon(points):
    return "M" + "L".join("%s %s" % (_n(x), _n(y)) for x, y in points) + "Z"


def _arrow(x0, y0, dx, dy, params):
    # (RArrow, the padded box given)
    head, angle = params.get("head_width", 1.5), params.get("head_angle", 90)
    x1, y1, mid = x0 + dx, y0 + dy, y0 + dy / 2
    wide = head * dy
    s0, s1 = mid - wide / 2, mid + wide / 2
    cot = 1 / math.tan(math.radians(angle / 2))
    if cot > 0:
        tip = x1 + cot * min(dy, wide) / 2
        shaft = tip - cot * wide / 2
        return [(x0, y0), (shaft, y0), (shaft, s0), (tip, mid), (shaft, s1), (shaft, y1), (x0, y1)]
    back = min(-cot * max(wide - dy, 0) / 2, dx)
    m0, m1 = min(s0, y0) - back / cot, max(s1, y1) + back / cot
    return [(x0, y0), (x1 - back, m0), (x1, s0), (x1, s1), (x1 - back, m1), (x0, y1)]


def _round4(x0, y0, width, height, pad, dr):
    width, height = width + 2 * pad - 2 * dr, height + 2 * pad - 2 * dr
    x0, y0 = x0 - pad + dr, y0 - pad + dr
    x1, y1 = x0 + width, y0 + height
    p = [(x0, y0), (x0 + dr, y0 - dr), (x1 - dr, y0 - dr), (x1, y0), (x1 + dr, y0 + dr), (x1 + dr, y1 - dr), (x1, y1),
         (x1 - dr, y1 + dr), (x0 + dr, y1 + dr), (x0, y1), (x0 - dr, y1 - dr), (x0 - dr, y0 + dr), (x0, y0)]
    return _curves(p, "C", 3)


def _curves(p, kind, n):
    return "M%s %s" % (_n(p[0][0]), _n(p[0][1])) + "".join(
        kind + " ".join("%s %s" % (_n(x), _n(y)) for x, y in p[i:i + n]) for i in range(1, len(p) - n + 1, n)) + "Z"


def _saw(x0, y0, width, height, pad, tooth, rounded):
    h = tooth / 2
    width, height = width + 2 * pad - tooth, height + 2 * pad - tooth
    nx, ny = (round((v - tooth) / (tooth * 2)) * 2 for v in (width, height))
    x0, y0 = x0 - pad + h, y0 - pad + h
    x1, y1 = x0 + width, y0 + height

    def line(a, b, n):
        return [a + (b - a) * i / (2 * n) for i in range(2 * n + 1)] if n > 0 else [a]

    def teeth(a, d, n):
        return ([a, a - d, a, a + d] * n)[:2 * n + 2]
    xs = [x0] + line(x0 + h, x1 - h, nx) + teeth(x1, -h, ny) + [x1] + line(x1 - h, x0 + h, nx) + teeth(x0, h, ny)
    ys = teeth(y0, h, nx) + [y0] + line(y0 + h, y1 - h, ny) + teeth(y1, -h, nx) + [y1] + line(y1 - h, y0 + h, ny)
    points = list(zip(xs, ys))
    points.append(points[0])
    return _curves(points, "Q", 2) if rounded else _polygon(points)
