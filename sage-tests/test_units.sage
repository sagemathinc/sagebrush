# Explicit fundamental units of fields of degree 3 to 6 beyond the quadratic,
# rank-one cubic and quartic cyclotomic cases: each unit is integral of norm
# +-1, and Sage's units have exponents of determinant +-1 in ours (the two
# bases span the same group; which basis is printed is an arbitrary choice:
# see test_units.deviations.md).
x = polygen(QQ)

def check(f, sage_units):
    K.<a> = NumberField(f)
    U = K.unit_group()
    us = K.units()
    print(f, K.signature(), U)
    print(len(us), all(u.is_integral() and u.norm().abs() == 1 for u in us))
    L = sage_units(a)
    print(abs(matrix(ZZ, [list(U.log(u))[1:] for u in L]).det()) if L else 1)
    z = U.gens_values()[0]
    g = z * prod(u^(i + 2) for i, u in enumerate(L))
    print(U.torsion_generator().order(), z^U.torsion_generator().order() == 1, U.exp(U.log(g)) == g, U(g).value() == g)

check(x^4 - x^3 - 3*x^2 + x + 1, lambda a: [a^3 - a^2 - 2*a, a, a - 1])
check(x^3 - 3*x + 1, lambda a: [a^2 - 2, a^2 + a - 2])
check(x^4 - 10*x^2 + 1, lambda a: [-1/4*a^3 + 1/4*a^2 + 9/4*a - 5/4, -1/2*a^3 + 9/2*a - 1, -a^3 + 10*a])
check(x^5 - x - 1, lambda a: [-a, a^2 + 1])
check(x^6 - x - 1, lambda a: [-a^5 + 1, -a^5 + a^4 + a + 1, a^5 + a^3 - 1])
check(x^4 + x + 1, lambda a: [-a^3 - 1])
check(x^3 - 7*x - 5, lambda a: [a^2 - a - 6, -a - 2])
check(x^4 - 2, lambda a: [a^2 - 1, a + 1])
check(x^6 - 3*x^3 + 3, lambda a: [-a^4 + a^3 + 2*a - 2, -a^4 + 2*a + 1])
check(x^5 - 5*x^3 + 4*x - 1, lambda a: [a^4 - 4*a^2 - a + 2, -a^4 + 4*a^2 + a - 1, a, a^4 - 5*a^2 + 3])
check(x^6 - 6*x^4 + 9*x^2 + x - 1, lambda a: [a, -a^3 + 3*a + 1, a^4 + a^3 - 4*a^2 - 3*a + 2, a^2 - 2])
check((x-1)*(x-2)*(x+1)*(x+2)*x*(x-3) + 1, lambda a: [-a + 1, a, -a - 1, a - 2, -a^3 + 4*a])
