"""The camera of an axes and a light by its angles: campos, camtarget, camup, camva, camproj, camorbit, campan, camroll,
camdolly, camlookat, lightangle.  The camera itself is lib/_matlab_plot.py's _Proj.

Rotations are made in the plot box's units, so that an angle is the one on the screen whatever the limits are.  What
each function does is MathWorks' page of it; the directions of camorbit's and camroll's angles, which those pages leave open,
follow GNU Octave's manual (the camera goes right and up; it rolls clockwise), not checked against MATLAB.
"""

import math

import _matlab as _m
import _matlab_plot as _p
from _matlab_fn import bi


def _number(name, v):
    if _m._istext(v):
        try:
            # (command syntax: camroll 10)
            x = float(_m._text(v))
        except ValueError:
            x = math.nan
    else:
        x = float(_m._farr(v).reshape(-1)[0]) if _m._isnumlike(v) and _m._numel(v) == 1 and _m._farr(v).dtype.kind != "c" else math.nan
    if not math.isfinite(x):
        raise _m._err("%s: the angles and distances must be finite real numbers." % name)
    return x


def _axes_first(args):
    """(axes, the other arguments): the first argument if it is an axes, else the current axes"""
    if args and isinstance(args[0], _p.Axes):
        args[0].check_valid()
        return args[0], list(args[1:])
    return _p.gca(), list(args)


def _count(name, args, *allowed):
    if len(args) < min(allowed):
        raise _m._err("Not enough input arguments.", "MATLAB:minrhs")
    if len(args) > max(allowed) or len(args) not in allowed:
        raise _m._err("%s: wrong number of input arguments." % name, "MATLAB:maxrhs")


def _nothing(name, nargout):
    if nargout:
        raise _m._err("%s returns nothing when it changes the camera." % name, "MATLAB:maxlhs")


def _property(name, prop, nargout, args):
    ax, args = _axes_first(args)
    _count(name, args, 0, 1)
    if not args:
        return ax.mget(prop)
    v = args[0]
    word = _m._text(v).lower() if _m._istext(v) else None
    if prop != "Projection":
        if word == "mode":
            return ax.mget(prop + "Mode")
        if word is not None and word not in ("auto", "manual"):
            raise _m._err("%s: the word is 'mode', 'auto' or 'manual'." % name)
    _nothing(name, nargout)
    ax.mset(prop + "Mode" if word is not None and prop != "Projection" else prop, v)
    return _m.NOVAL


@bi("campos")
def campos_(nargout, *args):
    """the camera's position: read, set to [x y z], or its mode"""
    return _property("campos", "CameraPosition", nargout, args)


@bi("camtarget")
def camtarget_(nargout, *args):
    """the point the camera looks at: read, set to [x y z], or its mode"""
    return _property("camtarget", "CameraTarget", nargout, args)


@bi("camup")
def camup_(nargout, *args):
    """the direction that is up in the picture: read, set to [x y z], or its mode"""
    return _property("camup", "CameraUpVector", nargout, args)


@bi("camva")
def camva_(nargout, *args):
    """the camera's view angle in degrees: read, set, or its mode"""
    return _property("camva", "CameraViewAngle", nargout, args)


@bi("camproj")
def camproj_(nargout, *args):
    """the projection, orthographic or perspective: read or set"""
    return _property("camproj", "Projection", nargout, args)


def _cos_sin(deg):
    """exact at the quarter turns"""
    return {0: (1.0, 0.0), 90: (0.0, 1.0), 180: (-1.0, 0.0), 270: (0.0, -1.0)}.get(deg % 360) or (
        math.cos(math.radians(deg)), math.sin(math.radians(deg)))


def _unit(v):
    r = math.sqrt(sum(t * t for t in v))
    return _p._colvec([t / r for t in v])


def _turn(v, axis, deg):
    """v turned by deg degrees about the unit vector axis, counterclockwise seen from its tip (Rodrigues' formula)"""
    c, s = _cos_sin(deg)
    k = sum(a * b for a, b in zip(axis, v)) * (1 - c)
    x = _p._cross(axis, v)
    return [v[i] * c + x[i] * s + axis[i] * k for i in range(3)]


def _set(ax, **values):
    """camera properties set together, none of them if one can't be"""
    keep, angle_held = dict(ax.props), getattr(ax, "angle_held", False)
    try:
        for k, v in values.items():
            ax.set_camera(k, v)
    except _m.MatlabError:
        ax.props.clear()
        ax.props.update(keep)
        ax.angle_held = angle_held
        raise
    # (axis vis3d's angle is still only held)
    ax.angle_held = angle_held and "CameraViewAngle" not in values
    ax.touch()


def _rotation(name, args):
    """(axes, its projection, theta, phi, in the camera's coordinates?, the unit axis in the plot box's units)"""
    ax, args = _axes_first(args)
    _count(name, args, 2, 3, 4)
    theta, phi = _number(name, args[0]), _number(name, args[1])
    word = _m._text(args[2]).lower() if len(args) > 2 and _m._istext(args[2]) else "data" if len(args) < 3 else ""
    if word not in ("data", "camera"):
        raise _m._err("%s: the coordinate system is 'data' or 'camera'." % name)
    if word == "camera" and len(args) > 3:
        raise _m._err("%s: a direction is given with 'data' only." % name)
    d = args[3] if len(args) > 3 else _m.Char("z")
    if _m._istext(d):
        d = {"x": [1.0, 0.0, 0.0], "y": [0.0, 1.0, 0.0], "z": [0.0, 0.0, 1.0]}.get(_m._text(d).lower())
    else:
        d = _p._vec(d) if _m._isnumlike(d) and _m._farr(d).dtype.kind != "c" else None
    if d is None or len(d) != 3 or not all(math.isfinite(t) for t in d) or not any(d):
        raise _m._err("%s: the direction is 'x', 'y', 'z' or a vector of 3 finite numbers, not all 0." % name)
    p = _p._Proj(ax)
    b = p.box(d, 0)
    r = math.sqrt(sum(t * t for t in b))
    return ax, p, theta, phi, word == "camera", [t / r for t in b]


def _up(ax, p):
    return p.box(_p._vec(ax.camera_value("CameraUpVector")), 0)


@bi("camorbit")
def camorbit_(nargout, *args):
    """camorbit(dtheta, dphi[, 'data'|'camera'[, direction]]): the camera turned about its target, up by dphi and then right
    by dtheta, its up direction with it"""
    ax, p, theta, phi, own, axis = _rotation("camorbit", args)
    _nothing("camorbit", nargout)
    right, up, back = p.T
    pitch = lambda v: _turn(v, right, -phi)
    if own:
        axis = pitch(up)
    back, U = (_turn(pitch(v), axis, theta) for v in (back, _up(ax, p)))
    _set(ax, CameraTarget=_p._colvec(p.data(p.at)), CameraPosition=_p._colvec(p.data([p.at[i] + p.d * back[i] for i in range(3)])),
         CameraUpVector=_unit(p.data(U, 0)))
    return _m.NOVAL


@bi("campan")
def campan_(nargout, *args):
    """campan(dtheta, dphi[, 'data'|'camera'[, direction]]): the target turned about the camera, up by dphi and then right by
    dtheta, the camera's up direction with it"""
    ax, p, theta, phi, own, axis = _rotation("campan", args)
    _nothing("campan", nargout)
    right, up, back = p.T
    pitch = lambda v: _turn(v, right, phi)
    if own:
        axis = pitch(up)
    back, U = (_turn(pitch(v), axis, -theta) for v in (back, _up(ax, p)))
    e = p.eye()
    _set(ax, CameraPosition=_p._colvec(p.data(e)), CameraTarget=_p._colvec(p.data([e[i] - p.d * back[i] for i in range(3)])),
         CameraUpVector=_unit(p.data(U, 0)))
    return _m.NOVAL


@bi("camroll")
def camroll_(nargout, *args):
    """camroll(dtheta): the camera turned clockwise about its line of sight, so the picture turns counterclockwise"""
    ax, args = _axes_first(args)
    _count("camroll", args, 1)
    _nothing("camroll", nargout)
    p = _p._Proj(ax)
    # (clockwise seen from behind the camera: the direction toward the camera points at the one who sees it so)
    _set(ax, CameraUpVector=_unit(p.data(_turn(list(p.T[1]), list(p.T[2]), -_number("camroll", args[0])), 0)))
    return _m.NOVAL


@bi("camdolly")
def camdolly_(nargout, *args):
    """camdolly(dx, dy, dz[, 'movetarget'|'fixtarget'[, 'camera'|'data']]): the camera moved, with its target or without"""
    ax, args = _axes_first(args)
    _count("camdolly", args, 3, 4, 5)
    _nothing("camdolly", nargout)
    d = [_number("camdolly", v) for v in args[:3]]
    words = [_m._text(v).lower() if _m._istext(v) else "" for v in args[3:]] + ["movetarget", "camera"][len(args) - 3:]
    if words[0] not in ("movetarget", "fixtarget"):
        raise _m._err("camdolly: the target mode is 'movetarget' or 'fixtarget'.")
    if words[1] == "pixels":
        raise _m._err("camdolly: 'pixels' is not supported in Sagebrush.")
    if words[1] not in ("camera", "data"):
        raise _m._err("camdolly: the coordinate system is 'camera' or 'data'.")
    p = _p._Proj(ax)
    if words[1] == "data":
        s = p.box(d, 0)
    else:
        # (1 to the right takes the scene from the middle to the left edge: half of what is seen.  dz: that part of the
        # way to the target)
        h = p.half()
        s = [h * (d[0] * p.T[0][i] + d[1] * p.T[1][i]) - d[2] * p.d * p.T[2][i] for i in range(3)]
    e = p.eye()
    _set(ax, CameraPosition=_p._colvec(p.data([e[i] + s[i] for i in range(3)])),
         CameraTarget=_p._colvec(p.data([p.at[i] + (s[i] if words[0] == "movetarget" else 0.0) for i in range(3)])))
    return _m.NOVAL


@bi("camlookat")
def camlookat_(nargout, *args):
    """camlookat, camlookat(ax), camlookat(objects): the camera moved, its direction and view angle kept, so that the objects'
    bounding box about fills the axes"""
    _count("camlookat", args, 0, 1)
    _nothing("camlookat", nargout)
    if not args or isinstance(args[0], _p.Axes):
        ax, _ = _axes_first(args)
        objs = list(ax.children)
    else:
        objs = _m._handles(args[0]) if isinstance(args[0], (_p.GObj, _m.HandleArr)) else []
        for o in objs:
            if not isinstance(o, _p.GObj) or not isinstance(o.parent, _p.Axes):
                raise _m._err("camlookat: the objects must be plotted in an axes.")
            o.check_valid()
        ax = objs[0].parent if objs else None
        if any(o.parent is not ax for o in objs):
            raise _m._err("camlookat: the objects must be in one axes.")
    ends = []
    for k in "xyz":
        rs = [r for r in (o.extent(k) for o in objs if hasattr(o, "extent")) if r is not None]
        # (what has no z is drawn at 0)
        ends.append((min(r[0] for r in rs), max(r[1] for r in rs)) if rs else (0.0, 0.0) if k == "z" else None)
    if None in ends:
        raise _m._err("camlookat: there is no plotted object to look at.")
    p = _p._Proj(ax)
    # (the angle before the camera moves)
    angle = p.angle()
    t = math.tan(math.radians(angle) / 2)
    p.at = p.box([(a + b) / 2 for a, b in ends])
    corners = [p.box([x, y, z]) for x in ends[0] for y in ends[1] for z in ends[2]]
    out = 0.0
    for c in corners:
        x, y, z = (sum(r[i] * (c[i] - p.at[i]) for i in range(3)) for r in p.T)
        # (the distance at which this corner is at the edge; in perspective, a nearer corner needs more)
        out = max(out, max(abs(x), abs(y)) / t + (z if p.deep else 0.0))
    if not out > 0:
        raise _m._err("camlookat: the objects are a single point.")
    p.d = out
    _set(ax, CameraViewAngle=angle,
         CameraTarget=_p._colvec(p.data(p.at)), CameraPosition=_p._colvec(p.data(p.eye())))
    return _m.NOVAL


@bi("lightangle")
def lightangle_(nargout, *args):
    """lightangle(az, el), lightangle(ax, az, el), lightangle(light, az, el): a light made, or moved, to where view(az, el)
    would see from; [az, el] = lightangle(light): its angles"""
    args = list(args)
    lt = None
    if args and isinstance(args[0], _p.Light):
        lt = args.pop(0)
        lt.check_valid()
        ax = lt.parent
    else:
        ax, args = _axes_first(args)
    _count("lightangle", args, *((0, 2) if lt is not None else (2,)))
    p = _p._Proj(ax)
    local = lt is not None and _m._text(lt.props["Style"]).lower() == "local"
    if not args:
        if nargout != 2:
            raise _m._err("lightangle: a light's angles are two outputs, [az, el] = lightangle(light).")
        q = _p._vec(lt.props["Position"])
        u = p.box(q, 0) if not local else [a - b for a, b in zip(p.box(q), p.at)]
        r = math.sqrt(sum(t * t for t in u))
        if not r:
            raise _m._err("lightangle: the light is at the camera's target and has no angles.")
        flat = math.hypot(u[0], u[1])
        return [math.degrees(math.atan2(u[0], -u[1])) if flat > 1e-12 * r else 0.0, math.degrees(math.atan2(u[2], flat))]
    if nargout > 1:
        raise _m._err("Too many output arguments.", "MATLAB:maxlhs")
    az, el = _number("lightangle", args[0]), _number("lightangle", args[1])
    (ca, sa), (ce, se) = _cos_sin(az), _cos_sin(el)
    d = p.data([ce * sa, -ce * ca, se], 0)
    if local:
        # (at the distance from the target that it had)
        c = p.data(p.at)
        q = _p._vec(lt.props["Position"])
        k = math.dist(q, c) / math.sqrt(sum(t * t for t in d))
        d = [c[i] + k * d[i] for i in range(3)]
    if lt is None:
        lt = _p.Light(ax)
    lt.props["Position"] = _p._colvec(d)
    lt.touch()
    return lt if nargout else _m.NOVAL
