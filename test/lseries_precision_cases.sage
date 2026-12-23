# E.lseries().dokchitser(prec): s exact, prec-bit values, and the data checked
# again when it changes (test/lseries-precision.test.ts).  Decimal values:
# PARI/GP 2.15.4's lfun at 77 digits, run as a program.
from fractions import Fraction
import _sage_ec as _ec
from sagebrush import ap

A = [0, -1, 1, -10, -20]
E = EllipticCurve(A)
L = E.lseries().dokchitser(prec=128)
R, C = RealField(128), ComplexField(128)


def near(got, re, im=None, eps=2^-124):
    want = R(re) if im is None else C(R(re), R(im))
    assert got.parent() is want.parent(), (got.parent(), want.parent())
    assert abs(got - want) <= eps * abs(want), (got, want)


# values and types
near(L(2), "0.54604803621501351833412666043344433859065366199738")
near(L(1 + I), "0.25232984431224526635169521524253052213039815390537", "0.34591234236210700213618597723915248382182272366202")
assert E.lseries().dokchitser()(2).parent() is RR and E.lseries().dokchitser()(1 + I).parent() is CC
# (two precisions)
v = E.lseries().dokchitser(prec=256)(2)
assert v.prec() == 256 and abs(v - RealField(256)(L(2))) < 2^-127
L389 = EllipticCurve([0, 1, 1, -2, 0]).lseries().dokchitser(prec=128)
near(L389.derivative(1, 2), "1.5186330005768535404603852157894440381561950329898")

# s exactly, near the zero L(E, -1) = 0, whatever holds it
assert L(-1) == 0
SMALL = "-9.8999150396300708355746345346789632181932715905865e-23"
C100 = ComplexField(100)
for s in (-1 + 1/2^70, Fraction(1 - 2^70, 2^70), RealField(100)(-1 + 1/2^70), C100(-1 + 1/2^70, 0)):
    near(L(s), SMALL)
    d = E.lseries()(s)
    assert d.parent() is RR and abs(d / RR(SMALL) - 1) < 1e-14, d
near(L(-1 + I/2^70), "-2.3346339559277746389631416164613991361085946204004e-44", "-9.8999150396300708355769691686348909928322513165851e-23")
# (more bits than the requested precision's: s + 2^-600 is not s)
assert _ec._lfun_point(2 + 1/2^600, 128) == (2 + Fraction(1, 2^600), 0)
assert _ec._lfun_point(CC(1/2, 3), 128) == _ec._lfun_point(CDF(1/2, 3), 128) == _ec._lfun_point(complex(0.5, 3), 128) == (Fraction(1, 2), 3)

# NumPy's scalars, exactly (complex64's imaginary part included)
import numpy as np
for a, b in ((np.complex64(1 + 0.5j), (1, Fraction(1, 2))), (np.complex128(1 + 0.5j), (1, Fraction(1, 2))), (np.int64(2), (2, 0)),
             (np.float32(0.1), (Fraction(float(np.float32(0.1))), 0)), (np.float64(0.1), (Fraction(float(0.1)), 0))):
    p = _ec._lfun_point(a, 128)
    assert p == b and type(p[0].numerator) is int, (a, p)

# where the value cannot be told from 0 (L(E, 0) = 0): small, absolutely
assert abs(E.lseries()(1/2^1100)) < 2^-53
# (L(E, 1) = 0 for root number -1, exactly; and at 1 the ball route)
assert EllipticCurve([0, 0, 1, -1, 0]).lseries()(1) == 0
assert abs(E.lseries()(1) - 0.253841860855910684) < 1e-15

# s rounded, beyond the precision
near(L(1/3), "0.065492793371915073324443110218497626318466539856874")
near(L(-1 + 1/(3*2^70)), "-3.2999716798766902785253969857720828004286403519447e-23")
near(L(sqrt(2)), "0.38131365631791734304743314965831563722499092147149")
near(L(3/10), "0.057746062352156063705652353225179568828780636073235")
assert L(0.3) == L(3/10) and L(float(0.3)) == L(RR(3/10)) == L(QQ(Fraction(0.3))) != L(3/10)

# beside an integer n >= 2, where Gamma(2 - s) has a pole: the values at 2 and
# 3 move by 2^-600 only, a tiny imaginary part keeps its digits, and the values
# on both sides of the switch to Taylor's formula agree with it
L2, D2 = "0.54604803621501351833412666043344433859065366199738", "0.25622960994439586935"
near(L(2 + 2^-600), L2)
near(L(3 + 2^-600), "0.75272314738905134378910229431485755079")
near(L(5 - 2^-300), L(5))
near(L.derivative(2 + 2^-600, 1), L.derivative(2, 1))
v = L(2 + I/2^600)
near(v.real(), L2)
assert abs(v.imag() / R("6.1749282703256310832916363693106162454e-182") - 1) < 2^-120, v
for M, prec in ((L, 128), (E.lseries().dokchitser(), 53)):
    for n in (2, 3, 6):
        for e in (prec + 6, prec + 7, prec + 8, prec + 9, prec + 12):
            a = _ec.lseries_values(E, (n + Fraction(1, 2^e), Fraction(-1, 2^e)), 1, prec)["derivs"]
            b = _ec.lseries_values(E, (n, 0), 2, prec + 40)["derivs"]
            for j in (0, 1):  # (the enclosures meet)
                t = [b[j + 1][0] / 2^e, b[j + 1][1] / 2^e]
                tiny = Fraction(10^6, 4^e)
                assert a[j][0] <= b[j][1] + max(t) + tiny and b[j][0] + min(t) - tiny <= a[j][1], (prec, n, e, j)
                assert a[j][2] <= -min(t) + tiny and -max(t) - tiny <= a[j][3], (prec, n, e, j)

# Taylor's formula beside n, on both sides of 1, against the evaluator called
# directly with more bits: the enclosures meet, and are as narrow as promised
for a, N in ((A, 11), ([0, 0, 1, -1, 0], 37)):
    F = EllipticCurve(a)
    F.lseries().dokchitser(prec=256)(2)
    an = F.anlist(1200)
    # (a real d and a complex one in turn, for 37a1 the other way round)
    for i, (n, prec, e, k) in enumerate(((2, 53, 34, 2), (7, 53, 62, 2), (3, 20, 26, 2), (0, 53, 34, 2), (-1, 53, 40, 1), (-3, 53, 45, 1), (2, 128, 53, 1), (-1, 1, 21, 0))):
        for d in ((Fraction(1, 2^e), 0), (Fraction(-3, 2^(e + 2)), Fraction(1, 2^(e + 1))))[(i + N) % 2:][:1]:
            z = (n + d[0], d[1])
            assert _ec._near_integer(N, z, k, prec), (n, prec, e, k)
            u = _ec.lseries_values(F, z, k, prec)["derivs"]
            w = ap.lfun(an, N, z, k, 200 if prec > 53 else 120)["derivs"]
            assert len(u) == len(w) == k + 1
            for x, y in zip(u, w):
                size = max(1, abs(y[0]), abs(y[2]))
                for t in (0, 2):
                    assert x[t] <= y[t + 1] and y[t] <= x[t + 1], (N, n, prec, e, x, y)
                    assert (x[t + 1] - x[t]) * 2^(prec - 2) < size, (N, n, prec, e, x)
# (derivatives there; the values are PARI's, or at the integer itself)
D = E.lseries().dokchitser()
for s, k, n in ((2 + 1/2^60, 4, 2), (7 + 1/2^62, 5, 7), (-1 + 1/2^159, 2, -1), (-1 + 1/2^300, 1, -1), (float(2.0^-600), 1, 0)):
    v = D.derivative(n, k)
    assert abs(D.derivative(s, k) - v) < 1e-14 * abs(v), (s, k)
near(L.derivative(7 + 1/2^137, 3), L.derivative(7, 3))
assert _ec._near_integer(11, (1 + Fraction(1, 2^300), 0), 0, 53) is None

# strings, and arrays of dimension 0
near(L("1+2j"), "0.40432314778227363521168312392073267108", "0.89914488181856095701838673853290567419")
for a, b in (("2", (2, 0)), (" 1 - 2.5e1*I", (1, -25)), ("-I", (0, -1)), ("(1e+2+3j)", (100, 3)), ("5e-1", (Fraction(1, 2), 0)), ("+j", (0, 1)), ("1e0_1+2_0j", (10, 20))):
    assert _ec._lfun_point(a, 128) == _ec._lfun_point(a, 53) == b, (a, _ec._lfun_point(a, 128))
for t in ("1 2", "1 e5", "0x10", "(1", "1)", "()", "1 2j", "1+*j", "--1", "1__0", "1/2", "j2", "e", ".", b"2", "1"*3000 + "x", "1+-2j", "1e+j"):
    for prec in (53, 128):
        try:
            v = _ec._lfun_point(t, prec)
        except (ValueError, TypeError):
            continue
        raise AssertionError("%r was read as %s" % (t, v))
assert L("0.3") == L(3/10) and E.lseries()("0.3") == E.lseries()(float(0.3))
for x in (np.float64(0.1), np.int64(2), np.complex128(1 + 0.5j)):
    assert _ec._lfun_point(np.array(x), 128) == _ec._lfun_point(x, 128)
if hasattr(np, "longdouble"):  # (in CPython's NumPy)
    x = np.longdouble(-1) + np.longdouble(2)**-60
    assert _ec._lfun_point(np.array(x), 128) == _ec._lfun_point(x, 128) == (-1 + Fraction(1, 2^60), 0)

# a symbolic expression that cancels
near(L(2^400 * log(1 + 2^-400)), "0.25384186085591068433775892335090946104")
for a, b in ((pi*I, (0, pi)), (sqrt(2) + I, (sqrt(2), 1))):
    w = L(ComplexField(400)(RealField(400)(b[0]), RealField(400)(b[1])))
    near(L(a), w.real(), w.imag())

# (beside a part that does not cancel; at 53 bits; parts that are 0 but do not
# look so; functions known to 53 bits only)
D = E.lseries().dokchitser()
for a, b in ((2^400*log(1 + 2^-400) + exp(I), 1 + exp(I)), (2^500*log(1 + 2^-500) + exp(I), 1 + exp(I)), (1 + 2^9000*log(1 + 2^-9000), 2),
             (pi^400*log(1 + pi^-400) + 1, 2), ((cosh(200) - sinh(200))*exp(200) + 1, 2)):
    assert abs(D(a) - D(b)) < 1e-15 * abs(D(b)), a
null = (sqrt(2) + sqrt(3))^2 - 5 - 2*sqrt(6)
assert abs(D(null)) < 1e-15 and abs(D(1 + I*null) - D(1)) < 1e-15
for a, v in ((gamma(1/3), 0.697066347796412), (erf(1), 0.205710741543299), (Ei(1), 0.518653474981789),
             (gamma(I), CC(-0.0612970207422718, -0.0550682549992003)), (zeta(1/2 + 14*I), CC(0.00191770368460873, -0.0164189972193843)),
             (erf(1) + I, CC(0.184912007685415, 0.345834840051504))):
    assert abs(D(a) - v) < 1e-14, (a, D(a))


class Holds:
    def __complex__(self):
        return complex(1, 2)


assert _ec._lfun_point(Holds(), 53) == _ec._lfun_point(Holds(), 128) == (1, 2)

# the functional equation Lambda(s) = w Lambda(2 - s) at a complex s
import mpmath
with mpmath.workprec(200):
    for a, N, w in ((A, 11, 1), ([0, 0, 1, -1, 0], 37, -1)):
        M = EllipticCurve(a).lseries().dokchitser(prec=128)

        def Lam(s):
            v = M(s)
            z, v = mpmath.mpc(s.real(), s.imag()), mpmath.mpc(v.real(), v.imag())
            return mpmath.power(mpmath.sqrt(N) / (2 * mpmath.pi), z) * mpmath.gamma(z) * v
        s = C(5/16, 4)
        x, y = Lam(s), Lam(2 - s)
        assert abs(x - w * y) < mpmath.mpf(2)**-124 * abs(x), (N, x, y)

# refused, not rounded off
for f, e in ((lambda: E.lseries().dokchitser(prec=5000), NotImplementedError), (lambda: E.lseries().dokchitser(prec=0), ValueError),
             (lambda: L(RR("nan")), ValueError), (lambda: ap.lfun(E._ldata().an, 11, Fraction(1, 3)), ValueError),
             (lambda: L(float("inf")), ValueError), (lambda: L(RR("inf")), ValueError),
             (lambda: ap.lfun(E._ldata().an, 11, RealField(100)(2)), TypeError), (lambda: ap.lfun(E._ldata().an, 11, (1, 2, 3)), ValueError),
             (lambda: L("1+2k"), (TypeError, ValueError)), (lambda: L(""), (TypeError, ValueError)), (lambda: L("nan"), ValueError)):
    try:
        f()
    except e:
        continue
    raise AssertionError("no %s" % (e,))


# the data: a changed a_2 fails the check at the next evaluation
def refused(f):
    try:
        v = f()
    except ArithmeticError as e:
        assert "CheckFailed" in str(e), e
        return
    raise AssertionError("wrong coefficients gave %s" % v)


for prec in (53, 128):
    F = EllipticCurve(A)
    M = F.lseries().dokchitser(prec)
    v = M(2)
    a2 = F._ldata().an[2]
    F._ldata().an[2] = 5
    refused(lambda: M(2))
    refused(lambda: F.lseries()(2))
    F._ldata().an[2] = a2
    assert M(2) == v

# and wrong a_n in a list extended for more precision, after the shorter,
# right list passed
F = EllipticCurve(A)
F.lseries()(2)
n0 = len(F._ldata().an)


class Wrong:
    def anlist(self, n):
        an = list(E.minimal_model().anlist(n))
        an[20] += 1
        return an


F.minimal_model = lambda: Wrong()
refused(lambda: F.lseries().dokchitser(prec=256)(2))
assert len(F._ldata().an) > n0

# at s = 1 too: a small change in one a_n, and a wrong conductor
F = EllipticCurve(A)
F.lseries()(1)
F._ldata().an[10] += 1
refused(lambda: F.lseries()(1))
F = EllipticCurve(A)
F.lseries()(1)
F._ldata().N = 12
refused(lambda: F.lseries()(1))

# a multiple of the coefficients (it satisfies the functional equation too)
F = EllipticCurve(A)
M = F.lseries()
M(1), M(2)
F._ldata().an[:] = [2*x for x in F._ldata().an]
refused(lambda: M(1))
refused(lambda: M(2))

# more than 4096 bits needed: refused (a stand-in evaluator with the value 2^-200)
real, calls, TINY = _ec.lseries_values, [], 200


def stand_in(E, s, k=0, prec=53, check=True):
    calls.append(prec)
    x, r = Fraction(1, 2^TINY), Fraction(1, 2^max(prec + 2, TINY + 20))
    return {"eps": 1, "derivs": [(x - r, x + r, 0, 0, 0j)], "check": None}


_ec.lseries_values = stand_in
try:
    assert abs(_ec.lseries_number(E, 2, 0, 3000) * 2^200 - 1) < 2^-2999 and calls == [3000, 3201], calls
    try:
        _ec.lseries_number(E, 2, 0, 4000)
        raise AssertionError("4000 bits of 2^-200 were not refused")
    except NotImplementedError:
        pass
    # (a value below a double's range is not 0 at 53 bits)
    TINY = 1100
    v = _ec.lseries_number(E, 2, 0, 53)
    assert v.parent() is RR and v != 0 and abs(v * RR(2)^1100 - 1) < 2^-50, v
finally:
    _ec.lseries_values = real
print("ok")
