"""The projection of 3-D axes for lib/_matlab_plot.py: data to the plot box, the view and the camera. Loaded by its
first use (_matlab_plot._Proj)."""

import math

import _matlab as _m
from _matlab_plot import _CAMERA_DISTANCE, _CAMERA_NAMES, _CAMERA_NEAR, _colvec, _cross, _log_span, _vec, _viewmtx


class _Proj:
    """data (x, y, z) to (screen x, screen y, depth): the limits' box scaled to the plot
    box (a cube, or the data's proportions with axis equal), then viewed by the axes' camera"""

    def __init__(self, ax):
        self.lim = [_log_span(ax, k, _vec(ax.get_prop(k + "Lim"))) for k in "XYZ"]
        self.log = [_m._text(ax.props[k + "Scale"]) == "log" for k in "XYZ"]
        # (where the limits are along each axis: on a log axis, by decades)
        self.ends = [[math.log10(t) for t in l] if g else l for l, g in zip(self.lim, self.log)]
        spans = [(l[1] - l[0]) or 1.0 for l in self.ends]
        if _m._text(ax.props["DataAspectRatioMode"]) == "manual":
            d = _vec(ax.props.get("DataAspectRatio", _colvec([1.0, 1.0, 1.0])))
            if len(d) != 3:
                d = [1.0, 1.0, 1.0]
            u = [spans[i] / d[i] for i in range(3)]
            self.size = [t / max(u) for t in u]
        else:
            pb = _vec(ax.props.get("PlotBoxAspectRatio", _colvec([1.0, 1.0, 1.0])))
            self.size = [t / max(pb) for t in pb] if len(pb) == 3 and max(pb) > 0 else [1.0, 1.0, 1.0]
        self.spans = spans
        # (an axis whose direction is 'reverse' runs the other way through the box)
        self.sign = [-1.0 if _m._text(ax.props.get(k + "Dir", _m.Char("normal"))) == "reverse" else 1.0 for k in "XYZ"]
        v = _vec(ax.props["View"])
        self.T = _viewmtx(v[0], v[1])
        # the camera, in the plot box's units from its center: the target (at), the distance from it (d), T[2] toward the camera
        self.at, self.d, self.deep = [0.0, 0.0, 0.0], _CAMERA_DISTANCE, _m._text(ax.props["Projection"]) == "perspective"
        self.set_angle = ax.props.get("CameraViewAngle")
        P, C, U = (ax.props.get(k) for k in _CAMERA_NAMES[:3])
        # (as before the camera functions unless one of them, or axis vis3d, had a part in it)
        self.moved = self.deep or any(t is not None for t in (P, C, U, self.set_angle))
        if C is not None:
            self.at = self.box(_vec(C))
        if P is None and U is None:
            return
        f = list(self.T[2])
        if P is not None:
            e = self.box(_vec(P))
            e = [e[i] - self.at[i] for i in range(3)]
            self.d = math.sqrt(sum(t * t for t in e))
            if self.d > 0:
                f = [t / self.d for t in e]
        flat = v[1] == 90 and v[0] % 360 == 0
        ups = [self.box(_vec(U), 0)] if U is not None else [[0.0, 1.0, 0.0]] if flat and P is None else []
        for up in ups + [[0.0, 0.0, 1.0], [0.0, 1.0, 0.0]]:
            q = math.sqrt(sum(t * t for t in up)) or 1.0
            x = _cross([t / q for t in up], f)
            r = math.sqrt(sum(t * t for t in x))
            # (an up direction along the line of sight has no part in it: the next one)
            if r > 1e-12:
                x = [t / r for t in x]
                self.T = (tuple(x), tuple(_cross(f, x)), tuple(f))
                break

    def box(self, p, point=1):
        """a point (point=0: a direction) of the data in the plot box's units"""
        if any(self.log):
            if not point:
                raise _m._err("CameraUpVector with a logarithmic axis is not supported in Sagebrush.")
            # (nothing at or below 0 is shown on a log axis)
            p = [(math.log10(t) if t > 0 else math.nan) if g else t for t, g in zip(p, self.log)]
        u = [(p[i] - self.ends[i][0]) / self.spans[i] - 0.5 if point else p[i] / self.spans[i] for i in range(3)]
        return [u[i] * self.size[i] * self.sign[i] for i in range(3)]

    def data(self, u, point=1):
        p = [u[i] / self.size[i] * self.sign[i] * self.spans[i] + point * (self.ends[i][0] + self.ends[i][1]) / 2 for i in range(3)]
        return [10.0 ** t if g else t for t, g in zip(p, self.log)]

    def eye(self):
        return [self.at[i] + self.d * self.T[2][i] for i in range(3)]

    def turned(self, d):
        """a direction of the data in the view's frame"""
        u = self.box(d, 0)
        return [sum(t[i] * u[i] for i in range(3)) for t in self.T]

    def reach(self, corners=None):
        """how far from the target the scene (corners: points in the box's units; by default the plot box) goes on the
        screen, in the plane of the target; inf when some of it is beside or behind a perspective's camera"""
        out = 0.0
        for c in corners or [[sx * self.size[0] / 2, sy * self.size[1] / 2, sz * self.size[2] / 2]
                             for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]:
            x, y, z = (sum(t[i] * (c[i] - self.at[i]) for i in range(3)) for t in self.T)
            far = 1.0 if not self.deep else (self.d - z) / self.d if self.d > z else 0.0
            out = max(out, max(abs(x), abs(y)) / far if far > 1e-9 else math.inf)
        return out

    def angle(self):
        """the view angle in degrees: the one set, or the smallest that shows the whole plot box"""
        if self.set_angle is not None:
            return self.set_angle
        r = self.reach()
        # (inside a perspective's scene no angle shows it all: a wide one)
        return 2 * math.degrees(math.atan2(r, self.d)) if math.isfinite(r) else 160.0

    def half(self):
        """half the height that the camera sees in the target's plane"""
        return self.d * math.tan(math.radians(self.angle()) / 2) if self.d > 0 else self.reach()

    def flat(self, q):
        """a projected point without its foreshortening, for normals"""
        s = (self.d - q[2]) / self.d if self.deep else 1.0
        return (q[0] * s, q[1] * s, q[2])

    def segment(self, p, q):
        """a line's two ends on the screen, cut where it passes a perspective's camera; None when nothing is before it"""
        if self.deep:
            za, zb = (sum(self.T[2][i] * (u[i] - self.at[i]) for i in range(3)) for u in (self.box(p), self.box(q)))
            top = self.d - 2 * _CAMERA_NEAR
            if min(za, zb) >= top:
                return None
            if max(za, zb) > top:
                t = (top - za) / (zb - za)
                m = [p[i] + t * (q[i] - p[i]) for i in range(3)]
                p, q = (m, q) if za > zb else (p, m)
        return self(*p), self(*q)

    def __call__(self, x, y, z):
        u = self.box((x, y, z))
        u = [u[i] - self.at[i] for i in range(3)]
        T = self.T
        if self.deep:
            x, y, z = (t[0] * u[0] + t[1] * u[1] + t[2] * u[2] for t in T)
            # (a point beside or behind the camera isn't seen)
            s = self.d / (self.d - z) if self.d - z > _CAMERA_NEAR else math.nan
            return x * s, y * s, z
        return (T[0][0] * u[0] + T[0][1] * u[1] + T[0][2] * u[2],
                T[1][0] * u[0] + T[1][1] * u[1] + T[1][2] * u[2],
                T[2][0] * u[0] + T[2][1] * u[1] + T[2][2] * u[2])
