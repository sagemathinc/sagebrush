# Sage 10.10 modular arithmetic, including the parents of coerced results.
def show(label, f, with_parent=False):
    try:
        value = f()
        if with_parent:
            print(label, "->", value, "|", value.parent())
        else:
            print(label, "->", value)
    except Exception as e:
        print(label, "!!", type(e).__name__, str(e))

Z = ZZ['z']; z = Z.gen()
Q = QQ['q']; q = Q.gen()
P = GF(7)['p']; p = P.gen()
x, y = var('x y')

show("01 inverse with negative modulus", lambda: power_mod(2, -1, -3), True)
show("01 lower negative exponent", lambda: power_mod(2, -2, -3))
show("01 positive exponent", lambda: power_mod(2, 3, -5))
show("01 zero exponent with negative unit modulus", lambda: power_mod(0, 0, -1))
show("01 zero exponent with positive unit modulus", lambda: power_mod(2, 0, 1))
show("01 zero modulus", lambda: power_mod(1, 1, 0))
show("01 nonunit with negative modulus", lambda: power_mod(6, -1, -4))

show("02 reduce a residue power", lambda: power_mod(Mod(1, 2), 1, 1), True)
show("02 residue inverse modulo the unit ideal", lambda: inverse_mod(Mod(2, 3), 1), True)
show("02 residue reduction is undefined", lambda: power_mod(Mod(2, 3), 3, 5))

show("03 polynomial identity reduces to zero", lambda: power_mod(p, 0, 1), True)
show("03 polynomial identity modulo nonconstant", lambda: power_mod(p, 0, p+1), True)
show("03 polynomial binary powering", lambda: power_mod(p+1, 5, p^2+1))

show("04 compare in common quotient", lambda: Mod(0, 4) == Mod(2, 6))
show("04 add in common quotient", lambda: Mod(0, 4) + Mod(1, 6), True)
show("04 subtract in common quotient", lambda: Mod(1, 6) - Mod(0, 4), True)
show("04 coprime quotient comparison", lambda: Mod(1, 2) == Mod(1, 3))
show("05 field quotient on left", lambda: GF(2)(1) + Mod(0, 2), True)
show("05 field quotient on right", lambda: Mod(1, 4) - GF(2)(1), True)

show("06 rational residue on right", lambda: crt(0, QQ(1)/2, 2, 3), True)
show("06 rational residue on right in list", lambda: crt([0, QQ(1)/2], [2, 3]), True)
show("06 rational residue on left", lambda: crt(QQ(1)/2, 0, 2, 3))
show("06 rational modulus with integer polynomial", lambda: crt(z, z, QQ(1), 2), True)
show("06 integer moduli with integer polynomial", lambda: crt(z, z, 1, 2), True)

show("07 fractional order", lambda: Z.cyclotomic_polynomial(QQ(1)/2), True)
show("07 zero order", lambda: Z.cyclotomic_polynomial(0))
show("07 negative order", lambda: Z.cyclotomic_polynomial(-4))
show("07 integral rational order", lambda: Z.cyclotomic_polynomial(QQ(4)))

show("08 negative modulus", lambda: Mod(1, -2), True)
show("08 zero integer modulus", lambda: Mod(1, 0), True)
show("08 zero modulus retains the original value", lambda: Mod(QQ(1)/2, 0), True)
show("08 zero modulus retains None", lambda: Mod(None, 0))
show("09 inexact modulus", lambda: Mod(1, QQ(5)/2))
show("09 missing value", lambda: Mod(None, 2), True)
show("10 explicit prime-field parent", lambda: Mod(1, 2, parent=GF(2)), True)
show("10 explicit parent determines reduction", lambda: Mod(3, 7, parent=GF(2)), True)
show("11 inexact exponent", lambda: Mod(2, 5)^float(2.5))
show("11 exact float exponent", lambda: Mod(2, 5)^float(2.0))
show("12 remainder in quotient", lambda: Mod(1, 4) % 2, True)
show("12 remainder by a residue lift", lambda: Mod(1, 4) % Mod(2, 6), True)
show("12 remainder without quotient", lambda: Mod(1, 4) % 3)
show("13 residue nonunit", lambda: Mod(0, 2).inverse_of_unit())
show("13 zero ring unit", lambda: Mod(0, 1).inverse_of_unit(), True)
show("14 unit modulo zero", lambda: inverse_mod(-1, 0), True)
show("14 nonunit modulo zero", lambda: inverse_mod(2, 0))
show("15 polynomial inverse", lambda: inverse_mod(q, q+1), True)
show("15 noninvertible polynomial", lambda: inverse_mod(q, q))
show("15 integral rational exponent", lambda: power_mod(2, QQ(3), 5))
show("15 nonintegral rational exponent", lambda: power_mod(2, QQ(3)/2, 5))
show("16 polynomial CRT", lambda: crt(Q(1), Q(2), q, q+1), True)
show("16 nonmonic rational polynomial CRT", lambda: crt(Q(1), Q(2), 2*q, 3*(q+1)), True)
show("17 uppercase CRT", lambda: CRT(0, 1, 2, 3), True)
show("17 CRT list entry point", lambda: CRT_list([0, 1], [2, 3]), True)
show("17 implicit CRT moduli", lambda: CRT_list([Mod(1, 4), Mod(3, 6)]), True)
show("17 residue CRT", lambda: Mod(0, 2).crt(Mod(1, 3)), True)
show("17 residue CRT needs coprime moduli", lambda: Mod(1, 4).crt(Mod(3, 6)))
show("18 list CRT rejects tuple moduli", lambda: crt([0], (2,)))
show("19 list CRT pairs adjacent inputs", lambda: crt([0, 0, 0, 1], [1, 1, 0, 2]))
show("19 list CRT keeps an unpaired congruence", lambda: crt([2, 3, 1], [5, 7, 9]))
show("20 solve by lifting", lambda: solve_mod(x^2 == 1, 8))
show("20 solution has the requested parent", lambda: solve_mod(x^2 == 1, 8)[0][0], True)
show("20 solve by CRT in reference order", lambda: solve_mod(x^2-1, 21))
show("20 system with dictionary results", lambda: solve_mod([x^2-1, x-3], 8, solution_dict=True))
show("20 multivariate lift order", lambda: solve_mod([x^2+y^2 == 1, x*y == 0], 4))
show("20 multivariate CRT system", lambda: solve_mod([x^2+2 == x, x^2+y == y^2], 14))
show("20 identities retain their variables", lambda: solve_mod(x == x, 3))
show("20 nonunit denominator", lambda: solve_mod(x/2 == 1, 4))
show("20 nonpositive modulus", lambda: solve_mod(x^2-1, 0))
show("21 global cyclotomic polynomial", lambda: cyclotomic_polynomial(1), True)
show("21 global cyclotomic variable", lambda: cyclotomic_polynomial(3, 'w'), True)
show("22 large prime power", lambda: Z.cyclotomic_polynomial(65536))
show("22 squarefree order with nonunit coefficients", lambda: Z.cyclotomic_polynomial(105))
show("23 Sage integer result", lambda: inverse_mod(ZZ(0), ZZ(1)).is_prime())
show("24 list length diagnostic", lambda: crt([], [2]))

K = NumberField(polygen(QQ, 't')^2 - 5, 'a')
a = K.gen()
y = K['y'].gen()
show("power over a number field", lambda: power_mod(y+1, 2, y^2+1), True)
show("power with a number-field coefficient and nonmonic modulus", lambda: power_mod(y+a, 3, 2*y^2+1), True)
show("nonmonic integer remainder keeps its degree", lambda: power_mod(z, 512, 2*z), True)

def rational_power_bits():
    b = sum(q^i/p for i,p in enumerate([1009,1013,1019,1021,1031,1033,1039,1049,1051,1061,1063,1069]))
    r = power_mod(b, 24, q^12-1)
    bits = [int(c.denominator()).bit_length() for c in r.list()]
    return r.degree(), min(bits), max(bits)

show("rational polynomial power denominators", rational_power_bits)
show("large-coefficient power control degrees",
     lambda: tuple(power_mod(z+2, k, z^20 + 1023*z^19 - 1023*z + 1).degree() for k in [4, 64]))
show("finite-field polynomial CRT pair", lambda: crt(P(1), P(2), p, p+1), True)
show("finite-field polynomial CRT list", lambda: crt([P(1), P(2)], [p, p+1]), True)
show("finite-field polynomial CRT scalar lifts", lambda: crt([1, 2, 3], [p, p+1, p+2]), True)
show("zero exponent checks the denominator", lambda: power_mod(QQ(1)/2, 0, 4))
show("zero exponent with unit denominator", lambda: power_mod(QQ(1)/2, 0, 3), True)
show("zero exponent modulo one", lambda: power_mod(QQ(1)/2, 0, 1), True)
show("rational inverse modulo the unit ideal", lambda: inverse_mod(QQ(2), ZZ(1)), True)
show("extension-field inverse modulo the unit ideal", lambda: inverse_mod(GF(4, 'u').gen(), ZZ(1)), True)
show("inverse modulo a nonmonic polynomial", lambda: inverse_mod(z, 2*z+1), True)
show("inverse of a polynomial unit modulo four", lambda: inverse_mod(1+2*z, 4), True)
show("inverse of a polynomial unit modulo eight", lambda: inverse_mod(3+2*z, 8), True)
show("inverse modulo a nonmonic polynomial with integral lift", lambda: inverse_mod(2*z+1, 2*z+3), True)
show("polynomial nonunit modulo six", lambda: inverse_mod(1+2*z, 6))
show("integer polynomial xgcd clears denominators", lambda: xgcd(z, z+2))
show("integer polynomial xgcd preserves the common factor", lambda: xgcd(2*z, 2*z))
show("integer polynomial xgcd preserves the resultant sign", lambda: xgcd(z+2, z))
show("integer polynomial xgcd with positive-degree common factor", lambda: xgcd(2*z*(z+1), 3*z*(z+2)))
show("unit modulus keeps tuple solutions", lambda: solve_mod(x == x, 1, solution_dict=True))
show("unit modulus yields a residue", lambda: solve_mod(x == x, 1, solution_dict=True)[0][0], True)
show("integral real congruence coefficient", lambda: solve_mod(RR(2)*x-2, 5))
show("integral double congruence coefficient", lambda: solve_mod(RDF(2)*x-2, 5))
show("nonintegral real congruence coefficient", lambda: solve_mod(RR(2.5)*x-2, 5))
show("integer polynomial xgcd with common polynomial and content", lambda: xgcd(2*(z+1)^2, 4*(z+1)*(z+2)))
show("integer polynomial xgcd against a constant", lambda: xgcd(2*z^2+1, -3))
show("noninvertible modulo a nonmonic polynomial", lambda: inverse_mod(z, 2*z+3))
show("nonintegral double congruence coefficient", lambda: solve_mod(RDF(2.5)*x-2, 5))

def power_over_algebraic_extension():
    R = QQ[sqrt(5)]['y']
    y = R.gen()
    result = power_mod(y+1, 2, y^2+1)
    return result, result.parent() == R

show("power over the extension generated by a square root", power_over_algebraic_extension)

m, n = z^3 + 2*z, 2*z^3 + 2*z
show("integer polynomial xgcd clears only necessary factors", lambda: xgcd(m, n))
show("integer polynomial CRT with scaled Bezout identity", lambda: crt(Z(0), 2*z, m, n), True)
show("integer polynomial CRT list with scaled Bezout identity", lambda: crt([Z(0), 2*z], [m, n]))
show("integer polynomial CRT rejects incompatible residues", lambda: crt(Z(0), z, m, n))

# Neighbouring inputs: congruences, inverses and cyclotomic polynomials.
show("finite-field cyclotomic polynomial of a fractional order", lambda: P.cyclotomic_polynomial(QQ(3)/2), True)
show("finite-field cyclotomic polynomial", lambda: P.cyclotomic_polynomial(12), True)
show("finite-field cyclotomic polynomial of order zero", lambda: P.cyclotomic_polynomial(0))
show("large finite-field cyclotomic polynomial", lambda: P.cyclotomic_polynomial(5000).degree())
show("single congruence", lambda: crt([3], [2]), True)
show("single rational residue", lambda: crt([QQ(1)/2], [3]))
show("incompatible later congruence", lambda: crt([1, 3, 5], [4, 6, 9]))
show("four moduli of either sign", lambda: crt([2, 3, 2, 5], [-3, 5, 7, -11]), True)
show("rational polynomial CRT list", lambda: crt([1, 2, 3], [q, q+1, q+2]), True)
show("incompatible polynomial congruences", lambda: crt(q, q+1, q, q))
show("large integer inverse", lambda: inverse_mod(3^700, 2^1200 + 1) % 10^9, True)
show("finite-field polynomial negative power", lambda: power_mod(p+1, -3, p^3+p+1), True)
show("finite-field polynomial huge exponent", lambda: power_mod(p+1, 10^20, p^3+p+1), True)
show("finite-field polynomial nonunit", lambda: inverse_mod(p, p))
show("rational polynomial negative power", lambda: power_mod(q+1, -2, q^2+1), True)
show("residue power reduces to the modulus", lambda: power_mod(Mod(3, 14), 4, 7), True)
show("sum over three quotients", lambda: sum([Mod(1, 4), Mod(1, 6), Mod(1, 10)]), True)
show("coprime quotients do not multiply", lambda: Mod(1, 2)*Mod(1, 3))
show("denominator divisible by the second prime", lambda: solve_mod(x/3 == 1, 12))
show("large real congruence coefficient", lambda: solve_mod(1e20*x - 1, 7))
show("transcendental congruence", lambda: solve_mod(sin(x) == 1, 5))
show("congruence from an inequality", lambda: solve_mod(x < 2, 5))

# A failure whose message names the implementation's classes: the exception only.
def refuse(label, f):
    try:
        print(label, "->", f())
    except Exception as e:
        print(label, "!!", type(e).__name__)

# A residue with a native int modulus: its lift is inverted.
show("native modulus inverse", lambda: inverse_mod(Mod(3, 7), int(7)))
show("native modulus power", lambda: power_mod(Mod(3, 7), -3, int(7)))
show("native modulus from a length", lambda: inverse_mod(Mod(3, 7), len("abcdefg")))
show("native modulus literal", lambda: (inverse_mod(Mod(3, 7), 7r), power_mod(Mod(3, 7), -3, 7r)))
show("native moduli from a range", lambda: [inverse_mod(Mod(3, 7), m) for m in range(7, 9)])
show("native modulus and a nonunit residue", lambda: inverse_mod(Mod(2, 14), int(7)))
show("native modulus of a prime-field element", lambda: inverse_mod(GF(5)(2), int(7)))
show("native modulus of a prime-subfield element", lambda: inverse_mod(GF(9, 'c')(2), int(7)))
refuse("native modulus and a noninvertible lift", lambda: inverse_mod(Mod(3, 14), int(6)))
refuse("native modulus outside the prime subfield", lambda: inverse_mod(GF(9, 'c').gen(), int(7)))

# Constants with a polynomial modulus.
G = GF(9, 'c'); c = G.gen()
S = G['k']; k = S.gen()
show("extension-field constant modulo a variable", lambda: inverse_mod(S(c), k), True)
show("extension-field constant modulo a quadratic", lambda: inverse_mod(S(c), k^2+c), True)
show("extension-field constant power", lambda: power_mod(c, 5, k^2+c), True)
show("extension-field constant negative power", lambda: power_mod(c, -1, k^2+c), True)
show("prime-field constant modulo a quadratic", lambda: inverse_mod(GF(7)(3), p^2+1), True)
show("prime-field polynomial constant", lambda: inverse_mod(P(3), p^2+1), True)
refuse("rational constant power", lambda: power_mod(QQ(3)/2, -3, q^2+1))
show("extension-field polynomial power", lambda: power_mod(k+c, 5, k^2+c), True)
show("method with a modulus over the integers", lambda: S(k+c).inverse_mod(z), True)

# Zero exponents: 0 for the modulus 1 only.
show("zero exponent modulo a composite unit", lambda: power_mod(p+1, 0, 4), True)
show("zero exponent modulo zero in the base ring", lambda: power_mod(k+c, 0, 7), True)
show("zero exponent modulo minus one", lambda: power_mod(p+1, 0, -1), True)
show("zero exponent modulo a polynomial one", lambda: power_mod(p+1, 0, P(1)), True)
show("zero exponent of a constant", lambda: power_mod(GF(8, 'b').gen(), 0, 2*z+1), True)
show("real power modulo one", lambda: power_mod(2.5, 5, 1), True)
show("real residues", lambda: crt(1.0, 2, 3, 5), True)

# Numbers that are not integers, and rings without a common parent.
refuse("transcendental modulus", lambda: inverse_mod(2, pi))
refuse("transcendental exponent", lambda: power_mod(2, pi, 7))
refuse("transcendental remainder", lambda: Mod(2, 6) % pi)
refuse("algebraic exponent", lambda: power_mod(2, sqrt(2), 7))
refuse("constant to integer", lambda: Integer(pi))
refuse("negative real expression to integer", lambda: Integer(-exp(1)))
refuse("half as an expression to integer", lambda: Integer(SR(QQ(1)/2)))
show("integral expressions to integer", lambda: (Integer(SR(6)), Integer(sqrt(SR(4)))), False)
refuse("polynomial power modulo another ring", lambda: power_mod(k+c, 5, z^2+1))
refuse("polynomial inverse modulo another variable", lambda: P(3).inverse_mod(z^2+1))
refuse("number-field polynomial inverse power modulo a real", lambda: power_mod(y+1, -1, 7.0))
refuse("string base", lambda: power_mod("3", 5, 7))

# Residues and moduli that are fractions, and the sign of xgcd over the integers.
show("crt of a fraction and an integer", lambda: crt(1/2, 1, 3, 4), True)
show("crt of an integer and a fraction", lambda: crt(1, 5/3, 4, 7), True)
show("crt of a fraction with a common factor", lambda: crt(9/2, 3/2, 6, 4), True)
xgz = ZZ['z'].gen()
for f, g in ((xgz+1, xgz^2+3), (xgz^2+3, xgz+1), (2*xgz+1, 3*xgz^3-xgz+5), (-xgz+4, xgz^3+xgz), (xgz^3-2, 5*xgz+7), (xgz-3, -4*xgz^3+1)):
    show("integral xgcd of %s and %s" % (f, g), lambda: xgcd(f, g), False)
show("prime-field element modulo the rational zero", lambda: inverse_mod(GF(5)(-2), 0/1), True)
show("residue modulo a fraction", lambda: inverse_mod(Mod(5, 17), 7/2), True)
show("residue modulo the symbolic one", lambda: inverse_mod(Mod(5, 17), SR(1)), True)
show("residue modulo a string", lambda: inverse_mod(Mod(5, 17), '19'), True)
for w in (RR(1), Mod(1, 19), GF(3)(1), z^0, AA(1)):
    show("a residue, an element and a fraction modulo %s in %s" % (w, w.parent()), lambda: [inverse_mod(Mod(2, 6), w), inverse_mod(GF(9, 'c').gen(), w), inverse_mod(QQ(2)/3, w)])
show("units of the integers as polynomials", lambda: [inverse_mod(z^0, 1), inverse_mod(-z^0, 2), inverse_mod(-z^0, z^0), inverse_mod(3*z^0, 2), inverse_mod(z+1, 1)])
# Moduli of other types: a unit keeps its inverse.
K5 = QuadraticField(5, 'w'); F9 = GF(9, 'a')
for name, w in (("I", I), ("1+I", 1+I), ("w", K5.gen()), ("K5(2)", K5(2)), ("a", F9.gen()), ("0 in GF(9)", F9(0)), ("CC(1+I)", CC(1+I)), ("CC(2)", CC(2)), ("CDF(1+I)", CDF(1+I)), ("a matrix", matrix(2, 2, [1, 2, 3, 4])), ("a zero matrix", matrix(2, 2)), ("a real matrix", matrix(RDF, 2, 2, [1, 2, 3, 4])), ("the ideal (7)", ZZ.ideal(7)), ("float(7)", float(7)), ("float(1)", float(1)), ("b'7'", b'7')):
    show("a residue modulo %s" % name, lambda: inverse_mod(Mod(3, 7), w), True)
    show("a unit modulo 12, modulo %s" % name, lambda: inverse_mod(Mod(5, 12), w), True)
    show("an element of GF(9) modulo %s" % name, lambda: inverse_mod(GF(9, 'c')(2), w), True)
# A residue modulo a constant of another ring: the integer the constant is.
QX = QQ['q']; KX = K5['n']; C1 = 1.0*I
for name, w in (("QQ['q'](7)", QX(7)), ("QQ['q'](-7)", QX(-7)), ("QQ['q'](1)", QX(1)), ("ZZ['z'](7)", Z(7)), ("RR['r'](7)", RR['r'](7)), ("CC['c'](7)", CC['c'](7)), ("K5['n'](7)", KX(7)), ("QQ['q','w'](7)", QQ['q','w'](7)), ("QQ[['t']](7)", QQ[['t']](7)), ("Laurent 7", LaurentSeriesRing(QQ, 't')(7)), ("CC(7)", CC(7)), ("CC(-7)", CC(-7)), ("CC(1)", CC(1)), ("CDF(7)", CDF(7)), ("RIF(7)", RIF(7)), ("K5(7)", K5(7)), ("GF(9)(1)", F9(1)), ("GF(7)['p'](1)", GF(7)['p'](1))):
    for a in (Mod(3, 7), GF(7)(3)):
        show("powers of an element of %s modulo %s" % (a.parent(), name), lambda: [[c, c.parent()] for c in [power_mod(a, k, w) for k in (-1, -3, 0, 2)]])
show("powers modulo a divisor", lambda: [[c, c.parent()] for c in [power_mod(Mod(3, 8), k, w) for w in (QX(8), QX(4), Z(4), CC(4), CDF(4), RIF(8), K5(8)) for k in (-1, -3, 0, 2)]])
show("powers modulo the lift of an element of GF(9)", lambda: [power_mod(Mod(3, 8), k, F9(2)) for k in (0, 2)])
for name, w in (("QQ['q'](5)", QX(5)), ("QQ['q'](14)", QX(14)), ("QQ['q'](7/2)", QX(7/2)), ("CC(7.5)", CC(7.5)), ("RR['r'](7.5)", RR['r'](7.5)), ("CC(0, 1)", CC(0, 1)), ("QQ[['t']]([7, 1])", QQ[['t']]([7, 1])), ("1.0*I", C1), ("GF(9)(2)", F9(2)), ("GF(7)['p'](3)", GF(7)['p'](3))):
    for a in (Mod(3, 7), GF(7)(3)):
        refuse("power of an element of %s modulo %s" % (a.parent(), name), lambda: power_mod(a, -1, w))
for name, w in (("1.0*I", C1), ("1.0 + I", 1.0+I), ("2.0*I", 2.0*I), ("the continued fraction of 7", continued_fraction(7)), ("the continued fraction of 1", continued_fraction(1)), ("the continued fraction of 0", continued_fraction(0))):
    show("inverses modulo %s" % name, lambda: [[c, c.parent()] for c in [inverse_mod(a, w) for a in (Mod(3, 7), Mod(3, 8), Mod(2, 9), GF(9, 'c')(2))]])
# Continued fractions as moduli: an element among the partial quotients is refused.
for name, w in (("7/2", 7/2), ("5/3", 5/3), ("-7/2", -7/2), ("1/2", 1/2)):
    show("an inverse modulo the continued fraction of %s" % name, lambda: [[c, c.parent()] for c in [inverse_mod(a, continued_fraction(w)) for a in (Mod(6, 7), Mod(4, 15), Mod(5, 12), GF(9, 'c').gen())]])
    for a in (Mod(1, 7), Mod(3, 7), GF(7)(1), GF(9, 'c')(2)):
        refuse("an inverse of %s in %s modulo the continued fraction of %s" % (a, a.parent(), name), lambda: [inverse_mod(a, continued_fraction(w))])
for a in (Mod(1, 7), GF(7)(1), Mod(6, 7), Mod(3, 7)):
    refuse("an inverse of %s modulo None" % a, lambda: [inverse_mod(a, None), inverse_mod(a, None).parent()])
for name, w in (("AA(7)", AA(7)), ("RDF(7)", RDF(7)), ("SR(7)", SR(7))):
    for a in (QQbar(3), RDF(4)):
        refuse("an inverse of %s modulo %s" % (a, name), lambda: inverse_mod(a, w))
# Powers of inexact numbers: a unit of a polynomial ring over its field, or 0.
QR = QQ['q']; RP = RR['r']
for a in (3.0, -2.5, RDF(3), CC(3), CC(1, 2), RealField(100)(3), 0.0):
    for name, w in (("q", QR.gen()), ("r", RP.gen()), ("QQ['q'](7)", QR(7)), ("RR['r'](7/2)", RP(7/2)), ("QQ['q'](1)", QR(1))):
        for k in (0, 1, 2, -1):
            refuse("power_mod of %s, exponent %s, modulo %s" % (a, k, name), lambda: power_mod(a, k, w))
    for name, w in (("AA(7)", AA(7)), ("QuadraticField(2)(7)", QuadraticField(2)(7)), ("RR(1)", RR(1)), ("7", 7)):
        for k in (0, 1, 2):
            refuse("power_mod of %s, exponent %s, modulo %s" % (a, k, name), lambda: power_mod(a, k, w))
# p-adic numbers: the digits below the valuation of the modulus. (Other numbers with a field of their own: refused, or a unit.)
for a in (Zp(7)(3), Zp(7)(7), Zp(5)(2), Qp(5)(3), Qp(5)(1/5)):
    for name, w in (("7", 7), ("1", 1), ("-7", -7), ("49", 49), ("7/1", 7/1), ("1/1", 1/1), ("Zp(7)(7)", Zp(7)(7)), ("Qp(5)(7)", Qp(5)(7))):
        refuse("powers of %s in %s modulo %s" % (a, a.parent(), name), lambda: [power_mod(a, k, w) for k in (0, 1, 5)])
for a in (Zp(7)(3), QQbar(3), RDF(4), CC(4)):
    for name, w in (("7", 7), ("1", 1), ("7/1", 7/1), ("7/2", 7/2), ("I", I)):
        refuse("the inverse of %s in %s modulo %s" % (a, a.parent(), name), lambda: inverse_mod(a, w))
for w in (Zp(7)(7), Qp(5)(7), AA(7), QQbar(7)):
    refuse("powers of integers and fractions modulo %s in %s" % (w, w.parent()), lambda: [power_mod(3, k, w) for k in (0, 1, 2)])
    refuse("a negative power of 3.0 modulo %s in %s" % (w, w.parent()), lambda: power_mod(3.0, -2, w))
