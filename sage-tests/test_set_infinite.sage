# Set of an infinite ring, of a group, of a vector space: membership and the set operations
import itertools
def out(f):
    try: return str(f()).replace('\n', ';')
    except Exception as e: return type(e).__name__
first = lambda s, n=6: list(itertools.islice(s, n))
print(out(lambda: 1 in Set(ZZ) & Set([1])), out(lambda: 2.0 in Set(Primes())), out(lambda: 1 in Set(SymmetricGroup(2))), out(lambda: Set(VectorSpace(GF(2), 1)).cardinality()), out(lambda: Set(ZZ) + Set() == Set() + Set(ZZ)))
values = {'0': 0, '1': 1, '2': 2, '3': 3, '2.0': 2.0, '2.5': 2.5, 'float 2': float(2), '4': 4, '6/3': 6/3, "'2'": '2', 'None': None, 'Mod(2, 5)': Mod(2, 5), 'RDF(3)': RDF(3), 'RDF(4)': RDF(4), 'CC(2)': CC(2), 'AA(2)': AA(2), 'sqrt(2)': AA(2).sqrt(), 'SR(2)': SR(2), 'pi': pi, '(1, 2)': (1, 2), 'True': True, '-3': -3, '10^20 + 39': 10^20 + 39, 'QQbar(5)': QQbar(5), 'I': I, 'inf': float('inf')}
for n, S in {'Primes': Primes(), 'Set(Primes())': Set(Primes()), 'Set(ZZ)': Set(ZZ), 'Set(QQ)': Set(QQ), 'S3': Set(SymmetricGroup(3)), 'A3': Set(AlternatingGroup(3)), 'D3': Set(DihedralGroup(3)), 'C4': Set(CyclicPermutationGroup(4))}.items(): print(n, [m for m, v in values.items() if v in S])
Z = Set(ZZ); Q = Set(QQ); P = Set(Primes()); e = Set(); o = Set([1]); w = Set([1, 2]); h = Set([1/2, 4]); F = Set(GF(5))
pairs = {'Z o': (Z, o), 'Z w': (Z, w), 'Z h': (Z, h), 'Z e': (Z, e), 'w P': (w, P), 'Z Q': (Z, Q), 'Q h': (Q, h), 'Z F': (Z, F), 'Z Z': (Z, Z)}
ops = {'+': lambda a, b: a + b, '&': lambda a, b: a & b, '-': lambda a, b: a - b, '^': lambda a, b: a ^^ b}
for n, (a, b) in pairs.items():
    for m, f in ops.items():
        for u, v in ((a, b), (b, a)):
            if u is P or (u is F or v is F) and m in '-^': continue
            s = lambda: f(u, v)
            print(n, m, out(s), 'has', [out(lambda: x in s()) for x in (0, 1, 2, 4, 1/2, 4.0, '4')], out(lambda: s().cardinality()), out(lambda: s().is_finite()), out(lambda: s().is_empty()), out(lambda: f(u, v) == s()), out(lambda: first(s())) if n != 'Z Q' or m in '&+' else '-', out(lambda: latex(s())) if v is not P else '-')
    print(n, 'commutes', [out(lambda: f(a, b) == f(b, a)) for f in ops.values()] if a is Z else '-')
print([out(f) for f in (lambda: len(Z & w), lambda: list(Z & w), lambda: (Z & w).list(), lambda: (Z & w)[0], lambda: (Z & w)[:], lambda: (Z - w)[:4], lambda: (Z & w).rank(2), lambda: (Z & w).unrank(1), lambda: (Z & w).last(), lambda: (Z & w).an_element(), lambda: bool(Z & Set([1/2])), lambda: bool(Z - w), lambda: len(Z - w), lambda: Z.first(), lambda: Z.unrank(3), lambda: Z.rank(-1), lambda: Z.an_element(), lambda: set(Z & o))])
print([out(f) for f in (lambda: o.issubset(Z), lambda: w.issuperset(Z), lambda: w.issuperset(Z & w), lambda: w.issubset(Z & w), lambda: list((Z & w) - w), lambda: list(w - (Z & w)), lambda: ((Z - w) & h).cardinality(), lambda: (w - (Z - w)).cardinality(), lambda: (Z & o) & w, lambda: (Z + o) + w, lambda: 1 in (Z & o) & w, lambda: Z & 3, lambda: Z & {1}, lambda: Z.union([1]), lambda: Z.intersection([1]))])
V = Set(GF(2)^2); print(out(V.cardinality), out(V.is_finite), vector(GF(2), [1, 0]) in V, 5 in V, out(lambda: Set(GF(3)^2).cardinality()), out(lambda: Set((GF(3)^2).subspace([[1, 2]])).cardinality()))
S = SymmetricGroup; print(sorted(map(str, Set(S(3)) & Set(AlternatingGroup(3)))), len(Set(S(3)) + Set(S(2))), Set(S(2)) == Set(list(S(2))), Set(S(2)).issubset(Set(S(3))), Set(S(2)).subsets().cardinality(), S(2)((1, 2)) in Set(S(3)), S(3)((1, 2, 3)) in Set(S(2)), Set(S(4)).cardinality())
