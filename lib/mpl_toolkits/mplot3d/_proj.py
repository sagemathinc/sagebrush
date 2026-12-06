"""The geometry of a 3-D Axes, as Matplotlib 3.11.1's mpl_toolkits.mplot3d computes it (ported from its axes3d.py,
axis3d.py, art3d.py and proj3d.py, NOTICE.md): the box aspect, the projection matrix of a view (elev, azim, roll) at
the camera distance 10, the panes, axis lines, ticks and labels of the box, and a surface's patches and shading.  Plain
Python without NumPy, the same sums in the same order where Matplotlib's are NumPy's elementwise ones; a vertical z
axis only (view_init's vertical_axis='z').

Ported from Matplotlib 3.11.1 (matplotlib License, PSF-based; Copyright (c) 2012- Matplotlib Development Team): NOTICE.md."""

import math

# (the unit cube's corners, by index, that make up the yz, xz and xy planes: axis3d.Axis._PLANES)
PLANES = ((0, 3, 7, 4), (1, 2, 6, 5), (0, 1, 5, 4), (3, 2, 6, 7), (0, 1, 2, 3), (4, 5, 6, 7))
# (axis3d.Axis._AXINFO's juggled coordinates, and the tick direction of each axis at the default position)
JUGGLED = ((1, 0, 2), (0, 1, 2), (0, 2, 1))
TICKDIR = (1, 0, 0)


def box_aspect(aspect=(4.0, 4.0, 3.0), zoom=1.0):
    """Axes3D.set_box_aspect: the box's sides, scaled to the size Matplotlib tuned (its 1.8294640721620434, and 25/24
    for the margins of Matplotlib 3.9)."""
    a = [float(v) for v in aspect]
    k = 1.8294640721620434 * 25 / 24 * zoom / math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
    return [v * k for v in a]


def norm_angle(a):
    """art3d._norm_angle: an angle in degrees as -180 < a <= 180."""
    a = (a + 360) % 360
    if a > 180:
        a = a - 360
    return a


def norm_text_angle(a):
    """art3d._norm_text_angle: a text's angle as -90 < a <= 90 (upright)."""
    a = (a + 180) % 180
    if a > 90:
        a = a - 180
    return a


def _matmul(A, B):
    return [[sum(A[i][k] * B[k][j] for k in range(len(B))) for j in range(len(B[0]))] for i in range(len(A))]


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _unit(v):
    n = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return [c / n for c in v]


def _rotation_about_vector(v, angle):
    vx, vy, vz = _unit(v)
    s, c = math.sin(angle), math.cos(angle)
    t = 2 * math.sin(angle / 2) ** 2
    return [[t * vx * vx + c, t * vx * vy - vz * s, t * vx * vz + vy * s],
            [t * vy * vx + vz * s, t * vy * vy + c, t * vy * vz - vx * s],
            [t * vz * vx - vy * s, t * vz * vy + vx * s, t * vz * vz + c]]


def view_axes(E, R, V, roll):
    """proj3d._view_axes: the unit vectors to the right of the screen, to its top, and out of it."""
    w = _unit([E[i] - R[i] for i in range(3)])
    u = _unit(_cross(V, w))
    v = _cross(w, u)
    if roll != 0:
        Rr = _rotation_about_vector(w, -roll)
        u = [sum(Rr[i][k] * u[k] for k in range(3)) for i in range(3)]
        v = [sum(Rr[i][k] * v[k] for k in range(3)) for i in range(3)]
    return u, v, w


def projection(lims, box, elev, azim, roll, dist=10.0, focal_length=1.0):
    """Axes3D.get_proj: the 4x4 matrix from data coordinates (the limits lims, x0, x1, y0, y1, z0, z1) to the view,
    perspective (focal_length, 1 by default) or orthographic (focal_length inf)."""
    x0, x1, y0, y1, z0, z1 = lims
    dx, dy, dz = (x1 - x0) / box[0], (y1 - y0) / box[1], (z1 - z0) / box[2]
    world = [[1 / dx, 0, 0, -x0 / dx], [0, 1 / dy, 0, -y0 / dy], [0, 0, 1 / dz, -z0 / dz], [0, 0, 0, 1]]
    R = [0.5 * b for b in box]
    e, a = math.radians(elev), math.radians(azim)
    ps = [math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e)]
    eye = [R[i] + dist * ps[i] for i in range(3)]
    V = [0.0, 0.0, -1.0 if abs(math.radians(norm_angle(elev))) > math.pi / 2 else 1.0]
    u, v, w = view_axes(eye, R, V, math.radians(norm_angle(roll)))
    if focal_length == math.inf:
        E = eye
        proj = [[2, 0, 0, 0], [0, 2, 0, 0], [0, 0, -2, 0], [0, 0, -(-dist + dist), -(-dist - dist)]]
    else:
        E = [R[i] + dist * ps[i] * focal_length for i in range(3)]
        zf, zb = -dist, dist
        proj = [[focal_length, 0, 0, 0], [0, focal_length, 0, 0],
                [0, 0, (zf + zb) / (zf - zb), -2 * (zf * zb) / (zf - zb)], [0, 0, -1, 0]]
    view = [[u[0], u[1], u[2], -(u[0] * E[0] + u[1] * E[1] + u[2] * E[2])],
            [v[0], v[1], v[2], -(v[0] * E[0] + v[1] * E[1] + v[2] * E[2])],
            [w[0], w[1], w[2], -(w[0] * E[0] + w[1] * E[1] + w[2] * E[2])],
            [0, 0, 0, 1]]
    return _matmul(proj, _matmul(view, world))


def project(M, x, y, z):
    """proj3d.proj_transform of one point: its (x, y) in the view and its depth."""
    w = M[3][0] * x + M[3][1] * y + M[3][2] * z + M[3][3]
    num = (M[0][0] * x + M[0][1] * y + M[0][2] * z + M[0][3], M[1][0] * x + M[1][1] * y + M[1][2] * z + M[1][3],
           M[2][0] * x + M[2][1] * y + M[2][2] * z + M[2][3])
    if w == 0:
        # (a point in the camera's plane: NumPy's division, infinite or NaN, which nothing draws)
        return tuple(math.copysign(math.inf, v) * math.copysign(1.0, w) if v else math.nan for v in num)
    return (num[0] / w, num[1] / w, num[2] / w)


def cube(M, lims):
    """Axes3D._transformed_cube: the box's 8 corners projected."""
    x0, x1, y0, y1, z0, z1 = lims
    pts = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    return [project(M, *p) for p in pts]


def coord_info(M, lims):
    """axis3d.Axis._get_coord_info: the box's lower and upper corners, its projected corners, and for each axis
    whether its upper plane is the one farther from the viewer (highs)."""
    x0, x1, y0, y1, z0, z1 = lims
    mins = [min(x0, x1), min(y0, y1), min(z0, z1)]
    maxs = [max(x0, x1), max(y0, y1), max(z0, z1)]
    tc = cube(M, (mins[0], maxs[0], mins[1], maxs[1], mins[2], maxs[2]))
    highs, equals = [], []
    for i in range(3):
        m0 = sum(tc[k][2] for k in PLANES[2 * i]) / 4
        m1 = sum(tc[k][2] for k in PLANES[2 * i + 1]) / 4
        highs.append(m0 < m1)
        equals.append(abs(m0 - m1) <= 2.220446049250313e-16)
    if sum(equals) == 2:
        vertical = equals.index(False)
        if vertical == 2:
            highs = [True, True, highs[2]]
        elif vertical == 1:
            highs = [True, highs[1], False]
        else:
            highs = [highs[0], False, False]
    return mins, maxs, tc, highs


def centers_deltas(mins, maxs):
    return [0.5 * (maxs[i] + mins[i]) for i in range(3)], [(maxs[i] - mins[i]) * 0.08 for i in range(3)]


def move_from_center(coord, centers, deltas, axmask):
    """axis3d._move_from_center: each coordinate where axmask is true moved away from the center by its delta."""
    return [coord[i] + (math.copysign(1.0, coord[i] - centers[i]) * deltas[i] if axmask[i] else 0.0) for i in range(3)]


def axis_line(i, minmax, maxmin):
    """axis3d.Axis._get_axis_line_edge_points at the default position: the ends of axis i's line."""
    j = JUGGLED[i]
    p0 = list(minmax)
    p0[j[0]] = maxmin[j[0]]
    p1 = list(p0)
    p1[j[1]] = maxmin[j[1]]
    return p0, p1


def pane(i, tc, highs):
    """axis3d.Axis.active_pane: the projected (x, y) corners of axis i's back pane."""
    plane = PLANES[2 * i + (1 if highs[i] else 0)]
    return [(tc[k][0], tc[k][1]) for k in plane]


def perimeter(a, r0, r1, c0, c1):
    """cbook._array_perimeter of a[r0:r1 + 1, c0:c1 + 1] (a a list of rows): the top row left to right, the right
    column down, the bottom row right to left, the left column up, each without its last element."""
    out = [a[r0][c] for c in range(c0, c1)]
    out += [a[r][c1] for r in range(r0, r1)]
    out += [a[r1][c] for c in range(c1, c0, -1)]
    out += [a[r][c0] for r in range(r1, r0, -1)]
    return out


def normals(polys):
    """art3d._generate_normals: one normal per polygon, from three of its points a third of the way apart."""
    out = []
    for ps in polys:
        n = len(ps)
        a, b, c = ps[0], ps[n // 3], ps[2 * n // 3]
        v1 = [a[k] - b[k] for k in range(3)]
        v2 = [b[k] - c[k] for k in range(3)]
        out.append(_cross(v1, v2))
    return out


def light_direction(azdeg=225.0, altdeg=19.4712):
    """colors.LightSource.direction: the unit vector toward the light."""
    az = math.radians(90 - azdeg)
    alt = math.radians(altdeg)
    return [math.cos(az) * math.cos(alt), math.sin(az) * math.cos(alt), math.sin(alt)]


def shade(colors, norms, direction):
    """art3d._shade_colors: each color (r, g, b, a) darkened by its face's angle to the light, to 0.3 of itself at
    the most (a face whose normal is not finite is shaded as one at right angles to the light); its alpha kept."""
    out = []
    shades = []
    for nv in norms:
        n = math.sqrt(nv[0] * nv[0] + nv[1] * nv[1] + nv[2] * nv[2])
        s = (nv[0] / n * direction[0] + nv[1] / n * direction[1] + nv[2] / n * direction[2]) if n else math.nan
        shades.append(s)
    if not any(s == s for s in shades):
        return [tuple(c) for c in colors]
    for i, s in enumerate(shades):
        c = colors[i] if len(colors) == len(norms) else colors[0]
        if s != s:
            s = 0.0
        # (Normalize(-1, 1), then Normalize(0.3, 1).inverse)
        f = 0.3 + (s - -1) / (1 - -1) * (1 - 0.3)
        out.append((f * c[0], f * c[1], f * c[2], c[3]))
    return out
