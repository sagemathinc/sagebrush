"""Familiar things for 3D scenes: ground, house, plant (a tree), stairs, person.

    from sagebrush.things import *
    ground() + house() + plant().translate(5, 1, 0) + person().translate(2, -4, 0)

They give a mathematical scene its scale and a place to stand.  They are scenery, drawn by a few parameters: nothing
about them is a mathematical claim.

One unit is one metre in all of them.  Each stands on the plane z = 0, about the origin, with its front towards -y,
where a 3D view first looks from, and is an ordinary Graphics3d (sage_plot3d): add them with +, move them with
translate, rotateZ and scale, show them with show().  They ask for true proportions (aspect_ratio=1), and ground()
also leaves out the box of axes around the scene (ground(frame=True) keeps it).

Every function also takes opacity, material (a name kept with each surface, for a view that draws materials) and the
options of a 3D picture, such as title, azimuth and elevation.  The same arguments give the same thing on every
machine: a seed runs through a small generator of whole numbers of our own.
"""

import math

try:
    from sage_plot3d import Graphics3d, Mesh, _rgb, _split
except ImportError:  # (the CPython package: its Sage layer finds the 3D graphics)
    from . import sage as _sage  # noqa: F401
    from sage_plot3d import Graphics3d, Mesh, _rgb, _split

__all__ = ["ground", "hills", "house", "plant", "stairs", "person"]

_GRASS = "#9cc676"
_EARTH = "#b58a68"
_WALL = "#fff0d9"
_ROOF = "#cf6347"
_TRIM = "#fffaf0"
_DOOR = "#46908a"
_LIGHT = "#ffcf62"
_STONE = "#e6d5bb"
_BARK = "#9c7257"
_CROWN = {"round": "#7db562", "fir": "#4f9270", "bare": _BARK, "golden": "#ffa632"}
_SHIRT = "#4a8cc0"
_TROUSERS = "#666580"
_SKIN = "#dba47c"
_HAIR = "#6d4c3d"


# ------------------------------------------------------------------ the arguments

def _number(what, x, positive=True):
    """x as a float; what: its name in a refusal, such as 'house: width'"""
    try:
        if isinstance(x, (str, bytes)):
            raise TypeError
        v = float(x)
    except (TypeError, ValueError, OverflowError):
        raise TypeError("%s must be a number, not %.60r" % (what, x)) from None
    if not math.isfinite(v):
        raise ValueError("%s must be finite, not %s" % (what, v))
    if positive and v <= 0:
        raise ValueError("%s must be positive, not %s" % (what, v))
    return v


def _whole(what, x, least=None):
    """x as an int, from an int or an integer of Sage's; least: the smallest allowed"""
    try:
        if isinstance(x, (float, str, bytes)):
            raise TypeError
        v = int(x)
        if v != x:
            raise TypeError
    except (TypeError, ValueError, OverflowError):
        raise TypeError("%s must be a whole number, not %.60r" % (what, x)) from None
    if least is not None and v < least:
        raise ValueError("%s must be at least %d, not %d" % (what, least, v))
    return v


def _choice(what, x, names):
    if not isinstance(x, str) or x not in names:
        raise ValueError("%s must be one of %s, not %.60r" % (what, ", ".join('"%s"' % n for n in names), x))
    return x


class _Builder:
    """The surfaces of one thing, collected and then made into a Graphics3d."""

    def __init__(self, name, size, options):
        self.gopts, p = _split(options)
        self.gopts.setdefault("aspect_ratio", 1)
        opacity = _number(name + ": opacity", p.pop("opacity", 1), positive=False)
        if not 0 <= opacity <= 1:
            raise ValueError("%s: opacity must be from 0 to 1, not %s" % (name, opacity))
        self.common = {"opacity": opacity}
        material = p.pop("material", None)
        if material is not None:
            if not isinstance(material, str):
                raise TypeError("%s: material must be a name, not %.60r" % (name, material))
            self.common["material"] = material
        if p:
            raise TypeError("%s() has no option %s" % (name, ", ".join(repr(k) for k in sorted(p))))
        # (a thing's own coordinates are kept to about a 5000th of its size: a millimetre for a house)
        self.digits = 3 - min(0, math.floor(math.log10(size)))
        self.prims = []

    def add(self, what, verts, faces, color, colors=None, flat=False):
        if not faces:
            return
        d = self.digits
        o = dict(self.common, color=color, what=what)
        if flat:
            o["flat"] = True
        self.prims.append(Mesh([(round(x, d) + 0.0, round(y, d) + 0.0, round(z, d) + 0.0) for x, y, z in verts], faces, colors, **o))

    def done(self):
        return Graphics3d(self.prims, **self.gopts)


# ------------------------------------------------------------------ chance and shapes

class _Chance:
    """Numbers that look random, from a seed: s -> 48271 s mod 2^31 - 1, in whole numbers, so the same everywhere."""

    def __init__(self, seed):
        self.s = (seed * 7919 + 104729) % 2147483647 or 1
        for _ in range(4):
            self.next()

    def next(self):
        self.s = self.s * 48271 % 2147483647
        return self.s / 2147483647

    def between(self, a, b):
        return a + (b - a) * self.next()


def _mix(a, b, t):
    t = min(1.0, max(0.0, t))
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


def _shades(color):
    """(dark, light): color in the shade, where red and gold turn to rust and green to a cooler green, and in the sun"""
    c = _rgb(color)
    q = (0.86, 0.58, 0.46) if c[0] > c[1] else (0.58, 0.72, 0.70)
    return (c[0] * q[0], c[1] * q[1], c[2] * q[2]), _mix(c, (1.0, 0.92, 0.56), 0.32)


def _box(verts, faces, lo, hi, bottom=True):
    """The box from lo to hi, its corners added to verts and its quads (seen from outside) to faces."""
    n = len(verts)
    (a, b, c), (d, e, f) = lo, hi
    verts += [(a, b, c), (d, b, c), (d, e, c), (a, e, c), (a, b, f), (d, b, f), (d, e, f), (a, e, f)]
    faces += [(n, n + 1, n + 5, n + 4), (n + 1, n + 2, n + 6, n + 5), (n + 2, n + 3, n + 7, n + 6),
              (n + 3, n, n + 4, n + 7), (n + 4, n + 5, n + 6, n + 7)]
    if bottom:
        faces.append((n + 3, n + 2, n + 1, n))


def _rings(verts, faces, rings, start=None, end=None):
    """The surface through closed rings of equally many points, closed by the points start and end if given.
    (Counterclockwise rings going up are seen from outside.)"""
    m, n = len(rings[0]), len(verts)
    for r in rings:
        verts += r
    for k in range(len(rings) - 1):
        a, b = n + k * m, n + (k + 1) * m
        faces += [(a + i, a + (i + 1) % m, b + (i + 1) % m, b + i) for i in range(m)]
    if start is not None:
        faces += [(n + (i + 1) % m, n + i, len(verts)) for i in range(m)]
        verts.append(start)
    if end is not None:
        a = n + (len(rings) - 1) * m
        faces += [(a + i, a + (i + 1) % m, len(verts)) for i in range(m)]
        verts.append(end)


def _unit(v):
    n = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) or 1.0
    return (v[0] / n, v[1] / n, v[2] / n)


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _tube(verts, faces, path, radii, sides, side=(1.0, 0.0, 0.0), flat=1.0, start=0.0, end=0.0):
    """A tube along path with a radius at each point; flat: its thickness across `side`, as a part of its width; start
    and end: how far its rounded ends reach beyond the path, as a part of the radius there (None: open, inside another
    part).  A last radius of 0 is a point."""
    rings, u = [], side
    last = len(path) - 1
    turns = [(math.cos(2 * math.pi * i / sides), math.sin(2 * math.pi * i / sides)) for i in range(sides)]
    for k, (p, r) in enumerate(zip(path, radii)):
        q, s = path[min(k + 1, last)], path[max(k - 1, 0)]
        t = _unit((q[0] - s[0], q[1] - s[1], q[2] - s[2]))
        d = u[0] * t[0] + u[1] * t[1] + u[2] * t[2]  # (the frame is carried along, so that the tube doesn't twist)
        u = _unit((u[0] - d * t[0], u[1] - d * t[1], u[2] - d * t[2]))
        w = _cross(t, u)
        rings.append([tuple(p[j] + r * (c * u[j] + flat * s_ * w[j]) for j in range(3)) for c, s_ in turns])
        if k == 0:
            first = None if start is None else tuple(p[j] - start * r * t[j] for j in range(3))
        if k == last:
            tip = None if end is None else tuple(p[j] + end * r * t[j] for j in range(3))
    if radii[-1] == 0:
        rings.pop()
    _rings(verts, faces, rings, first, tip)


_BALLS = {}


def _ball(n):
    """(points, triangles) of the unit sphere: an icosahedron's faces, each cut into n*n triangles"""
    if n in _BALLS:
        return _BALLS[n]
    t = (1 + math.sqrt(5)) / 2
    V = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t),
         (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8),
         (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    ids, points, faces = {}, [], []

    def at(f, i, j):  # the point i/n of the way to the second corner and j/n to the third
        key = tuple(sorted((v, w) for v, w in zip(f, (n - i - j, i, j)) if w))
        if key not in ids:
            ids[key] = len(points)
            points.append(_unit(tuple(sum(V[v][c] * w for v, w in key) for c in range(3))))
        return ids[key]
    for f in F:
        for i in range(n):
            for j in range(n - i):
                faces.append((at(f, i, j), at(f, i + 1, j), at(f, i, j + 1)))
                if i + j < n - 1:
                    faces.append((at(f, i + 1, j), at(f, i + 1, j + 1), at(f, i, j + 1)))
    _BALLS[n] = points, faces
    return _BALLS[n]


# ------------------------------------------------------------------ ground

def hills(seed=1, size=20, height=1.2):
    """Gentle hills, as a function h(x, y): low in the middle, up to about `height` metres high further out.
    ground(height=hills(3)) draws them, and h(x, y) is where a thing at (x, y) stands.

    INPUT:

    - ``seed`` -- a whole number: another seed, other hills
    - ``size`` -- the size of the ground they are for
    - ``height`` -- the height of the highest, in metres

    EXAMPLES::

        sage: from sagebrush.things import ground, hills, plant  # sagebrush only
        sage: h = hills(3)  # sagebrush only
        sage: h(0, 0)  # sagebrush only
        0.0
        sage: ground(height=h) + plant().translate(6, 5, h(6, 5))  # sagebrush only
        Graphics3d Object
    """
    chance = _Chance(_whole("hills: seed", seed))
    R = _number("hills: size", size) / 2
    top = _number("hills: height", height, positive=False)
    turn = chance.between(0, 2 * math.pi)
    # (round hills at three places around the middle)
    knolls = []
    for k in range(3):
        a = turn + 2 * math.pi * (k + chance.between(-0.18, 0.18)) / 3
        far, wide = chance.between(0.54, 0.64) * R, chance.between(0.24, 0.31) * R
        knolls.append((far * math.cos(a), far * math.sin(a), wide, top * (1.0, 0.75, 0.55)[k]))

    def h(x, y):
        x, y = float(x), float(y)
        r = math.hypot(x, y) / R
        s, t = min(1.0, max(0.0, (r - 0.2) / 0.3)), min(1.0, max(0.0, (0.86 - r) / 0.2))
        return s * s * (3 - 2 * s) * t * t * (3 - 2 * t) * sum(z * math.exp(-((x - a) ** 2 + (y - b) ** 2) / (w * w)) for a, b, w, z in knolls)
    return h


def ground(size=20, height=None, color=_GRASS, kind="island", **options):
    """A round piece of ground, its top at z = 0: a low island with a soft rim, or a thin disk.

    INPUT:

    - ``size`` -- how far it is across, in metres
    - ``height`` -- nothing for flat ground, a function f(x, y) for its height, or a whole number, the seed of gentle
      :func:`hills`; close to the rim the height goes down to 0
    - ``color`` -- the color of the grass
    - ``kind`` -- "island" or "disk"

    EXAMPLES::

        sage: from sagebrush.things import *  # sagebrush only
        sage: ground()  # sagebrush only
        Graphics3d Object
        sage: ground(12, height=lambda x, y: x*y/40, kind="disk")  # sagebrush only
        Graphics3d Object
    """
    size = _number("ground: size", size)
    _choice("ground: kind", kind, ("island", "disk"))
    R = size / 2
    if height is None:
        f = None
    elif callable(height):
        f = height
    else:
        f = hills(_whole("ground: height (a function f(x, y), or a seed)", height), size, 0.06 * size)
    B = _Builder("ground", size, options)
    B.gopts.setdefault("frame", False)
    dark, light = _shades(color)
    base = _rgb(color)
    island = kind == "island"
    chance = _Chance(11)
    waves = [(k, chance.between(0.4, 1.0) * a, chance.between(0, 2 * math.pi)) for k, a in ((2, 0.022), (3, 0.022), (5, 0.012), (8, 0.006))]
    m = 48

    def reach(a):  # (an island's coast isn't quite round)
        return 1 + sum(w * math.sin(k * a + p) for k, w, p in waves) if island else 1.0

    angles = [2 * math.pi * i / m for i in range(m)]
    far = [reach(a) for a in angles]
    # the grass: rings out to the rim, which bends down
    drop = 0.014 * size if island else 0.008 * size
    inner = [0.07, 0.15, 0.23, 0.31, 0.39, 0.47, 0.55, 0.63, 0.71, 0.79, 0.86, 0.92]
    rows = [(r, 0.0) for r in inner] + ([(0.968, 0.04), (0.992, 0.36), (1.0, 1.0)] if island else [(0.985, 0.0), (0.997, 0.3), (1.0, 1.0)])

    def level(x, y, r):
        if f is None:
            return 0.0
        z = _number("ground: the height at (%.3g, %.3g)" % (x, y), f(x, y), positive=False)
        s = min(1.0, max(0.0, (0.97 - r) / 0.12))
        return z * s * s * (3 - 2 * s)

    def tone(x, y, r):  # (light and shade in wide soft patches, and a paler rim)
        u, v = 9 * x / size, 9 * y / size
        t = 0.5 + 0.20 * math.sin(u + 1.3 * math.sin(0.9 * v + 0.5)) + 0.16 * math.sin(1.7 * v - 0.8 * u + 2.0)
        c = _mix(_mix(dark, base, 0.55), _mix(base, light, 0.5), t)
        return _mix(c, light, 0.5 * max(0.0, (r - 0.8) / 0.2) ** 2)
    rings, colors = [], []
    for r, down in rows:
        ring = []
        for a, w in zip(angles, far):
            q = R * r * (1 + (w - 1) * r * r)
            x, y = q * math.cos(a), q * math.sin(a)
            ring.append((x, y, level(x, y, r) - down * drop))
            colors.append(tone(x, y, r))
        rings.append(ring)
    verts, faces = [], []
    _rings(verts, faces, rings)
    faces += [(i, len(verts), (i + 1) % m) for i in range(m)]
    verts.append((0.0, 0.0, level(0.0, 0.0, 0.0)))
    colors.append(tone(0.0, 0.0, 0.0))
    # (rings that go outwards on a surface seen from above run the other way round)
    B.add("ground", verts, [tuple(reversed(q)) for q in faces], color, colors)
    # below the rim: the island's earth, or the disk's flat underside, always below the grass, however deep its valleys
    verts, faces = [], []
    if island:
        n = 24
        # (how far the earth is moved down: `under` is a depth it surely has, unmoved, at a part r of the way to the coast;
        # out there it takes part in the move only by `share`, since it hangs on the rim)
        deeper = 0.0
        under = ((1.0, 0.014), (0.90, 0.056), (0.66, 0.114), (0.33, 0.166), (0.0, 0.205))
        for (_, down), ring in zip(rows[:-1], rings):
            for (x, y, z), a in zip(ring, far):
                deep = -z - down * drop  # (the depth of the valley here, without the rim's own bend)
                if deep <= 0:
                    continue
                r = min(0.999, 1.01 * math.hypot(x, y) / (R * a))
                k = next(k for k in range(4) if r >= under[k + 1][0])
                (r1, d1), (r0, d0) = under[k], under[k + 1]
                there = d0 + (d1 - d0) * (r - r0) / (r1 - r0)
                deeper = max(deeper, (deep + (0.01 - there) * size) / min(1.0, (1 - r) / 0.10))
        deeper = max(deeper, -level(0.0, 0.0, 0.0) - 0.19 * size)
        rim, rings = rings[-1], []
        for r, down in ((0.975, 0.062), (0.72, 0.125), (0.36, 0.182)):
            ring = []
            for i in range(n):
                a, w = angles[2 * i], far[2 * i]
                q = R * r * w * chance.between(0.93, 1.05)
                ring.append((q * math.cos(a), q * math.sin(a), -size * down * chance.between(0.92, 1.08) - deeper))
            rings.append(ring)
        _rings(verts, faces, rings, end=(0.0, 0.0, -0.205 * size - deeper))
        # (up to the rim, which has twice as many points)
        k = len(verts)
        verts += rim
        faces += [(i, k + 2 * i, k + 2 * i + 1, k + (2 * i + 2) % m, (i + 1) % n) for i in range(n)]
        B.add("earth", verts, [tuple(reversed(q)) for q in faces], _EARTH, flat=True)
    else:
        low = min(0.0, level(0.0, 0.0, 0.0), *(p[2] for ring in rings[:-3] for p in ring)) - drop
        verts = list(rings[-1])
        if low < -drop:  # (sides from the rim down to the base)
            verts += [(x, y, low) for x, y, _ in verts]
            faces = [(i, i + m, (i + 1) % m + m, (i + 1) % m) for i in range(m)]
        k = len(verts)
        faces += [(k - m + (i + 1) % m, k - m + i, k) for i in range(m)]
        verts.append((0.0, 0.0, low))
        B.add("underside", verts, faces, _EARTH, flat=True)
    return B.done()


# ------------------------------------------------------------------ house

def house(width=5, depth=4, height=4.5, roof=_ROOF, chimney=True, windows=2, door=True, color=_WALL, **options):
    """A small house with a gabled roof, its front towards -y.

    INPUT:

    - ``width``, ``depth`` -- its walls along x and y, in metres
    - ``height`` -- up to the ridge of the roof
    - ``roof``, ``color`` -- the colors of the roof and of the walls
    - ``chimney``, ``door`` -- whether it has them
    - ``windows`` -- how many are lit at the front; the other sides have one each, and 0 leaves all of them out

    EXAMPLES::

        sage: from sagebrush.things import house  # sagebrush only
        sage: house()  # sagebrush only
        Graphics3d Object
        sage: house(8, 5, 6, windows=4, roof='slategray').rotateZ(0.3)  # sagebrush only
        Graphics3d Object
    """
    W, D, H = _number("house: width", width), _number("house: depth", depth), _number("house: height", height)
    windows = _whole("house: windows", windows, 0)
    B = _Builder("house", max(W, D, H), options)
    small = min(W, D, H)
    thick, over = 0.035 * small, 0.085 * small  # the roof's thickness and overhang
    eave, ridge = 0.60 * H, H - thick
    slope = (ridge - eave) / (D / 2)
    head = min(2.05, 0.74 * eave)               # the height of the door and the tops of the windows
    sill, deep = 0.45 * head, min(0.10, 0.03 * small)
    levels = [0.0, sill, head, eave]
    wall, trim, light, leaf = ([], []), ([], []), ([], []), ([], [])

    def quad(part, *corners):
        n = len(part[0])
        part[0].extend(corners)
        part[1].append(tuple(range(n, n + len(corners))))

    def side(length, place, openings, gable):
        """One wall, `length` long, seen from outside with its left end at u = 0; place(u, z, d): the point at u and
        height z, d deep in the wall; openings: [(kind, u0, u1)] from left to right."""
        us = [0.0]
        for _, a, b in openings:
            us += [a, b]
        us.append(length)
        verts, faces = wall
        n, m = len(verts), len(us)
        verts.extend(place(u, z, 0) for z in levels[:3] for u in us)
        for i in range(m - 1):
            kind = openings[i // 2][0] if i % 2 else ""
            for k in range(2):
                if not (kind == "door" or kind and k == 1):
                    faces.append((n + k * m + i, n + k * m + i + 1, n + (k + 1) * m + i + 1, n + (k + 1) * m + i))
        # (what is above the openings, in one piece, from its highest point)
        k = len(verts)
        verts += [place(0.0, eave, 0), place(length, eave, 0)]
        if gable:
            verts.append(place(length / 2, ridge, 0))
        faces.append((*((k + 2,) if gable else ()), k, *range(n + 2 * m, n + 3 * m), k + 1))
        for kind, a, b in openings:
            low = 0.0 if kind == "door" else sill
            # (the sides of the opening, then what closes it, set back in the wall)
            quad(trim, place(a, low, 0), place(a, low, deep), place(a, head, deep), place(a, head, 0))
            quad(trim, place(b, low, deep), place(b, low, 0), place(b, head, 0), place(b, head, deep))
            quad(trim, place(a, head, deep), place(b, head, deep), place(b, head, 0), place(a, head, 0))
            if kind == "door":
                quad(leaf, place(a, low, deep), place(b, low, deep), place(b, head, deep), place(a, head, deep))
                continue
            quad(trim, place(a, low, 0), place(b, low, 0), place(b, low, deep), place(a, low, deep))
            bar = 0.05 * (b - a)
            x = [a, (a + b) / 2 - bar, (a + b) / 2 + bar, b]
            z = [low, (low + head) / 2 - bar, (low + head) / 2 + bar, head]
            if kind == "narrow":
                z = [low, head]
            for i in range(3):
                for k in range(len(z) - 1):
                    quad(trim if i == 1 or k == 1 else light, place(x[i], z[k], deep), place(x[i + 1], z[k], deep),
                         place(x[i + 1], z[k + 1], deep), place(x[i], z[k + 1], deep))

    front = windows + (1 if door else 0)
    openings = []
    for i in range(front):
        slot = W / front if front > 1 else W
        kind = "door" if door and i == front // 2 else "window"
        half = min(0.5, 0.30 * slot) if kind == "door" else min(0.48, 0.29 * slot)
        # (a little closer together than evenly spread)
        middle = W / 2 + (i - (front - 1) / 2) * slot * 0.96
        openings.append((kind, middle - half, middle + half))

    def one(kind, half):
        half = min(half, 0.2 * D, 0.2 * W)
        return [(kind, (W if kind == "window" else D) / 2 - half, (W if kind == "window" else D) / 2 + half)] if windows else []
    side(W, lambda u, z, d: (u - W / 2, d - D / 2, z), openings, False)
    side(D, lambda u, z, d: (W / 2 - d, u - D / 2, z), one("narrow", 0.36), True)
    side(W, lambda u, z, d: (W / 2 - u, D / 2 - d, z), one("window", 0.48), False)
    side(D, lambda u, z, d: (d - W / 2, D / 2 - u, z), one("narrow", 0.36), True)
    B.add("house walls", wall[0], wall[1], color, flat=True)

    # the roof: two slabs that meet at the ridge, reaching beyond the walls
    x, y = W / 2 + over, D / 2 + over
    z = ridge - slope * y
    sunk = 0.15 * thick
    up = thick * math.sqrt(1 + slope * slope)
    # (each slab as seen from its eave.  What is above the wall and beyond the gables are pieces of their own, so that a
    # still picture, which draws the pieces from the farthest to the nearest, gets the overhang right)
    verts, faces = [], []
    for s in (-1, 1):
        n, a = len(verts), y - 1.6 * over
        for b, c in ((y, z - sunk), (y, z - sunk + up), (a, ridge - slope * a - sunk + up), (0.0, H)):
            verts += [(-s * t, s * b, c) for t in (-x, 1.2 * over - x, x - 1.2 * over, x)]
        verts += [(s * x, 0.0, ridge - sunk), (-s * x, 0.0, ridge - sunk)]
        faces += [(n + 4 * k + i, n + 4 * k + i + 1, n + 4 * k + i + 5, n + 4 * k + i + 4) for k in range(3) for i in range(3)]
        faces += [(n + 16, n + 17, n + 3, n + 2, n + 1, n), (n + 16, n, n + 4, n + 8, n + 12), (n + 17, n + 15, n + 11, n + 7, n + 3)]
    B.add("roof", verts, faces, roof, flat=True)

    if chimney:
        verts, faces = [], []
        a, b, c, e = 0.055 * small, -0.27 * W, 0.12 * D, H + 0.09 * H
        _box(verts, faces, (b - a, c - a, H - slope * (c + a) - 2 * up), (b + a, c + a, e - 0.4 * a), bottom=False)
        _box(verts, faces, (b - 1.35 * a, c - 1.35 * a, e - 0.4 * a), (b + 1.35 * a, c + 1.35 * a, e))
        B.add("chimney", verts, faces, _mix(_rgb(roof), _rgb(_STONE), 0.45), flat=True)
    if door:
        verts, faces = [], []
        _, a, b = openings[front // 2]
        _box(verts, faces, (a - W / 2 - deep, -D / 2 - 0.45 * (b - a), 0.0), (b - W / 2 + deep, -D / 2, min(0.12, 0.06 * head)), bottom=False)
        B.add("doorstep", verts, faces, _STONE, flat=True)
        B.add("door", leaf[0], leaf[1], _DOOR, flat=True)
    B.add("window frames", trim[0], trim[1], _TRIM, flat=True)
    B.add("lit windows", light[0], light[1], _LIGHT, flat=True)
    return B.done()


# ------------------------------------------------------------------ tree

def plant(height=5, seed=1, kind="round", color=None, **options):
    """A tree as it stands in a garden.

    INPUT:

    - ``height`` -- in metres
    - ``seed`` -- a whole number: another seed, another tree of the same kind
    - ``kind`` -- "round" (green, with a full crown), "golden" (the same in autumn), "fir" or "bare" (branches only)
    - ``color`` -- the color of its crown, instead of the kind's own (of a bare tree: its bark)

    EXAMPLES::

        sage: from sagebrush.things import plant  # sagebrush only
        sage: plant()  # sagebrush only
        Graphics3d Object
        sage: sum(plant(kind="fir", seed=k).translate(3*k, 0, 0) for k in range(4))  # sagebrush only
        Graphics3d Object
    """
    H = _number("plant: height", height)
    chance = _Chance(_whole("plant: seed", seed))
    _choice("plant: kind", kind, tuple(_CROWN))
    B = _Builder("tree", H, options)
    color = _CROWN[kind] if color is None else color
    _rgb(color)  # (a wrong color is refused here)
    {"fir": _fir, "bare": _bare}.get(kind, _leafy)(B, H, chance, color)
    return B.done()


def _trunk(verts, faces, H, top, lean, r, sides=8):
    """A trunk from the ground to the height `top`, wider at its foot; lean: where its top is"""
    x, y = lean
    path = [(0.0, 0.0, 0.0), (0.03 * x, 0.03 * y, 0.10 * top), (0.25 * x, 0.25 * y, 0.42 * top), (x, y, top)]
    _tube(verts, faces, path, [1.75 * r, 1.12 * r, 0.92 * r, 0.66 * r], sides, end=None)
    verts[:] = [(x, y, max(0.0, z)) for x, y, z in verts]


def _leafy(B, H, chance, color):
    a = chance.between(0, 2 * math.pi)
    lean = (0.05 * H * math.cos(a), 0.05 * H * math.sin(a))
    centre = (0.8 * lean[0], 0.8 * lean[1], 0.64 * H)
    verts, faces = [], []
    fork = 0.36 * H
    _trunk(verts, faces, H, 0.52 * H, lean, 0.030 * H)
    a = chance.between(0, 2 * math.pi)
    for k in range(3):  # (the branches that carry the crown)
        b = a + 2 * math.pi * (k + chance.between(-0.12, 0.12)) / 3
        out = chance.between(0.13, 0.17) * H
        s = chance.between(0.62, 0.8)
        foot = (s * lean[0], s * lean[1], fork * chance.between(0.86, 1.05))
        _tube(verts, faces, [foot, (foot[0] + 0.5 * out * math.cos(b), foot[1] + 0.5 * out * math.sin(b), foot[2] + 0.07 * H),
                             (foot[0] + out * math.cos(b), foot[1] + out * math.sin(b), foot[2] + 0.17 * H)],
              [0.017 * H, 0.013 * H, 0.009 * H], 6, start=None, end=None)
    B.add("trunk", verts, faces, _BARK)
    # the crown: a ball with rounded swellings, spread evenly and then moved a little by chance; lighter above and on
    # the swellings, darker below and between them
    swellings = []
    n = 17
    for k in range(n):
        z = 1 - (2 * k + 1) / n + chance.between(-0.05, 0.05)
        b = 2.399963 * k + chance.between(-0.3, 0.3) + a
        s = math.sqrt(max(0.0, 1 - z * z))
        swellings.append((s * math.cos(b), s * math.sin(b), z, chance.between(0.36, 0.52), chance.between(0.17, 0.26)))
    wide, tall = 0.225 * H * chance.between(0.95, 1.05), 0.235 * H
    points, triangles = _ball(7)
    dark, light = _shades(color)
    verts, colors = [], []
    for x, y, z in points:
        best = 0.0
        for u, v, w, high, broad in swellings:
            q = 1 - (1 - x * u - y * v - z * w) / broad
            if q > 0:
                best = max(best, high * math.sqrt(q))
        r = 1 + best
        verts.append((centre[0] + wide * r * x, centre[1] + wide * r * y, centre[2] + tall * r * z * (1.0 if z > 0 else 0.80)))
        colors.append(_mix(dark, light, -0.04 + 0.42 * (z + 1) / 2 + 1.2 * best + chance.between(-0.07, 0.07)))
    top = max(v[2] for v in verts)
    s = (H - centre[2]) / (top - centre[2])  # (its highest point is at the asked height)
    B.add("crown", [(x, y, centre[2] + (z - centre[2]) * s if z > centre[2] else z) for x, y, z in verts], triangles, color, colors)


def _fir(B, H, chance, color):
    verts, faces = [], []
    _tube(verts, faces, [(0.0, 0.0, 0.0), (0.0, 0.0, 0.05 * H), (0.0, 0.0, 0.3 * H)], [0.036 * H, 0.025 * H, 0.02 * H], 8)
    B.add("trunk", verts, faces, _BARK)
    dark, light = _shades(color)
    m = 18
    verts, faces, colors = [], [], []
    low, tiers = 0.13 * H, 5
    for k in range(tiers):
        # each tier: a skirt of hanging branch tips, its tip inside the tier above
        t = k / (tiers - 1)
        z0 = low + (0.66 * H - low) * t ** 0.92
        z1 = min(H, z0 + (0.36 - 0.06 * t) * H) if k < tiers - 1 else H
        r = H * (0.225 - 0.125 * t) * chance.between(0.95, 1.05)
        turn = chance.between(0, 2 * math.pi)
        rim, middle, under = [], [], []
        for i in range(m):
            a = turn + 2 * math.pi * i / m
            q = r * (1.0 if i % 2 else 0.80) * chance.between(0.94, 1.06)
            d = (0.0 if i % 2 else 0.028 * H) + chance.between(-0.006, 0.006) * H
            rim.append((q * math.cos(a), q * math.sin(a), z0 + d))
            middle.append((0.50 * r * math.cos(a), 0.50 * r * math.sin(a), z0 + 0.36 * (z1 - z0)))
            under.append((0.30 * r * math.cos(a), 0.30 * r * math.sin(a), z0 + 0.05 * H))
        _rings(verts, faces, [under, rim, middle], start=(0.0, 0.0, z0 + 0.06 * H), end=(0.0, 0.0, z1))
        colors += [dark] * m
        colors += [_mix(dark, light, 0.62 + 0.2 * t if i % 2 else 0.4 + 0.2 * t) for i in range(m)]
        colors += [_mix(dark, light, 0.34 + 0.2 * t)] * m
        colors += [dark, _mix(dark, light, 0.15 if k < tiers - 1 else 0.8)]
    B.add("fir branches", verts, faces, color, colors)


def _bare(B, H, chance, color):
    verts, faces = [], []

    def grow(p, d, length, r, depth):
        """a branch from p in the direction d, and the branches on it"""
        path, radii, sides = [p], [r], (8, 5, 4, 3)[depth]
        steps = 3 if depth < 2 else 2
        for k in range(steps):
            # (it wanders a little, and turns towards the light)
            d = _unit((d[0] + chance.between(-0.16, 0.16), d[1] + chance.between(-0.16, 0.16), d[2] + (0.05 if depth == 0 else 0.13)))
            p = tuple(p[j] + d[j] * length / steps for j in range(3))
            path.append(p)
            radii.append(r * (1 - (0.42 if depth < 3 else 1) * (k + 1) / steps))
        if depth == 0:
            path.insert(1, tuple(path[0][j] + 0.25 * (path[1][j] - path[0][j]) for j in range(3)))
            radii.insert(1, r)
            radii[0] = 1.6 * r
        _tube(verts, faces, path, radii, sides, start=0.0 if depth == 0 else None, end=0.0 if depth == 3 else None)
        if depth == 3:
            return
        n = (5, 4, 3)[depth]
        turn = chance.between(0, 2 * math.pi)
        for k in range(n):
            # the last one goes on from the end, the others leave along the way
            t = 1.0 if k == n - 1 else 0.46 + 0.5 * (k + chance.between(0, 0.6)) / (n - 1)
            s = t * (len(path) - 1)
            i = min(int(s), len(path) - 2)
            s -= i
            q = tuple(path[i][j] + (path[i + 1][j] - path[i][j]) * s for j in range(3))
            u = _unit(_cross(d, (1.0, 0.0, 0.0) if abs(d[0]) < 0.8 else (0.0, 1.0, 0.0)))
            w = _cross(d, u)
            a = turn + 2.4 * k
            open_ = chance.between(0.15, 0.3) if k == n - 1 else chance.between(0.75, 1.05)
            e = tuple(d[j] * math.cos(open_) + (u[j] * math.cos(a) + w[j] * math.sin(a)) * math.sin(open_) for j in range(3))
            here = r * (1 - 0.42 * t)
            grow(q, e, length * chance.between(0.56, 0.72), here * (1 if k == n - 1 else 0.62), depth + 1)
    grow((0.0, 0.0, 0.0), (chance.between(-0.05, 0.05), chance.between(-0.05, 0.05), 1.0), 0.42, 0.030, 0)
    s = H / max(v[2] for v in verts)
    B.add("bare branches", [(x * s, y * s, max(0.0, z * s)) for x, y, z in verts], faces, color)


# ------------------------------------------------------------------ stairs

def stairs(steps=8, width=1, rise=0.18, run=0.28, turn=0, color=_STONE, **options):
    """Stairs: straight up from the origin towards +y, or winding about the z-axis.

    INPUT:

    - ``steps`` -- how many
    - ``width`` -- in metres
    - ``rise``, ``run`` -- the height of each step, and its depth (of winding stairs: along the middle of the step)
    - ``turn`` -- the angle in radians that they turn through in all: 2*pi is once around, counterclockwise, and a
      negative angle clockwise
    - ``color`` -- of the stone

    EXAMPLES::

        sage: from sagebrush.things import stairs  # sagebrush only
        sage: stairs(10).bounding_box()  # sagebrush only
        ((-0.5, 0.0, 0.0), (0.5, 2.8, 1.8))
        sage: stairs(24, turn=2*pi)  # sagebrush only
        Graphics3d Object
    """
    n = _whole("stairs: steps", steps, 1)
    width, rise, run = _number("stairs: width", width), _number("stairs: rise", rise), _number("stairs: run", run)
    turn = _number("stairs: turn", turn, positive=False)
    B = _Builder("stairs", max(width, n * rise, n * run), options)
    if turn:
        middle = n * run / abs(turn)  # the radius where a step is `run` deep
        if middle < 0.56 * width:
            raise ValueError("stairs: %d steps with a run of %.4g are too few for a turn of %.4g radians at width %.4g: take at least %d steps, "
                             "or a smaller turn or width" % (n, run, turn, width, math.ceil(0.56 * width * abs(turn) / run - 1e-9)))
        cut = max(1, math.ceil(abs(turn) / n / 0.21))  # (a wide step's curved edge in pieces)
        under = 1.5 * rise                             # winding stairs hang free, so thick below the steps
        # (they start in front, at -y, going round)
        ways = [-math.pi / 2 + turn * i / (n * cut) for i in range(n * cut + 1)]

        def across(i):
            c, s = math.cos(ways[i]), math.sin(ways[i])
            a, b = middle - width / 2, middle + width / 2
            return ((a * c, a * s), (b * c, b * s)) if turn > 0 else ((b * c, b * s), (a * c, a * s))
    else:
        cut, under = 1, None

        def across(i):
            return ((-width / 2, i * run), (width / 2, i * run))

    def bottom(i):
        return 0.0 if under is None else max(0.0, i * rise / cut - under)
    treads, body = ([], []), ([], [])

    def quad(part, *corners):
        k = len(part[0])
        part[0].extend(corners)
        part[1].append((k, k + 1, k + 2, k + 3))
    for k in range(n):
        low, high = k * rise, (k + 1) * rise
        l, r = across(k * cut)
        quad(body, (*l, low), (*r, low), (*r, high), (*l, high))  # the riser
        for i in range(k * cut, (k + 1) * cut):
            (a, b), (c, d) = across(i), across(i + 1)
            z, w = bottom(i), bottom(i + 1)
            quad(treads, (*a, high), (*b, high), (*d, high), (*c, high))
            quad(body, (*b, z), (*d, w), (*d, high), (*b, high))
            quad(body, (*c, w), (*a, z), (*a, high), (*c, high))
            quad(body, (*c, w), (*d, w), (*b, z), (*a, z))
    l, r = across(n * cut)
    quad(body, (*r, bottom(n * cut)), (*l, bottom(n * cut)), (*l, n * rise), (*r, n * rise))
    c = _rgb(color)
    B.add("steps", treads[0], treads[1], _mix(c, (1.0, 0.97, 0.9), 0.35), flat=True)
    B.add("stairs", body[0], body[1], c, flat=True)
    return B.done()


# ------------------------------------------------------------------ person

def person(height=1.75, pose="stand", color=_SHIRT, **options):
    """A simple figure of a person, looking towards -y.

    INPUT:

    - ``height`` -- standing, in metres
    - ``pose`` -- "stand", "wave" (one arm up) or "sit" (on the ground, or on whatever is at z = 0, knees drawn up)
    - ``color`` -- of the shirt

    EXAMPLES::

        sage: from sagebrush.things import person  # sagebrush only
        sage: person(), person(1.2, pose="wave", color='goldenrod')  # sagebrush only
        (Graphics3d Object, Graphics3d Object)
    """
    H = _number("person: height", height)
    _choice("person: pose", pose, ("stand", "wave", "sit"))
    B = _Builder("person", H, options)
    _rgb(color)  # (a wrong color is refused here)
    skin, shirt, trousers, shoes, hair = (([], []) for _ in range(5))
    sit = pose == "sit"
    # (all in parts of the height; hip: the height of the hip joints)
    hip = 0.047 if sit else 0.475
    back = 0.05 if sit else 0.0  # sitting, the back leans a little

    def at(y, z):  # a point of the upper body, z above the hips
        return y + back * z / 0.3, hip + z

    def body(*rows):  # [(y, z above the hips, radius)]
        return [(0.0, *at(y, z)) for y, z, _ in rows], [r for _, _, r in rows]

    def limb(part, path, radii, sides=8, dome=False, **o):
        """dome: a rounder first end"""
        if dome:
            d = _unit(tuple(path[1][j] - path[0][j] for j in range(3)))
            path = [tuple(path[0][j] - 0.55 * radii[0] * d[j] for j in range(3)), *path]
            radii = [0.76 * radii[0], *radii]
            o["start"] = 0.42
        _tube(part[0], part[1], [tuple(H * v for v in p) for p in path], [H * r for r in radii], sides, **o)

    path, radii = body((0.0, -0.022, 0.101), (0.0, 0.03, 0.104), (0.0, 0.225, 0.110), (0.0, 0.300, 0.088), (0.0, 0.338, 0.042))
    limb(shirt, path, radii, 10, flat=0.70, start=0.08, end=0.2)
    path, radii = body((0.0, 0.32, 0.031), (0.0, 0.39, 0.030))
    limb(skin, path, radii, 7, start=None, end=None)
    # the head, with hair as a cap a little outside it, open to the face
    y, z = at(-0.008, 0.438)
    r = 0.082

    def edge(b, c):  # how high the hair's edge is on the unit ball, in the direction (.., b, c)
        front = 0.5 - 0.5 * b / math.sqrt(max(1e-9, 1 - c * c))  # 1 in front, 0 at the back
        return -0.66 + 1.24 * min(1.0, max(0.0, front)) ** 1.4
    points, triangles = _ball(3)
    n, hidden = len(skin[0]), set()
    for a, b, c in points:
        q = r
        if c > edge(b, c) + 0.14:  # (well inside the hair)
            q = 0.88 * r
            hidden.add(len(skin[0]) - n)
        skin[0].append((H * 0.94 * q * a, H * (y + 0.97 * q * b), H * (z + 1.12 * q * c)))
    skin[1].extend(tuple(n + i for i in f) for f in triangles if not hidden.issuperset(f))
    rings = []
    for q, big in ((0.0, 1.04), (0.34, 1.085), (0.72, 1.09), (0.94, 1.09)):  # (from its edge to the crown of the head)
        ring = []
        for i in range(14):
            a = 2 * math.pi * i / 14
            low = edge(math.sin(a), 0.0)
            s = low + (1 - low) * q
            c = math.sqrt(1 - s * s)
            ring.append((H * 0.94 * big * r * c * math.cos(a), H * (y + 0.97 * big * r * c * math.sin(a)), H * (z + 1.12 * big * r * s)))
        rings.append(ring)
    _rings(hair[0], hair[1], rings, end=(0.0, H * y, H * (z + 1.12 * 1.09 * r)))

    for s in (-1, 1):
        # a leg and its shoe
        if sit:
            foot = (s * 0.066, -0.318, 0.045)
            limb(trousers, [(s * 0.050, 0.0, hip), (s * 0.068, -0.190, 0.212), (s * 0.069, -0.238, 0.190), (s * 0.066, -0.302, 0.055)],
                 [0.060, 0.050, 0.046, 0.036], 6, start=0.4, end=None)
        else:
            foot = (s * 0.056, 0.006, 0.045)
            limb(trousers, [(s * 0.047, 0.0, hip - 0.01), (s * 0.051, -0.004, 0.27), (s * 0.055, 0.004, 0.05)],
                 [0.047, 0.045, 0.038], 7, start=None)
        x, y, _ = foot
        limb(shoes, [(x, y + 0.026, 0.026), (x, y - 0.03, 0.027), (x * 1.08, y - 0.080, 0.021)], [0.030, 0.035, 0.027], 6,
             flat=0.80, start=0.45, end=0.55)
        # an arm: shoulder, elbow, wrist, hand
        y, z = at(0.0, 0.272)
        shoulder = (s * 0.098, y, z)
        if pose == "wave" and s < 0:
            elbow, wrist, hand = (-0.195, -0.014, 0.800), (-0.232, -0.03, 0.925), (-0.236, -0.034, 0.962)
        elif sit:
            elbow, wrist, hand = (s * 0.150, -0.070, 0.225), (s * 0.090, -0.176, 0.270), (s * 0.072, -0.205, 0.279)
        else:
            elbow, wrist, hand = (s * 0.142, 0.006, 0.612), (s * 0.154, -0.020, 0.482), (s * 0.153, -0.026, 0.448)
        limb(shirt, [shoulder, elbow, wrist], [0.042, 0.033, 0.028], 7, dome=True)
        d = _unit(tuple(hand[j] - wrist[j] for j in range(3)))
        limb(skin, [wrist, hand, tuple(hand[j] + 0.021 * d[j] for j in range(3))], [0.019, 0.028, 0.019], 6, start=None, end=0.45)
    # (the soles at 0, and the top of the hair at the asked height)
    parts = (("clothes", trousers, _TROUSERS), ("shirt", shirt, color), ("shoes", shoes, _HAIR), ("head and hands", skin, _SKIN), ("hair", hair, _HAIR))
    for what, (verts, faces), c in parts:
        B.add(what, verts, faces, c)
    low = min(v[2] for q in B.prims for v in q.vertices)
    high = max(v[2] for v in hair[0])
    s = 1.0 if sit else H / (high - low)
    for q in B.prims:
        q.vertices = [(x, y, round((z - low) * s, B.digits) + 0.0) for x, y, z in q.vertices]
    return B.done()
