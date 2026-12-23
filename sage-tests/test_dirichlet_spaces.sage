# Sage 10.10: spaces of one character given with values in different fields.
# The spaces depend on the character's values, not on the field given for them,
# also where the characters themselves have no common parent and are not equal.
from decimal import Decimal
def same(chi, R):
    N = chi.modulus(); K = CyclotomicField(72)
    return [d for d in DirichletGroup(N, R) if all(K(d(a)) == K(chi(a)) for a in range(N))][0]
def table(L, k):
    print([[a == b for b in L] for a in L])
    for A in (CuspForms, ModularForms, ModularSymbols):
        T = [A(a, k) for a in L]
        print(A.__name__, k, [str(S.base_ring()) for S in T])
        print([[a == b for b in T] for a in T], all((a != b) == (not a == b) for a in T for b in T), all(hash(a) == hash(b) for a in T for b in T if a == b))
        print([a.character() == c for a, c in zip(T, L)], len(set(T)))
c = DirichletGroup(5).gen()^2
L = [c, kronecker_character(5)] + [same(c, R) for R in (QQ, CyclotomicField(6), CyclotomicField(8), CyclotomicField(12))]
table(L, 2); table(L, 4)
L = [DirichletGroup(5, R).gen()^2 for R in (QuadraticField(-1, 'i'),)]
print([CuspForms(d, 6) == CuspForms(c, 6) for d in L], [d == e for d in L for e in (c, kronecker_character(5))])
c = DirichletGroup(9).gen()^2
table([c] + [same(c, CyclotomicField(m)) for m in (3, 6, 9, 12, 18)], 2)
table([c, c^2], 2)
c = kronecker_character(-7)
f, g = [CuspForms(d, 3).linear_combination_of_basis([1]) for d in (c, same(c, CyclotomicField(4)))]
print(f == g, g == f, f != g, f == 2*g, 2*f == g + g)
print([a == b for a in Newforms(c, 3, names='a') for b in Newforms(same(c, CyclotomicField(4)), 3, names='a')])
# a Decimal is not a number of Sage's, and is not truncated
for x in ("1.5", "2"):
    for f in (lambda: sigma(Decimal(x)), lambda: divisors(Decimal(x)), lambda: DirichletGroup(5).gen().gauss_sum(Decimal(x)),
              lambda: DirichletGroup(5).gen()(Decimal(x)), lambda: DirichletGroup(Decimal(x)), lambda: kronecker_character(Decimal(x)), lambda: primitive_root(Decimal(x))):
        try:
            print(x, f())
        except Exception as e:
            print(x, type(e).__name__)
# characters with values in quadratic fields, whose embedding gives their
# coercions with cyclotomic fields: ==, * and conversion of characters
def show(*L):
    for f in L:
        try:
            print(f(), end=" | ")
        except Exception as e:
            print(type(e).__name__, end=" | ")
    print()
Rs = [QQ, CyclotomicField(3), CyclotomicField(4), CyclotomicField(12), QuadraticField(-1, 'i'), QuadraticField(-1, 'w'), QuadraticField(-3, 'w'), QuadraticField(3, 's'), NumberField(polygen(QQ)^2 + 1, 'j')]
for N in (5, 7):
    for R in Rs:
        for S in Rs:
            G = DirichletGroup(N, R); H = DirichletGroup(N, S); a = G.gen(); b = H.gen()
            show(lambda: [[int(c == d) for d in H] for c in G], lambda: a*b, lambda: G(b), lambda: b in G)
K = QuadraticField(-3, 'w')
print([CuspForms(c, 4) == CuspForms(d, 4) for c in DirichletGroup(7, K) if c(-1) == 1 for d in DirichletGroup(7) if d(-1) == 1])
print([hash(c) == hash(d) for c in DirichletGroup(7, K) for d in DirichletGroup(7) if c == d])
for R in Rs[1:]:
    c = DirichletGroup(7, R).gen()
    show(lambda: abs(c.gauss_sum_numerical(30)^2 - DirichletGroup(7)(c).gauss_sum_numerical(30)^2) < 0.001, lambda: c.gauss_sum() == DirichletGroup(7)(c).gauss_sum())
