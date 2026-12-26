# Cycle types as partitions, and restriction, induction, tensor products and
# power operations of class functions
def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# --- cycle types
G = SymmetricGroup(6)
g = G('(1,2,3)(4,5)')
t = g.cycle_type()
print(t, g.cycle_type(singletons=False), g.cycle_type(as_list=True), g.cycle_type(False, True))
print(isinstance(t, list), isinstance(g.cycle_type(as_list=True), list), hasattr(t, 'count'), hasattr(t, 'append'))
print(t == [3, 2, 1], [3, 2, 1] == t, t != [3, 2, 1], t == (3, 2, 1), t == [1, 2, 3], t == Partition([3, 2, 1]))
print(hash(t) == hash(Partition([3, 2, 1])), {t: 'x'}[Partition([3, 2, 1])])
print(t.to_exp(), [t.to_exp(k) for k in [-1, 0, 2, 3, 5]], Partition([5, 1, 1]).to_exp())
print(Partition([]).to_exp(), Partition([]).to_exp(3), t.to_exp(5/2), t.to_exp(None), len(t.to_exp(1000)))
for k in [9/2, 4.0, 'a', [1]]:
    show(lambda: t.to_exp(k))
show(lambda: t.count(1))
print(G.one().cycle_type(), G.one().cycle_type(singletons=False), G.one().cycle_type(singletons=False) == [])
print(SymmetricGroup(0).one().cycle_type(), SymmetricGroup(1).one().cycle_type())
print(sorted({h.cycle_type() for h in SymmetricGroup(4)}), sorted({h.cycle_type() for h in DihedralGroup(6)}))
print(t < Partition([4, 1, 1]), t < Partition([2, 2, 2]), t <= t, t > t, t <= [3, 2, 1], [2, 2, 2] < t, Partition([3]) < Partition([3, 1]))
show(lambda: t < (4, 1, 1))
show(lambda: t < 3)
print(t + [1, 5], t.index(2), 3 in t, 4 in t, len(t), sum(t), lcm(t), t[0], t[1:], list(reversed(t)))
show(lambda: t + (1,))
show(lambda: [1] + t)
show(lambda: t * 2)
show(lambda: t.index(7))
show(lambda: g.cycle_type(foo=1))
a, b, c = G.conjugacy_class(t), G.conjugacy_class([3, 2, 1]), G.conjugacy_class(g)
print(a, b, c)
print(a == b, b == a, b == c, c == b, a == G.conjugacy_class([4, 2]))
print(g in a, g in b, G.one() in b)
print(a.cardinality(), b.cardinality(), c.cardinality())
show(lambda: G.conjugacy_class(g.cycle_type(singletons=False)))
print([x.cycle_type().to_exp() for x in SymmetricGroup(5).conjugacy_classes_representatives()])
print([x.cycle_type() for x in DihedralGroup(6).conjugacy_classes_representatives()])

# --- restriction and induction
G = SymmetricGroup(4); A = AlternatingGroup(4)
X = G.irreducible_characters()
print([x.values() for x in X])
print([x.restrict(A).values() for x in X])
print([x.restrict(G) == x for x in X], X[1].restrict(A), X[1].restrict(H=A).domain() == A)
print([x.induct(G).values() for x in A.irreducible_characters()])
print(A.trivial_character().induct(G=G))
print(X[1].restrict(SymmetricGroup(3)).values(), X[1].restrict(SymmetricGroup(1)).values(), X[1].restrict(PermutationGroup([])).values())
print(X[1].restrict(PermutationGroup(['(1,2)'], domain=[1..7])).values(), X[1].restrict(DihedralGroup(4)).values())
print(X[3].induct(SymmetricGroup(5)).values(), X[1].induct(SymmetricGroup(6)).values())
z = CyclotomicField(3).gen()
f = ClassFunction(G, [1/2, 0, 1, 2, -3]); h = ClassFunction(A, [1/2, 3, z, 7])
print(f.restrict(A).values(), h.induct(G).values(), ClassFunction(A, [0, 0, 0, 0]).induct(G).values())
chi = X[1]
for H in [SymmetricGroup(5), CyclicPermutationGroup(5), PermutationGroup(['(1,2)(5,6)']), QuaternionGroup(), 3, 'a', [1, 2], G('(1,2)'), chi, ZZ, None]:
    show(lambda: chi.restrict(H).values())
for H in [SymmetricGroup(3), DihedralGroup(4), PermutationGroup(['(1,2,3,4,5)']), 3, 'a', [1, 2], G('(1,2)'), chi, ZZ, None]:
    show(lambda: chi.induct(H).values())
C = CyclicPermutationGroup(5); c = C.irreducible_characters()[1]
print([x.parent() for x in c.induct(DihedralGroup(5)).values()], [x.parent() for x in c.restrict(C.subgroup([C.one()])).values()])
print([[x.induct(DihedralGroup(n)).values() for x in CyclicPermutationGroup(n).irreducible_characters()] for n in [5, 6]])
for K in [SymmetricGroup(5), AlternatingGroup(5), DihedralGroup(4), DihedralGroup(6), PSL(2, 7)]:
    one = K.stabilizer(1).trivial_character().induct(K)
    print(one.values(), one.norm(), one.degree())
print([x.restrict(AlternatingGroup(6)).values() for x in SymmetricGroup(6).irreducible_characters()])
print([x.induct(SymmetricGroup(6)).values() for x in AlternatingGroup(6).irreducible_characters()])
print([x.restrict(DihedralGroup(7)).values() for x in SymmetricGroup(7).irreducible_characters()[:6]])
print([x.induct(SymmetricGroup(6)).values() for x in DihedralGroup(6).irreducible_characters()])

# --- tensor products, Adams operations and the existing powers
print(chi.tensor_product(chi).values(), chi.tensor_product(other=X[2]).values(), chi.tensor_product(chi) == chi*chi)
print(f.tensor_product(f).values(), chi.tensor_product(chi))
print(c.tensor_product(c).values(), [x.parent() for x in c.tensor_product(c.adams_operation(-1)).values()])
for y in [A.trivial_character(), 3, 1/2, 'a', None]:
    show(lambda: chi.tensor_product(y).values())
    show(lambda: chi.scalar_product(y))
show(lambda: (chi*A.trivial_character()).values())
show(lambda: chi*None)
show(lambda: chi*'a')
show(lambda: chi - None)
show(lambda: chi - 'a')
show(lambda: chi.tensor_product(chi, chi))
print([chi.adams_operation(k).values() for k in range(-4, 13)])
print([chi.adams_operation(k).values() for k in [True, 2^31, 2^63, 10^20, -10^20]])
print([c.adams_operation(k).values() for k in range(-6, 7)], f.adams_operation(k=2).values())
for k in [3/2, 2/1, 2.0, '2', None, [2]]:
    show(lambda: chi.adams_operation(k).values())
    show(lambda: chi.symmetric_power(k).values())
    show(lambda: chi.exterior_power(k).values())
print(chi.symmetric_power(n=2).values(), chi.exterior_power(n=2).values(), chi.symmetric_power(True).values())
for K in [SymmetricGroup(5), AlternatingGroup(5), DihedralGroup(5), DihedralGroup(8), QuaternionGroup(), DiCyclicGroup(3), CyclicPermutationGroup(8), SymmetricGroup(6)]:
    print(K)
    for x in K.irreducible_characters():
        print(x.adams_operation(2).values(), x.adams_operation(3).values(), x.adams_operation(-1).values())
        print(x.symmetric_power(2).values(), x.symmetric_power(3).values(), x.exterior_power(2).values(), x.exterior_power(3).values())
        print(x.determinant_character().values(), x.tensor_product(x).values(), x.tensor_product(x).norm())
