"""Tests of lib/_sage_ecpoint.py with fields and curves of their own, run by ec-point-input.test.ts.  "Printed" values are Sage 10.10's."""
import os
import sys
from fractions import Fraction as Q
from itertools import product

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
from _sage_ecpoint import affine_point, points_over

fails = checks = 0


def check(name, got, want):
    global fails, checks
    checks += 1
    if got != want:
        fails += 1
        print("FAIL %s: got %r, want %r" % (name, got, want))


class GF:
    """GF(p)[a]/(modulus); modulus lists the coefficients below the leading 1."""

    def __init__(self, p, modulus=(0,)):
        self.p, self.m, self.k = p, tuple(modulus), len(modulus)
        self.all = [El(self, c) for c in product(range(p), repeat=self.k)]
        self.gen = El(self, (0, 1) + (0,) * (self.k - 2)) if self.k > 1 else None

    def __call__(self, c):
        if isinstance(c, El):
            if c.f is self:
                return c
            if c.f.p == self.p and c.f.k == 1:
                c = c.c[0]
            elif c.f.p == self.p and self.k == 1:
                if any(c.c[1:]):
                    raise ValueError("not in the prime field")
                c = c.c[0]
            else:
                raise TypeError("no map between the fields")
        if c is None:  # Sage's fields print 0 for None
            c = 0
        if isinstance(c, str) and c.lstrip("-").isdigit():
            c = int(c)
        if not isinstance(c, (int, Q)):
            raise TypeError("cannot convert")
        c = Q(c)
        if c.denominator % self.p == 0:
            raise ZeroDivisionError("p in the denominator")
        r = c.numerator * pow(c.denominator, -1, self.p) % self.p
        return El(self, (r,) + (0,) * (self.k - 1))


class El:
    def __init__(self, f, c):
        self.f, self.c = f, tuple(c)

    def __bool__(self):
        return any(self.c)

    def __eq__(self, o):
        if isinstance(o, int):
            o = self.f(o)
        return isinstance(o, El) and self.f is o.f and self.c == o.c

    def __hash__(self):
        return hash(self.c)

    def __repr__(self):
        terms = []
        for i in range(self.f.k - 1, -1, -1):
            c, power = self.c[i], ("", "a", "a^%d" % i)[min(i, 2)]
            if c:
                terms.append(str(c) if not i else power if c == 1 else "%d*%s" % (c, power))
        return " + ".join(terms) or "0"

    def __add__(self, o):
        return El(self.f, [(a + b) % self.f.p for a, b in zip(self.c, o.c)])

    def __sub__(self, o):
        return El(self.f, [(a - b) % self.f.p for a, b in zip(self.c, o.c)])

    def __mul__(self, o):
        k, p, m = self.f.k, self.f.p, self.f.m
        r = [0] * (2 * k - 1)
        for i, a in enumerate(self.c):
            for j, b in enumerate(o.c):
                r[i + j] += a * b
        for i in range(2 * k - 2, k - 1, -1):
            for j in range(k):
                r[i - k + j] -= r[i] * m[j]
        return El(self.f, [v % p for v in r[:k]])

    def __truediv__(self, o):
        if not o:
            raise ZeroDivisionError("division by zero")
        r, b, e = self, o, self.f.p ** self.f.k - 2
        while e:
            if e & 1:
                r = r * b
            b, e = b * b, e >> 1
        return r

    def __rtruediv__(self, o):
        return self.f(o) / self


class Curve:
    def __init__(self, f, *a):
        self.f, self.a = f, tuple(f(c) for c in a)
        self.log = []

    def value(self, x, y, z):
        """The projective equation written out; zero on the curve."""
        a1, a2, a3, a4, a6 = self.a
        return (y * y * z + a1 * x * y * z + a3 * y * z * z - x * x * x
                - a2 * x * x * z - a4 * x * z * z - a6 * z * z * z)

    def on(self, x, y):
        self.log.append("on")
        return not self.value(x, y, self.f(1))

    def field(self, c):
        self.log.append("field")
        return self.f(c)

    def as_point(self, t):
        self.log.append("as_point")
        if not isinstance(t, Point):
            return None
        return (t.curve.f is self.f and t.curve.a == self.a), t.xyz

    def __call__(self, *args):
        return affine_point(args, self.field, self.on, self.as_point, "the curve C")


class Point:
    def __init__(self, curve, *xyz):
        self.curve, self.xyz = curve, tuple(curve.f(c) for c in xyz)


def ask(curve, *args):
    """The answer, or the name of the error."""
    try:
        return curve(*args)
    except Exception as e:
        return type(e).__name__


T, V, Z, I = "TypeError", "ValueError", "ZeroDivisionError", "IndexError"
F2, F3, F5, F7 = GF(2), GF(3), GF(5), GF(7)
F4, F8, F9 = GF(2, (1, 1)), GF(2, (1, 1, 0)), GF(3, (2, 2))
F49, F49b = GF(7, (3, 6)), GF(7, (1, 0))
QQ = Q  # Q(c) converts to a rational

# Every pair and every triple.  Printed: triples accepted, TypeErrors; one ValueError each.
for name, f, a, accepted, refused in (
        ("GF(5)", F5, (1, 2, 3, 4, 4), 16, 108), ("GF(2)", F2, (1, 1, 0, 0, 1), 2, 5),
        ("GF(3)", F3, (0, 1, 0, 0, 1), 12, 14), ("GF(4)", F4, (1, 0, 0, 0, 1), 24, 39),
        ("GF(4) a3", F4, (0, 0, 1, F4.gen, 0), 15, 48), ("GF(8)", F8, (1, 1, 0, 0, 1), 98, 413),
        ("GF(9)", F9, (1, 1, 0, 1, F9.gen), 96, 632),
        ("GF(7) long", F7, (1, 2, 3, 4, 5), None, None),
        ("GF(3) long", F3, (1, 1, 1, 0, 1), None, None)):
    C = Curve(f, *a)
    count = {}
    for x, y, z in product(f.all, repeat=3):
        got = ask(C, (x, y, z))
        if not (x or y or z):
            want = V
        elif C.value(x, y, z):
            want = T
        elif z:
            want = (x / z, y / z)
        else:
            want = None
        check("%s triple %s %s %s" % (name, x, y, z), got, want)
        key = got if isinstance(got, str) else "point"
        count[key] = count.get(key, 0) + 1
    if accepted:
        check(name + " printed counts", count, {"point": accepted, T: refused, V: 1})
    for x, y in product(f.all, repeat=2):
        want = T if C.value(x, y, f(1)) else (x, y)
        check("%s pair %s %s" % (name, x, y), ask(C, x, y), want)

# y^2 = x^3 + x + 3 over GF(7) and GF(49), y^2 = x^3 + x over GF(7)
E, E2, E0 = Curve(F7, 0, 0, 0, 1, 3), Curve(F49, 0, 0, 0, 1, 3), Curve(F7, 0, 0, 0, 1, 0)


def printed(curve, title, want, *args):
    if isinstance(want, tuple):
        want = tuple(curve.f(c) for c in want)
    check(title, ask(curve, *args), want)


class Vec:
    """Stands for a vector: a length, and equal to 0 if all entries are."""

    def __init__(self, *v):
        self.v = v

    def __len__(self):
        return len(self.v)

    def __eq__(self, o):
        return o == 0 and not any(self.v)


for C, n in ((E, "GF(7)"), (E2, "GF(49)")):
    # which arguments are the coordinates
    for args in ((4, 1), ([4, 1],), ((4, 1),), (4, 1, 1), ([4, 1, 1],), ((4, 1, 1),)):
        printed(C, "" + n, (4, 1), *args)
    printed(C, "none " + n, I)
    for arg in ([], (), [0], [4], [4, 1, 1, 1], [0, 0, 0, 0], [[4, 1]], ((4, 1),), {4, 1},
                {4: 1}, {}, range(4, 6), iter([4, 1]), "41", "4,1", "0", "", "abc"):
        printed(C, "%r %s" % (arg, n), T, arg)
    printed(C, "four " + n, T, 4, 1, 1, 1)
    printed(C, "nested " + n, T, (4, 1), (1, 1))
    # one argument that is no list, tuple or point
    for zero in (0, 0.0, False, Q(0), F7(0), F49(0), F49b(0), F5(0)):
        printed(C, "%r %s" % (zero, n), None, zero)
    for arg in (7, 1, 4, True, Q(1, 2), F7(4), F49(4)):
        printed(C, "%r %s" % (arg, n), T, arg)
    # conversion, and its errors going through
    for args in ((-3, 8), (11, -13), (Q(1, 2), 1), (F7(4), F7(1)), ("4", "1"), (F7(4), 1, 1)):
        printed(C, "%r %s" % (args, n), (4, 1), *args)
    for args in ((Q(1, 7), 1), ((Q(1, 7), 1),), (Q(4, 7), Q(1, 7), Q(1, 7)), (4, Q(1, 7), 1)):
        printed(C, "%r %s" % (args, n), Z, *args)
    printed(C, "no map " + n, T, F9.gen, 1)
    printed(C, "string " + n, T, "z", 1)
    # S4, S5
    printed(C, "" + n, (4, 6), 4, -1)
    printed(C, "off " + n, T, 4, 2)
    for t in ((1, 2, 2), (8, 2, 2), (12, 3, 3), (2, 4, 4), (Q(1, 2), 1, 8), (Q(4, 3), Q(1, 3), Q(1, 3))):
        printed(C, "S5b %r %s" % (t, n), (4, 1), t)
    for t in ((0, 1, 0), (0, 5, 0), (7, 1, 7)):
        printed(C, "S5c %r %s" % (t, n), None, t)
    for t in ((1, 0, 0), (1, 1, 0)):
        printed(C, "S5c %r %s" % (t, n), T, t)
    for t in ((0, 0, 0), (7, 7, 7), (7, 0, 0)):
        printed(C, "S5a %r %s" % (t, n), V, t)
printed(E, "not in GF(7)", V, F49.gen, 1)
a = F49.gen
printed(E2, "S5b by a", (4, 1), (F49(4) * a, a, a))
printed(E2, "S5c by a", None, (0, a, 0))
printed(E2, "S5c a:1:0", T, (a, 1, 0))
printed(E0, "origin", (0, 0), [0, 0])
printed(E0, "S5b origin", (0, 0), (0, 0, 5))
printed(E0, "S5a origin", V, (0, 0, 7))

# Long form over GF(49), printed: y^2 + xy + 2y = x^3 + 3x + a with (a, a + 4)
L = Curve(F49, 1, 0, 2, 3, a)
x, y = a, a + F49(4)
check("long point", ask(L, x, y), (x, y))
check("long scaled by 3", ask(L, (F49(3) * x, F49(3) * y, 3)), (x, y))
check("long scaled by a", ask(L, (a * x, a * y, a)), (x, y))
check("long negative", ask(L, x, El(F49, (1, 5))), (x, El(F49, (1, 5))))
check("long off", ask(L, x, y + F49(1)), T)

# points
P = Point(E, 4, 1, 1)
printed(E, "S6a", (4, 1), P)
printed(E, "S6a equal curve", (4, 1), Point(Curve(F7, 0, 0, 0, 1, 3), 4, 1, 1))
printed(E, "S6a unscaled", (4, 1), Point(E, 1, 2, 2))
E.log.clear()
E(P)
check("S6a asks nothing more", E.log, ["as_point"])


class Rationals:
    """The curve over QQ a rational point comes from."""
    f = staticmethod(QQ)
    a = ()


R = Rationals()
other = Curve(F7, 0, 0, 0, 1, 4)
for C, n in ((E, "GF(7)"), (E2, "GF(49)")):
    for c in (E, E2, other, Curve(F5, 0, 0, 0, 1, 3), Curve(F49b, 0, 0, 0, 1, 3), R):
        printed(C, "S6b infinity " + n, None, Point(c, 0, 1, 0))
    printed(C, "S6c subfield, extension " + n, (4, 1), P if C is E2 else Point(E2, 4, 1, 1))
    printed(C, "S6c other curve, on E " + n, (4, 1), Point(Curve(F7, 0, 0, 0, 2, 6), 4, 1, 1))
    printed(C, "S6c other curve, off E " + n, T, Point(other, 0, 2, 1))
    printed(C, "S6c rational " + n, (6, 1), Point(R, -1, 1, 1))
    printed(C, "S6c rational 2G " + n, (6, 6), Point(R, 6, -15, 1))
    printed(C, "S6c rational 5G " + n, (6, 6), Point(R, Q(179051, 80089), Q(91814227, 22665187), 1))
    printed(C, "S6c rational, bad reduction " + n, T, Point(R, 0, 7, 1))
    # p in a denominator
    k = Point(R, Q(11, 49), Q(617, 343), 1)
    printed(C, "3G " + n, None, k)
    printed(C, "typed " + n, Z, *k.xyz)
    printed(C, "typed tuple " + n, Z, k.xyz)
    printed(C, "typed pair " + n, Z, k.xyz[:2])
    printed(C, "(1/7, 1/7) " + n, Z, Point(R, Q(1, 7), Q(1, 7), 1))
    printed(C, "y = 0 " + n, Z, Point(R, Q(1, 7), 0, 1))
    printed(C, "(1/7, 7) " + n, Z, Point(R, Q(1, 7), 7, 1))
    printed(C, "" + n, T, P, 1)
    printed(C, "twice " + n, T, P, P)
    printed(C, "three " + n, T, P, 4, 1)
    printed(C, "list " + n, T, [P])
    printed(C, "zeros " + n, T, Vec(0, 0, 0))
    printed(C, "" + n, T, Vec(4, 1))
printed(E, "S6c not in GF(7)", V, Point(E2, a + F49(2), F49(2) * a + F49(5), 1))
printed(E, "S6c y not in GF(7)", V, Point(E2, 0, F49(2) * a + F49(6), 1))
printed(E2, "S6c field without a map", T, Point(Curve(F49b, 0, 0, 0, 1, 3), 4, 1, 1))
# in characteristic 2 and 3: multiples of (0, 0) on y^2 + y = x^3 - x
for f, k5 in ((F2, (Q(1, 4), Q(-5, 8), 1)), (F4, (Q(1, 4), Q(-5, 8), 1)),
              (F3, (Q(-5, 9), Q(8, 27), 1)), (F9, (Q(-5, 9), Q(8, 27), 1))):
    C = Curve(f, 0, 0, 1, -1, 0)
    printed(C, "small characteristic", None, Point(R, *k5))
    printed(C, "S6c small characteristic", (0, 0), Point(R, 0, 0, 1))
for args in ((None,), (None, None), (0, None), (None, 0), ((None, 1),), (4, 1, None),
             (None, 0, 1), (0, None, 1)):
    printed(E0, "%r" % (args,), T, *args)


# an error from converting x/y or 1/y leaves the first one
def awkward(kind):
    def field(c):
        if c == Q(1, 7):
            raise ZeroDivisionError("first")
        raise kind("second")
    return field


for kind in (ZeroDivisionError, TypeError, ValueError):
    try:
        got = affine_point((Point(R, Q(1, 7), 3, 1),), awkward(kind), E.on, E.as_point, "C")
    except Exception as e:
        got = (type(e).__name__, str(e))
    check("first error stands", got, (Z, "first"))



def odd(c):  # x/y converts to 0 but 1/y doesn't
    if c == Q(1, 7):
        raise ZeroDivisionError("first")
    return F7(0) if c == Q(1, 21) else F7(1)


check("needs 1/y = 0 too", ask(lambda t: affine_point((t,), odd, E.on, E.as_point, "C"),
                                  Point(R, Q(1, 7), 3, 1)), Z)

# The texts, whole, as printed.
def text(curve, name, *args):
    try:
        return repr(affine_point(args, curve.field, curve.on, curve.as_point, name))
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


class Shown:
    """Prints as it is told to; stands for an element or point typed in a list."""

    def __init__(self, s):
        self.s = s

    def __repr__(self):
        return self.s


E_NAME = "Elliptic Curve defined by y^2 = x^3 + x + 3 over Finite Field of size 7"
L_NAME = "Elliptic Curve defined by y^2 + x*y + 2*y = x^3 + 3*x + a over Finite Field in a of size 7^2"
for C, name, args, shown in (
        (E, E_NAME, (4, 2), "[4, 2, 1]"), (E, E_NAME, (4, 2, 1), "[4, 2, 1]"),
        (E, E_NAME, ((1, 3, 2),), "[4, 5, 1]"), (E, E_NAME, ((3, 3, 3),), "[1, 1, 1]"),
        (E, E_NAME, ((1, 1, 0),), "[1, 1, 0]"), (E, E_NAME, ((2, 3, 0),), "[3, 1, 0]"),
        (E, E_NAME, ((2, 0, 0),), "[1, 0, 0]"), (E, E_NAME, ((3, 2, 0),), "[5, 1, 0]"),
        (E, E_NAME, ((8, -1, 14),), "[6, 1, 0]"), (E, E_NAME, ([Q(1, 2), Q(1, 4)],), "[4, 2, 1]"),
        (E, E_NAME, ((Q(1, 2), Q(1, 4), Q(1, 3)),), "[5, 6, 1]"), (E, E_NAME, (-1, -2), "[6, 5, 1]"),
        (E, E_NAME, (Point(other, 0, 2, 1),), "[0, 2, 1]"), (E, E_NAME, ("4", "2"), "[4, 2, 1]"),
        (L, L_NAME, (a, 1), "[a, 1, 1]"), (L, L_NAME, ((a, 1, a),), "[1, 2*a + 5, 1]"),
        (L, L_NAME, ((a, 1, 3),), "[5*a, 5, 1]"), (L, L_NAME, ((a, a, 0),), "[1, 1, 0]"),
        (L, L_NAME, ((1, a, 0),), "[2*a + 5, 1, 0]"), (L, L_NAME, ((a, 0, 0),), "[1, 0, 0]")):
    check("text off the curve", text(C, name, *args),
          "TypeError: Coordinates %s do not define a point on %s" % (shown, name))
for args in (((0, 0, 0),), ((7, 7, 7),), (0, 0, 0), ((0, 7, 0),)):
    check("text of zeros", text(E, E_NAME, *args), "ValueError: [0, 0, 0] does not define "
          "a valid projective point since all entries are zero")
check("text of nothing", text(E, E_NAME), "IndexError: tuple index out of range")
shown_point, half = Shown("(4 : 1 : 1)"), Shown("1/2")
for args, shown in (
        (([],), "[]"), (((),), "()"), ((4,), "(4,)"), ((7,), "(7,)"), (([4],), "[4]"),
        (((4,),), "(4,)"), (([0],), "[0]"), (((0,),), "(0,)"), (([4, 1, 1, 1],), "[4, 1, 1, 1]"),
        (((4, 1, 1, 1),), "(4, 1, 1, 1)"), ((4, 1, 1, 1), "(4, 1, 1, 1)"), (("4,1",), "('4,1',)"),
        (("",), "('',)"), ((["4"],), "['4']"), (([shown_point],), "[(4 : 1 : 1)]"),
        (((shown_point,),), "((4 : 1 : 1),)"), (([[4, 1]],), "[[4, 1]]"), ((((4, 1),),), "((4, 1),)"),
        (([half],), "[1/2]"), ((half,), "(1/2,)"), ((F7(4),), "(4,)"), ((a,), "(a,)"),
        (([a],), "[a]"), ((None,), "(None,)"), (([None],), "[None]"), ((True,), "(True,)"),
        (({4: 1},), "({4: 1},)"), ((range(4, 6),), "(range(4, 6),)"),
        ((0, 0, 0, 0), "(0, 0, 0, 0)"),
        (([4, 1], [4, 1], [4, 1], 1), "([4, 1], [4, 1], [4, 1], 1)")):
    check("text of a wrong number", text(E, E_NAME, *args),
          "TypeError: v (=%s) must have 3 components" % shown)
for args in ((None, 1), (4, 1, None)):
    check("text of a point and more", text(E, E_NAME, P, 1, 1, 1),
          "TypeError: a point takes no further coordinates")
    check("text of None", text(E, E_NAME, *args), "TypeError: None is not a coordinate")

# The ordinary case takes no more than it must.
E.log.clear()
E(F7(4), F7(1))
check("ordinary case", E.log, ["field", "field", "on"])

# E(K) for a ring K.  Rings are known by their printed form here; the natural
# maps and the error texts are the printed ones.
class Ring:
    def __init__(self, name):
        self.name = name

    def __eq__(self, o):
        return isinstance(o, Ring) and self.name == o.name

    def __str__(self):
        return self.name


def over(ring, field, targets, name, log):
    def natural_map(r):
        log.append("natural_map")
        return r.name in targets

    def group():
        log.append("group")
        return "the group"

    try:
        return points_over(ring, field, natural_map, group, name)
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


G7, G49 = "Finite Field of size 7", "Finite Field in a of size 7^2"
G49b, G49z, G74 = ("Finite Field in b of size 7^2", "Finite Field in z2 of size 7^2",
                   "Finite Field in z4 of size 7^4")
G7t = "Univariate Polynomial Ring in t over " + G7
G49t = "Univariate Polynomial Ring in t over " + G49
never = ("Finite Field of size 11", "Integer Ring", "Rational Field",
         "Ring of integers modulo 49", "Ring of integers modulo 7")
L3_NAME = "Elliptic Curve defined by y^2 = x^3 + x + 3 over " + G49
for own, name, mapped, unmapped in (
        (G7, E_NAME, (G49, G49b, G49z, G74, G7t, G49t), never),
        (G49, L3_NAME, (G49t,), never + (G7, G49b, G49z, G74, G7t))):
    f = Ring(own)
    for same in (f, Ring(own)):
        log = []
        check("own field", over(same, f, mapped, name, log), "the group")
        check("own field asks nothing more", log, ["group"])
    for r in unmapped:
        log = []
        check("no natural map", over(Ring(r), f, mapped, name, log),
              "ValueError: There must be a natural map S --> R, but S = %s and R = %s" % (own, r))
        check("no group made", log, ["natural_map"])
    for r in mapped:
        log = []
        check("other ring", over(Ring(r), f, mapped, name, log),
              "NotImplementedError: the points of %s over %s aren't available yet" % (name, r))
        check("no group made", log, ["natural_map"])

print("%d checks, %d FAIL" % (checks, fails))
sys.exit(1 if fails else 0)
