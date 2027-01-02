"""Handles: elements of an object that one moves by hand in a 3D picture, for @interact.

    from sagebrush.world import *

    @interact
    def _(p=handle(plane, (-0.44, 1.04)), q=handle(plane, (0.6, 0.08))):
        show(solid(dist(p) * dist(q) <= 1, material="film"))

A handle stands in every 3D plot the function shows.  Drag it, or move it with the arrow keys: the function runs again
with the element where it is now.  What it runs over says what it can be: handle(plane) gives points (x, y, z), exact
rational numbers in steps of 1/100; handle(interval(0, 1)) a rational number; handle of a list one of its elements.
"""

import sys
from fractions import Fraction

try:
    import sage_plot3d as _p3
except ImportError:  # (the installed package, engine/py: its own copy, found once Sage's names are set up)
    from . import sage as _sage  # noqa: F401
    import sage_plot3d as _p3
import _interact

__all__ = ["handle", "plane", "interval"]
_FAR, _PLACES = 10 ** 6, 20000  # (steps from the start of a plane without an end; places of a list, as web/handle3d.js)


def _exact(v, what):
    """v as a fraction: a decimal number as it is written, 0.1 as 1/10."""
    try:
        if isinstance(v, float):
            return Fraction(repr(v))
        if isinstance(v, (int, Fraction)) and not isinstance(v, bool):
            return Fraction(v)
        try:
            return Fraction(int(v.numerator()), int(v.denominator()))
        except (AttributeError, TypeError):
            return Fraction(repr(float(v)))
    except (TypeError, ValueError, OverflowError):
        raise TypeError("%s must be a real number, not %r" % (what, v)) from None


def _rational(v):
    sage = sys.modules.get("sage_all")
    return sage.QQ(v.numerator) / sage.QQ(v.denominator) if sage else v


class _Point(tuple):
    """A point in somebody's hand: a formula made with it (world.dist) follows the hand."""
    names = ()


def _step(v):
    v = _exact(v, "step")
    if v <= 0:
        raise ValueError("step must be positive")
    return v


class _Plane:
    """The points (x, y, z) at one height z whose x and y are whole multiples of step."""

    def __init__(self, step=Fraction(1, 100), z=0, size=None):
        self.step, self.z = _step(step), _exact(z, "z")
        self.n = _FAR if size is None else int(_step(size) / self.step)

    def __call__(self, step=None, z=None, size=None):
        """The plane with another step, at another height z, or only as far as size from the middle.

        EXAMPLES::

            sage: from sagebrush.world import plane  # sagebrush only
            sage: plane(step=1/2, z=1)  # sagebrush only
            the plane z = 1 in steps of 1/2
        """
        return _Plane(self.step if step is None else step, self.z if z is None else z,
                      size if size is not None else None if self.n == _FAR else self.n * self.step)

    def __repr__(self):
        return "the plane z = %s in steps of %s" % (self.z, self.step)

    def _start(self, start):
        if start is None:
            return [0, 0]
        try:
            q = [_exact(v, "a coordinate") for v in start]
        except TypeError:
            q = []
        if len(q) not in (2, 3) or (len(q) == 3 and q[2] != self.z):
            raise ValueError("a handle on %r starts at a point (x, y), not %r" % (self, start))
        k = [round(v / self.step) for v in q[:2]]
        if max(map(abs, k)) > self.n:
            raise ValueError("%r is outside %r" % (start, self))
        return k

    def _element(self, k):
        return tuple(_rational(v) for v in (k[0] * self.step, k[1] * self.step, self.z))

    def _range(self):
        return [[-self.n, self.n]] * 2

    def _places(self, at):
        if at is not None:
            raise TypeError("a handle on a plane stands where it is: at= is for intervals and lists")
        s = float(self.step)
        return {"at": [0, 0, float(self.z)], "u": [s, 0, 0], "v": [0, s, 0], "range": self._range()}


class interval:
    """The numbers from a to b, in steps: 1/100, or larger where that would be more than 2000 steps.

    EXAMPLES::

        sage: from sagebrush.world import interval  # sagebrush only
        sage: interval(0, 1)  # sagebrush only
        interval(0, 1, step=1/100)
        sage: interval(0, 1, step=1/4).elements()  # sagebrush only
        [0, 1/4, 1/2, 3/4, 1]
    """

    def __init__(self, a, b, step=None):
        self.a, self.b = _exact(a, "an end of an interval"), _exact(b, "an end of an interval")
        if not self.a < self.b:
            raise ValueError("an interval goes from a number to a larger one")
        if step is None:
            step = Fraction(1, 100)
            while (self.b - self.a) / step > 2000:
                step *= 10
            while (self.b - self.a) / step < 50:
                step /= 10
        self.step = _step(step)
        self.n = (self.b - self.a) // self.step
        if not 1 <= self.n < _PLACES:
            raise ValueError("an interval has 1 to %d steps, not %d: give another step" % (_PLACES - 1, self.n))

    def __repr__(self):
        return "interval(%s, %s, step=%s)" % (self.a, self.b, self.step)

    def elements(self):
        """Its numbers, as a list.

        EXAMPLES::

            sage: from sagebrush.world import interval  # sagebrush only
            sage: interval(0, 1, 1/2).elements()  # sagebrush only
            [0, 1/2, 1]
        """
        return [self._element([k]) for k in range(self.n + 1)]

    def _start(self, start):
        if start is None:
            return [self.n // 2]
        v = _exact(start, "the start")
        if not self.a <= v <= self.b:
            raise ValueError("%s is outside %r" % (start, self))
        return [min(self.n, round((v - self.a) / self.step))]

    def _element(self, k):
        return _rational(self.a + k[0] * self.step)

    def _range(self):
        return [[0, self.n]]

    def _places(self, at):
        if at is None:
            return {"at": [float(self.a), 0, 0], "u": [float(self.step), 0, 0], "range": self._range()}
        return _listed(self.elements(), at)


class _List:
    """The elements of a finite set, in its order."""

    def __init__(self, items):
        try:
            self.items = list(items)
        except TypeError:
            raise TypeError("a handle runs over a plane, an interval or a finite list, not %r" % (items,)) from None
        if not 0 < len(self.items) <= _PLACES:
            raise ValueError("a handle runs over 1 to %d elements, not %d" % (_PLACES, len(self.items)))

    def _start(self, start):
        if start is None:
            return [0]
        for k, v in enumerate(self.items):
            if v is start or v == start:
                return [k]
        raise ValueError("%r isn't one of the elements" % (start,))

    def _element(self, k):
        return self.items[k[0]]

    def _range(self):
        return [[0, len(self.items) - 1]]

    def _places(self, at):
        return _listed(self.items, at)


def _listed(items, at):
    out = []
    for v in items:
        p = at(v) if at is not None else v
        if hasattr(p, "xy") and not isinstance(p, (tuple, list)):
            p = p.xy()
        try:
            q = tuple(p)
            q = _p3._finite3(q + (0,) if len(q) == 2 else q)
        except (TypeError, ValueError):
            q = None
        if q is None:
            raise ValueError("at= must give a point, two or three finite numbers, for each element: for %r it gave %r" % (v, p)
                             if at is not None else "say where each element stands, as in handle(X, at=lambda v: (v, 0, 0)): "
                             "%r isn't a point" % (v,))
        out.append([float(c) for c in q])
    return {"points": out}


class handle(_interact.Control):
    """An element of X that one moves by hand in the 3D plots of an @interact function.

    X is plane (points with rational coordinates, in steps of 1/100), interval(a, b), or a finite list.  start is where it
    begins.  at= says where an element stands in space; points and numbers know that themselves.

    EXAMPLES::

        sage: from sagebrush.world import handle, plane, interval  # sagebrush only
        sage: handle(plane, (-0.44, 1.04)).value  # sagebrush only
        (-11/25, 26/25, 0)
        sage: handle(interval(-3, 3), 1, at=lambda b: (0, 0, b)).value  # sagebrush only
        1
        sage: handle([(0, 0, 0), (1, 2, 0)], (1, 2, 0)).value  # sagebrush only
        (1, 2, 0)
    """
    kind = "handle"
    names = ()

    def __init__(self, X=None, start=None, at=None, color=None, label=None):
        self.X = plane if X is None else X if isinstance(X, (_Plane, interval)) else _List(X)
        self.k = self.X._start(start)
        self.places = self.X._places(at)
        self.color = None if color is None else _p3._hex(_p3._rgb(color))
        super().__init__(self.X._element(self.k), label)

    def __repr__(self):
        return "handle(%s)" % (self.default,)

    def spec(self):
        """The control's description for the page: its element, as whole numbers.

        EXAMPLES::

            sage: from sagebrush.world import handle, plane  # sagebrush only
            sage: handle(plane, (1/2, 0)).spec()  # sagebrush only
            {'kind': 'handle', 'value': [50, 0]}
        """
        return {"kind": "handle", "value": list(self.k)}

    def convert(self, v):
        """The element for the page's whole numbers.

        EXAMPLES::

            sage: from sagebrush.world import handle, plane  # sagebrush only
            sage: handle(plane).convert([50, -1])  # sagebrush only
            (1/2, -1/100, 0)
        """
        ranges = self.X._range()
        if not isinstance(v, (list, tuple)) or len(v) != len(ranges):
            raise ValueError("not a place of this handle: %r" % (v,))
        if not all(isinstance(k, int) and a <= k <= b for k, (a, b) in zip(v, ranges)):
            raise ValueError("not a place of this handle: %r" % (v,))
        self.k = list(v)
        return self._initial()

    def _initial(self):
        v = self.X._element(self.k)
        if self.names and type(v) is tuple and len(v) in (2, 3) and list(_p3._finite3(v + (0,) * (3 - len(v))) or ()) == self._where():
            v = _Point(v)
            v.names = self.names
        return v

    def _where(self):
        """Where it stands."""
        p = self.places
        if "points" in p:
            return p["points"][self.k[0]]
        return [float(a + sum(k * w[i] for k, w in zip(self.k, (p["u"], p.get("v"))))) for i, a in enumerate(p["at"])]

    def _object(self, name, used=()):
        """What a scene says of it; used: the names of values in the scene's formulas."""
        out = {"type": "handle", "id": name, "value": list(self.k), **self.places}
        if used and not used.isdisjoint(self.names):
            out["names"] = list(self.names)
        if self.color:
            out["color"] = self.color
        if self.label:
            out["label"] = str(self.label)
        return out


plane = _Plane()
