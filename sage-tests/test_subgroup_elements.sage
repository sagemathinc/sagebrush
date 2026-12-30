# The elements of a subgroup in its own coordinates, and conjugacy classes of
# matrix groups as sets.  Rewritten from public sources: printed answers of
# Sage 10.10.
import itertools

def first(H, n=12):
    return list(itertools.islice(iter(H), n))

for L, G in (([4], [[2]]), ([12], [[4], [6]]), ([4,6], [[1,2]]), ([4,6], [[2,0],[0,3]]), ([4,6], [[1,0],[0,1]]),
             ([9], [[3]]), ([0], [[2]]), ([0,4], [[1,0],[0,2]]), ([0,0], [[2,0],[0,3]]), ([0,4], [[0,1]]),
             ([0,4], [[3,1]]), ([4], []), ([0], [])):
    A = AbelianGroup(L); H = A.subgroup([A(v) for v in G]); l = first(H)
    print(L, G, H.gens(), H.gens_orders(), H.ngens())
    print(l, sorted(l))
    print([x.exponents() for x in l], [x.order() for x in l])
    print(all(H(x.exponents()) == x for x in l), all(x in H for x in l), all(x.parent() == H for x in l), len(l))
    k = len(H.gens_orders())
    print([H([int(i == j) for j in range(k)]) in l for i in range(k)], H([0]*k) in l, H([0]*k) == l[0])
for L, G in (([4], [[2]]), ([12], [[4], [6]]), ([4,6], [[2,0],[0,3]]), ([0,4], [[0,1]])):
    A = AbelianGroup(L); H = A.subgroup([A(v) for v in G])
    print(H.list(), H[0], H[1], H[-1], H[0:2])
A = AbelianGroup([4]); f = A.gen(0)
print([(A.subgroup(g).ngens(), A.subgroup(g).gens()) for g in ([f,f], [f^2,f], [f^2])])

G = GL(2,3); H = G.subgroup([G.gen(0)]); S = SL(2,3)
gc, hc, sc = G.conjugacy_classes(), H.conjugacy_classes(), S.conjugacy_classes()
print([(i, j) for i, c in enumerate(gc) for j, d in enumerate(gc) if c == d])
print([sorted(c.cardinality() for c, d in itertools.product(p, q) if c == d) for p, q in ((gc, hc), (gc, sc), (hc, hc))])
for M in (matrix(ZZ, [[1,1],[0,1]]), matrix(QQ, [[1,1/2],[0,1]]), matrix(ZZ, [[4,3],[0,1]]), matrix(Integers(9), [[1,1],[0,1]]),
          matrix(ZZ, [[1,1],[0,1]], sparse=True), [[1,1],[0,1]], 1, identity_matrix(ZZ, 2)):
    print([sum(M in c for c in p) for p in (gc, sc)], [c.cardinality() for c in gc if M in c], M in G)
print([sum(M in c for c in hc) for M in (1, identity_matrix(ZZ, 2), matrix(ZZ, [[4,3],[0,1]]))])
