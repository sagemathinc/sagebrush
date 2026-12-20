# Sage 10.10, number theory and elliptic curves.
print(Mod(2, 11).rational_reconstruction())
print(Mod(7, 13).rational_reconstruction(), Mod(6, 13).rational_reconstruction())
print(GF(97)(33).rational_reconstruction())
try:
    Mod(3, 7).rational_reconstruction()
except ArithmeticError as err:
    print(type(err).__name__, str(err))

print(prime_to_m_part(240, 2), prime_to_m_part(43434, 20))
print(prime_to_m_part(-2^12 * 3^5 * 7, 6), prime_to_m_part(30, 0))
try:
    prime_to_m_part(0, 12)
except ArithmeticError as err:
    print(type(err).__name__, str(err))
print(odd_part(factorial(31)), odd_part(-24), odd_part(0), odd_part(5))

x = polygen(QQ)
K.<a> = NumberField(x^2 + 1)
print(K.polynomial_quotient_ring())
print(K.units())
print(NumberField(x^2 - 2, 'b').units(), NumberField(x^2 - 5, 'b').units())
L.<alpha> = NumberField(x^3 + 2*x - 5)
Q = L.polynomial_quotient_ring()
print(Q)
print(Q.gen()^3)
print(L.units())
print(NumberField(x^3 - 2, 'a').units())
print(NumberField(x^3 + x^2 - 2*x + 8, 'a').units())

print(EllipticCurve_from_j(0))
print(EllipticCurve_from_j(1728))
print(EllipticCurve_from_j(100, minimal_twist=False))
for j0 in [1, 100, 8000, 1/3]:
    E = EllipticCurve_from_j(j0)
    print(E)
    print(E.conductor())
    F = E.quadratic_twist(2)
    print(F)
    print(F.conductor())
    print(E.j_invariant(), F.j_invariant())

import sage.databases.cremona
db = sage.databases.cremona.CremonaDatabase()
print(db.curves(37))
print(db.allcurves(37))
print(db.curves(12), db.allcurves(11))
print(list(db.curves(990)))
