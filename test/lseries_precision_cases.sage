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

# s rounded, beyond the precision
near(L(1/3), "0.065492793371915073324443110218497626318466539856874")
near(L(-1 + 1/(3*2^70)), "-3.2999716798766902785253969857720828004286403519447e-23")
near(L(sqrt(2)), "0.38131365631791734304743314965831563722499092147149")
near(L(3/10), "0.057746062352156063705652353225179568828780636073235")
assert L(0.3) == L(3/10) and L(float(0.3)) == L(RR(3/10)) == L(QQ(Fraction(0.3))) != L(3/10)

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
             (lambda: L(RR("nan")), ValueError), (lambda: ap.lfun(E._ldata().an, 11, Fraction(1, 3)), ValueError)):
    try:
        f()
    except e:
        continue
    raise AssertionError("no %s" % e.__name__)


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
print("ok")
