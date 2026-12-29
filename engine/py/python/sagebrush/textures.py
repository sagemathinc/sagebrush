"""Mathematical colors on surfaces, for Python and Sage mode.

    from sagebrush.textures import paint, residues
    weave = residues(17, lambda i, j: i*j)
    paint("torus", weave, repeat=(3, 1))

A texture's at(u, v) gives an RGB triple in [0, 1]. Its period is a pair
of translation lengths, or None. For a discrete texture, cells() yields
(corners, rgb) for each piece of one repeat. The colors, positions and
drawing are approximate. Only the integers in a residue table are exact.
The viewer receives an ordinary mesh. It never runs the functions here.
"""

import math
from operator import index

__all__ = ["paint", "residues", "tiling", "hyperbolic", "noise", "level_lines"]

_INK = "#18364a"
_JADE = "#43978d"
_LINEN = "#f4e5bf"
_CLAY = "#c87351"


def _positive(n):
    n = index(n)
    if n < 1:
        raise ValueError("expected a positive integer")
    return n


def _plots():
    # In the native package sage installs the finder for sage_plot3d.
    import sys
    if sys.implementation.name == "cpython" and "_sagebrush_lib" in sys.modules:
        from . import sage
    import sage_plot3d
    return sage_plot3d


def _palette(colors):
    rgb = _plots()._rgb
    return tuple(rgb(c) for c in colors)


def _mix(a, b, t):
    return (a[0] + (b[0] - a[0])*t, a[1] + (b[1] - a[1])*t, a[2] + (b[2] - a[2])*t)


class _Texture:
    period = None
    disk = False

    def __init__(self, sample, period=None):
        self._sample = sample
        self.period = period

    def at(self, u, v):
        """Sample the color at (u, v), before the viewer lights the surface."""
        u, v = float(u), float(v)
        if not (math.isfinite(u) and math.isfinite(v)):
            raise ValueError("expected finite texture coordinates")
        return self._sample(u, v)


class _Table:
    disk = False

    def __init__(self, n, f, colors):
        self.period = (n, n)
        self._f = f
        self._colors = colors

    def value(self, i, j):
        """Exact entry at integer indices, continued periodically in both directions."""
        n = self.period[0]
        return index(self._f(index(i) % n, index(j) % n)) % n

    def at(self, u, v):
        """Color of the unit square with lower left corner (floor(u), floor(v))."""
        a, b = self._colors
        return _mix(a, b, self.value(math.floor(u), math.floor(v)) / max(1, self.period[0] - 1))

    def cells(self):
        """Yield the n by n unit squares and their colors, first index varying fastest."""
        n = self.period[0]
        for j in range(n):
            for i in range(n):
                yield ((i, j), (i+1, j), (i+1, j+1), (i, j+1)), self.at(i, j)


def residues(n, f=None, *, colors=(_INK, _LINEN)):
    """The exact integer table f(i, j) modulo n on 0 <= i,j < n.

    The default gives quadratic residues (i*j)**2 modulo n, including zero.
    A custom f must return integers. Colors interpolate between two endpoints
    and are rounded. Read the integer itself with value(i, j).

        from sagebrush.textures import paint, residues
        silk = residues(23, lambda i, j: i*i + j*j)
        paint("plane", silk)
    """
    if f is None:
        f = lambda i, j: (i*j)**2
    if not callable(f):
        raise TypeError("f must be a function of two indices")
    a, b = _palette(colors)
    return _Table(_positive(n), f, (a, b))


def _chambers(group):
    # One rectangle. In each chamber order the corners by their roles in
    # the motif. p3 distinguishes up/down triangles and both handednesses.
    if group == "p1":
        yield (0, 0), (1, 0), (0, 1), 0
        yield (1, 1), (1, 0), (0, 1), 1
        return
    if group == "p4m":
        for x in (0, 1):
            for y in (0, 1):
                for mid in ((x, 0.5), (0.5, y)):
                    yield (x, y), mid, (0.5, 0.5), 0
        return
    for row in (0, 1):
        h = (0.5-row)*math.sqrt(3)
        y = row*math.sqrt(3)
        for side in (0, 1):
            # Half an upright and half an inverted equilateral triangle.
            a = (side, y)
            b = (0.5, y+h)
            mid = (0.25 + side/2, y+h/2)
            up, down = (0.5, y+h/3), (side, y+2*h/3)
            k = l = shift = 0
            if group == "p3":
                k = 2*row + (side ^ row)
                l = 2*row + (1 - (side ^ row))
                shift = 2 - 4*row
            yield a, (0.5, y), up, k
            yield a, mid, up, l
            yield b, mid, up, k
            yield b, (side, y+h), down, shift+k
            yield b, mid, down, shift+l
            yield a, mid, down, shift+k


def _cross(a, b, c):
    return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])


class _Tiling:
    disk = False

    def __init__(self, group, colors):
        self.period = (1, math.sqrt(3) if group in ("p3", "p6m") else 1)
        self._tiles = []
        for a, b, c, shift in _chambers(group):
            # A scalene three-piece fan with the same proportions in every chamber.
            m = tuple((2*a[k] + 3*b[k] + 5*c[k])/10 for k in (0, 1))
            for i, (p, q) in enumerate(((a, b), (b, c), (c, a))):
                if _cross(p, q, m) < 0:
                    p, q = q, p
                self._tiles.append(((p, q, m), colors[(i+shift) % len(colors)]))

    def cells(self):
        """Yield the colored triangles of a rectangular period."""
        return iter(self._tiles)

    def at(self, u, v):
        """Color of the triangle containing (u, v). On a seam the first match wins."""
        p = (float(u) % 1, float(v) % self.period[1])
        for (a, b, c), color in self._tiles:
            if min(_cross(a, b, p), _cross(b, c, p), _cross(c, a, p)) >= -1e-14:
                return color
        raise ValueError("expected finite texture coordinates")


def tiling(group="p6m", *, colors=(_INK, _JADE, _LINEN, _CLAY)):
    """Repeat a triangular motif by translations (p1), rotations (p3)
    or rotations and mirrors (p4m, p6m). Geometry is rounded.

        from sagebrush.textures import paint, tiling
        paint("plane", tiling("p3"), repeat=(6, 3))
    """
    if group not in ("p1", "p3", "p4m", "p6m"):
        raise ValueError("choose p1, p3, p4m or p6m")
    palette = _palette(colors)
    if not palette:
        raise ValueError("give at least one color")
    return _Tiling(group, palette)


def _reflect(d, wall, a, b):
    # Signed hyperbolic distances (their sinh) to the three mirrors.
    # Reflecting in i negates d_i and adds 2 cos(angle_ij) d_i to d_j.
    # Two of the mirrors meet at a right angle. Keep this arithmetic
    # independent of the real embedding so we can check the relations exactly.
    x, y, z = d
    if wall == 0:
        return -x, y + a*x, z
    if wall == 1:
        return x + a*y, -y, z + b*y
    return x, y + b*z, -z


def hyperbolic(p, q, *, colors=(_INK, _JADE, _LINEN)):
    """A regular {p,q} pattern in the Poincaré unit disk.

    At each vertex q regular p-gons meet.
    Mirrors meet at pi/p, pi/q and pi/2. Distances and the sampled colors
    are rounded. Near the rim the mesh cannot resolve every tile.

        from sagebrush.textures import hyperbolic, paint
        paint("disk", hyperbolic(7, 3), resolution=96)
    """
    p, q = index(p), index(q)
    if p < 3 or q < 3 or (p-2)*(q-2) <= 4:
        raise ValueError("a hyperbolic tiling needs p, q >= 3 and 1/p + 1/q < 1/2")
    edge, field, light = _palette(colors)
    a, b = 2*math.cos(math.pi/p), 2*math.cos(math.pi/q)
    s = math.sin(math.pi/p)
    k = math.sqrt(b*b - 4*s*s)
    spectral = math.hypot(a, b)
    if a == 2 or b == 2:
        raise ValueError("the mirror angle is too small for floating point")

    def sample(u, v):
        r2 = u*u + v*v
        if r2 > 1 + 1e-14:
            raise ValueError("point outside the unit disk")
        if r2 >= 1 - 1e-12:
            return edge
        # The two radial mirrors and the circle centered at (b/k, 0)
        # of radius 2s/k, orthogonal to the rim. Defer division by 1-r².
        d = (-2*v, a*v - 2*s*u, (b*u - k*(1+r2)/2)/s)
        while True:
            x, y, z = d
            if x <= 1e-13 and y <= 1e-13 and z <= 1e-13:
                break
            wall = 0 if x > 1e-13 else 1 if y > 1e-13 else 2
            # The positive eigenvector (a, spectral, b) has negative
            # pairing with the disk. A reflection increases the pairing
            # by (spectral-2)*weight[wall]*d[wall]. Refuse lost precision.
            if a*x + spectral*y + b*z >= 0:
                raise ArithmeticError("point indistinguishable from the disk boundary")
            d = _reflect(d, wall, a, b)
        # A dark grout line on polygon edges and a vein from each center
        # to its corners. Use only mirror distances, even near the rim.
        width = 1-r2
        body = _mix(field, light, 1/(1 + (12*y/width)**2))
        return _mix(edge, body, min(1.0, max(0.0, -15*z/width)))

    texture = _Texture(sample)
    texture.disk = True
    return texture


def _lattice(seed, i, j):
    # Integer-only mixing on the 32-bit lattice, then an exact dyadic fraction.
    mask = 0xffffffff
    x = (seed + i*0x9e3779b9 + j*0x85ebca6b) & mask
    x = ((x ^ (x >> 16))*0x7feb352d) & mask
    x = ((x ^ (x >> 15))*0x846ca68b) & mask
    return (x ^ (x >> 16)) / 4294967296


def noise(seed, *, octaves=4, colors=(_INK, _LINEN)):
    """Smooth periodic value noise on a unit square.

    The integer seed modulo 2**32 fixes the lattice values on every
    machine. Each octave doubles the frequency and halves the weight.
    Interpolation and the final RGB values use floating point.

        from sagebrush.textures import noise, paint
        paint("sphere", noise(803, octaves=5, colors=("#175174", "#d9f1df")))
    """
    seed, octaves = index(seed) & 0xffffffff, _positive(octaves)
    low, high = _palette(colors)

    def sample(u, v):
        x, y = (u % 1)*4, (v % 1)*4
        i = j = 0
        n, weight, value, total = 4, 1.0, 0.0, 0.0
        for _ in range(octaves):
            ix, iy = math.floor(x), math.floor(y)
            i, j = (2*i+ix) % n, (2*j+iy) % n
            x, y = x-ix, y-iy
            t, w = x*x*(3-2*x), y*y*(3-2*y)
            ii, jj = (i+1) % n, (j+1) % n
            lo = (1-t)*_lattice(seed, i, j) + t*_lattice(seed, ii, j)
            hi = (1-t)*_lattice(seed, i, jj) + t*_lattice(seed, ii, jj)
            value += weight*((1-w)*lo + w*hi)
            total += weight
            weight *= 0.5
            n *= 2
            x, y = 2*x, 2*y
        return _mix(low, high, value/total)

    return _Texture(sample, (1, 1))


def level_lines(f, *, step=1, width=0.16, colors=(_INK, _LINEN)):
    """Draw a smooth band at each integer multiple of step on the unit square.

    Width is the fraction of a level interval covered by a band.
    The level sets are sampled, so thin or closely spaced lines may be missed.

        from sagebrush.textures import paint, level_lines
        hills = lambda u, v: (u - 0.5)**2 + (v - 0.5)**2
        paint(lambda u, v: (u, v, hills(u, v)), level_lines(hills, step=0.05))
    """
    ink, ground = _palette(colors)
    step, width = float(step), float(width)
    if not math.isfinite(step) or step <= 0 or not 0 < width <= 1:
        raise ValueError("step must be positive and finite, width in (0, 1]")

    def sample(u, v):
        x = float(f(u, v)) / step
        t = min(1.0, abs(x - round(x))*2/width)
        return _mix(ink, ground, t*t*(3-2*t))

    return _Texture(sample)


def _disk(x, y):
    # Square [-1,1]^2 to the closed unit disk, including the four corners.
    return x*math.sqrt(1-y*y/2), y*math.sqrt(1-x*x/2)


def _chart(surface, w, h):
    if callable(surface):
        return surface
    if surface == "plane":
        return lambda u, v: (u, v, 0.0)
    if surface == "disk":
        return lambda u, v: (*_disk(2*u/w-1, 2*v/h-1), 0.0)
    if surface == "sphere":
        def globe(u, v):
            a, b = 2*math.pi*u/w, math.pi*(v/h-0.5)
            r = math.cos(b)
            return r*math.cos(a), r*math.sin(a), math.sin(b)
        return globe
    if surface == "torus":
        def ring(u, v):
            a, b = 2*math.pi*u/w, 2*math.pi*v/h
            r = 2 + 0.7*math.cos(b)
            return r*math.cos(a), r*math.sin(a), 0.7*math.sin(b)
        return ring
    raise ValueError("give a function of (u, v) or plane, disk, sphere or torus")


def _patch(corners, n, add, faces):
    # Barycentric grid for a triangle, rectangular grid for an axis-aligned
    # table cell. Only vertices of this patch are shared.
    a, b, c = corners[0], corners[1], corners[-1]
    triangle = len(corners) == 3
    last = []
    for j in range(n+1):
        row = []
        for i in range(n+1-j if triangle else n+1):
            u = a[0] + ((b[0]-a[0])*i + (c[0]-a[0])*j)/n
            v = a[1] + ((b[1]-a[1])*i + (c[1]-a[1])*j)/n
            row.append(add(u, v))
            if last and i:
                faces.append((last[i-1], last[i], row[i], row[i-1]))
        if last and triangle:
            faces.append((last[-2], last[-1], row[-1]))
        last = row


def paint(surface, texture, *, repeat=(1, 1), resolution=None, **options):
    """An ordinary Graphics3d, composable with + and show().

    surface is "plane", "disk", "sphere", "torus" or a function (u,v)
    returning three coordinates. The function receives texture coordinates
    over the requested repeats starting at zero, the unit square for level
    lines, or the unit disk for hyperbolic patterns (use "disk" or a function).
    resolution counts subdivisions per tile for discrete textures and per
    side of the whole grid otherwise. Curved shapes and colors are sampled.
    As for other 3D plots, the static SVG may simplify dense meshes.

        from sagebrush.textures import paint, tiling
        floor = paint("plane", tiling("p4m"), repeat=(4, 4))
        floor + paint("sphere", tiling("p6m"), repeat=(6, 2)).translate((2, 2, 1))
    """
    plots = _plots()
    nx, ny = map(_positive, repeat)
    if texture.period is None and (nx, ny) != (1, 1):
        raise ValueError("only periodic textures can repeat")
    w, h = texture.period or (1, 1)
    if texture.disk and surface not in ("disk", "plane") and not callable(surface):
        raise ValueError("paint a hyperbolic pattern on the disk, plane or a function")
    point = _chart("plane" if texture.disk and not callable(surface) else surface, w*nx, h*ny)
    vertices, colors, faces = [], [], []
    options.setdefault("frame", False)
    options.setdefault("aspect_ratio", (1, 1, 1))
    opacity = float(options.pop("opacity", 1))
    if not 0 <= opacity <= 1:
        raise ValueError("opacity must be in [0, 1]")

    def add(u, v):
        if texture.disk:
            u, v = _disk(2*u-1, 2*v-1)
        x, y, z = map(float, point(u, v))
        if not (math.isfinite(x) and math.isfinite(y) and math.isfinite(z)):
            raise ValueError("surface coordinates must be finite")
        vertices.append((x, y, z))
        colors.append(color if color is not None else texture.at(u, v))
        return len(vertices)-1

    color = None
    if hasattr(texture, "cells"):
        if resolution is None:
            # A small pattern still has to go all the way around a torus.
            across = w if isinstance(texture, _Table) else 3
            resolution = 1 if surface == "plane" else math.ceil(18/(across*min(nx, ny)))
        n = _positive(resolution)
        for j in range(ny):
            for i in range(nx):
                for corners, color in texture.cells():
                    _patch([(u+i*w, v+j*h) for u, v in corners], n, add, faces)
    else:
        n = 60 if resolution is None else _positive(resolution)
        _patch(((0, 0), (w*nx, 0), (w*nx, h*ny), (0, h*ny)), n, add, faces)
    return plots.Graphics3d([plots.Mesh(vertices, faces, colors, opacity=opacity)], **options)
