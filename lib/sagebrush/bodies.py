"""Many copies of a mesh, balls, rods and tubes for interactive 3D plots.

    from sagebrush.bodies import balls, rods, tube, copies
    from sage_plot3d import cube
    P = [(0,0,0), (1,1,0), (1,0,1)]
    balls(P, .14, colors=["orange", "blue", "red"]) + rods(P, [(0,1), (1,2)])
    tube(P, radii=[.2, .1, .03], material="porcelain")
    copies(cube(size=.25), P, material="metal")

All four give a Graphics3d. Materials are plain, porcelain, metal, glass and
film. With opacity below 1, the interactive view draws only the front layer
of the copies, so they need no sorting. In a dense still picture the copies
are shown by their centres and the connections by lines. Use uniform
scaling for balls, rods and tubes, which stay round under transformations.

The viewer accepts up to 100,000 balls, rods and copies in total, with
at most 10 million triangles after copying. Tubes use the scene's vertex
and index allowances. All coordinates travel as single precision numbers.
"""

import base64
import math
import struct
import sys

# In the installed CPython package this installs the finder for sage_plot3d.
if sys.implementation.name == "cpython" and "_sagebrush_lib" in sys.modules:
    from . import sage

import sage_plot3d as _p3

__all__ = ["balls", "rods", "tube", "copies"]


def _pack(values, code="f"):
    # Keep the calls to pack small even for a large mesh.
    chunks, block = [], []
    for v in values:
        block.append(v)
        if len(block) == 4096:
            chunks.append(struct.pack("<4096" + code, *block))
            block = []
    if block:
        chunks.append(struct.pack("<%d%s" % (len(block), code), *block))
    return base64.b64encode(b"".join(chunks)).decode("ascii")


def _float(v):
    v = float(v)
    if not abs(v) <= 3.4028234663852886e38:
        raise ValueError("expected a finite single precision number")
    return v


def _point(p):
    if isinstance(p, (str, bytes)):
        raise TypeError("a point must be a triple of numbers")
    x, y, z = p
    return (_float(x), _float(y), _float(z))


def _radius(v):
    v = _float(v)
    if v < 1.1754943508222875e-38:
        raise ValueError("a radius must be positive in single precision")
    return v


def _index(i, n):
    j = int(i)
    if j != i or not 0 <= j < n:
        raise ValueError("point indices must be integers from 0 to %d" % (n - 1))
    return j


def _color(c):
    if isinstance(c, int) and 0 <= c <= 0xffffff:
        c = "#%06x" % c
    return _p3._hex(_p3._rgb(c))


def _packed_colors(colors):
    return _pack((int(c[1:], 16) for c in colors), "I")


def _plot(prim, options):
    g, p = _p3._split(options)
    material = p.pop("material", "plain")
    if material not in ("plain", "porcelain", "metal", "glass", "film"):
        raise ValueError("material must be plain, porcelain, metal, glass or film")
    alpha = float(p.pop("opacity", p.pop("alpha", 1)))
    if not 0 <= alpha <= 1:
        raise ValueError("opacity must be from 0 to 1")
    prim.options.update(color=_color(p.pop("color", p.pop("rgbcolor", None))),
                        opacity=alpha, material=material, legend_label=p.pop("legend_label", None))
    if p:
        raise TypeError("unexpected option %r" % next(iter(p)))
    g.setdefault("aspect_ratio", [1, 1, 1])
    return _p3.Graphics3d([prim], **g)


class _Group(_p3._Prim):
    def __init__(self, kind, n, colors, **options):
        super().__init__(**options)
        self.kind, self.n = kind, n
        self.colors = None if colors is None else [_color(c) for c in colors]
        if self.colors is not None and len(self.colors) != n:
            raise ValueError("expected %d colors" % n)

    def describe(self):
        return "%s (%d)%s" % (self.kind, self.n, _p3._label3(self))

    def _object(self):
        obj = dict(type=self.kind, color=self.options["color"], opacity=self.options["opacity"],
                   material=self.options["material"])
        if self.colors is not None:
            obj["colors"] = _packed_colors(self.colors)
        return obj

    def _style(self, i):
        return dict(color=self.colors[i] if self.colors else self.options["color"], opacity=self.options["opacity"])

    def _marks(self, points):
        if self.colors is None:
            return [_p3.Points3(list(points), **self._style(0))]
        return [_p3.Points3([p], **self._style(i)) for i, p in enumerate(points)]


def _ball(center, r, style):
    def pt(t, ph):
        return (center[0] + r*math.cos(t)*math.sin(ph), center[1] + r*math.sin(t)*math.sin(ph),
                center[2] + r*math.cos(ph))
    v, f = _p3._grid(pt, 10, 6, 0, 2*math.pi, 0, math.pi)
    return _p3.Mesh(v, f, **style)


def _segment(a, b, r, s, sides, caps, style):
    z = _p3._norm(tuple(b[i] - a[i] for i in range(3)))
    x = _p3._norm(_p3._cross(z, (1,0,0) if abs(z[0]) < .9 else (0,1,0)))
    y = _p3._cross(z, x)
    vertices, faces = [a, b], []
    for k in range(sides):
        t = 2*math.pi*k/sides
        d = [math.cos(t)*x[i] + math.sin(t)*y[i] for i in range(3)]
        vertices.extend([tuple(a[i] + r*d[i] for i in range(3)), tuple(b[i] + s*d[i] for i in range(3))])
        j, h = 2 + 2*k, 2 + 2*((k+1) % sides)
        faces.append((j, h, h+1, j+1))
        if caps:
            faces.extend([(0, h, j), (1, j+1, h+1)])
    return _p3.Mesh(vertices, faces, **style)


def _single(p):
    return struct.unpack("<3f", struct.pack("<3f", *p))


class _Round(_Group):
    def __init__(self, kind, points, radii, pairs, sides, colors, **options):
        super().__init__(kind, len(pairs) if kind == "rods" else len(points), colors, **options)
        if not self.n or (kind == "tube" and self.n < 2):
            raise ValueError("need at least one ball, rod or tube segment")
        self.xyz, self.radii, self.pairs, self.sides = points, radii, pairs, sides
        for a, b in pairs:
            if _single(points[a]) == _single(points[b]):
                raise ValueError("each segment must have distinct ends in single precision")

    def points(self):
        if self.kind == "rods":
            indices = {i for pair in self.pairs for i in pair}
        else:
            indices = range(len(self.xyz))
        return [tuple(f(self.xyz[i][k] + sign*self.radii[i] for i in indices)
                      for k in range(3)) for f, sign in ((min, -1), (max, 1))]

    def _map(self, T):
        s = _scales(T)
        if min(s) <= 0 or max(s) - min(s) > 1e-10 * max(s):
            raise ValueError("balls, rods and tubes need equal, nonzero scale factors to stay round")
        return _Round(self.kind, [_point(T(p)) for p in self.xyz], [_radius(r*s[0]) for r in self.radii],
                      self.pairs, self.sides, self.colors, **self.options)

    def _object(self):
        obj = super()._object()
        obj["positions"] = _pack(v for p in self.xyz for v in p)
        if self.kind == "tube":
            obj.update(radii=_pack(self.radii), sides=self.sides)
        else:
            obj["radius"] = self.radii[0]
            if self.kind == "rods":
                obj["pairs"] = _pack((i for pair in self.pairs for i in pair), "I")
        return obj

    def _picture(self):
        if self.options["opacity"] == 0:
            return []
        balls = self.kind != "rods"
        faces = (60*self.n if balls else 0) + len(self.pairs)*self.sides*(1 if balls else 3)
        if faces > _p3._SVG_FACES:
            if self.kind == "balls":
                return self._marks(self.xyz)
            if self.kind == "tube":
                return [_p3.Lines(self.xyz, thickness=3, **self._style(0))]
            if self.colors is None:
                pts = [p for a, b in self.pairs for p in (self.xyz[a], self.xyz[b], None)]
                return [_p3.Lines(pts, thickness=2, **self._style(0))]
            return [_p3.Lines([self.xyz[a], self.xyz[b]], thickness=2, **self._style(i))
                    for i, (a, b) in enumerate(self.pairs)]
        out = [_ball(p, self.radii[i], self._style(i)) for i, p in enumerate(self.xyz)] if balls else []
        for i, (a, b) in enumerate(self.pairs):
            out.append(_segment(self.xyz[a], self.xyz[b], self.radii[a], self.radii[b],
                                self.sides, not balls, self._style(i)))
        return out


def _scales(T):
    q = T((0, 0, 0))
    return [math.sqrt(sum((u-v)**2 for u, v in zip(T(e), q))) for e in ((1,0,0), (0,1,0), (0,0,1))]


def balls(positions, radius=.1, colors=None, **options):
    """Draw a ball of the given radius at each point, with optional colors per ball."""
    pts, r = [_point(p) for p in positions], _radius(radius)
    return _plot(_Round("balls", pts, [r]*len(pts), [], 0, colors), options)


def rods(positions, pairs, radius=.05, colors=None, **options):
    """Draw cylinders between points given by pairs of zero-based indices, with optional colors per rod."""
    pts, r = [_point(p) for p in positions], _radius(radius)
    edges = [(_index(i, len(pts)), _index(j, len(pts))) for i, j in pairs]
    return _plot(_Round("rods", pts, [r]*len(pts), edges, 12, colors), options)


def tube(positions, radius=.05, radii=None, sides=12, **options):
    """Join consecutive points with a round tube. Give either one radius or radii per point, and 3 to 32 sides."""
    pts = [_point(p) for p in positions]
    widths = [_radius(radius)]*len(pts) if radii is None else [_radius(r) for r in radii]
    if len(widths) != len(pts):
        raise ValueError("a tube needs one radius at each point")
    if int(sides) != sides or not 3 <= sides <= 32:
        raise ValueError("sides must be an integer from 3 to 32")
    pairs = [(i, i+1) for i in range(len(pts)-1)]
    return _plot(_Round("tube", pts, widths, pairs, int(sides), None), options)


def _matrix(m):
    # Internal matrices are rows. The scene's matrices are flat, in column order.
    m = list(m)
    if len(m) == 3:
        a, b, c = _point(m)
        return ((1,0,0,a), (0,1,0,b), (0,0,1,c), (0,0,0,1))
    rows = tuple(tuple(_float(v) for v in row) for row in m)
    if len(rows) != 4 or any(len(row) != 4 for row in rows) or rows[3] != (0,0,0,1):
        raise ValueError("give a translation triple or a 4 by 4 affine matrix ending in (0,0,0,1)")
    a, b, c = [_single(row[:3]) for row in rows[:3]]
    det = _p3._dot(a, _p3._cross(b, c))
    if not 1.1754943508222875e-38 <= abs(det) <= 3.4028234663852886e38:
        raise ValueError("a matrix needs a nonzero finite determinant in single precision")
    return rows


def _apply(m, p):
    return tuple(_p3._dot(row, p) + row[3] for row in m[:3])


def _after(T, m):
    o = T((0,0,0))
    cols = [T(c) for c in zip(*m[:3])]
    rows = [tuple(cols[j][i] - o[i] for j in range(3)) + (cols[3][i],) for i in range(3)]
    return _matrix(rows + [m[3]])


class _Copies(_Group):
    def __init__(self, mesh, matrices, colors, **options):
        super().__init__("copies", len(matrices), colors, **options)
        self.mesh, self.matrices = mesh, matrices
        if not self.n or not mesh.faces:
            raise ValueError("need a mesh with faces and at least one copy")

    def points(self):
        # Transform the enclosing box instead of visiting every vertex for every copy.
        lo, hi = _p3.Graphics3d([self.mesh]).bounding_box()
        center = [(a+b)/2 for a, b in zip(lo, hi)]
        half = [(b-a)/2 for a, b in zip(lo, hi)]
        lower, upper = [math.inf]*3, [-math.inf]*3
        for m in self.matrices:
            for i, c in enumerate(_apply(m, center)):
                d = sum(abs(m[i][k])*half[k] for k in range(3))
                lower[i], upper[i] = min(lower[i], c-d), max(upper[i], c+d)
        return [tuple(lower), tuple(upper)]

    def _map(self, T):
        return _Copies(self.mesh, [_after(T, m) for m in self.matrices], self.colors, **self.options)

    def _object(self):
        obj = super()._object()
        mesh = self.mesh
        # As in Graphics3d._scene, leave out unused vertices, including holes in a plotted surface.
        remap, idx = {}, []
        for face in mesh.faces:
            ids = [remap.setdefault(i, len(remap)) for i in face]
            for j in range(1, len(ids)-1):
                idx.extend((ids[0], ids[j], ids[j+1]))
        body = dict(type="mesh2", positions=_pack(v for i in remap for v in _point(mesh.vertices[i])),
                    indices=_pack(idx, "I"), color=obj["color"], flat_shading=bool(mesh.options.get("flat")))
        if mesh.colors is not None and not self.colors:
            body["colors"] = _packed_colors(_p3._hex(mesh.colors[i]) for i in remap)
        obj["of"] = body
        obj["matrices"] = _pack(v for m in self.matrices for col in zip(*m) for v in col)
        return obj

    def _picture(self):
        if self.options["opacity"] == 0:
            return []
        mesh = self.mesh
        if self.n > 1 and self.n * len(mesh.faces) > _p3._SVG_FACES:
            lo, hi = _p3.Graphics3d([mesh]).bounding_box()
            center = [(a+b)/2 for a, b in zip(lo, hi)]
            return self._marks(_apply(m, center) for m in self.matrices)
        return [_p3.Mesh([_apply(m, p) if p is not None else None for p in mesh.vertices],
                         mesh.faces, None if self.colors else mesh.colors, **self._style(i))
                for i, m in enumerate(self.matrices)]


def copies(body, matrices, colors=None, **options):
    """Repeat a single mesh at translations or under nonsingular affine maps.

    Give each translation as (dx, dy, dz), each matrix as four rows with
    translation in the last column. For example, copies(cube(), [(0,0,0),
    (2,0,0)], colors=["red", "blue"]). The box around a transformed mesh
    is the transformed original box, which can leave room at the edges.
    """
    if isinstance(body, _p3.Graphics3d) and len(body) == 1:
        body = body[0]
    if not isinstance(body, _p3.Mesh):
        raise TypeError("copies needs a single mesh such as cube() or sphere()")
    if "color" not in options and "rgbcolor" not in options:
        options["color"] = body.color()
    if "opacity" not in options and "alpha" not in options:
        options["opacity"] = body.options.get("opacity", 1)
    return _plot(_Copies(body, [_matrix(m) for m in matrices], colors), options)
