"""Solids given by a formula, exact to the pixel, for 3D pictures:

    from sagebrush.world import *
    solid(x**2 + y**2 + z**2 <= 1, material="glass")
    P = [(-0.44, 1.04, 0), (0.6, 0.08, 0), (-0.3, -1.11, 0)]
    solid(prod(dist(p) for p in P) <= 1, material="film").show(background="night")

What solid() and sheet() give is an ordinary Graphics3d: add plots to it, turn it, show it.  A formula is written with
x, y, z, numbers, dist(p) (the distance to the point p), + - * / **, abs, sqrt, sin, cos, exp and log; in Sage, symbolic
expressions in x, y, z are taken as they are.  The formula goes to the viewer as checked data, never as a program.  Its
numbers are floating point: a picture shows, it doesn't prove.
"""

import builtins
import math
import sys

try:
    import sage_plot3d as _p3
except ImportError:  # (the installed package, engine/py: its own copy, found once Sage's names are set up)
    from . import sage as _sage  # noqa: F401
    import sage_plot3d as _p3

MATERIALS = ("plain", "porcelain", "metal", "glass", "film", "crystal")
_TOKENS, _NUMBERS, _STACK, _LEVELS = 400, 200, 24, 16  # as web/solid3d.js LIMITS
_INF = math.inf


# ------------------------------------------------------------------ formulas

class Formula:
    """An expression in the place (x, y, z): a tree of the operations the viewer knows."""
    __slots__ = ("op", "args")
    __hash__ = None

    def __init__(self, op, *args):
        self.op, self.args = op, args

    def __add__(self, o): return _two("+", self, o)
    def __radd__(self, o): return _two("+", o, self)
    def __sub__(self, o): return _two("-", self, o)
    def __rsub__(self, o): return _two("-", o, self)
    def __mul__(self, o): return _two("*", self, o)
    def __rmul__(self, o): return _two("*", o, self)
    def __truediv__(self, o): return _two("/", self, o)
    def __rtruediv__(self, o): return _two("/", o, self)
    def __neg__(self): return Formula("neg", self)
    def __pos__(self): return self
    def __abs__(self): return Formula("abs", self)
    def __pow__(self, n): return _power(self, n)
    def __rpow__(self, b): return _call("exp", _formula(b).log() * self)
    def abs(self): return Formula("abs", self)
    def sqrt(self): return _call("sqrt", self)
    def sin(self): return _call("sin", self)
    def cos(self): return _call("cos", self)
    def exp(self): return _call("exp", self)
    def log(self): return _call("log", self)
    def __le__(self, o): return Region([_two("-", self, o)])
    def __ge__(self, o): return Region([_two("-", o, self)])
    __lt__, __gt__ = __le__, __ge__

    def __eq__(self, o):
        raise TypeError("a solid is given by <= or >=; for a surface f == c, use implicit_plot3d")

    def __bool__(self):
        raise TypeError("a formula in x, y, z is neither true nor false")

    def __repr__(self):
        return "Formula(%s)" % " ".join(map(str, _tokens(self)))


class Region:
    """Where every one of its formulas is <= 0; A & B is where both hold."""
    __slots__ = ("parts",)

    def __init__(self, parts):
        self.parts = parts

    def __and__(self, o):
        return Region(self.parts + _region(o).parts)

    __rand__ = __and__

    def __or__(self, o):
        return Region([Formula("min", _all(self.parts), _all(_region(o).parts))])

    __ror__ = __or__

    def __bool__(self):
        raise TypeError("give several conditions one by one, solid(z >= 0, z <= 1), not 0 <= z <= 1 or with 'and'")

    def __repr__(self):
        return "Region(%s)" % ", ".join("%r <= 0" % p for p in self.parts)


def _num(v):
    """The number v as a float, or None when it isn't a number."""
    if isinstance(v, (str, bytes, complex)):
        return None
    try:
        v = float(v)
    except (TypeError, ValueError, OverflowError):
        return None
    if v != v or abs(v) > 1e30:
        raise ValueError("a formula's numbers must be finite")
    return v


def _formula(v):
    if isinstance(v, Formula):
        return v
    c = _num(v)
    if c is not None:
        return Formula("num", c)
    if hasattr(v, "operator") and hasattr(v, "operands"):
        return _symbolic(v)
    raise TypeError("%s can't be used in a formula" % type(v).__name__)


def _two(op, a, b):
    try:
        a, b = _formula(a), _formula(b)
    except TypeError:
        return NotImplemented
    if a.op == b.op == "num":
        u, v = a.args[0], b.args[0]
        return _formula(u + v if op == "+" else u - v if op == "-" else u * v if op == "*" else u / v)
    # (what sum() and prod() begin with)
    if a.op == "num" and a.args[0] == {"+": 0, "*": 1}.get(op) or b.op == "num" and b.args[0] == {"+": 0, "-": 0, "*": 1, "/": 1}[op]:
        return b if a.op == "num" else a
    return Formula(op, a, b)


def _call(name, a):
    if a.op == "num":
        return _formula(getattr(math, name)(a.args[0]))
    return Formula(name, a)


def _power(a, n):
    n = _num(n)
    if n is None:
        raise TypeError("the exponent of a power must be a number")
    if n < 0:
        return 1 / _power(a, -n)
    if n == int(n) and n <= 576:
        n = int(n)
        if a.op == "num":
            return _formula(a.args[0] ** n)
        if n < 2:
            return a if n else _formula(1)
        if n <= 24:
            return Formula("^%d" % n, a)
        q, r = divmod(n, 24)
        return _power(_power(a, 24), q) * _power(a, r)
    if n == 0.5:
        return _call("sqrt", a)
    return _call("exp", _call("log", a) * n)


def _symbolic(e):
    """A symbolic expression in x, y, z."""
    op = e.operator()
    if op is None:
        name = str(e)
        if name in ("x", "y", "z"):
            return Formula(name)
        raise ValueError("the formula has the variable %s besides x, y, z" % name)
    name = getattr(op, "__name__", None) or str(op)
    args = [_formula(a) for a in e.operands()]
    if name in ("add_vararg", "add", "mul_vararg", "mul"):
        out = args[0]
        for a in args[1:]:
            out = out + a if name.startswith("add") else out * a
        return out
    if name == "pow":
        if args[1].op == "num":
            return _power(args[0], args[1].args[0])
        return _call("exp", _call("log", args[0]) * args[1])
    if name in ("sin", "cos", "exp", "log", "sqrt", "abs") and len(args) == 1:
        return abs(args[0]) if name == "abs" else _call(name, args[0])
    if name in ("tan", "sec", "csc", "cot", "sinh", "cosh", "tanh") and len(args) == 1:
        a = args[0]
        if name in ("sinh", "cosh", "tanh"):
            u, v = _call("exp", a), _call("exp", -a)
            return (u - v) / 2 if name == "sinh" else (u + v) / 2 if name == "cosh" else (u - v) / (u + v)
        s, c = _call("sin", a), _call("cos", a)
        return {"tan": lambda: s / c, "sec": lambda: 1 / c, "csc": lambda: 1 / s, "cot": lambda: c / s}[name]()
    if name in ("max_symbolic", "min_symbolic", "max", "min"):
        out = args[0]
        for a in args[1:]:
            out = Formula(name[:3], out, a)
        return out
    raise ValueError("a solid's formula can't use %s" % name)


def _region(c):
    if isinstance(c, Region):
        return c
    if getattr(c, "is_relational", None) and c.is_relational():
        name = getattr(c.operator(), "__name__", "")
        if name in ("le", "lt", "ge", "gt"):
            a, b = _formula(c.lhs()), _formula(c.rhs())
            return Region([a - b if name[0] == "l" else b - a])
        raise ValueError("a solid is given by <= or >=; for a surface f == c, use implicit_plot3d")
    if isinstance(c, bool):
        raise ValueError("this condition is always %s: it doesn't depend on x, y, z" % c)
    raise TypeError("a solid is given by conditions such as x**2 + y**2 + z**2 <= 1, not %s" % type(c).__name__)


class _Named(float):
    """A number the viewer knows by a name, and changes by itself."""

    def __new__(cls, v, name):
        self = float.__new__(cls, v)
        self.name = name
        return self


def _all(parts):
    f = parts[0]
    for p in parts[1:]:
        f = Formula("max", f, p)
    return f


def dist(p):
    """The distance to the point p.

    EXAMPLES::

        sage: from sagebrush.world import dist, solid  # sagebrush only
        sage: solid(dist((0, 0, 0)) <= 1)  # sagebrush only
        Graphics3d Object
    """
    q = tuple(p)
    if len(q) == 2:
        q += (0,)
    q = _p3._finite3(q)
    if q is None:
        raise ValueError("dist() takes a point: two or three finite numbers")
    names = getattr(p, "names", ())
    if names:  # (a point in somebody's hand, sagebrush.hands)
        q = [_Named(v, n) for v, n in zip(q, names)]
    return Formula("dist", *q)


# ---- a formula under an affine map: rows (a, b, c, d) for x, y, z, each a x + b y + c z + d

_ID = ((1.0, 0.0, 0.0, 0.0), (0.0, 1.0, 0.0, 0.0), (0.0, 0.0, 1.0, 0.0))


def _similar(m):
    """The factor by which m stretches every distance, or None when it isn't the same everywhere."""
    g = [[builtins.sum(m[k][i] * m[k][j] for k in range(3)) for j in range(3)] for i in range(3)]
    s = g[0][0]
    if all(abs(g[i][j] - (s if i == j else 0)) <= 1e-12 * s for i in range(3) for j in range(3)):
        return math.sqrt(s)
    return None


def _inverse(m):
    (a, b, c, p), (d, e, f, q), (g, h, i, r) = m
    D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    if not D or not math.isfinite(1 / D):
        raise ValueError("a solid can't be scaled by zero")
    n = [[(e * i - f * h) / D, (c * h - b * i) / D, (b * f - c * e) / D],
         [(f * g - d * i) / D, (a * i - c * g) / D, (c * d - a * f) / D],
         [(d * h - e * g) / D, (b * g - a * h) / D, (a * e - b * d) / D]]
    return tuple((u, v, w, -(u * p + v * q + w * r)) for u, v, w in n)


def _at(m, p):
    return tuple(r[0] * p[0] + r[1] * p[1] + r[2] * p[2] + r[3] for r in m)


def _moved(f, m):
    """The formula with (x, y, z) replaced by m (x, y, z)."""
    if m == _ID or f.op == "num":
        return f
    if f.op in ("x", "y", "z"):
        out = _formula(0)
        for c, v in zip(m["xyz".index(f.op)], (X, Y, Z, None)):
            if abs(c) > 1e-15:
                out = out + (c * v if v is not None else c)
        return out
    if f.op == "dist":
        s = _similar(m)
        if s:
            return s * dist(_at(_inverse(m), f.args))
        x, y, z = (_moved(v, m) for v in (X, Y, Z))
        return _call("sqrt", (x - f.args[0]) ** 2 + (y - f.args[1]) ** 2 + (z - f.args[2]) ** 2)
    return Formula(f.op, *[_moved(a, m) for a in f.args])


def _tokens(f):
    """The viewer's form: a list in postfix order."""
    if f.op == "num":
        return [f.args[0]]
    if f.op == "dist":
        return [*("$" + v.name if isinstance(v, _Named) else v for v in f.args), "dist"]
    out = []
    for a in f.args:
        out += _tokens(a)
    return out + [f.op]


def _checked(f):
    t = _tokens(f)
    depth = top = 0
    for w in t:
        depth += 1 if not isinstance(w, str) or w in ("x", "y", "z") or w[0] == "$" else {"dist": -2}.get(w, -1 if w in ("+", "-", "*", "/", "min", "max") else 0)
        top = max(top, depth)
    if len(t) > _TOKENS or builtins.sum(not isinstance(w, str) for w in t) > _NUMBERS or top > _STACK:
        raise ValueError("this formula is too long to be drawn at each pixel; implicit_plot3d draws it as a mesh")
    return t


# ---- numbers and intervals (None: not defined there)

def _value(f, p):
    op = f.op
    if op == "num":
        return f.args[0]
    if op in ("x", "y", "z"):
        return p["xyz".index(op)]
    if op == "dist":
        return math.dist(p, f.args)
    a = _value(f.args[0], p)
    if op == "neg":
        return -a
    if op == "abs":
        return abs(a)
    if op[0] == "^":
        return a ** int(op[1:])
    if len(f.args) == 1:
        return getattr(math, op)(a)
    b = _value(f.args[1], p)
    return a + b if op == "+" else a - b if op == "-" else a * b if op == "*" else a / b if op == "/" else min(a, b) if op == "min" else max(a, b)


def _prod(a, b):
    return 0.0 if not a or not b else a * b


def _pow(a, n):
    try:
        return a ** n
    except OverflowError:
        return _INF if a > 0 or n % 2 == 0 else -_INF


def _bound(f, b):
    """(least, greatest): bounds of f on the box b = ((x0, x1), (y0, y1), (z0, z1)), or None where f isn't defined."""
    op = f.op
    if op == "num":
        return f.args[0], f.args[0]
    if op in ("x", "y", "z"):
        return b["xyz".index(op)]
    if op == "dist":
        lo = hi = 0.0
        for (u, v), c in zip(b, f.args):
            u, v = u - c, v - c
            lo += 0.0 if u <= 0 <= v else _pow(min(abs(u), abs(v)), 2)
            hi += _pow(max(abs(u), abs(v)), 2)
        return math.sqrt(lo), math.sqrt(hi)
    a = _bound(f.args[0], b)
    if a is None:
        return None
    u, v = a
    if op == "neg":
        return -v, -u
    if op == "abs" or op[0] == "^":
        n = 1 if op == "abs" else int(op[1:])
        if op == "abs" or n % 2 == 0:
            u, v = (0.0 if u <= 0 <= v else min(abs(u), abs(v))), max(abs(u), abs(v))
        return _pow(u, n), _pow(v, n)
    if op == "sqrt":
        return None if v < 0 else (math.sqrt(max(u, 0.0)), math.sqrt(v))
    if op == "exp":
        return (0.0 if u < -700 else math.exp(min(u, 700.0))), (_INF if v > 700 else math.exp(v))
    if op == "log":
        return None if v <= 0 else (math.log(u) if u > 0 else -_INF, math.log(v) if v < _INF else _INF)
    if op in ("sin", "cos"):
        if v - u >= 2 * math.pi or v - u != v - u:
            return -1.0, 1.0
        if op == "sin":
            u, v = u - math.pi / 2, v - math.pi / 2
        p, q = math.cos(u), math.cos(v)
        hi = 1.0 if math.ceil(u / (2 * math.pi)) * 2 * math.pi <= v else max(p, q)
        lo = -1.0 if (math.ceil((u / math.pi - 1) / 2) * 2 + 1) * math.pi <= v else min(p, q)
        return lo, hi
    c = _bound(f.args[1], b)
    if c is None:
        return None
    s, t = c
    if op == "+":
        lo, hi = u + s, v + t
    elif op == "-":
        lo, hi = u - t, v - s
    elif op == "min":
        return min(u, s), min(v, t)
    elif op == "max":
        return max(u, s), max(v, t)
    else:
        if op == "/":
            if s <= 0 <= t:
                if s == t:
                    return None
                if s < 0 < t:
                    return -_INF, _INF
                s, t = (1 / t, _INF) if s == 0 else (-_INF, 1 / s)
            else:
                s, t = 1 / t, 1 / s
        e = [_prod(m, n) for m in (u, v) for n in (s, t)]
        lo, hi = min(e), max(e)
    return (-_INF if lo != lo else lo), (_INF if hi != hi else hi)


def _outside(f, b):
    r = _bound(f, b)
    return r is None or r[0] > 0


def _clear(f, boxes, work):
    """Whether bounds of f show that no point of the boxes is in the solid, with at most `work` boxes looked at."""
    while boxes:
        if work <= 0:
            return False
        work -= 1
        b = boxes.pop()
        if _outside(f, b):
            continue
        k = max(range(3), key=lambda i: b[i][1] - b[i][0])
        u, v = b[k]
        if not math.isfinite(v - u):
            return False
        m = (u + v) / 2
        boxes += [b[:k] + ((u, m),) + b[k + 1:], b[:k] + ((m, v),) + b[k + 1:]]
    return True


def _held():
    """Whether a hand holds a handle now: another picture comes at once, so this one may be rough."""
    return getattr(sys.modules.get("_interact"), "_held", (False,))[0]


def _shell(r, R):
    """The boxes around [-r, r]^3 out to R."""
    a, w = (-R, R), (-r, r)
    return [((r, R), a, a), ((-R, -r), a, a), (w, (r, R), a), (w, (-R, -r), a), (w, w, (r, R)), (w, w, (-R, -r))]


def _extent(f, given):
    """The box of the solid f <= 0, a little larger than it; the ranges the person gave stay as they are."""
    if None in given:
        for v, r in zip((X, Y, Z), given):
            if r:
                f = Formula("max", f, Formula("max", v - r[1], r[0] - v))
        R = None
        if _clear(f, _shell(1024.0, _INF), 60):
            R = 1024.0
        else:  # (bounds at infinity say nothing: then in shells, each twice as large, out to a million)
            k = 20
            while k > 10 and _clear(f, _shell(2.0 ** (k - 1), 2.0 ** k), 600):
                k -= 1
            if k == 10:
                R = 1024.0
        if R is None:
            raise ValueError("this solid seems to go on for ever: say how much of it to draw, as in "
                             "solid(..., (x, -2, 2), (y, -2, 2), (z, -2, 2)) or solid(..., x**2 + y**2 + z**2 <= 4)")
        while R > 1e-3 and _clear(f, _shell(R / 2, R), 600):
            R /= 2
        box = ((-R, R),) * 3
        size = 2 * R
        while True:  # (again in the box found while that is much smaller: a small solid far away)
            sides = [_side(f, box, k, size / (12 if _held() else 96)) for k in range(3)]
            if None in sides:
                raise ValueError("no point satisfies these conditions")
            box, last, size = tuple(sides), size, max(v - u for u, v in sides)
            if size > last / 4:
                break
        out, moving = [], any(isinstance(t, str) and t[0] == "$" for t in _tokens(f))  # (room for what a hand does with it)
        for (u, v), g in zip(sides, given):
            pad = (0.15 if moving else 0.01) * max(v - u, R / 50)
            out.append(g or (u - pad, v + pad))
        return tuple(out)
    return tuple(given)


def _side(f, box, k, fine):
    """How far the solid reaches along the axis k in the box."""
    import heapq
    ends = []
    for sign in (1, -1):
        n, heap, found = 0, [(box[k][0] if sign > 0 else -box[k][1], 0, box)], None
        while heap:
            at, _, b = heapq.heappop(heap)
            if _outside(f, b):
                continue
            i = max(range(3), key=lambda j: b[j][1] - b[j][0])
            u, v = b[i]
            if v - u <= fine or n > 6000:
                found = at
                break
            m = (u + v) / 2
            for c in (b[:i] + ((u, m),) + b[i + 1:], b[:i] + ((m, v),) + b[i + 1:]):
                n += 1
                heapq.heappush(heap, (c[k][0] if sign > 0 else -c[k][1], n, c))
        if found is None:
            return None
        ends.append(sign * found)
    return tuple(ends)


# ------------------------------------------------------------------ what is drawn

def _affine(T):
    o = T((0.0, 0.0, 0.0))
    e = [T(p) for p in ((1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, 0.0, 1.0))]
    return tuple(tuple(e[j][i] - o[i] for j in range(3)) + (o[i],) for i in range(3))


def _corners(b):
    return [(p, q, r) for p in b[0] for q in b[1] for r in b[2]]


class Solid(_p3._Prim):
    """The points where a formula is <= 0, in a box."""

    def __init__(self, f, box, **options):
        super().__init__(**options)
        self.f, self.box = f, box

    def points(self):
        return _corners(self.box)

    def _map(self, T):
        m = _affine(T)
        n = _inverse(m)
        f, turned = self.f, builtins.sum(abs(c) > 1e-12 for r in m for c in r[:3]) > 3
        if turned and self.options.get("_cut"):  # (its box cut it: the faces of that box turn too)
            for v, (a, b) in zip((X, Y, Z), self.box):
                f = Formula("max", f, Formula("max", v - b, a - v))
        q = [_at(m, p) for p in self.points()]
        box = tuple((min(p[i] for p in q), max(p[i] for p in q)) for i in range(3))
        return Solid(_moved(f, n), box, **self.options)

    def describe(self):
        return "Solid of %s%s" % (self.options.get("material") or "plain", _p3._label3(self))

    __repr__ = describe

    def _object(self):
        return {"type": "solid", "f": _checked(self.f), "bounds": [v for r in self.box for v in r], "color": _p3._hex(self.color()),
                "material": self.options.get("material") or "plain", "opacity": float(self.options.get("opacity", 1))}

    def _picture(self):
        """A mesh of it, for the still picture."""
        n, F = 9 if _held() else 26, self.f
        rng = [(a - (b - a) / (2 * n), b + (b - a) / (2 * n)) for a, b in self.box]

        def f(*p):
            try:
                v = _value(F, p)
            except (ValueError, ZeroDivisionError, OverflowError):
                v = 1.0
            return max(v, *(s for q, (a, b) in zip(p, self.box) for s in (q - b, a - q)))
        o = {k: v for k, v in self.options.items() if k in ("color", "opacity")}
        if self.options.get("material") in ("glass", "crystal"):
            o["opacity"] = 0.45 * float(o.get("opacity", 1))
        return _p3.implicit_plot3d(f, *rng, plot_points=n, **o)._primitives


class Sheet(_p3._Prim):
    """The lines f = level in a parallelogram: its middle, and the ways u and v to its sides."""

    def __init__(self, f, at, u, v, **options):
        super().__init__(**options)
        self.f, self.at, self.u, self.v = f, at, u, v

    def _place(self, s, t):
        return tuple(self.at[i] + s * self.u[i] + t * self.v[i] for i in range(3))

    def points(self):
        e = self.options.get("_seen", 1)
        return [self._place(s, t) for s in (-e, e) for t in (-e, e)]

    def _map(self, T):
        m = _affine(T)
        o = T(self.at)
        u, v = (tuple(b - a for a, b in zip(o, T(tuple(p + q for p, q in zip(self.at, w))))) for w in (self.u, self.v))
        return Sheet(_moved(self.f, _inverse(m)), o, u, v, **self.options)

    def describe(self):
        return "Sheet of level lines" + _p3._label3(self)

    __repr__ = describe

    def _object(self):
        o, c = self.options, _p3._hex(self.color())
        out = {"type": "sheet", "f": _checked(self.f), "at": list(self.at), "u": list(self.u), "v": list(self.v), "levels": o["levels"],
               "color": c, "width": float(o.get("thickness", 2)), "grid": o["grid"], "opacity": float(o.get("opacity", 1))}
        for k in ("inside", "net"):
            if o.get(k):
                out[k] = _p3._hex(_p3._rgb(o[k]))
        return out

    def _picture(self):
        """Its lines as short pieces, for the still picture."""
        n, pts = 56, []

        def f(s, t):
            try:
                return _value(self.f, self._place(s, t))
            except (ValueError, ZeroDivisionError, OverflowError):
                return None
        V = [[f(2 * i / n - 1, 2 * j / n - 1) for j in range(n + 1)] for i in range(n + 1)]
        for c in self.options["levels"]:
            for i in range(n):
                for j in range(n):
                    for tri in (((0, 0), (1, 0), (1, 1)), ((0, 0), (0, 1), (1, 1))):
                        w = [(i + a, j + b) for a, b in tri]
                        h = [V[a][b] for a, b in w]
                        if None in h:
                            continue
                        cut = []
                        for k in range(3):
                            p, q = h[k] - c, h[(k + 1) % 3] - c
                            if (p <= 0) != (q <= 0):
                                r, (a, b), (d, e) = p / (p - q), w[k], w[(k + 1) % 3]
                                cut.append(self._place(2 * (a + r * (d - a)) / n - 1, 2 * (b + r * (e - b)) / n - 1))
                        if len(cut) == 2:
                            pts += [*cut, None]
        o = {k: v for k, v in self.options.items() if k in ("color", "thickness")}
        return [_p3.Lines(pts, **o)] if pts else []


def _material(m):
    if m is not None and m not in MATERIALS:
        raise ValueError("material must be one of %s, not %r" % (", ".join(MATERIALS), m))
    return m


def _range(r):
    if isinstance(r, (tuple, list)) and len(r) == 3:
        name = r[0].op if isinstance(r[0], Formula) else str(r[0])
        if name in ("x", "y", "z"):
            a, b = float(r[1]), float(r[2])
            if not (math.isfinite(a) and math.isfinite(b) and a < b):
                raise ValueError("the range of %s must go from a number to a larger one" % name)
            return "xyz".index(name), (a, b)
    return None


def solid(*conditions, **options):
    """The points where all the conditions hold, such as solid(x^2 + y^2 <= 1, z >= 0, z <= 2).

    material is "plain", "porcelain", "metal", "glass", "film" or "crystal"; color, opacity and the options of every 3D plot work too.
    How much is drawn is found by itself; a solid that goes on for ever needs ranges, as in (x, -2, 2), or a condition more.
    A condition with two signs, 0 <= z <= 1, is written as two conditions.

    EXAMPLES::

        sage: from sagebrush.world import solid  # sagebrush only
        sage: y, z = var('y z')
        sage: solid(x^2 + y^2 + z^2 <= 1, material='glass')  # sagebrush only
        Graphics3d Object
    """
    g, p = _p3._split(options)
    material = _material(p.pop("material", None))
    p = {k: v for k, v in p.items() if k in ("color", "rgbcolor", "opacity", "alpha", "legend_label") or _unknown("solid", k)}
    parts, given = [], [None] * 3
    for c in conditions:
        r = _range(c)
        if r:
            given[r[0]] = r[1]
        else:
            parts += _region(c).parts
    if not parts:
        raise TypeError("solid() needs a condition, such as x**2 + y**2 + z**2 <= 1")
    f = _all(parts)
    _checked(f)
    o = {"material": material, "opacity": p.get("opacity", p.get("alpha", 1)), "legend_label": p.get("legend_label"),
         "color": p.get("color", p.get("rgbcolor")), "_cut": any(given)}
    if not all(given):
        # (without its own axes a solid stands in front of the page as an object does)
        g.setdefault("frame", False)
    g.setdefault("aspect_ratio", 1)  # (a ball is round, however flat what's drawn is)
    return _p3.Graphics3d([Solid(f, _extent(f, given), **o)], **g)


def _unknown(what, k):
    raise TypeError("%s() got an unexpected option %r" % (what, k))


def sheet(condition, z=0, size=None, levels=(0,), grid=True, **options):
    """The level lines of a formula in the plane at height z, with a fine grid; where it is <= 0 the plane is tinted.

    sheet(f <= c) shows the curve f = c, the edge of solid(f <= c) in that plane; levels gives more lines, f - c = level.
    size is half the plane's width.  Turn and move it as any other plot.

    EXAMPLES::

        sage: from sagebrush.world import sheet, dist  # sagebrush only
        sage: sheet(dist((-1, 0)) * dist((1, 0)) <= 1)  # sagebrush only
        Graphics3d Object
    """
    g, p = _p3._split(options)
    p = {k: v for k, v in p.items() if k in ("color", "inside", "net", "thickness", "opacity", "legend_label") or _unknown("sheet", k)}
    f = _all(_region(condition).parts)
    _checked(f)
    levels = [float(v) for v in levels]
    if not 1 <= len(levels) <= _LEVELS or not all(map(math.isfinite, levels)):
        raise ValueError("levels must be 1 to %d finite numbers" % _LEVELS)
    z, seen = float(z), 1
    if size is None:
        try:
            b = _extent(Formula("max", f, _call("abs", Z - z) - 1e-3), [None] * 3)
            size, seen = 1.35 * max(abs(v) for r in b[:2] for v in r), 0.75  # (beyond it only the grid, fading: no room for that)
        except ValueError:
            size = 2.0
    size = float(size)
    if not (math.isfinite(size) and size > 0):
        raise ValueError("size must be a positive number")
    step = 10 ** math.floor(math.log10(size))
    step = next(step * k for k in (0.1, 0.2, 0.25, 0.5, 1) if size / (step * k) <= 10)
    p = {"color": "#d98a1f", "inside": "#5b6cff", "net": "#7c8cff", **p}
    g.setdefault("frame", False)
    g.setdefault("aspect_ratio", 1)
    return _p3.Graphics3d([Sheet(f, (0.0, 0.0, z), (size, 0.0, 0.0), (0.0, size, 0.0), levels=levels,
                                 grid=min(1.0, step / size) if grid else 0, _seen=seen, **p)], **g)


# ------------------------------------------------------------------ the names

X, Y, Z = Formula("x"), Formula("y"), Formula("z")

try:
    from .hands import handle, interval, plane  # noqa: F401
except ImportError:
    from sagebrush.hands import handle, interval, plane  # noqa: F401

__all__ = ["solid", "sheet", "dist", "x", "y", "z", "handle", "plane", "interval"]
if "sage_all" in sys.modules:
    # (in Sage its own symbols, so that x stays what it was)
    x, y, z = map(sys.modules["sage_all"].SR.var, "xyz")
else:
    x, y, z = X, Y, Z

    def _either(name):
        def f(v):
            return _call(name, v) if isinstance(v, Formula) else getattr(math, name)(v)
        f.__name__ = f.__qualname__ = name
        f.__doc__ = "%s of a number or of a formula in x, y, z." % name
        return f
    sin, cos, exp, log, sqrt = map(_either, ("sin", "cos", "exp", "log", "sqrt"))

    def prod(values):
        """The product of numbers or formulas."""
        out = 1
        for v in values:
            out = out * v
        return out
    __all__ += ["sin", "cos", "exp", "log", "sqrt", "prod"]
