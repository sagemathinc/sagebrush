# Sage 10.10. Distinguish the group on the roots from the regular action.
x = polygen(QQ, 'x')
for f in [x-3, 2*x^2-3, x^3-x/2-1/3, x^4-10*x^2+1, x^5-2, x^6-2]:
    K = NumberField(f, 'a')
    G = K.galois_group()
    print(G, G.order(), G.transitive_number(), K.is_galois())
    print(G.number_field() == K, [h(K.gen()) for h in K.automorphisms()])
    try:
        print(G.name())
    except AttributeError as e:
        print(type(e).__name__)

for K in [NumberField(x^2-5,'a'), NumberField(x^3-2,'a'), NumberField(x^3-3*x-1,'a'),
          NumberField(x^4-10*x^2+1,'a'), CyclotomicField(5), CyclotomicField(7)]:
    a = K.gen()
    G = K.galois_group()
    print(G, G.degree(), G.is_cyclic(), G.is_abelian(), G.gens())
    print(G.gen(0).as_hom())
    print([g(a+1) for g in G])
    print(K.automorphisms())
    print(G[0](a), (G.gen(0)^(-1))(G.gen(0)(a)) == G.one()(a))

# Both choices generate the same C3. On this field Sage 10.10 uses
# (1,2,3): a -> a^2-2, Sagebrush (1,3,2): a -> -a^2-a+1, its inverse.
K = NumberField(x^3+x^2-2*x-1,'a')
a = K.gen()
s = K.galois_group().gen(0)
print(s.order(), sorted([str(s(a)), str((s^2)(a))]), s(s(s(a))) == a)

K = NumberField(x^3-2,'a')
G = K.galois_group(names='t')
s, t = G.gens()
a = K.gen()
print(G.splitting_field(), (s*t)(a), s(t(a)), (t*s)(a))
print(all((g*h)(a) == g(h(a)) for g in G for h in G))
print(s.as_hom().domain() == G.splitting_field(), s.as_hom().im_gens())
for f in [x^2-5, 2*x^2-3, x^3-2, x^3+2*x^2+1, x^3-x-1, x^3-3*x-1]:
    K = NumberField(f, 'a')
    L, i = K.galois_closure('b', map=True)
    print(L, i(K.gen()), f(i(K.gen())) == 0)

for f in [x^2-1, x^3+1, (x^2-2)*(x^2-3), (x^2-5)^2, x^3-2, x^3-x-1, x^4+1, x^4-2]:
    L = f.splitting_field('s', simplify_all=False)
    print(L, sum(e for r,e in f.roots(L)))
print((x^2-2).splitting_field('b', map=True))
for f in [x^2-5, 2*x^2-3, x^2+x+1, x^2-12]:
    K = NumberField(f, 'a')
    L, i, j = K.optimized_representation()
    print(f.splitting_field('b', simplify_all=True), L, i(L.gen()), j(K.gen()), i(j(K.gen())) == K.gen())
print(QuadraticField(-1,'i').optimized_representation()[0])

for K, primes in [(NumberField(x^2-5,'a'), [3,5,11]), (NumberField(x^3-3*x-1,'a'), [3,11]),
                  (NumberField(x^4-10*x^2+1,'a'), [3]), (CyclotomicField(5), [3,5])]:
    G = K.galois_group()
    for p in primes:
        P = K.prime_above(p)
        print(p, G.decomposition_group(P).order(), G.inertia_group(P).order(), G.ramification_breaks(P))
        try:
            print(G.artin_symbol(P))
        except ValueError as e:
            print(type(e).__name__)
K = NumberField(x^2-5,'a')
for P in [11, K.ideal(5), K.ideal(3)]:
    try:
        print(K.galois_group().decomposition_group(P).order())
    except ValueError as e:
        print(type(e).__name__)

for K in [NumberField(x^3-2,'a'), NumberField(2*x^2-3,'a'), NumberField(x^4-10*x^2+1,'a'), CyclotomicField(5)]:
    print([L.degree() for L,i,j in K.subfields()])
    print([(L.polynomial(), i(L.gen())) for L,i,j in K.subfields(2)])
    L, i, j = K.subfields(K.degree())[0]
    print(i(j(K.gen())) == K.gen())
K = NumberField(x^4-10*x^2+1,'a')
G = K.galois_group()
for gens in [[], [G.gen(0)], G.gens()]:
    H = G.subgroup(gens)
    L, i = H.fixed_field()
    print(L.degree(), all(g(i(L.gen())) == i(L.gen()) for g in H))
print(QQ.gen(), QQ.gen().parent())
try:
    QQ.gen(1)
except IndexError as e:
    print(type(e).__name__)
G = NumberField(x^4-2,'a').galois_group()
print(G.degree(), G.order(), len(G.list()), G.is_transitive())
print(NumberField(x^2-5,'a').optimized_representation("t",both_maps=False))
try:
    K.galois_group(type="pari")
except TypeError as e:
    print(type(e).__name__)

# Different labellings of the same automorphisms. For x^4+1 the first
# generator sends a to -a^3 in Sage 10.10, a^3 in Sagebrush. Both sets
# of images are the four primitive eighth roots. For x^3-x-1, writing
# u=ac, r=G.one()(a), the first generator gives -2*r-u in Sage 10.10
# and r+u in Sagebrush. These are the two other roots, exchanged by the
# stabilizer of r. Check the full orbit and composition on the closure.
for f in [x^4+1, x^3-x-1]:
    K = NumberField(f,'a')
    G = K.galois_group()
    L = G.splitting_field()
    u = L.gen()
    print(sorted(set(str(g(K.gen())) for g in G)))
    print(all((g*h)(u) == g(h(u)) for g in G for h in G))

# For x^4-2, Sage 10.10 lists generators of orders [4,2,2], Sagebrush
# [2,2,2]. For x^6-2 they have orders [2,6] vs [3,2,6]. The engine
# supplies generating sets on the roots. Right translation yields the
# regular representation independently of which generating set is used.
for f in [x^4-2, x^6-2]:
    G = NumberField(f,'a').galois_group()
    print(G.degree(), G.order(), sorted(g.order() for g in G))

# beside the permutation groups' own methods: points 1..n, generators as a list, subgroups
G = NumberField(polygen(QQ)^3 - 2, "a").galois_group(names="b"); H = G.subgroup([G.gens()[0]]); C = CyclotomicField(5).galois_group()
for X in (G, H, C, C.subgroup([C.gen()^2]), C.subgroup([]), G.center()):
    print(X, X.gens(), sorted(sorted(o) for o in X.orbits()), list(X), X.order())
h = H.gens()[0]
print(G[1]*h, (G[1]*h).parent() == G, H.is_subgroup(G), G.gens()[0] in H, G[3] in H, G.one(), G[1] == h, h^-1, [g.order() for g in G], G.cycle_index())
