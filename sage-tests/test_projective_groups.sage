# Sage 10.10. Membership depends on the actual labels, even for
# conjugate copies of the same abstract group.
for make in (PSL, PGL):
    for q, positive, negative in [
            (5, '(1,2,5)(3,4,6)', '(1,2,3,4,5)'),
            (7, '(1,2,6)(3,4,8)', '(1,2,3,4,5,6,7)')]:
        G = make(2, q)
        print(G.orbit(1))
        print(positive in G, negative in G, G(positive).order())
        # The first result is cached. A new query after membership
        # uses the stabilizer chain, even through the named constructor.
        print(G.orbit(1), make(2, q).orbit(2), G.orbits())

for n, sizes in [(2, (2,3,4,5,7,8,9,11,13)), (3, (2,3))]:
    for q in sizes:
        for make in (PSL, PGL):
            G = make(n, q)
            print(G, G.base_ring(), G.matrix_degree())
            print(G.degree(), G.domain(), G.order(), G.ngens(), G.gens())
            print(G.orbits(), G.orbit(3), [x.order() for x in G.gens()])
            H = G.stabilizer(1)
            print(H.order(), H.gens(), H.orbit(2))
            L = G.list()
            print(len(L), L[:4], L[G.degree()], L[-2:])
            print([g in G for g in L[::len(L)//3]], G.is_simple())
        print(PSL(n,q) == PGL(n,q), PSL(n,q).is_subgroup(PGL(n,q)))

G = PSL(2,5)
print([x in G for x in [0, 1, 2, None, '(7)', '(1,6)(2,5)', '(2,5)(3,4)',
                        [1,2,3,4,5,6,7], [2,5,4,6,1,3], SymmetricGroup(8)('(3,5)(4,6)')]])
print(G.domain().cardinality(), G.domain()[1:3], G.domain().list())
print(G.gen(-1), G.gen(0)*CyclicPermutationGroup(7).gen(0))
print(PSL(2,GF(4,'w')), PSL(2,16).gens(), PGL(2,25).gens())
for action in (lambda: G.gen(), lambda: G.orbit(7), lambda: G('(1,2,3,4,5)')):
    try:
        print(action())
    except ValueError:
        print("ValueError")
print(len(G), G is PSL(2,5), PSL(2,5.0).gens())
print((7,) in G, [(7,), (1,2,5), (3,4,6)] in G, '(7)' in G)
print(PSL(3,3).stabilizer(1).orbits())
try:
    print(G.stabilizer(0))
except ValueError:
    print("ValueError")

# The point stabilizer fixes 1 and is transitive on its complement.
# Its orbits() can visit the latter in either order below. Sagebrush
# follows H.gens() breadth first, while Sage 10.10 sometimes uses a
# different traversal. Keep the actual outputs together and check both
# the orders and the partition. The separate H.orbit(2) is pinned above.
#         parent      Sage 10.10                       Sagebrush
for G, reference, observed in [
    (PGL(2,3),  (2,4,3),                         (2,3,4)),
    (PSL(2,7),  (2,6,4,8,5,7,3),                 (2,7,5,8,3,6,4)),
    (PGL(2,7),  (2,6,5,4,8,3,7),                 (2,7,6,5,4,8,3)),
    (PSL(2,11), (2,9,7,10,5,11,8,3,4,6,12),      (2,12,10,3,8,4,11,6,7,9,5)),
    (PGL(2,11), (2,11,10,9,12,8,7,3,6,4,5),      (2,4,3,12,11,10,8,9,7,5,6)),
    (PSL(2,13), (2,6,4,14,7,12,13,10,5,3,8,11,9), (2,6,4,8,14,3,12,7,13,10,5,11,9))]:
    partition = G.stabilizer(1).orbits()
    print(partition in (((1,), reference), ((1,), observed)),
          sorted(reference) == sorted(observed) == list(range(2, G.degree()+1)))

# Sage 10.10 distinguishes combinatorial permutations, image lists,
# cycle tuples and lists whose entries are themselves lists.
G = PSL(2,5)
p = Permutation([1,2,5,6,3,4])
print(p in G, G(p), Permutation([1,2,3,4,5,6,7]) in G)
print([x in G for x in [0.0, GF(5)(0), 1.0, (1,1), (7,7), '(1)(1)', '(7)']])
print([(1,2,5),(3,4,6)] in G, [[1,2,5],[3,4,6]] in G)
try:
    print(G([[1,2,5],[3,4,6]]))
except TypeError:
    print("TypeError")
print([x in G for x in ['(1)(1,2,5)(3,4,6)', '(1,2,5)(3,4,6)(1)',
                        '(1,2,5)(3,4,6)(1,2,5)', '(1,2)(2,3)']])
print(PGL(2,3)('(1,2)(3,4)(1,3)(2,4)'))
print(PSL(2,Zmod(5)).base_ring(), PGL(2,"5").order())
D = G.domain()
print(D == SymmetricGroup(6).domain(), PermutationGroup(G.gens()).domain() == D,
      D == G.stabilizer(1).domain(), D == G.one().domain(), D == list(D),
      D == SymmetricGroup(7).domain())
print(D.index(1), D.index(4), D.index(6))
try:
    print(D.index(7))
except ValueError:
    print("ValueError")

# Simplicity can populate the chain before the first orbit query.
for make in (PSL, PGL):
    G = make(2,16)
    print(G.is_simple(), G.orbit(3), G.order(), G.stabilizer(1).order())
    print(G.list()[2000], G.list()[-1])

# Failure on an inexact size is a cold construction issue. The earlier
# 5.0 query above reuses the cached parent for the exact integer 5.
for make in (PSL, PGL):
    for q in (19.0, 6, 1, 0):
        try:
            print(make(2,q))
        except Exception as e:
            print(type(e).__name__)
try:
    print(PGL(2,GF(9,'w')))
except Exception as e:
    print(type(e).__name__)

# For a different base the engine can choose different generators.
# With a fresh PSL(2,5), H = G.stabilizer(2), the same subgroup has
# Sage 10.10 generators ((3,5)(4,6), (1,6,5,3,4)), orbit (1,6,4,5,3)
# and Sagebrush generators ((3,5)(4,6), (1,6)(4,5)), orbit (1,3,4,5,6).
# Pin the types, the actual partition and both sets of generators.
H = PSL(2,5).stabilizer(2)
print(H.order(), H.domain(), isinstance(H.gens(), tuple), isinstance(H.orbits(), tuple))
print([sorted(o) for o in H.orbits()], [s in H for s in ('(3,5)(4,6)', '(1,6,5,3,4)', '(1,6)(4,5)')])
# Inversion preserves membership and order, but changes this element.
print(PSL(2,5)('(1,2,5)(3,4,6)(1,2,5)'))
