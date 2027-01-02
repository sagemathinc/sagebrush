"""Regression tests for the 2026-10-09 audit (wrong answers and invalid
inputs through the public APIs): python engine/py/test_audit.py.  A wrong
answer is never acceptable; refusing (an error, or an unevaluated result)
is."""

from fractions import Fraction
from random import Random

from sagebrush import ap, linalg, modsym, nf
from sagebrush.sage import GF, integrate, pi, var, oo


def raises(exc, f, *args, **kwds):
    try:
        r = f(*args, **kwds)
    except exc as e:
        return str(e)
    raise AssertionError("%s%r returned %r, expected %s" % (f.__name__, args, r, exc.__name__))


# F1: an unsplit composite is never reported as a prime factor
n = (2**521 - 1) * (2**607 - 1)
assert "1128 bits" in raises(ValueError, nf.factor_integer, n)
for m in [2**64 + 1, 1000000016000000063, 600851475143, -60]:
    fs = nf.factor_integer(m)
    assert all(nf.is_prime(p) for p, _ in fs)
    prod = 1
    for p, e in fs:
        prod *= p**e
    assert prod == abs(m), (m, fs)
assert [nf.is_prime(k) for k in (-7, -1, 0, 1, 2, 7)] == [False, False, False, False, True, True]


def _enclosed_bound(n):
    """Independent integer enclosure of the endpoint, for positive n."""
    if n == 1:
        return 0
    k = n.bit_length() - 1
    # log(n) = k log(2) + log(n / 2^k). For both logs use
    # 2 atanh(x/y), 0 <= x/y <= 1/3, scaled by 2^p.
    def lower(x, y, p):
        term = (x << (p + 1)) // y
        xx, yy = x * x, y * y
        total = 0
        for j in range(p):
            total += term // (2 * j + 1)
            term = term * xx // yy
        return total

    p = 32
    while True:
        lo = k * lower(1, 3, p) + lower(n - (1 << k), n + (1 << k), p)
        # The error in term is < 1 + 1/9 + ... = 9/8. Allow 3 per
        # summand including division, plus 1 for the scaled geometric tail.
        hi = lo + (k + 1) * (3 * p + 1)
        b = (2 * lo * lo) >> (2 * p)
        if b == (2 * hi * hi) >> (2 * p):
            return min(n - 1, b)
        # For n > 1 the squared log is transcendental, so this terminates.
        p *= 2


def _check_miller_bound():
    from sagebrush._engine import call

    t = 3317044064679887385961981
    edge = 5735810255125460509068411
    cases = [1, 2, 3, 4, t - 1, t, t + 1, edge, edge + 1]
    rng = Random(1213)
    cases.extend((1 << k) | rng.getrandbits(k) for k in range(1, 400))
    expected = [(n, _enclosed_bound(n)) for n in cases]
    for n, want in expected:
        assert call("miller_bound", n=hex(n)[2:]) == str(want), n
    from _erh import miller_bound
    for n, want in expected:
        assert miller_bound(n) == want, n
    for n in (0, -1):
        raises(ValueError, miller_bound, n)
    for token in ("0", "-1", "xyz"):
        raises(ValueError, call, "miller_bound", n=token)


_check_miller_bound()

# Sage 10.10: is_prime, Integer.is_prime(proof=True), is_pseudoprime.
# Random(1213), one draw n of each bit length 79..83 and 85. Each row
# gives next_prime(n), p*q, p^2 with p and q successive searches near sqrt(n).
from sagebrush.sage import ZZ, is_prime
from _erh import miller_bound, unproven
assert unproven(["GRH", "estimate"]) == ["estimate"]
for _row in [
    (600033064199428068028199, 600089680528869633470129, 600033064256109728019889),
    (837950685338639334413261, 838013795753429205609779, 837950685346198594929529),
    (2403454745644923950088793, 2403469127320421592859673, 2403454745870101661090809),
    (3494492522056524882595987, 3494574525726847574406727, 3494492522294275617173809),
    (8855636378122593195260819, 8855769560075565645158197, 8855636378415579286094089),
    (28338430577545196993110159, 28338736376731542276857417, 28338430577548531245800569),
]:
    for _n, _want in zip(_row, (True, False, False)):
        assert nf.is_prime(_n) == is_prime(_n, proof=True) == ZZ(_n).is_prime(proof=True) == _want
        assert ZZ(_n).is_pseudoprime() == is_prime(_n, proof=False) == _want
_t = 3317044064679887385961981
for _n in (_t - 1, _t, _t + 1, 8005542184982857606184341, 8014396210134719419065061, 8018470429185052630520821):
    assert nf.is_prime(_n) == is_prime(_n, proof=True) == ZZ(_n).is_pseudoprime() == False
# Sage 10.10, floor(2*RealField(384)(n).log()^2) capped at n-1, including adjacent
# inputs on opposite sides of an integer boundary.
assert [miller_bound(_n) for _n in (1, 2, 3, 4, _t, 5735810255125460509068411, 5735810255125460509068412,
                                    10**29 + 319, 10**49 + 9, 10**99 + 289)] == [0, 0, 2, 3, 6375, 6499, 6500, 8917, 25459, 103927]

# F2: traces of Frobenius with large coefficients agree with point counting
a = [2000000, 0, 0, 1, 0]


def count(p):
    a1, a2, a3, a4, a6 = a
    t = 0
    for x in range(p):
        d = ((a1 * x + a3) ** 2 + 4 * (x**3 + a2 * x * x + a4 * x + a6)) % p
        t += 0 if d == 0 else (1 if pow(d, (p - 1) // 2, p) == 1 else -1)
    return -t


for p in [991, 997, 1009, 1013, 1019, 1031, 10007]:
    assert ap.ap(a, p) == count(p), p

# F3: definite integrals across singularities
x = var("x")
for f, lo, hi in [(1 / x**2, 1, -1), (1 / x**2, -1, 1), (1 / (x**3 - 2), 0, 2), (x / (x**2 - 3), 1, 2)]:
    assert "divergent" in raises(ValueError, integrate, f, x, lo, hi)
from sagebrush.sage import cos, sqrt, tan
assert "divergent" in raises(ValueError, integrate, 1 / cos(x) ** 2, x, 0, pi)
assert "divergent" in raises(ValueError, integrate, tan(x), x, 0, pi)
assert integrate(1 / (2 + cos(x)), x, 0, 2 * pi) == 2 * pi / sqrt(3)
assert integrate(1 / (5 - 4 * cos(x)), x, 0, 2 * pi) == 2 * pi / 3
assert integrate(1 / (1 + x**2), x, -oo, oo) == pi

# F4: a finite field's modulus is irreducible of the right degree
assert "irreducible" in raises(ValueError, GF, 4, "a", modulus=[0, 0, 1])
assert "degree" in raises(ValueError, GF, 4, "a", modulus=[1, 1, 0, 1])
assert "irreducible" in raises(ValueError, GF, 16, "a", modulus=[1, 0, 1, 0, 1])
F = GF(4, "a", modulus=[1, 1, 1])
assert F.gen() ** 2 == F.gen() + 1

# F5: solve needs a square coefficient matrix
assert "square" in raises(ValueError, linalg.solve, [[1, 2]], [[3]])
assert linalg.solve([[2, 1], [1, 3]], [[1], [2]]) == [[Fraction(1, 5)], [Fraction(3, 5)]]

# F7: invalid inputs are errors, not panics or silent answers
raises(ValueError, nf.hermite_form, [[1, 2], [3]])
raises(ValueError, modsym.level_data, 0)
from sagebrush import mf
for f, args, kw in [(mf.dims, (11, 0), {}), (mf.dims, (11, 1), {}), (mf.characters, (0,), {}),
                    (mf.dims, (15, 2), {"chi": (2, [11, 7], [1])}), (mf.dims, (15, 2), {"chi": (0, [11, 7], [1, 0])})]:
    raises(ValueError, f, *args, **kw)
assert mf.dims(11, 2)["cusp"] == 1
assert nf.hermite_form([[1, 2], [3, 4]]) == [[1, 0], [0, 2]]
# F6: proof=True is honored (a proven answer, or NotImplementedError), and
# results say what they assume
from sagebrush.sage import QuadraticField, NumberField, polygen, QQ, ZZ, factor
xx = polygen(QQ, "x")
assert QuadraticField(-5, "a").class_number(proof=True) == 2
assert NumberField(xx**2 + 23, "a").class_group(proof=True).order() == 3
# The default analytic proof and the independent certificate agree.
assert NumberField(xx**3 - 11, "a").class_number(proof=True) == 2
assert NumberField(xx**3 - 11, "a").class_number(proof=True, unconditional=True) == 2
assert abs(float(QuadraticField(10, "a").regulator(proof=True)) - 1.8184464592320668) < 1e-12
# the certificate has no default limit since #113 (a user's own computation is
# unlimited); with an opt-in norm limit it refuses before any work, saying so
assert "beyond the limits" in raises(ValueError, nf.bnf_certify, [10**13 + 3, 0, 1], norm_max=10**6)
assert QuadraticField(-5, "a").class_number() == 2
assert ZZ(2**61 - 1).is_prime(proof=True) and not ZZ(2**127 - 3).is_prime(proof=True)
# (audit F6, since #6665: 2^127 - 1 is proved prime by Pocklington's criterion,
# and the certificate is checked here on its own: N - 1 factors in full by
# trial division, F = N - 1 > sqrt(N), and each prime q of it has a witness a
# with a^(N-1) = 1 and gcd(a^((N-1)/q) - 1, N) = 1 mod N)
N = 2**127 - 1
assert ZZ(N).is_prime(proof=True) is True
assert ZZ(N).is_prime() and ZZ(N).is_prime(proof=False)
assert str(factor(N * 3, proof=True)) == "3 * %d" % N
qs, r, p = {}, N - 1, 2
while p * p <= r:
    while r % p == 0:
        qs[p], r = qs.get(p, 0) + 1, r // p
    p += 1
if r > 1:
    qs[r] = qs.get(r, 0) + 1
assert qs == {2: 1, 3: 3, 7: 2, 19: 1, 43: 1, 73: 1, 127: 1, 337: 1, 5419: 1, 92737: 1, 649657: 1, 77158673929: 1}
from math import gcd
assert (N - 1) ** 2 > N
for q in qs:
    assert any(pow(a, N - 1, N) == 1 and gcd(pow(a, (N - 1) // q, N) - 1, N) == 1 for a in (2, 3, 5, 7, 11, 13)), q
# (a prime that passes BPSW and that Pocklington can't prove: n - 1 = 174 p q, p and q primes of 101 and 102
# bits, too large a cofactor to factor here; Miller's test under GRH, the engine's, proves it)
n = 559214439402128615888602808274787300496943708407782643850777127
assert ZZ(n).is_prime(proof=False)
assert ZZ(n).is_prime(proof=True) is True
assert str(factor(n * 3, proof=True)) == "3 * %d" % n
assert nf.bnf([5, 0, 1])["assumes"] == ["GRH"]
# second review R3: a translated model of Q(i), certified roots and signature
zz = polygen(QQ, "z")
K = NumberField((zz - 10**8) ** 2 + 1, "a")
assert K.signature() == (0, 1)
U = K.unit_group(proof=True)
assert (U.rank(), U.torsion_generator_order()) == (0, 4)
assert nf.complex_roots([10**16 + 1, -2 * 10**8, 1], 30) == [
    ("100000000.000000000000000000000", "-1.00000000000000000000000000000", 1),
    ("100000000.000000000000000000000", "1.00000000000000000000000000000", 1)]
d = nf.nf_data([-89677, 9416, -531841, 2, 72857, 1])
assert (d["r1"], d["r2"], d["w"], d["w_proven"]) == (3, 1, 2, True)
# second review R4: proof=True through rationals (numerator and denominator)
from sagebrush.sage import QQ
# (2^127 - 1 is proved prime by Pocklington; F6's n by Miller's test under GRH)
assert str(factor(QQ(2**127 - 1) / 2, proof=True)) == "2^-1 * %d" % (2**127 - 1)
assert str(factor(QQ(2) / (2**127 - 1), proof=True)) == "2 * %d^-1" % (2**127 - 1)
assert str(factor(QQ(n) / 2, proof=True)) == "2^-1 * %d" % n
assert str(factor(QQ(2) / n, proof=True)) == "2 * %d^-1" % n
assert str(factor(QQ(2**61 - 1) / 6, proof=True)) == "2^-1 * 3^-1 * 2305843009213693951"
# R5: zero after reduction, composite moduli
raises(ValueError, nf.factor_mod, [4, 8, 4], 2)
raises(ValueError, nf.factor_mod, [-1, 0, 1], 4)
# F11: checked newforms say so
r = modsym.rational_newforms(11, 20, details=True)
assert r["status"] == "checked" and len(r["checks"]) == 2 and r["forms"][0][:2] == [(2, -2), (3, -1)]
# third review: T2, T3 (no finite value), T5 (limits), T6 (small roots), bnf's w
from sagebrush.sage import cosh, I, limit, exp as sexp, sin, sqrt, log, var
for f, a, b in [(1 / cosh(I * x) ** 2, 0, pi), (1 / (10**12 * cos(x + 10**20) ** 2), 0, pi)]:
    try:
        r = integrate(f, x, a, b)
        assert "integrate" in str(r), r
    except ValueError as e:
        assert "divergent" in str(e)
assert str(limit(abs(x - 10**20), x=oo)) in ("+Infinity", "Infinity")
assert limit(sexp(-abs(x - 10**20)), x=oo) == 0
assert limit(abs(x), x=QQ(1) / 10**20, dir="-") > 0
assert nf.complex_roots([-1, 10**100], 30)[0][0] == "1.00000000000000000000000000000e-100"
b = nf.bnf([1, 0, 1])
assert b["w"] == 4 and b["w_proven"] and b["assumes"] == ["GRH"]
# fourth review: U1 (terminates), U2-U6 (never a wrong value)
y = var("y")
assert str(limit(abs(y) + x, x=0)) == "abs(y)" and str(integrate(abs(y), x, 0, 1)) == "abs(y)"
for e, a, d in [((abs(1 + I * x) - 1) / x, 0, None), (sexp(-x) * sin(I * x), oo, None), (log(-1 + I * x), 0, "-"), (sqrt(-1 + I * x), 0, "-"), (abs(x + sin(10**20 + 1)), 0, None)]:
    try:
        r = limit(e, x=a, dir=d) if d else limit(e, x=a)
        assert str(r) in ("0", "1/2*I", "-I*pi", "-I", "abs(sin(100000000000000000001))"), (e, r)
    except ValueError:
        pass
try:
    r = integrate(1 / (x * cosh(log(-x) / 2) ** 2), x, QQ(1) / 2, 2)
    assert "integrate" in str(r), r
except ValueError as e:
    assert "divergent" in str(e)
print("audit regressions: ok")
# the analytic class-group certificate (Belabas-Friedman, GRH): certified
for f in ([-11, 0, 0, 1], [2588, -581, 593, -422, 1], [1, 0, -10, 0, 1]):
    b = nf.bnf(f)
    assert b["certified"] and b["assumes"] == ["GRH"], (f, b)
for d in (-1016021983508, 710573243720556):
    q = nf.quadratic_class_group_data(d)
    assert q["certified"] and q["assumes"] == ["GRH"], (d, q)
print("certificate ok")
# fifth review: V2-V5 (never a wrong value; the side's value where certified)
from sagebrush.sage import limit, log, sqrt, sin, cos, tan, atan, asin, asinh, atanh, I, SR
x = var("x")
s5 = sin(10**20 + 1)
def outcome(f):
    try:
        return str(f())
    except Exception as e:
        return "error"
r = outcome(lambda: integrate(1 / (1 + tan(x)**2) + SR("1/10^30") / cos(x - SR("1/10^14"))**2, x, 0, pi))
assert r == "error" or "integrate" in r, ("V2", r)
for a, ok in [(s5, ("error",)), (-s5, ("error",))]:
    r = outcome(lambda: integrate(1 / x**2, x, a, 1))
    assert r in ok or "integrate" in r, ("V3", a, r)
for e in [log(-s5 + I * x), sqrt(-s5 + I * x), atan(2 * I + x), asin(2 + I * x), asinh(2 * I + x), atanh(2 + I * x)]:
    for d in ("-", "+", None):
        r = outcome(lambda: limit(e, x=0, dir=d) if d else limit(e, x=0))
        assert r == "error", ("V4/V5", e, d, r)
assert str(limit(log(-1 + I * x), x=0, dir="-")) == "-I*pi" and str(limit(sqrt(-1 + I * x), x=0, dir="-")) == "-I"
print("fifth review ok")
# systematic review: Arnault's strong pseudoprime to the first 20 prime bases
_p = 29674495668685510550154174642905332730771991799853043350995075531276838753171770199594238596428121188033664754218345562493168782883
_N = _p * (313 * (_p - 1) + 1) * (353 * (_p - 1) + 1)
assert not nf.is_prime(_N)
assert nf.factor_integer(2**64 + 1) == [(274177, 1), (67280421310721, 1)]
# discrete logarithms in a subgroup of prime order: the scan (2 has order 11
# modulo 23), Pollard's rho, and the index calculus (q = 2^100 + 955), and the
# refusals as ValueError
assert nf.dlog(9, 2, 23, 11) == 5
_q = 1000000000061
assert nf.dlog(pow(4, 987654321, 2 * _q + 1), 4, 2 * _q + 1, _q) == 987654321
_q100 = (1 << 100) + 955
assert nf.dlog(pow(4, 987654321098765432109876543210, 2 * _q100 + 1), 4, 2 * _q100 + 1, _q100) == 987654321098765432109876543210
assert "h is not a power of g" in raises(ValueError, nf.dlog, 5, 2, 23, 11)
assert "p must be an odd prime" in raises(ValueError, nf.dlog, 9, 2, 25, 11)
from sagebrush.sage import Mod as _Mod
_g = _Mod(4, 2 * _q + 1)
assert (_g**123456789012).log(_g) == 123456789012
_g100 = _Mod(4, 2 * _q100 + 1)
assert (_g100**987654321098765432109876543210).log(_g100) == 987654321098765432109876543210
print("arith ok")
# systematic review G1/G2/ASR: inhomogeneous Groebner bases proven through
# the homogenized ideal; the cache keeps its proof status; bases immutable
from sagebrush.sage import PolynomialRing, QQ
from _sage_lang import proof as _proof
_N = 2147483647 * 2147483629
for _o in ("degrevlex", "deglex", "lex"):
    _R = PolynomialRing(QQ, ["x", "y"], order=_o); _x, _y = _R.gens()
    assert sorted(map(str, _R.ideal([_x - _y, _x**2 + (_N - 1) * _x * _y - _x]).groebner_basis())) == sorted(["x - y", "y^2 - 1/4611685975477714963*y"])
_R = PolynomialRing(QQ, ["x", "y"]); _x, _y = _R.gens()
_J = _R.ideal([_x - _y, _x**2 + (_N - 1) * _x * _y - _x])
with _proof.WithProof('polynomial', False):
    _J.groebner_basis()
assert len(_J.groebner_basis()) == 2 and _J._gb_proven
_B = _R.ideal([_x]).groebner_basis()
try:
    _B.append(1); assert False
except ValueError:
    pass
print("groebner ok")
# systematic review NFD: two-element generators at a common index divisor
from sagebrush.sage import NumberField, polygen
_t = polygen(QQ, "t")
_K = NumberField(_t**3 + _t**2 - 2*_t + 8, "a")
_Ps = _K.primes_above(2)
assert len(_Ps) == 3 and all(P.norm() == 2 for P in _Ps) and len(set(map(str, _Ps))) == 3
print("nf ok")
# systematic review MUL-F1..F7
from sagebrush.sage import ZZ, GF, TermOrder
_R = PolynomialRing(ZZ, names=("x", "y")); _x, _y = _R.gens()
assert not (2*_x).divides(_x) and str(_x.quo_rem(2*_x)) == "(0, x)"
for _bad in [lambda: _R({(1, 0): QQ(1)/2})]:
    try:
        _bad(); assert False
    except (TypeError, ValueError):
        pass
# (a negative exponent: Sage 10.10's OverflowError, "can't convert negative
# value to unsigned long", as in the exponent-dict constructor since #15515)
try:
    _R({(-1, 0): 1}); assert False
except OverflowError as _e:
    assert "negative value" in str(_e)
_S = PolynomialRing(QQ, names=("x", "y")); _X, _Y = _S.gens()
_h = _X + (_Y - 1)*(_Y - 2)
assert (_h*(_X + 3)).gcd(_h*(_X + 4)) == _h
_M = PolynomialRing(GF(4, "a"), names=("x", "y")); _mx = _M.gen(0)
_Fa = (_mx*(_mx + 1)).factor()
assert _Fa.value() == _mx*(_mx + 1)
print("mpoly ok")
# systematic review GB-F2..F4
_R = PolynomialRing(QQ, "x,y", order="lex"); _x, _y = _R.gens()
assert str(_R.ideal(_x*_x - _y, _x*_y - 2147483647).groebner_basis()) == "[x - 1/2147483647*y^2, y^3 - 4611686014132420609]"
_R = PolynomialRing(GF(2), "x,y"); _x, _y = _R.gens()
assert str(_R.ideal(_x*_x, _y).radical().gens()) in ("[y, x]", "(y, x)")
_R = PolynomialRing(ZZ, "x,y"); _x, _y = _R.gens()
assert _x not in _R.ideal(2*_x) and 2*_x*_y in _R.ideal(2*_x)
assert str(_R.ideal(2*_x, 3*_y).groebner_basis()) == "[x*y, 2*x, 3*y]"
print("groebner2 ok")
# systematic review ROOT-F1..F3
from sagebrush.sage import QQbar, AA, RIF, exp, sin, polygen as _pg
_t = _pg(QQ, "t")
_rs = (10**120*(_t - 1)**2 - 2).roots(QQbar)
_a, _b = _rs[0][0], _rs[1][0]
assert (_a < 1) != (_b < 1) and _a != _b
_s = AA(QQ(2)/10**330).sqrt()
assert _s > 0
assert str(QQbar(I).n(prec=100)).endswith("*I")
_e = RIF(10**100*(exp(QQ(1)/10**100) - 1))
assert _e.lower() <= 1 <= _e.upper()
print("roots ok")
# systematic review EC-F1..F13
from sagebrush.sage import EllipticCurve
_E = EllipticCurve("988b1")
assert str(_E.gens(proof=True)) in ("[(18309 : -2476099 : 1)]", "[(18309 : 2476099 : 1)]")
_E = EllipticCurve("43a1"); _P = _E(QQ(0), QQ(0))
assert _E.saturation([2*_P])[1] == 2
_r = 467203
assert EllipticCurve([0, 0, 0, -3*_r*_r + 1, 2*_r**3 - _r]).CPS_height_bound() >= 13.0545
_E9 = EllipticCurve([0, 1, 1, -3145717, -2148521298]); _E9.two_descent(algorithm="quartic")
assert _E9.rank_bounds()[1] >= 2
assert EllipticCurve("37a1").ap(2) == EllipticCurve([0, 0, 8, -16, 0]).ap(2) == -2
assert not EllipticCurve([1, 2, 3, 4, 5]).is_minimal()  # Sage 10.10: False (its minimal model is [1, -1, 0, 4, 3])
print("elliptic ok")

# Systematic review, modular forms (MOD-F1..F6, F11)
from sagebrush.sage import ModularSymbols, ModularForms, Newforms, newform_orbits, GF
assert "2^30" in raises(ValueError, mf.charpoly, 2, 2, 18446744073709551557, sign=1, threads=1)
assert [o.charpoly() for o in newform_orbits(37, prec=1)] == [o.charpoly() for o in newform_orbits(37, prec=12)]
raises(ValueError, mf.newspace, 37, 2, factor=lambda f: [([0, 0, 1], 1)], threads=1)
raises(NotImplementedError, ModularSymbols, 11, 2, sign=1, base_ring=GF(5))
assert newform_orbits(11, prec=1)[0].trace_form(6) == "q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)"
assert "+ 2*q^21 " in str(Newforms(11)[0].q_expansion(30))
assert ModularForms(11, 2).eisenstein_subspace().newforms() == []
_c = mf.charpoly(3, 3, 2, chi=(2**33, [2], [2**32]), sign=0, threads=1)
assert _c["status"] == "proven" and _c["dim"] == 2, _c
print("modular ok")

# Systematic review, Galois and permutation groups (GAL-F1, F4, GRP-F1..F6)
from sagebrush.sage import PermutationGroup, PermutationGroupElement, SymmetricGroup, CyclicPermutationGroup, polygen
from sagebrush.sage import TransitiveGroups
_x = polygen(QQ, "x")
assert str((2 * _x**2 + 2).galois_group()) == "Transitive group number 1 of degree 2"
_G = PermutationGroup(["(1,2,3)"], domain=range(1, 5))
assert _G.is_primitive(domain=[1, 2, 3]) and not _G.is_primitive()
assert sum(SymmetricGroup(4).cycle_type_counts(limit=1, samples=7).values()) == 7
assert SymmetricGroup(4).cycle_type_counts(limit=1, samples=7).exact is False
_g = CyclicPermutationGroup(3).gen() * PermutationGroupElement("(1,2)")
assert _g in _g.parent()
raises(ValueError, PermutationGroupElement, [2.9, 1.1])
raises(ValueError, TransitiveGroups, 14)
print("groups ok")

# Systematic review, symbolic (SYM-F5, F6, F10, F18)
from sagebrush.sage import SR, floor, ceil, arcsec, arccos, diff, integrate, I, oo, exp, log
_t = SR("1/10^400")
assert (bool(_t == 0), bool(_t != 0), bool(_t > 0)) == (False, True, True)
assert bool(SR(10**20 + 1) > SR(10**20))
_s = sin(SR(10**20 + 1))
assert str(floor(_s)) == "0"  # sin(10^20 + 1) = 0.294..., where a double says -0.645
raises(ValueError, limit, exp(_s * var("x")), x=oo)
_x = var("x")
assert diff(abs(1 + I * _x), _x).subs(x=0) == 0
assert diff(arcsec(_x), _x).subs(x=-2) == diff(arccos(1 / _x), _x).subs(x=-2)
_eps = SR("1/10^30"); _f = 1 / ((2 * _x + 1)**2 * (3 * _x + 1))
_F = integrate(_eps * _f, _x)
assert ((diff(_F, _x) - _eps * _f) / _eps).simplify_full() == 0
assert bool(integrate(_eps * _f, _x, 0, 1) / _eps == 3 * log(4) - 3 * log(3) - SR(2) / 3)
print("symbolic ok")

# Systematic review, symbolic (SYM-F9, F11..F16)
from sagebrush.sage import solve, assume, forget, taylor, desolve, function, sqrt, asin, pi, sin, cos
_x, _a = var("x a")
# solve's default (ruling Dec 16 2026): every solution, families in integer
# variables z<k> as Sage's to_poly_solve, generic ones without conditions;
# algorithm='maxima': Sage's principal ones ...
_s = solve(sin(_x) == QQ(1) / 2, _x); assert len(_s) == 2 and all(str(e.rhs().variables()[0]).startswith("z") and e.rhs().variables()[0].is_integer() for e in _s)
assert str(solve(_a * _x == 1, _x)) == "[x == (1/a)]" and str(solve(sin(_x) == QQ(1) / 2, _x, algorithm="maxima")) == "[x == 1/6*pi]"
assert str(solve(sin(_x) == cos(_x), _x, algorithm="maxima")) == "[sin(x) == cos(x)]" and str(solve(cos(_x)**2 == 1, _x, algorithm="maxima")) == "[x == pi, x == 0]"
assert str(solve(sin(_x) * cos(_x) == 0, _x, algorithm="maxima")) == "[x == 0, x == 1/2*pi]" and str(solve(2**_x == 8, _x, algorithm="maxima")) == "[x == 3]"
assert str(solve(sin(_x) == QQ(1) / 2, _x, algorithm="maxima", solution_dict=True)) == "[{x: 1/6*pi}]"
forget()
# the review's witnesses on the default path (Sage 10.10's answer in each comment; ruling of Dec 17: where it
# can't be sure, solve keeps conditions or refuses rather than guess)
import __main__ as _m
_m.z1 = 42; solve(sin(_x) == 0, _x); assert _m.z1 == 42; del _m.z1  # Sage: z1 stays 42
_s = solve(sin(_x) / (_x - 2 * pi) == 0, _x); _z = _s[0].rhs().variables()[0]  # Sage: [x == 0]
assert len(_s) == 1 and bool(_s[0].rhs() == pi * _z) and [str(c) for c in _s[0].conditions()] == ["%s != 2" % _z]
assume(_x, "real")
_s = solve(sin(_x) == 0, _x); assert len(_s) == 1 and bool(_s[0].rhs() == pi * _s[0].rhs().variables()[0])  # Sage: [x == 0]
# x real, a not known real: the root keeps its realness condition (ruling Dec 17: an undecided condition stays, kept exactly)
assert str(solve(_x == _a, _x)) == "[x == a if imag_part(a) == 0]" and str(solve(_a * _x == 1, _x, algorithm="maxima")) == "[x == (1/a) if imag_part(1/a) == 0]"  # Sage: [x == a], [x == (1/a)]
assert solve(sexp(_x) == -1, _x, algorithm="maxima") == []  # Sage: []
forget()
assume(_x > 0); assert str(solve(cos(_x)**2 == 1, _x, algorithm="maxima")) == "[x == pi]"; forget()  # Sage: [x == pi]
assert str(solve((_a * _x - 1)**2 == 0, _x, multiplicities=True)) == "([x == (1/a)], [2])"  # as Sage
assert str(solve(sin(_x)**2 == 0, _x, algorithm="maxima", multiplicities=True)) == "([x == 0], [2])"  # Sage: ([x == 0], [2])
# (no value at the root, so no root and no multiplicity: it was a ValueError, division by zero)
for _f in (abs(_x - _a)/sqrt(_x - _a), abs(_x)/sqrt(_x), abs(_x - _a)/(_x - _a)):
    assert solve(_f == 0, _x, explicit_solutions=True, multiplicities=True) == ([], []), _f
    assert solve(_f == 0, _x, algorithm="maxima", multiplicities=True) == ([], []), _f
# (an infinite derivative: a simple root, as in Sage; it was the same error)
for _f, _m in ((sqrt(_x), "([x == 0], [1])"), (sqrt(_x - _a), "([x == a], [1])"), (sqrt(_x)*(_x - 1), "([x == 0, x == 1], [1, 1])")):
    assert str(solve(_f == 0, _x, multiplicities=True)) == _m == str(solve(_f == 0, _x, explicit_solutions=True, multiplicities=True)), _f
# (only where it is like the n-th root of x - a: Sage's 2, 3, [2, 2] and 5 for these aren't multiplicities, nor is 1)
for _f in (_x**(QQ(2)/3), _x**(QQ(3)/4), (_x**2 - 1)**(QQ(2)/3), sqrt(_x)*_x**(QQ(1)/3)):
    for _kw in ({}, {"explicit_solutions": True}):
        raises(NotImplementedError, solve, _f == 0, _x, multiplicities=True, **_kw)
for _f, _m in ((_x**(QQ(1)/3), "([x == 0], [1])"), ((_x**2 - 1)**(QQ(1)/3), "([x == -1, x == 1], [1, 1])")):
    assert str(solve(_f == 0, _x, multiplicities=True)) == _m, _f
# (solutions there are, and their multiplicities aren't known: never "no solutions")
for _f in (sin(_x)/_x, sqrt(_x)*(exp(_x) - _y), sqrt(_x)*sin(_x), sqrt(_x)*(exp(_x) - 1)**2, abs(_x)):
    assert solve(_f == 0, _x, explicit_solutions=True), _f
    for _g in (_f == 0, [_f == 0], (_f == 0,)):
        raises(NotImplementedError, solve, _g, _x, explicit_solutions=True, multiplicities=True)
# (nor a part of them: x == 1 alone, without the multiples of pi)
for _f in ((_x - 1)*sin(_x)/_x, sin(_x)/_x, (_x - 1)*sin(_x)/sqrt(_x), (exp(_x) - 1)/_x, sqrt(_x)*(_x**5 - _x + 1)):
    for _g in (_f == 0, [_f == 0]):
        for _kw in ({}, {"algorithm": "maxima"}):
            raises(NotImplementedError, solve, _g, _x, explicit_solutions=True, multiplicities=True, **_kw)
    raises(NotImplementedError, solve, _f == 0, _x, algorithm="maxima", multiplicities=True)
# (all of them known)
assert str(solve([(_x - 1)**2*(_x + 2)/_x == 0], _x, explicit_solutions=True, multiplicities=True)) == "([x == -2, x == 1], [1, 2])"
assert str(solve(sexp(2 * _x) - sexp(_x) == 0, _x, algorithm="maxima")) == "[x == 0]"  # Sage: [x == 0]
assert str(solve(sin(sexp(_x)) == QQ(1) / 2, _x, algorithm="maxima")) == "[x == log(1/6*pi)]"  # Sage: [x == log(1/6*pi)]
assert str(solve(sin(cos(_x)) == 0, _x, algorithm="maxima")) == "[x == 1/2*pi]"  # Sage: [x == 1/2*pi]
assert solve(sin(sqrt(_x)) == QQ(1) / 2, _x) != []  # (the engine's complete solver gave [], which is wrong; refused)
_g = function("g")(_x); assert str(solve(sin(_g) == 0, _g, algorithm="maxima")) == "[g(x) == 0]"  # Sage: [g(x) == 0]
assert str(solve(sin(_x) == 0, _x, algorithm="maxima", solution_dict=True, multiplicities=True)) == "([{x: 0}], [1])"
# the principal kernel method refuses an unproved special branch (b == 0 and a == 0), so the equation stays unsolved (ruling Dec 17, round 7; backlog)
assert str(solve(_a * sin(_x) == var("b"), _x, algorithm="maxima")) == "[a*sin(x) == b]"  # Sage: [x == arcsin(b/a)]
assume(_x, "odd"); assert not _x.is_integer(); forget()  # Sage: False
# the Sage lead's review: an undecided check refuses (Sage: [x == 1/36*pi^2], which the exact test can't confirm here)
assert str(solve(sin(sqrt(_x)) == QQ(1) / 2, _x, algorithm="maxima")).replace("(1/2)", "1/2") == "[sin(sqrt(x)) == 1/2]"
_z = solve(sin(_x) == 0, _x)[0].rhs().variables()[0]; assert _z.is_integer() and not var(str(_z)).is_integer()  # a user's var('z<k>') is no integer
# the Sage lead's points, each a refusal: a condition kept unless proved for every integer; an undecided zero
# test is None; an undecided derivative refuses the multiplicity
from _sage_expr_more import _zero3, _true_for_integers, _root_mult
_n1 = var("n1"); _im = lambda u: SR("imag_part(%s)" % u) == 0
assert [_true_for_integers(c, ["n1"]) for c in (_im(pi * _n1 + 1), _im(I * _n1), _im(_n1**2 * I))] == [True, False, False]
assert (_zero3(sqrt(2)**2 - 2), _zero3(pi - 3), _zero3(sin(sqrt(pi**2) / 6) - QQ(1) / 2), _zero3(I + 0)) == (True, False, None, False)
assert _root_mult((_x - 1)**2 * (_x + 2) == 0, _x, _x == 1) == 2
raises(NotImplementedError, _root_mult, _x**2 - (sqrt(pi**2) - pi) * _x == 0, _x, _x == 0)
# ... and conditions=True, the complete answer with its conditions, which the rows below test
_solve_sage = solve
def _solve_cond(*args, **kw):
    return _solve_sage(*args, **dict({"conditions": True}, **kw))
solve = _solve_cond
assume(_x, "real"); assert solve(_x**2 + 1, _x) == []; forget()
assume(_x, "integer"); assert solve(_x**2 - 2, _x) == []; forget()
assert solve(sqrt(_x) == -1, _x) == [] and solve(asin(_x) == pi, _x) == [] and solve(log(_x) == 4 * I, _x) == []
assert str(solve(_x**5 + _x + 3, _x)) == "[0 == x^5 + x + 3]"
assert len(solve(_x**3 == 2, _x)) == 3 and solve([_x == 0, _x == 1], _x) == []
assert str(solve((_x - 1)**3, _x, multiplicities=True)) == "([x == 1], [3])"
assert str(taylor(var("__taylor_t") + _x, _x, 0, 2)) == "__taylor_t + x"
_y = function("y")(_x)
assert str(desolve(diff(_y, _x) == var("__ode_y"), _y, ics=[0, 1])) == "__ode_y*x + 1"
_J = integrate(function("f")(_x, _a), _x, 0, 1)
assert str(_J.variables()) == "(a,)" and diff(_J, _x) == 0
assert desolve(diff(_y, _x) == _y**2, _y, ics=[0, 0]) == 0
raises(ValueError, desolve, diff(_y, _x) == _y, _y, ics=[0, 1, 99])
raises(NotImplementedError, taylor, sqrt(_x**2), _x, 0, 3)
raises(NotImplementedError, taylor, log(-1 + I * _x), _x, 0, 2)
_s = exp(_x).series(_x, 3)
assert str(_s * _s) == "1 + 2*x + 2*x^2 + Order(x^3)" and str(_s - _s) == "Order(x^3)"
assert taylor(exp(_x), _x, 0, 201).coefficient(_x, 201) != 0
assert "x^(-2)" in str((exp(_x) / _x**2).series(_x, 3))
print("symbolic2 ok")

# Systematic review, numerics (NUM-F11, F12)
from sagebrush.sage import RealField, numerical_integral
_R = RealField(100)
assert _R(Fraction(1, 2**300)).sin() != 0 and abs(_R(Fraction(1, 2**300)).sin() * 2**300 - 1) < _R(2)**-90
_v = (_R(1) + _R(Fraction(1, 2**75))).log() * 2**75
assert abs(_v - (1 - _R(2)**-76)) < _R(2)**-95
assert str(_R("+inf").exp()) == "+infinity" and str(_R("+inf").log()) == "+infinity"
assert _R("-inf").exp() == 0 and _R("nan").exp().is_NaN() and _R("+inf").sin().is_NaN() and _R("nan").cos().is_NaN()
import warnings as _w
with _w.catch_warnings(record=True) as _ws:
    _w.simplefilter("always")
    # Sage 10.10 returns the last QAG estimate without warning even when the tolerance is unmet.
    _value, _err = numerical_integral(sin(100000 * var("x")), 0, 1, eps_abs=1e-10, eps_rel=1e-10)
    assert not _ws
    assert abs(_value - (-0.0003661339562170771)) < 1e-15 and abs(_err - 0.6030334146550822) < 1e-15
assert abs(numerical_integral(lambda t, c: c[0] * t, 0, 1, params=[3])[0] - 1.5) < 1e-15
print("numerics ok")

# Systematic review, extended areas (EXT-F1..F22)
from sagebrush.sage import DiGraph, digraphs, Graph, Sandpile, codes, matrix, vector, crystals, WeylCharacterRing, CartanType, CartanMatrix, AlphabeticStrings, SubstitutionCryptosystem, TranspositionCryptosystem, Polyhedron, PowerSeriesRing, LaurentSeriesRing, EuclideanSpace
assert DiGraph([(0, 0), (1, 1), (2, 2)], loops=True).is_isomorphic(digraphs.Circuit(3)) is False
assert Graph([(0, 1, 10), (0, 2, 1), (2, 1, 1)]).distance(0, 1, by_weight=True) == 2
_S = Sandpile({0: {}, 1: {0: 1, 1: 1}}, 0); _x0, _x1 = _S.ring().gens()
assert (_x1 - _x0) in _S.ideal()
assert str(Sandpile({0: {1: 2}, 1: {0: 2}}, 0).tutte_polynomial()) == "x + y"
raises(ValueError, Sandpile, {0: {}, 1: {1: 1}}, 0)
raises(ValueError, codes.GeneralizedReedSolomonCode, [GF(5)(i) for i in range(3)], 2, [0, 1, 1])
_F4 = GF(4, "a"); _a = _F4.gen(); _C = codes.LinearRankMetricCode(matrix(_F4, [[1, _a, _a + 1]])); _r = vector(_F4, [1, 1, 1])
assert _C.rank_distance_between_vectors(_r, _C.decode_to_code(_r)) == 1
assert not (crystals.Letters("A2")(1) == crystals.Letters("B2")(1))
assert CartanType(CartanMatrix([[2, -1], [-1, 2]])).is_finite() and CartanType(CartanMatrix([[2, -2], [-2, 2]])).is_affine()
assert not CartanType("A1~xA1").is_finite()
assert (0 * Polyhedron(lines=[[1]])).dim() == 0 and Polyhedron(ieqs=[], ambient_dim=2).dim() == 2
_R = PolynomialRing(ZZ, "z"); _z = _R.gen()
raises(NotImplementedError, _R.ideal, 2, _z)
assert _R(0) in _R.ideal(0)
_T = PolynomialRing(QQ, "t"); _t = _T.gen(); _A = _T.quotient(_t**3, "a3"); _B = _T.quotient(_t**2, "b2")
assert _B(_A.gen()**2) == _B(0)
_L = LaurentSeriesRing(QQ, "x"); _lx = _L.gen()
assert _lx.is_unit() and not PowerSeriesRing(ZZ, "z")(2).is_unit() and not LaurentSeriesRing(ZZ, "z").is_field()
_P = PowerSeriesRing(QQ, "x", default_prec=8); _px = _P.gen()
assert str((_px**9)(_px)) == "x^9"
# (Sage 10.10's Laurent series have no exp or log: the lookup itself is an AttributeError)
raises(AttributeError, lambda: (_lx**-1).exp)
raises(AttributeError, lambda: (1 + _lx).log)
_E1 = EuclideanSpace(2, names=("bad_r", "s")); _rr, _ss = list(_E1.cartesian_coordinates()); _v = _E1.vector_field(_rr, 0)
EuclideanSpace(2, names=("a", "b")).polar_coordinates(names=("bad_r", "theta"))
assert _v.norm()(_E1((-2, 0))) == 2
_Sa = AlphabeticStrings()
raises(ValueError, _Sa, [26]); raises(ValueError, SubstitutionCryptosystem(_Sa), _Sa("A" * 26)); raises(ValueError, TranspositionCryptosystem, _Sa, -1)
print("extended ok")

# (DOC-F10..F12, text I/O: numpy-tests/test_textio.py, against NumPy)

# Systematic review, arithmetic and polynomials (ARI-F4..F8, POL-F2..F6)
from sagebrush.sage import crt, PolynomialRing
raises(ValueError, crt, [1, 2], [3])
assert factor(QQ(1) / 10**400).value() == QQ(1) / 10**400 and factor(QQ(2) / 15).value() == QQ(2) / 15
assert str(PolynomialRing(GF(5), "x")(2).factor()) == "2"
_RZ = PolynomialRing(ZZ, "x"); _xz = _RZ.gen()
assert sorted(_RZ(12).factor()) == [(2, 2), (3, 1)] and _RZ(12).factor().value() == 12
_K9 = GF(9, "a"); _a9 = _K9.gen()
assert _a9.frobenius(-1).frobenius() == _a9
raises(ValueError, GF, 9, "b", modulus=[QQ(3) / 2, 0, 1])
print("arith2 ok")

# Second review (2026-10-10): solve keeps no certified non-solution
from sagebrush.sage import solve, sqrt, SR, var
solve = _solve_cond  # (the complete answer, conditions=True, as above)
_xs = var("x")
assert solve(sqrt(_xs - 10**12) == -1, _xs) == [] and solve(sqrt(_xs) == -SR("1/10^20"), _xs) == []
assert str(solve(sqrt(_xs - 10**12) == 1, _xs)) == "[x == 1000000000001]"
print("rereview ok")

# Second review (2026-10-10), batch 2
from sagebrush.sage import RIF, QQbar, AA, I, limit, exp, oo, integrate, acosh, pi, graphs, Graph, GF, ZZ, QQ, PolynomialRing
raises(ValueError, AA, QQbar(I) / 10**100)
_a = var("a")
assert str(integrate(1 / sqrt(_a**2 - _xs**2), _xs)) == "arcsin(x/abs(a))"
assert limit(exp(_xs**2 + _xs) / (exp(_xs**2) + 1), x=oo) == oo and limit(exp(_xs**2 - _xs) / (exp(_xs**2) + 1), x=oo) == 0
_eps = SR("1/10^400"); _F = integrate(_eps * (acosh(-_xs) - I * pi), _xs)
assert "integrate" in str(_F) or (_F.diff(_xs) - _eps * (acosh(-_xs) - I * pi)).simplify_full() == 0
_RZ2 = PolynomialRing(ZZ, "u,v"); _u, _v = _RZ2.gens()
raises(NotImplementedError, _RZ2.ideal(2).intersection, _RZ2.ideal(3))
raises(TypeError, GF, QQ(15) / 2)
_H = Graph([(0, 1, "__no__"), (1, 2, "__no__"), (2, 0, "__no__"), (3, 4, "__no__"), (4, 5, "__no__"), (5, 3, "__no__")])
assert not graphs.CycleGraph(6).is_isomorphic(_H, edge_labels=True)
_Rz = PolynomialRing(ZZ, "z")
assert _Rz.ideal(2, 0).gens() == (_Rz(2),) and _Rz(1) not in _Rz.ideal(2, 0) if False else _Rz.ideal(2, 0).gens() == (_Rz(2),)
assert PolynomialRing(QQ, []).is_field() and not PolynomialRing(ZZ, []).is_field()
_o = SR(oo)
assert bool(_o == oo) and not bool(_o == -oo) and bool(_o > 5) and not bool(_o < 5) and bool(-_o < _o) and not bool(_o > I) and not bool(_o > _xs)
_l2 = limit(1 / _xs**2, x=0)
assert len({oo, _l2}) == 1 and _l2 in {oo} and _l2 in [oo] and {_l2: 1}.get(oo) == 1  # R2-SYMCALC-F9
for _d in ("+", "-", None):  # R2-SYMCALC-F10: asech's cut is (-oo, 0] and [1, oo)
    _k = {"dir": _d} if _d else {}
    raises(ValueError, limit, SR("asech(2+I*x)"), x=0, **_k)
assert str(limit(SR("asech(3+x^2)"), x=0)) == "arcsech(3)" and str(limit(SR("asech(x)"), x=SR(1) / 2)) == "arcsech(1/2)"
import math as _math
_m = _math.isqrt(2 * 10**100); _a = 10**50 * AA(2).sqrt() - _m  # R2-ROOT-F2: 0 < a < 1 exactly
assert _a > 0 and _a < 1 and _a.floor() == 0 and str(_a.n(prec=100)) == "0.80731766797379907324784621070"
assert str((AA(2).sqrt() / 10**100).n(prec=100)) == "1.4142135623730950488016887242e-100"  # R2-ROOT-F3
assert str(RIF(QQ(1) / 10**400)) == "1.000000000000000?e-400" and str(AA(2).sqrt() * 10**400) == "1.414213562373095?e400"  # R2-ROOT-F4
assert AA(QQ(2) / 10**330).sqrt() > 0  # R2-ROOT-F5
assert len({AA(2).sqrt(), AA(8).sqrt() / 2}) == 1 and (10**400 * AA(2).sqrt()).floor() // 10**399 == 14
_R1 = PolynomialRing(QQ, 1, "x"); _f63 = _R1({(2**63,): 1}); _f63.quo_rem(_R1.one())
assert (_f63 * _f63).degree() == 2**64  # R2-MUL-F3: no exponent wraparound after caching
_Zr = PolynomialRing(ZZ, names=("x", "y")); _Qr = PolynomialRing(QQ, names=("x", "y")); _zx, _qx = _Zr.gen(), _Qr.gen()
raises(TypeError, _Zr, _qx / 2); raises(TypeError, _Zr, PolynomialRing(QQ, "x").gen() / 2)  # R2-MUL-F1
_fz = _zx + _qx / 2
assert _fz.parent() is _Qr and (_zx + QQ(1) / 2).parent() is _Qr and (_zx * (_qx / 2)).parent() is _Qr
_qq, _rr = _fz.quo_rem(_Qr(_zx)); assert _qq * _Qr(_zx) + _rr == _fz
from sagebrush.sage import codes, vector, matrix, EuclideanSpace, NumberField
_F5 = GF(5); raises(ValueError, codes.GeneralizedReedSolomonCode, [_F5(0), 5, _F5(1)], 2)  # R2-EXT-F3
_F4 = GF(4, "a"); _Cr = codes.LinearRankMetricCode(matrix(_F4, [[0, 0], [1, 0]]))  # R2-EXT-F8
assert _Cr.dimension() == 1 and len({tuple(_Cr.encode(vector(_F4, [_c]))) for _c in _F4}) == 4 and len(_Cr.list()) == 4
_Kq = PolynomialRing(QQ, "t").fraction_field(); _Lq = PolynomialRing(GF(5), "t").fraction_field()
raises(ZeroDivisionError, _Lq, _Kq(1, 5))  # R2-EXT-F9
_fr = var("free_radius"); _Ef = EuclideanSpace(2, names=("x_ext", "y_ext")); _vf = _Ef.vector_field(_fr, 0)  # R2-EXT-F5
_Ef.polar_coordinates(names=("free_radius", "phi_ext"))
assert _vf.norm().expr().subs({_fr: -2}) == 2
from sagebrush import nf as _nfm
_order = _nfm.nf_data([-(2**127 - 1), 0, 1])  # exponent-one discriminant factor
assert _order["disc"] == 680564733841876926926749214863536422908 and _order["assumes"] == []
_q89 = 2**89 - 1
_above = _nfm.primes_above([-2 * _q89**2, 0, 1], 7)
assert _above and all(not _d.get("assumes") for _d in _above)
_K89 = NumberField(PolynomialRing(QQ, "x").gen()**2 + 1009 * _q89**2, "a")
assert _K89._bnfdata()["assumes"] == ["GRH"] and _K89.class_number(proof=True) == 20
from fractions import Fraction as _Fr
from sagebrush.sage import RealField
_R100 = RealField(100); _t = _R100(_Fr(1, 2**300))  # R2-NUM-F9
assert all(abs(_v / _t - 1) < _R100(_Fr(1, 2**90)) for _v in (_t.sinh(), _t.tanh(), _t.arcsinh(), _t.arctanh()))
assert str(_R100(-2**300).arcsinh()) == "-208.63730134854353813458686856"
_U = RealField(100, rnd="RNDU")  # R2-NUM-F10
assert _U(_Fr(1, 2**300)).exp() > 1 and (_U(1) + _U(_Fr(1, 2**98))).log() > _U(_Fr(1, 2**98)) - _U(_Fr(1, 2**197))
from sagebrush.sage import EllipticCurve
_E5077 = EllipticCurve([0, 0, 1, -7, 6]); _E5077.rank_bounds()  # R2-EC-F1
assert _E5077.descent_assumptions() == ["GRH"] and _E5077.rank() == _E5077.rank(proof=True) == _E5077.rank(proof=False) == 3
_E389 = EllipticCurve("389a1"); _P, _Q = _E389(0, 0), _E389(1, 0)  # R2-EC-F3
assert abs(_E389.regulator_of_points([_P, 300 * _P + _Q]) - _E389.regulator_of_points([_P, _Q])) < 1e-15
import _sage_ec as _ecm
assert _ecm._hermite_pow_upper(10) >= Fraction(4096, 3)  # R2-EC-F6
from sagebrush.sage import tanh, coth, cosh, sin, cos, diff, arcsin
_y = _xs
assert str(limit(1 / sqrt(_y), x=0, dir="-")) == "Infinity" and str(limit(1 / sqrt(_y), x=0, dir="+")) == "+Infinity"  # R2-SYMCALC-F2
_pa = var("a"); _da = diff(abs(1 + _pa * _y), _y)  # R2-SYMCALC-F3
assert _da.subs(a=I).subs(x=0) == 0 and _da.subs(a=1 + I).subs(x=0) == 1
assert diff(SR("asech(x)"), _y).subs(x=-2) == I * sqrt(3) / 6  # R2-SYMCALC-F4
assert limit((sin(SR(1))**2 + cos(SR(1))**2 - 1) / _y**2, x=0) == 0; raises(ValueError, limit, _pa / _y, x=0, dir="+")  # R2-SYMCALC-F7
assert str(limit(tanh(_y + I * pi / 2), x=0, dir="+")) == "+Infinity" and str(limit(tanh(_y + I * pi / 2), x=0, dir="-")) == "-Infinity"  # R2-SYMCALC-F8
assert str(limit(coth(_y), x=0, dir="+")) == "+Infinity" and cosh(I * pi / 2) == 0
from sagebrush.sage import taylor, desolve, function, solve, assume, forget, exp as _exp2
solve = _solve_cond  # (the complete answer, conditions=True, as above)
# R2-SYMALG-F1/F3: conditions on the parameters, the a = 0 branch, whole
# periodic families (unlike Sage's generic, principal answers)
_s = solve(sqrt(_y) == -_exp2(_pa), _y); assert len(_s) == 1 and len(_s[0].conditions()) == 2
assert str(solve(sqrt(_y) == -_pa, _y)) == "[x == a^2 if -1/2*pi < arg(-a) <= 1/2*pi]"
assert str(solve(_pa * _y**2 + _y - 1 == 0, _y)[-1]) == "x == 1 if a == 0" and str(solve(_pa * _y == 1, _y)) == "[x == (1/a) if a != 0]"
assert str(solve(sin(_y) == 0, _y)) == "[x == pi*n1 for integer n1]" and str(solve(_y / (_y - _pa) == 0, _y)) == "[x == 0 if a != 0]"
assert [str(r) for r in (_pa * _y**2 + _y - 1).roots(_y, multiplicities=False)] == ["-1/2*sqrt(4*a + 1)/a - 1/2/a", "1/2*sqrt(4*a + 1)/a - 1/2/a"]
# the complete-solve review (CSOL-F1..F12)
assert str(solve(sin(_y) / (_y - 2 * pi) == 0, _y)) == "[x == pi*n1 for integer n1 if n1 != 2]" and str(solve(sin(_y) / _y == 0, _y)) == "[x == pi*n1 for integer n1 if n1 != 0]"
assert len(solve(sin(exp(_y)) == 0, _y)) == 1 and str(solve(_pa * _y == 0, _y)) == "[x == 0, x == r1 if a == 0]" and str(solve(SR(0) * _y + _pa == 0, _y)) == "[x == r1 if a == 0]"
assert len(solve(_y**(SR(3) / 2) == -1, _y)) == 2 and len(solve(_y**(SR(5) / 2) == 1, _y)) == 3
assert len(solve(_pa**_y == var("b"), _y)) == 3 and solve(sqrt(_y) == -SR("1/10^400"), _y) == [] and solve(tan(_y) == I, _y) == []
_s = solve(sqrt(_y) == _pa, _y)[0]; assert str(_s.subs(a=2)) == "x == 4" and _s.simplify_full().conditions() == _s.conditions(); raises(ValueError, _s.subs, a=-1)
raises(ValueError, solve(sin(_y) == 0, _y)[0].subs, n1=QQ(1) / 2); assert str(type(_s).__reduce__(_s)[0](*_s.__reduce__()[1])) == str(_s)
raises(ValueError, limit, SR("arg(-1 + I*x)"), x=0, dir="-"); raises(NotImplementedError, sin(_y).roots, _y); raises(ValueError, SR(0).roots, _y)
assume(_y > 0); assert str(solve(sin(_y) == 0, _y)) == "[x == pi*n1 for integer n1 if pi*n1 > 0]"; forget()
assume(_y, "integer"); raises(NotImplementedError, solve, sin(_y) == 0, _y); forget()
# the e55727d follow-up: exact branch ranges, composite exponents, operators,
# symbolic solutions under assumptions, roots of inverse functions, undecided constants
_Q = 10**20
assert len(solve(_y**((_Q + 1) / QQ(_Q)) == -1, _y)) == 2 and solve(_y**((_Q - 1) / QQ(_Q)) == -1, _y) == []
assert str(solve(_pa**(2 * _y) == 0, _y)) == "[x == r1 if a == 0 and real_part(2*r1) > 0]" and str(solve(_pa**(2 * _y) == 1, _y)[-1]) == "x == r1 if a == 1"
_s = solve(sqrt(_y) == _pa, _y)[0]; assert all(e.conditions() == _s.conditions() for e in (_s + 0, _s * 1, -(-_s), (_s + 1) - 1)); raises(ValueError, (_s * 1).subs, a=-1)
_s = solve(arcsin(_y) == _pa, _y)[0]; assert str(_s.subs(a=pi / 2 - SR("1/10^10"))) == "x == sin(1/2*pi - 1/10000000000)"; raises(ValueError, _s.subs, a=2)
assume(_y > 0); assert str(solve(_y == _pa, _y)) == "[x == a if a > 0]"; forget()
raises(NotImplementedError, (arcsin(_y) - _pa).roots, _y)
_c = SR("sqrt(2*I)") - 1 - I; assert len(solve(_c * _y - 1 == 0, _y)[0].conditions()) == 1 and len(solve(_c * _y == 0, _y)) == 2
assert [str(c) for c in solve(_c * _pa * _y == 1, _y)[0].conditions()] != ["a != 0"] and str(solve(sin(_y) * log(_y) == 0, _y)) == "[x == 1, x == pi*n1 for integer n1 if n1 != 0]"
assert str(solve(1 / _y + 1 / (_y * (_y + 1)) == (_y + 2) / (_y * (_y + 1)), _y)) == "[x == r1 if r1 != 0 and r1 != -1]"
# the 2f5afbe follow-up: both operands' conditions, parameter-only and nested singularities, nested remainders
_s, _t = solve(sqrt(_y) == _pa, _y)[0], solve(sqrt(var("y")) == var("b"), var("y"))[0]; raises(ValueError, (_s + _t).subs, a=1, b=-1)
_u, _v = solve(var("y") == var("b"), var("y"))[0], solve(sin(_y) == 0, _y)[0]; raises(ValueError, (_u + _v).subs, n1=QQ(1) / 2)
assert str(solve(log(_pa) * (_y - 1) == 0, _y)[0]) == "x == 1 if a != 0" and str(solve(_pa * exp(1 / _y) == 0, _y)) == "[x == r1 if a == 0 and r1 != 0]"
assert str(solve(_pa**(_y / (_y + 1)) == 1, _y)[0]) == "x == r1 if a == 1 and r1 != -1" and str(solve(exp(_y / (_y + 1)) == 1, _y)) == "[0 == e^(x/(x + 1)) - 1]"
assert str(solve(sin(_y) / _y == _pa, _y)) == "[0 == -a + sin(x)/x]"
# the bf5e31a follow-up: renaming apart from free names, constant and symbolic-exponent domains
_u = solve(var("y") == var("n1"), var("y"))[0]; _s = solve(sin(_y) == 0, _y)[0]; assert str((_u + _s).subs(n1=QQ(1) / 2)) == "x + y == pi*n2 + 1/2 for integer n2"
_c = SR("sqrt(2*I)") - 1 - I; assert solve(log(_c) * (_y - 1) == 0, _y)[0].conditions() != []
assert str(solve(_pa * exp(_y**var("b")) == 0, _y)[-1]) == "0 == a*e^(x^b)"
# the 274a7a1 follow-up: scalar operands, zero bases under symbolic or complex exponents
_s = solve(sin(_y) == 0, _y)[0]; assert str((_s + var("n1")).subs(n1=QQ(1) / 2)) == "x + 1/2 == pi*n2 + 1/2 for integer n2"
assert str(solve(var("c") * _pa**_y == 0, _y)) == "[x == r1 if c == 0 and a != 0, x == r2 if a == 0 and real_part(r2) > 0, 0 == a^x*c]"
assert str(solve(_pa * exp(_y**(I + QQ(1) / 10**400)) == 0, _y)) == "[x == r1 if a == 0]"
_p = PolynomialRing(QQ, "n1").gen(); assert str((solve(sin(_y) == 0, _y)[0] + _p).subs(n1=QQ(1) / 2)) == "x + 1/2 == pi*n2 + 1/2 for integer n2"
assert str(solve(_pa * exp(_y**I) == 0, _y)) == "[x == r1 if a == 0 and r1 != 0]" and len(solve(_y**var("b") + _y**(var("b") + 1) == (_y + 1) * _y**var("b"), _y)) == 2
assume(_y < 0); assert abs(sqrt(_y)).subs(x=-1) == 1; forget()  # R2-SYMALG-F2
assume(_y > -SR("1/10^400")); assert abs(_y).subs(x=-SR("1/10^401")) == SR("1/10^401"); forget()
assume(_y, "odd"); assert solve(_y**2 - 4, _y) == []; forget()
raises(RuntimeError, (_y**5 + _y + 3).roots, _y); assert solve(_y == _y, _y, multiplicities=True)[1] == [1]  # R2-SYMALG-F3
_f = function("f")(_y); _p0 = var("__uc_a0")  # R2-SYMALG-F4
_ys = desolve(diff(_f, _y, 2) + _f == 2 * _p0 - SR(1) / 2, _f, ics=[0, 0, 0])
assert (diff(_ys, _y, 2) + _ys - 2 * _p0 + SR(1) / 2).simplify_full() == 0
raises(NotImplementedError, taylor, (-1 + I * _y)**sqrt(2), _y, 0, 2)  # R2-SYMALG-F6
assert str(taylor(1 / (_y**2 - _y**3), _y, 0, 3)) == "x^3 + x^2 + x + 1/x + 1/x^2 + 1"  # R2-SYMALG-F7
_s3 = _exp2(_y).series(_y, 3)  # R2-SYMALG-F8
assert str(_s3**(SR(3) / 2)) == "1 + 3/2*x + 9/8*x^2 + Order(x^3)" and "Order(x^3)" in str(1 / _s3) and "Order(x^2)" in str(diff(_s3, _y))
assert str(_exp2(_y).series(_y, 5) / (1 + _y**2).series(_y, 1)) == "1 + Order(x)"
print("rereview2 ok")

# R2-MOD-F2: new subspaces against Sage (N < 61, k = 2, 4, 6, 8; Gamma0(N))
import json as _json, os as _os
from sagebrush.sage import ModularForms, CuspForms
for _l in open(_os.path.join(_os.path.dirname(__file__), "..", "modsym", "examples", "sage", "eisenstein_new_dims.jsonl")):
    _N, _k, _en, _mn, _cn, _ed = _json.loads(_l)
    if "ERR" in (_en, _mn):
        continue
    _M = ModularForms(_N, _k)
    assert (_M.eisenstein_subspace().new_subspace().dimension(), _M.new_subspace().dimension()) == (_en, _mn), (_N, _k)
    assert _M.eisenstein_subspace().new_subspace().dimension() <= _M.eisenstein_subspace().dimension()
print("modforms new ok")

# R2-NFD-F3, R2-API-F1, R2-EXT-F16: equality and hashing agree
from sagebrush.sage import NumberField, PowerSeriesRing, O, SR, GF, PolynomialRing
_x = polygen(QQ, "x"); _K = NumberField(_x**2 - 2, "a"); _L = NumberField(_x**2 - 2, "a")
assert not (_K(2) == _x**2) and not (_x**2 == _K(2)) and not (_K.gen() == _x) and _K.gen() == _L.gen() and hash(_K.gen()) == hash(_L.gen())
_t = PolynomialRing(QQ, "t").gen(); _T = PolynomialRing(QQ, "t,u").gen(0)
assert hash(_t) == hash(SR(_t)) == hash(_T) and len({_t, SR(_t), _T}) == 1 and hash(_t**2 + 3 * _t + QQ(1) / 2) == hash(SR(_t)**2 + 3 * SR(_t) + QQ(1) / 2)
_w, _W = PolynomialRing(GF(7), "w").gen(), PolynomialRing(GF(7), "w,z").gen(0); assert hash(_w**2 + 3) == hash(_W**2 + 3)
_u = PowerSeriesRing(QQ, "u").gen(); raises(TypeError, hash, _u + O(_u**2)); assert hash(_u + _u**2) == hash(PolynomialRing(QQ, "u").gen() * (1 + PolynomialRing(QQ, "u").gen()))
print("hash ok")

# R2-EXT-F13: matrix Cartan types
from sagebrush.sage import CartanType, CartanMatrix
_C = CartanType(CartanMatrix([[2, 0], [0, 2]])); assert not _C.is_irreducible() and _C.is_reducible() and dict(_C.symmetrizer()) == {0: 1, 1: 1}
raises(TypeError, CartanMatrix, [[2, Fraction(-3, 2)], [Fraction(-3, 2), 2]]); raises(ValueError, CartanMatrix, [[2, -1], [0, 2]])
print("cartan ok")

_R, _S = PolynomialRing(QQ, "x,y"), PolynomialRing(QQ, "y,x"); _a = _R.gen(0) * _R.gen(1); _b = _S.gen(1) * _S.gen(0)
assert _a == _b and hash(_a) == hash(_b) == hash(SR("x*y")) and len({_a, _b}) == 1  # R2-API-F1 (variable order)
print("hash order ok")

# the correctness review of the queued batches (6b1c710): equal number fields, exponent strings, Cartan symmetrizability, derivative counts
_z = polygen(QQ, "z"); _K1 = NumberField(_z * _z - 2, "a"); _K2 = NumberField(_z * _z - 2, "a")
assert _K1 is _K2 and _K1.ideal(2) == _K2.ideal(2) and _K1(_K2.gen()) == _K1.gen()
_F9 = GF(9, "a"); _g9 = _F9.gen(); assert _F9("a^(3)") == _F9("a^(2+1)") == _g9**3 and _F9("a^-1") == _F9("a^(-1)") == 1 / _g9
raises(ValueError, CartanType(CartanMatrix([[2, -1, -1], [-1, 2, -1], [-2, -1, 2]])).symmetrizer)
_R2 = PolynomialRing(QQ, "x,y"); _X, _Y = _R2.gens(); _f2 = _X**4 * _Y**3
assert _f2.derivative(_X, 2, 0) == 12 * _X**2 * _Y**3; raises(ValueError, _f2.derivative, _X, 2, 3)
print("queued batches follow-up ok")
_x = polygen(QQ, "x"); _K = NumberField(_x**2 - 2, "a"); _M = QuadraticField(2, "a"); _L = NumberField(_x**3 - 2, "b")
assert _K != _M and not (_K.gen() == _M.gen()) and not (_K(1) == _L(1)) and not (_K(QQ(2) / 3) == _L(QQ(2) / 3)) and _K(1) == 1 and len({_K(1), _L(1), 1}) == 2  # R2-NFD-F3 (as Sage 10.10: elements of two fields without a common one are unequal)
print("nf parents ok")
_R, _S = PolynomialRing(QQ, "x,y"), PolynomialRing(QQ, "y,x"); _x, _y = _R.gens(); _sy, _sx = _S.gens(); _f = 2 * _x * _x * _y + 3 * _x * _x + _x * _y
assert _f.coefficient(_sx**2) == 2 * _y + 3; raises(TypeError, _f.monomial_coefficient, _sx**2 * _sy)  # R2-MUL-F6; monomial_coefficient as Sage
_D = PolynomialRing(QQ, names=("x", "z")); _da, _db = _D.gens(); _g = 7 * _x**5 + 11 * _x**3  # (a foreign ring; duplicate names now raise ValueError, as in Sage)
raises(TypeError, _g.coefficient, _da**2 * _db**3); raises(TypeError, _g.monomial_coefficient, _da**2 * _db**3)  # CORR-F61-1
_h = 2 * _x**2 * _y + 3 * _x**2 + 5; raises(ValueError, _h.monomial_coefficient, _R(0))  # as Sage: mon must not be equal to 0
assert (_h.monomial_coefficient(_R(1)), _h.monomial_coefficient(2 * _x**2), _h.monomial_coefficient(_x**2 * _y), _R(0).monomial_coefficient(_x)) == (5, 3, 2, 0)
print("mpoly coefficient ok")
from sagebrush.sage import CyclotomicField
for _n in (3, 4, 5):
    _C1, _C2 = CyclotomicField(_n, "z"), CyclotomicField(_n, "z"); assert _C1 is _C2 and _C1.ideal(2) == _C2.ideal(2) and _C1(_C2.gen()) == _C1.gen()  # R2-NFD-F3
_px = polygen(QQ, "x"); assert CyclotomicField(3, "z") != NumberField(_px**2 + _px + 1, "z")
print("cyclotomic unique ok")

# recurring complaints about Sage's solve (sage-support): radicals, systems, inequalities, common factors, periodic conditions
_Y = SR.var("y"); _t = SR.var("t")
assert str(solve(sqrt(_Y) == _Y - 2, _Y)) == "[y == 4]" and str(solve(sqrt(_Y + 1) - sqrt(_Y) == 1, _Y)) == "[y == 0]"
assert str(solve([sqrt(_xs) == 1, _xs == _Y], _xs, _Y)) == "[[x == 1, y == 1]]" and len(solve(_xs * _Y == 0, [_xs, _Y])) == 2
assert len(solve([_xs**2 + _Y**2 == 1, _Y == _xs], _xs, _Y)) == 2 and str(solve([_xs**2 == 4, _xs > 0], _xs)) == "[[x == 2]]"
assert str(solve(tan(_xs) == 1, _xs)) == "[x == 1/4*pi + pi*n1 for integer n1]"
assert len(solve(diff(exp(_xs * _t) * (_xs - 1)**2, _xs) == 0, _xs)) == 2
print("solve complaints ok")
# the correctness review of b644b68 (SOLVE2-F1..F4)
_a = SR.var("a")
_ss = solve(sqrt(_xs) == _a * _xs - 2, _xs)
assert len(_ss) == 2 and solve(sqrt(_xs) == -2, _xs) == []  # F1: the a == 0 candidate is gone
raises(ValueError, _ss[0].subs, a=1); assert str(_ss[1].subs(a=1)) == "x == 4"; raises(ValueError, _ss[1].subs, a=0)
_sys = solve([sin(_xs) == 0, _xs == _Y], _xs, _Y); raises(ValueError, _sys[0][0].subs, n1=QQ(1) / 2)  # F2
assert all(len(c.parameters()) == 1 for c in _sys[0])
_d = solve([sqrt(_xs) == _a, _xs == _Y], _xs, _Y, solution_dict=True)
assert len(_d[0].conditions()) == 2  # F3
_d = solve([_xs * _Y == 0, _xs > _a], _xs, _Y, solution_dict=True); assert all(d.conditions() for d in _d)
_r1 = SR.var("r1"); _sys = solve([_xs * _Y == 0, _Y > _r1], _xs, _Y)  # F4: the external r1 is not captured
assert all(str(s[0].rhs()) != "r1" and str(s[1].rhs()) != "r1" for s in _sys)
_sys = solve([_Y == 1, _xs > 0], _xs, _Y); assert str(_sys[0][0].lhs()) == "x" and str(_sys[0][2]) == "r1 > 0"  # a requested variable is not new
_b = 2**63 + 2; _ss = solve(sin(_xs) / cos(_xs / _b) == 0, _xs)  # F5: a huge period is not decided
assert _ss[0].conditions(); raises(ValueError, _ss[0].subs, n1=_b // 2)
assume(_xs > _Y); assert str(solve([_xs * _xs == 1, _Y == -_xs], _xs, _Y)) == "[[x == 1, y == -1]]"; forget()  # F6: jointly
assume(_xs > 0); assert str(solve([_xs * _Y == 0], _xs, _Y)) == "[[x == r1, y == 0, r1 > 0]]" and solve([_xs == -1, _Y == 2], _xs, _Y) == []; forget()
_zs = list(SR.var(" ".join("z%d" % i for i in range(14))))  # F7: a long chain is not a search explosion
assert all(str(e.rhs()) == "1" for e in solve([sqrt(_zs[i]) == _zs[i + 1] for i in range(13)] + [_zs[-1] == 1], *_zs)[0])
print("solve review ok")
# trigonometric equations (sage-support: sin(x) == cos(x), cos(2 x) == cos(x) unsolved or principal only)
assert str(solve(sin(_xs) == cos(_xs), _xs)) == "[x == 1/4*pi + pi*n1 for integer n1]"
assert str(solve(cos(2 * _xs) == cos(_xs), _xs)) == "[x == 2/3*pi*n1 for integer n1]"
assert str(solve(sin(_xs) * cos(_xs) == QQ(1) / 4, _xs)) == "[x == 1/12*pi + pi*n1 for integer n1, x == 5/12*pi + pi*n2 for integer n2]"
assert str(solve(sin(_xs)**2 == QQ(1) / 4, _xs)) == "[x == -1/6*pi + pi*n1 for integer n1, x == 1/6*pi + pi*n2 for integer n2]"
assert str(solve(tan(_xs) == sin(_xs), _xs)) == "[x == pi*n1 for integer n1]" and len(solve(sin(_xs) + sin(2 * _xs) + sin(3 * _xs) == 0, _xs)) == 3
assert str(solve(log(_xs)**2 == 2, _xs)) == "[x == e^(-sqrt(2)), x == e^sqrt(2)]"
print("solve trig ok")
# linear systems with parameters, roots of unity, cubics, log sums, abs for real x, assumption names
_c, _d = SR.var("c"), SR.var("d")
assert str(solve([_a + _Y - 1, _a - _Y, _c + _d], [_a, _Y])) == "[[a == (1/2), y == (1/2), c + d == 0]]"  # ask.sagemath 10028
assert str(solve([_a * _xs + _Y == 1, _xs - _Y == 0], _xs, _Y)) == "[[x == (1/(a + 1)), y == (1/(a + 1)), a != -1]]"
assert len(solve(_xs**5 == 1, _xs)) == 5 and len(solve(_xs**12 == 1, _xs)) == 12
assert str(solve(_xs**3 - 3 * _xs + 1 == 0, _xs)) == "[x == 2*cos(8/9*pi), x == 2*cos(4/9*pi), x == 2*cos(2/9*pi)]"
for _f in (_xs**3 - _xs - 1, _xs**3 + _xs + 1, 2 * _xs**3 + 3 * _xs**2 - QQ(1) / 5):
    _ss = solve(_f == 0, _xs); assert len(_ss) == 3 and all(abs(complex(_f.subs({_xs: _t.rhs()}))) < 1e-12 for _t in _ss)
assert str(solve(log(_xs) + log(_xs - 1) == log(2), _xs)) == "[x == 2]" and str(solve(2 * log(_xs) == log(_xs + 6), _xs)) == "[x == 3]"
assert str(solve(abs(_xs) == 2, _xs)) == "[0 == abs(x) - 2]"  # a circle in the complex plane
assume(_xs, "real"); assert str(solve(abs(_xs) == 2, _xs)) == "[x == 2, x == -2]" and str(solve(abs(_xs) + abs(_xs - 2) == 4, _xs)) == "[x == 3, x == -1]"; forget()
# abs(u) is split only for u shown real (ABS-F1: x + I, I*x, sqrt(x), a*x
# with a free); a branch's unresolved equation keeps its sign condition
# (ABS-F2: the leftover held at x = 1, no solution)
assume(_xs, "real")
assert str(solve(abs(I*_xs) == 1, _xs)) == "[x == 1, x == -1]"  # abs(I*x) is abs(x), as in Sage
for _f in (abs(_xs + I) == 1, abs(sqrt(_xs)) == 1, abs(var("a")*_xs) == 1):
    assert str(solve(_f, _xs)) == "[0 == %s]" % (_f.lhs() - _f.rhs()), _f
_ss = solve(abs(_xs) == _xs + exp(_xs) - exp(1) - 2, _xs)
assert str(_ss[-1]) == "0 == -2*x + e - e^x + 2 if x < 0", _ss
assert str(solve(abs(_xs**2 - 2) == _xs, _xs)) == "[x == 2, x == 1]"
forget()
# an inequality mentioning x makes x real only through a side c*x + d
# (assume(x*x < 0) left [] for abs(x) == 1, with x = I a solution: ABS-F1)
assume(I*_xs > 0); assert str(solve(abs(_xs) == 1, _xs)) == "[0 == abs(x) - 1]"; forget()
for _a in (_xs*_xs < 0, (_xs - 1)**2 < 0):  # (refused, as in Sage: no real number has a negative square)
    try:
        assume(_a)
        raise AssertionError(_a)
    except ValueError as _e:
        assert "inconsistent" in str(_e)
assume(-_xs >= 1); assert str(solve(abs(_xs) == 1, _xs)) == "[x == -1]"; forget()
# ... with c proved nonzero (log(2) + log(3) - log(6) is 0)
assume((log(2) + log(3) - log(6))*_xs > -1); assert str(solve(abs(_xs) == 1, _xs)) == "[0 == abs(x) - 1]"; forget()
assume(_xs, "real"); assert str(solve([abs(_xs) == 1], _xs)) == "[[x == 1], [x == -1]]" and str(solve((abs(_xs) == 1,), _xs)) == "[[x == 1], [x == -1]]"; forget()  # ABS-F3
# a candidate from both a radical and exponentiating logs keeps the log
# equation as its condition (only the radical's arg range admitted
# x = (3 - sqrt(5))/2 for a = 2 pi I: LOG-F1)
_a = var("a"); _ss = solve(log(sqrt(_xs)) + log(sqrt(_xs) + 1) == _a, _xs)
assert len(_ss) == 2 and all(any("log(" in str(c) and str(c).endswith("== a") for c in _t.conditions()) for _t in _ss), _ss
assert solve(log(sqrt(_xs)) + log(sqrt(_xs) + 1) == 2*pi*I, _xs) == []
assert str(solve(log(sqrt(_xs)) + log(sqrt(_xs) + 1) == log(6), _xs)) == "[x == 4]"
assume(_xs > _r1); assert str(solve([_xs * _Y == 0], _xs, _Y)) == "[[x == 0, y == r3, 0 > r1], [x == r2, y == 0, r2 > r1]]"; forget()
_n1 = SR.var("n1"); assume(_xs > _n1); assert "n1 for" not in str(solve(sin(_xs) == 0, _xs)); forget()
assert "0 ==" in str(solve(sin(-(2**63) * _xs + 1) + sin(_xs) + 2 * cos(_xs) == 0, _xs))  # TRIG-F1: no i64 overflow
# solving for a function value: the dictionaries keep their conditions (Codex
# on #17447: {y(x): r1} lost "if x == 0" when the symbol went back to y(x))
from sagebrush.sage import function as _function, diff as _diff
_yf = _function("y")(_xs)
_ds = solve(_xs * _yf == _xs, _yf, solution_dict=True)
assert all(list(d.values()) == [1] or [str(c) for c in d.conditions()] == ["x == 0"] for d in _ds), _ds
_es = solve(_xs * _yf == _xs, _yf)
assert [str(e.conditions()) for e in _es] == [str(d.conditions()) for d in _ds], (_es, _ds)
_ds = solve(_xs * _diff(_yf, _xs) == _yf, _diff(_yf, _xs), solution_dict=True)
assert all(d.conditions() or str(list(d.values())[0]) == "y(x)/x" for d in _ds), _ds
print("solve casebook ok")

# The special functions (lib/_special.py, shipped in _sagelib): the Sage
# namespace imports without numpy, and the numerical values need it
import sys as _sys
from sagebrush.sage import gamma as _gamma, zeta as _zeta, psi as _psi, beta as _beta

assert str(_zeta(2)) == "1/6*pi^2" and str(_psi(1)) == "-euler_gamma"
try:
    import numpy  # noqa: F401
    have_numpy = True
except ImportError:
    have_numpy = False
if have_numpy:
    assert abs(float(_gamma(2.5)) - 1.329340388179137) < 1e-14
    assert abs(float(_zeta(1e-17)) + 0.5) < 1e-15
    assert abs(float(_zeta(3).n()) - 1.2020569031595942) < 1e-14
    assert abs(complex(_beta(complex(1e-200, 1e-200), complex(1e-200, -1e-200))) / 1e200 - 1) < 1e-14
    import os as _os
    assert _os.sep + "_sagelib" + _os.sep in _sys.modules["_special"].__file__, _sys.modules["_special"].__file__
else:
    raises(NotImplementedError, _gamma, 2.5)
print("special functions ok (numpy: %s)" % have_numpy)


# PKG-97B-1: the installed package searches Python mode's index, which it
# ships (docs-index-python.json: it cannot build it, as there numpy is NumPy)
import io as _io
import contextlib as _contextlib
from sagebrush.sage import search_doc as _search_doc
_out = _io.StringIO()
with _contextlib.redirect_stdout(_out):
    _search_doc("linear system", mode="python", limit=1)
assert _out.getvalue().startswith("numpy.linalg.solve(a, b)    [python]"), _out.getvalue()
assert _os.sep + "_sagelib" + _os.sep in _sys.modules["_pyjs_docsearch"].__file__, _sys.modules["_pyjs_docsearch"].__file__
assert "_python_docsearch" not in _sys.modules
assert "magma" in raises(ValueError, _search_doc, "x", mode="magma")
print("Python mode's search index ok")


# SR-INT-CAP: roots of large integers in symbolic expressions are exact
# (and quick: 2^1000000 is stripped in about 20 divisions); an integer past
# the symbolic ring's limit (2^21 bits) is refused with its size, however
# it enters (conversion, functions, relations, arithmetic, parsing) or is
# made inside the engine (powers, factorial, binomial)
import math as _math
from sagebrush.sage import SR as _SR, sqrt as _sqrt, var as _var
_x = _var("x")
assert bool(_sqrt(_SR(2**1000000)) == _SR(2**500000))
assert bool(_SR(3**600000) ** (_SR(1) / 2) == _SR(3**300000))
_p = 2**521 - 1
assert bool(_sqrt(_SR(_p**2 * 12)) == 2 * _p * _sqrt(_SR(3)))
_q = 2**127 - 1
assert bool(_SR(_q**3 * 7) ** (_SR(1) / 3) == _q * _SR(7) ** (_SR(1) / 3))
assert bool(_SR(_q**5 * 3**7) ** (_SR(1) / 5) == 3 * _q * _SR(3) ** (_SR(2) / 5))
_n = 2**1000000 + 1
assert bool(_sqrt(_SR(_n)) ** 2 == _SR(_n))
assert bool(_SR(_n) ** (_SR(1) / 3) == _SR(_n) ** (_SR(1) / 3))
_big = 2**(1 << 21)
_msg = "2097153 bits in a symbolic expression"
for _f in [lambda: _SR(_big), lambda: _sqrt(_big + 1), lambda: _x == _big,
           lambda: _x + _big, lambda: _SR(Fraction(1, _big)),
           lambda: _SR(str(_big)), lambda: _SR(2) ** (1 << 21)]:
    assert _msg in raises(NotImplementedError, _f), raises(NotImplementedError, _f)
assert "at least" in raises(NotImplementedError, lambda: _SR(3) ** (10**9))
from sagebrush.sage import factorial as _fact, binomial as _binom
assert "at least" in raises(NotImplementedError, lambda: _fact(_x).subs(x=10**6))
assert "at least" in raises(NotImplementedError, lambda: _binom(_x, 2 * 10**6).subs(x=4 * 10**6))
assert bool(_fact(_x).subs(x=1000) == _SR(_math.factorial(1000)))
assert bool(_binom(_x, 990).subs(x=1000) == _SR(_math.comb(1000, 10)))
assert bool(_binom(_x, 3).subs(x=10**100) == _SR(_math.comb(10**100, 3)))
# HARD-684-1: n past the doubles is not a reason to refuse
_n2 = 2**2000
assert bool(_binom(_x, 1).subs(x=_n2) == _SR(_n2))
assert bool(_binom(_x, _n2 - 1).subs(x=_n2) == _SR(_n2))
assert bool(_binom(_x, 0).subs(x=_n2) == 1)
assert bool(_binom(_x, 2).subs(x=_n2) == _SR(_n2 * (_n2 - 1) // 2))
assert bool(_binom(_x, 1000).subs(x=_n2) == _SR(_math.comb(_n2, 1000)))
# (2,000 factors are multiplied out, as in Sage, so the size is known exactly)
assert "3980948 bits in a symbolic expression" in raises(NotImplementedError, lambda: _binom(_x, 2000).subs(x=_n2))
# CORR-684-1: any n past the doubles, small k or small n - k
for _n3 in [10**309, 10**400, 2**5000 + 12345]:
    for _k in [2, 3, 7, 50]:
        _c = _math.comb(_n3, _k)
        assert bool(_binom(_x, _k).subs(x=_n3) == _SR(_c)), (_n3, _k)
        assert bool(_binom(_x, _n3 - _k).subs(x=_n3) == _SR(_c)), (_n3, _k)
assert "at least" in raises(NotImplementedError, lambda: _fact(_x).subs(x=_n2))
# HARD-684-2: the engine's own integer constructors refuse before parsing
import _sage_expr as _se
assert "at least" in raises(NotImplementedError, _se._call, "int", "1" + "0" * 700000)
assert "at least" in raises(NotImplementedError, _se._call, "rat", "1/1" + "0" * 700000)
assert _se._call("int", "-" + "9" * 600000)[0].startswith("n-9")
assert bool(_fact(_x).subs(x=100000) == _SR(_math.factorial(100000)))
assert bool(_binom(_x, 500000).subs(x=10**6) == _SR(_math.comb(10**6, 500000)))
assert "at most 2097152 bits" in raises(NotImplementedError, lambda: _SR(2**200000) * _SR(2**1990000))
assert bool(_SR(2) ** ((1 << 21) - 1) == _SR(2**((1 << 21) - 1)))
assert bool(_SR(3) ** 1000 == _SR(3**1000))
print("symbolic integer limit ok")


# SR-HUNT-1: the units to an integer power past i64 (I^(10^20 + 3) = -I)
from sagebrush.sage import SR as _SR1, I as _I1
assert str(_SR1(_I1) ** (10**20 + 3)) == "-I"
assert str(_SR1(-1) ** (10**30 + 1)) == "-1"
assert str((-_SR1(_I1)) ** (-(10**20) - 2)) == "-1"
print("symbolic unit powers ok")


# SR-GAPS-1: simplify_factorial's exponents are exact (no i64 wrapping),
# and shifts too far apart to combine stay as they are, quickly
from sagebrush.sage import var as _var2, factorial as _fact2, sin as _sin2
_n2 = _var2("n")
_r = (_fact2(_n2) ** (2**63 - 1) * _fact2(_n2 + 1)).simplify_factorial()
assert str(_r) == "(n + 1)*factorial(n)^9223372036854775808", str(_r)
_r = (_fact2(_n2) ** (-(2**63)) * _fact2(_n2 + 1)).simplify_factorial()
assert str(_r) == "(n + 1)/factorial(n)^9223372036854775807", str(_r)
_r = (_fact2(_n2 + 2**63 - 1) / _fact2(_n2 - 2)).simplify_factorial()
assert "factorial" in str(_r), str(_r)
assert str(_sin2(-(2**63) * _var2("x")).expand_trig()) == str(_sin2(-(2**63) * _var2("x"))), "no multiple-angle expansion past 1000"
print("simplify_factorial exponents ok")
# equal shifts at the end of i64 (lo + 1 does not exist): no wrap, no hang
from sagebrush.sage import gamma as _gamma2
_r = (_fact2(_n2 + 2**63 - 1) * _gamma2(_n2 + 2**63)).simplify_factorial()
assert str(_r) == "factorial(n + 9223372036854775807)^2", str(_r)
print("simplify_factorial shift bound ok")
# reduce_trig refuses a product whose expansion would pass 1024 terms
# (prod (m_u + 1) over the distinct arguments), before expanding
from sagebrush.sage import var as _var3, sin as _sin3, sinh as _sinh3
import time as _time3, random as _random3
_xs = [_var3("x%d" % i) for i in range(24)]
_p = 1
for _v in _xs:
    _p = _p * _sin3(_v)
_t = _time3.time()
assert "past sagebrush's limit of 1024 terms" in raises(NotImplementedError, _p.reduce_trig)
assert _time3.time() - _t < 5
_p11 = 1
for _v in _xs[:11]:
    _p11 = _p11 * _sin3(_v)
assert "1024" in raises(NotImplementedError, _p11.reduce_trig)
_ph = 1
for _v in _xs[:6]:
    _ph = _ph * _sin3(_v)
for _v in _xs[6:12]:
    _ph = _ph * _sinh3(_v)
assert "4096 terms" in raises(NotImplementedError, _ph.reduce_trig)
_p8 = 1
for _v in _xs[:8]:
    _p8 = _p8 * _sin3(_v)
_r8 = _p8.reduce_trig()
for _ in range(3):
    _pt = {str(_v): _random3.uniform(-2, 2) for _v in _xs[:8]}
    assert abs(float(_r8.subs(**_pt)) - float(_p8.subs(**_pt))) < 1e-9
# floating arguments: 0.1*x sums need not cancel, so the bound does not
# hold (sin(0.1*x)^48*sin(0.1*y)^19 had 3386 terms against 980): refused
_x3, _y3 = _xs[0], _xs[1]
for _e in [_sin3(0.1 * _x3)**48 * _sin3(0.1 * _y3)**19, _sin3(0.1 * _x3)**31 * _sin3(0.1 * _y3)**31,
           _sin3(0.1 * _x3)**64, _sin3(0.1 * _x3) * _sinh3(_y3)]:
    _t = _time3.time()
    assert "floating-point arguments" in raises(NotImplementedError, _e.reduce_trig)
    assert _time3.time() - _t < 1
assert str(_sin3(0.1 * _x3).reduce_trig()) == str(_sin3(0.1 * _x3))
_e64 = _sin3(_x3 / 10)**64
_r64 = _e64.reduce_trig()
assert len(_r64.operands()) == 33, len(_r64.operands())
assert abs(float(_r64.subs(x0=1.3)) - float(_e64.subs(x0=1.3))) < 1e-12
print("reduce_trig term bound ok")


# PNG (the hardening review's limits review of sage-plot-png-mathtext): the native
# decoder borrows the caller's bytes and refuses more than 256 MiB before
# reading them; a figure's size and dpi are checked before any arithmetic
import math
import os
import tempfile

from sagebrush._native import raster as _raster
from sagebrush.sage import plot, x as _x

big = b"\0" * ((256 << 20) + 1)
assert "at most 268435456" in raises(ValueError, _raster.raster_decode, big)
del big
raises(ValueError, _raster.raster_decode, b"not a png")  # (a refusal, not a crash)
_d = tempfile.mkdtemp()
_G = plot(_x, (_x, 0, 1))
for _bad in [dict(dpi=float("inf")), dict(dpi=float("nan")), dict(dpi=0), dict(dpi=-5), dict(dpi=10**6), dict(figsize=[float("inf"), 3]),
             dict(figsize=[float("nan"), 3]), dict(figsize=[0, 3])]:
    assert "Sagebrush writes at most" in raises(ValueError, _G.save, os.path.join(_d, "a.png"), **_bad), _bad
_G.save(os.path.join(_d, "ok.png"), dpi=50)
assert open(os.path.join(_d, "ok.png"), "rb").read(8) == b"\x89PNG\r\n\x1a\n"
print("png limits: ok")

# B71-F32: an engine memory refusal is a MemoryError, not a success read as
# KeyError 'ok'
import json as _json_f32
import sagebrush._engine as _eng_f32
_m_f32 = {"what": "a permutation group", "row": "native", "need": 194000000, "allowance": 2**30, "live": 2**30 - 10**7,
          "outstanding": 0, "total": 2**32, "status": "observed", "joint": False, "retired": 0}
class _StubF32:
    @staticmethod
    def call(text):
        return _json_f32.dumps({"memory": _m_f32})
_old_f32 = _eng_f32._native
_eng_f32._native = _StubF32()
try:
    _eng_f32.call("perm_group", n=2)
    raise AssertionError("a memory refusal was returned as a success")
except MemoryError:
    pass
finally:
    _eng_f32._native = _old_f32
print("engine memory refusal: ok")

# ...and typed (SagebrushMemoryError, with its figures) in a fresh process
# that imported only sagebrush._engine, not the Sage namespace
import subprocess as _sp_f32, sys as _sys_f32
_src_f32 = (
    "import json, sagebrush._engine as e\n"
    "m = {'what': 'a determinant', 'row': 'native', 'need': 1105, 'allowance': 0, 'live': 0, 'outstanding': 0,\n"
    "     'total': 1024, 'status': 'observed', 'joint': False, 'retired': 0}\n"
    "class S:\n"
    "    @staticmethod\n"
    "    def call(t):\n"
    "        return json.dumps({'memory': m})\n"
    "e._native = S()\n"
    "try:\n"
    "    e.call('det', m=[[2, 1], [3, 2]])\n"
    "except MemoryError as x:\n"
    "    print(type(x).__name__, x.need_bytes)\n")
_out_f32 = _sp_f32.run([_sys_f32.executable, "-c", _src_f32], capture_output=True, text=True, timeout=120)
assert _out_f32.stdout.strip() == "SagebrushMemoryError 1105", (_out_f32.stdout, _out_f32.stderr[-2000:])
print("engine memory refusal, fresh process: ok")

# ...and the same from 24 threads at once: the memory guards' module is
# loaded once, never seen half-made (a concurrent refusal was AttributeError)
_src_f32c = _src_f32.replace(
    "try:\n    e.call('det', m=[[2, 1], [3, 2]])\nexcept MemoryError as x:\n    print(type(x).__name__, x.need_bytes)\n",
    "import threading\nout = []\n"
    "def one():\n"
    "    try:\n        e.call('det', m=[[2, 1], [3, 2]])\n    except BaseException as x:\n"
    "        out.append((type(x).__name__, getattr(x, 'need_bytes', None)))\n"
    "ts = [threading.Thread(target=one) for _ in range(24)]\n"
    "[t.start() for t in ts]\n[t.join() for t in ts]\n"
    "print(sorted(set(out)), len(out))\n")
assert _src_f32c != _src_f32
_out_f32c = _sp_f32.run([_sys_f32.executable, "-c", _src_f32c], capture_output=True, text=True, timeout=120)
assert _out_f32c.stdout.strip() == "[('SagebrushMemoryError', 1105)] 24", (_out_f32c.stdout, _out_f32c.stderr[-2000:])
print("engine memory refusal, 24 threads: ok")

# ...and while another thread's ordinary import of the module is still
# running (the Sage layer's): the refusal waits for it, never reading the
# half-made module (that was AttributeError)
_src_f32p = _src_f32.replace(
    "e._native = S()\n",
    "e._native = S()\n"
    "import importlib.util, os, sys, threading, time\n"
    "lib = os.path.join(os.path.dirname(e.__file__), '_sagelib')\n"
    "started = threading.Event()\n"
    "class Slow:\n"
    "    def find_spec(self, name, path=None, target=None):\n"
    "        if name != '_memguard':\n"
    "            return None\n"
    "        spec = importlib.util.spec_from_file_location(name, os.path.join(lib, '_memguard.py'))\n"
    "        real = spec.loader\n"
    "        class L:\n"
    "            def create_module(self, s):\n"
    "                return None\n"
    "            def exec_module(self, m):\n"
    "                started.set()\n"
    "                time.sleep(1.0)\n"
    "                real.exec_module(m)\n"
    "        spec.loader = L()\n"
    "        return spec\n"
    "sys.meta_path.insert(0, Slow())\n"
    "t = threading.Thread(target=lambda: __import__('_memguard'))\n"
    "t.start()\n"
    "started.wait()\n")
assert _src_f32p != _src_f32
_out_f32p = _sp_f32.run([_sys_f32.executable, "-c", _src_f32p], capture_output=True, text=True, timeout=120)
assert _out_f32p.stdout.strip() == "SagebrushMemoryError 1105", (_out_f32p.stdout, _out_f32p.stderr[-2000:])
print("engine memory refusal, during another import: ok")

# ...and paused before that import has made its module (in its finder): the
# refusal is the class of the one module both threads end up with
_src_f32q = _src_f32.replace(
    "e._native = S()\n",
    "e._native = S()\n"
    "import importlib.util, os, sys, threading, time\n"
    "lib = os.path.join(os.path.dirname(e.__file__), '_sagelib')\n"
    "started = threading.Event()\n"
    "class Slow:\n"
    "    def find_spec(self, name, path=None, target=None):\n"
    "        if name != '_memguard':\n"
    "            return None\n"
    "        if not started.is_set():\n"
    "            started.set()\n"
    "            time.sleep(1.0)\n"
    "        return importlib.util.spec_from_file_location(name, os.path.join(lib, '_memguard.py'))\n"
    "sys.meta_path.insert(0, Slow())\n"
    "t = threading.Thread(target=lambda: __import__('_memguard'))\n"
    "t.start()\n"
    "started.wait()\n").replace(
    "    print(type(x).__name__, x.need_bytes)\n",
    "    t.join()\n"
    "    print(type(x).__name__, x.need_bytes, type(x) is sys.modules['_memguard'].SagebrushMemoryError)\n")
assert _src_f32q.count("t.join()") == 1
_out_f32q = _sp_f32.run([_sys_f32.executable, "-c", _src_f32q], capture_output=True, text=True, timeout=120)
assert _out_f32q.stdout.strip() == "SagebrushMemoryError 1105 True", (_out_f32q.stdout, _out_f32q.stderr[-2000:])
print("engine memory refusal, during another import's finder: ok")

# ...and the package's own import of it paused while the Sage layer's import
# of the same module starts: both go through the import system's one module
# lock, so there is one module, and the refusal is its class
_src_f32r = (
    "import json, os, sys, threading, time, importlib.util, sagebrush._engine as e\n"
    "m = {'what': 'a determinant', 'row': 'native', 'need': 1105, 'allowance': 0, 'live': 0, 'outstanding': 0,\n"
    "     'total': 1024, 'status': 'observed', 'joint': False, 'retired': 0}\n"
    "class S:\n"
    "    @staticmethod\n"
    "    def call(t):\n"
    "        return json.dumps({'memory': m})\n"
    "e._native = S()\n"
    "orig = e._MemguardFinder.find_spec\n"
    "started = threading.Event()\n"
    "def slow(self, name, path=None, target=None):\n"
    "    if name == '_memguard' and not started.is_set():\n"
    "        started.set()\n"
    "        time.sleep(1.0)\n"
    "    return orig(self, name, path, target)\n"
    "e._MemguardFinder.find_spec = slow\n"
    "out = []\n"
    "def one():\n"
    "    try:\n"
    "        e.call('det', m=[[2, 1], [3, 2]])\n"
    "    except MemoryError as x:\n"
    "        out.append(x)\n"
    "t = threading.Thread(target=one)\n"
    "t.start()\n"
    "started.wait()\n"
    "lib = os.path.join(os.path.dirname(e.__file__), '_sagelib')\n"
    "class SageFinder:\n"
    "    def find_spec(self, name, path=None, target=None):\n"
    "        if name != '_memguard':\n"
    "            return None\n"
    "        return importlib.util.spec_from_file_location(name, os.path.join(lib, '_memguard.py'))\n"
    "sys.meta_path.insert(0, SageFinder())\n"
    "import _memguard as m2\n"
    "t.join()\n"
    "x = out[0]\n"
    "print(type(x).__name__, x.need_bytes, type(x) is sys.modules['_memguard'].SagebrushMemoryError, m2 is sys.modules['_memguard'])\n")
_out_f32r = _sp_f32.run([_sys_f32.executable, "-c", _src_f32r], capture_output=True, text=True, timeout=120)
assert _out_f32r.stdout.strip() == "SagebrushMemoryError 1105 True True", (_out_f32r.stdout, _out_f32r.stderr[-2000:])
print("engine memory refusal, the package's import paused under the Sage layer's: ok")

# p-adic comparisons with an Integer on the left: Sage answers by the
# operand order at unequal precisions, and CPython's Integer is a class of
# its own, so it asks the p-adic with the integer first (a plain int stays
# reflected, the p-adic-left form)
from sagebrush.sage import Zp as _Zp, ZZ as _ZZ

_a = _Zp(5, 6)(2, absprec=2)
_n = _ZZ(26)
assert (_n < _a, _n <= _a, _n > _a, _n >= _a) == (False, False, True, True)
assert (_a > _n, _a >= _n, _a < _n, _a <= _n) == (True, True, False, False)
assert (26 < _a, 26 > _a, _ZZ(27) < _a, _ZZ(2) == _a) == (True, False, False, True)
print("p-adic integer-left order: ok")

# binomial with a Python int and an Integer: an Integer, whichever argument
# is the Integer, as Sage's binomial(int(5), Integer(2)) is Integer(10), on
# every integer path (k > n, k < 0, n < 0); Python ints alone stay an int
# (#4673)
from sagebrush.sage import binomial as _bn, Integer as _Int

for _a, _b, _v in [(5, 2, 10), (-3, 2, 6), (5, 7, 0), (5, -1, 0), (0, 0, 1), (2**70, 1, 2**70)]:
    for _na, _kb, _kind in [(_a, _Int(_b), _Int), (_Int(_a), _b, _Int), (_Int(_a), _Int(_b), _Int), (_a, _b, int)]:
        _r = _bn(_na, _kb)
        assert _r == _v and type(_r) is _kind, (_na, _kb, _r, type(_r))
assert type(_bn(True, _Int(-1))) is _Int and type(_bn(True, 1)) is int
assert type(_bn(3, "2")) is int and type(_bn(_Int(3), "2")) is _Int
print("binomial of a Python int and an Integer is an Integer: ok")

# binomial with a bool n: an int with a Python k (int, float or text), an
# Integer with a Sage k (Integer, RR, RDF), as Sage's binomial(True, '2') is
# int 0 and binomial(True, RR(2)) Integer 0 (#4674)
from sagebrush.sage import binomial as _binom, Integer as _Int, RR as _RR, RDF as _RDF, RealField as _RF

for _b in (True, False):
    for _k, _t in ((2, int), (-1, int), (2.0, int), ("2", int), ("0", int),
                   (_Int(2), _Int), (_Int(-1), _Int), (_RR(2), _Int), (_RR(0), _Int),
                   (_RR(-1), _Int), (_RDF(2), _Int), (_RF(80)(1), _Int)):
        _r = _binom(_b, _k)
        assert type(_r) is _t, (_b, _k, _r, type(_r))
        assert _r == {2: 0, -1: 0, 0: 1, 1: int(_b)}[int(_k)], (_b, _k, _r)
# (a Python float subclass named RealNumber is still a Python k; a
# fractional RR or RDF k whose complement n - k rounds to an integer gives
# n's own type, as Sage's binomial(True, RR(2^-54)) is True and
# binomial(True, RR(-1 - 2^-52)) False; review of #10775)


class RealNumber(float):
    pass


class _IntSub(int):
    pass


_r = _binom(True, RealNumber(1))
assert type(_r) is int and _r == 1, (_r, type(_r))
for _n, _k, _v in ((True, _RR(2**-54), True), (True, _RDF(2**-54), True),
                   (True, _RR(-1 - 2**-52), False), (True, _RDF(-1 - 2**-52), False),
                   (_IntSub(5), _RR(2**-54), _IntSub(1))):
    _r = _binom(_n, _k)
    assert type(_r) is type(_n) and _r == _v, (_n, _k, _r, type(_r))
for _n, _k in ((True, _RR(0.5)), (False, _RR(2**-54))):
    # (a complement that is not an integer: still refused)
    raises(TypeError, _binom, _n, _k)


class _Scalar(float):
    # (a Python float subclass with a parent(): still a Python k)
    def parent(self):
        return float


_r = _binom(True, _Scalar(1))
assert type(_r) is int and _r == 1, (_r, type(_r))
for _k in (_RR(2)**-2097152, _RF(80)(2)**-2097152):
    # (a fractional k past exact_rational's exponent limit, review of #10775)
    _r = _binom(True, _k)
    assert type(_r) is bool and _r is True, (_k, _r, type(_r))
del RealNumber
print("binomial of a bool, the result's type by k's: ok")

# a substitution that makes many calls reads through its result a few times, not once for each call
import _sage_identities as _ids
_n = var("n")
_f, _braces, _reads = sum(k*sin(k*_n) for k in range(1, 61)), _ids._BRACES, []


class _Counted:
    def finditer(self, *args):
        _reads.append(len(args[0]))
        return _braces.finditer(*args)


_ids._BRACES = _Counted()
try:
    _r = _f.subs({_n: _x + pi})
finally:
    _ids._BRACES = _braces
assert 0 < len(_reads) <= 20, len(_reads)
print("a substitution that makes many calls: ok")
