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

# Class groups beyond the quadratic groups of order 2, 3 and 2 x 2: classes
# of primes, principality, products, ideal_class_log against the generators,
# and representatives of the generators. The generators themselves are an
# arbitrary choice, so only basis-free facts are printed. The primes are
# sorted by norm and by which a - j they divide (the two systems list the
# primes above p in different orders).
def classes(f, bound=20):
    K.<a> = NumberField(f)
    C = K.class_group()
    print(f, C)
    Ps = [P for p in primes(2, bound) for P in K.primes_above(p)]
    Ps.sort(key=lambda P: (P.norm(), [(a - j).valuation(P) > 0 for j in range(30)]))
    cl = [C(P) for P in Ps]
    print([c.order() for c in cl], [P.is_principal() for P in Ps])
    print("".join("1" if c == d else ("i" if (c*d).is_one() else "0") for i, c in enumerate(cl) for d in cl[i+1:]))
    print(all(prod(g^ZZ(e) for g, e in zip(C.gens(), P.ideal_class_log())) == c for P, c in zip(Ps, cl)))
    print([g.order() for g in C.gens()], all(C(g.ideal()) == g for g in C.gens()))

classes(x^2 + 14)
classes(x^2 - 79)
classes(x^2 + 2184, 14)
classes(x^3 - 11)
classes(x^3 + 3*x^2 - 3*x + 5)
classes(x^4 - 18*x - 1)

# Cyclotomic fields of class number 1 (Masley and Montgomery)
print(CyclotomicField(60).class_group(), CyclotomicField(44).class_number(), CyclotomicField(23).class_number())

# S-unit groups at split primes and in higher degree: Sage's S-units have
# exponents of determinant +-1 in ours.
def sunits(f, p, sage_values):
    K.<a> = NumberField(f)
    S = K.primes_above(p)
    G = K.S_unit_group(S=S)
    print(f, p, G.rank(), G.torsion_generator().order(), len(K.S_units(S)))
    L = sage_values(a)
    print(abs(matrix(ZZ, [list(G.log(u))[1:] for u in L]).det()), all(G.exp(G.log(u)) == u for u in L))

sunits(x^2 - 79, 3, lambda a: [2*a + 17, 3, 9*a + 80])
sunits(x^2 - 10, 3, lambda a: [a + 1, 3, -a - 3])
sunits(x^2 + 14, 3, lambda a: [-2*a - 5, 3])
sunits(x^3 - 11, 2, lambda a: [-a^2 + a + 3, 2, -2*a^2 + 4*a + 1])
sunits(x^4 - 2, 7, lambda a: [2*a^2 + 1, -a^2 + a - 1, -a^2 - a - 1, a^2 - 1, a + 1])
sunits(x^3 - x^2 - 2*x + 1, 13, lambda a: [a^2 + a - 3, a^2 - 2*a - 2, -2*a^2 + a + 2, -a^2 + a + 1, -a])
sunits(x^4 - 18*x - 1, 3, lambda a: [-a^2 + 3*a - 1, 55*a^3 + 161*a^2 + 424*a + 129, -a^3 - 3*a^2 - 8*a - 3, -a, -125*a^3 + 222*a^2 + 279*a + 15])

# multiplicative_order: roots of unity, and +Infinity for other elements and 0
K.<a> = NumberField(x^6 - 3*x^3 + 3)
L.<z> = CyclotomicField(12)
print([e.multiplicative_order() for e in [K(1), K(-1), 2 - a^3, (2 - a^3)^2, a^3 - 2, a, K(1/2), K(0), z, z^3, z^4, -z, z + 1]])

# Principal prime ideals print one generator (which one is a choice: only the
# number of generators and the equality of ideals are compared)
for f in [x^2 - 6, x^2 - 7, x^2 - 79, x^2 - 34, x^3 - 11, x^4 - 2]:
    K.<a> = NumberField(f)
    Ps = [P for p in primes(2, 20) for P in K.primes_above(p) if P.is_principal()]
    print(f, sorted(len(P.gens_reduced()) for P in Ps), all(K.ideal(P.gens_reduced()) == P for P in Ps))
