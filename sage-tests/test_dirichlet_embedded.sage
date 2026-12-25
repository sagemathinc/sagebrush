# Sage 10.10: characters of order 1 and 2 with values in a NumberField made
# with an embedding. It has coercions with the cyclotomic and quadratic fields
# that hold it; the field made without the embedding has none.
t = polygen(QQ)
def E(f, name, z): return NumberField(f, name, embedding=z)
F = [E(t^2 + 1, 'j', CC(0, 1)), NumberField(t^2 + 1, 'j'), NumberField(t^2 + 1, 'j', embedding=None), E(t^2 + t + 1, 'k', CC(-0.5, 0.866)), E(t^2 - 2, 'q', 1.4),
     NumberField(t^2 - 2, 'q'), E(t^3 - 2, 'c', 1.26), NumberField(t^3 - 2, 'c'), E(t^4 + t^3 + t^2 + t + 1, 'z', CC(0.309, 0.951)),
     QQ, QuadraticField(-1, 'i'), QuadraticField(2, 's')] + [CyclotomicField(m) for m in (1, 2, 3, 4, 5, 8, 12, 24)]
def quadratic(N, R): return [c for c in DirichletGroup(N, R) if c.order() == 2][0]
for N in (3, 5, 8):
    C = [quadratic(N, R) for R in F]
    print(N, all(hash(a) == hash(b) and len({a, b}) == 1 and {a: 1}[b] == 1 for a in C for b in C if a == b), all((a != b) == (not a == b) for a in C for b in C))
    for a in C:
        print("".join(str(int(a == b)) for b in C), "".join(str(int(a.parent()[0] == b.parent()[0])) for b in C))
def product(a, b):
    try:
        return str((a*b).order())
    except TypeError:
        return "-"
for a in C:
    print("".join(product(a, b) for b in C))
C = [quadratic(5, R) for R in F]
for A, k in ((CuspForms, 4), (ModularForms, 2), (ModularSymbols, 2)):
    S = [A(c, k) for c in C]
    print(A.__name__, all(a == b and not a != b and hash(a) == hash(b) for a in S for b in S), len(set(S)))
# characters of higher order, by the embedding that was given
F = [E(t^2 + 1, 'j', CC(0, 1)), E(t^2 + 1, 'j', CC(0, -1)), E(t^4 + 1, 'u', CC(-0.707, 0.707)), E(t^4 - t^2 + 1, 'w', CC(0.866, 0.5)), QuadraticField(-1, 'i'), QuadraticField(-1, 'i', embedding=CC(0, -1)), QuadraticField(-1, 'i', embedding=False), QQ[I], CyclotomicField(4), CyclotomicField(8), CyclotomicField(12)]
F3 = [E(t^2 + t + 1, 'k', CC(-0.5, 0.87)), E(t^2 + t + 1, 'k', CC(-0.5, -0.87)), E(t^2 + 3, 'w', CC(0, -1.7)), E(t^4 - t^2 + 1, 'w', CC(0.866, 0.5)), QuadraticField(-3, 's'), CyclotomicField(3), CyclotomicField(6), CyclotomicField(12)]
def show(f):
    try:
        return str(f())
    except Exception as e:
        return type(e).__name__
for N, o, L in ((5, 4, F), (7, 3, F3), (7, 6, F3)):
    for R in L:
        G = DirichletGroup(N, R)
        for S in L:
            C, D = [[c for c in DirichletGroup(N, T) if c.order() == o] for T in (R, S)]
            print([[int(c == d) for d in D] for c in C], show(lambda: C[0]*D[0]), show(lambda: G(D[0])), D[0] in G, end=" | ")
        print()
        print([[c(3) for c in o] for o in G.galois_orbits()])
for R in F[:2] + F[4:6] + F[7:9]:
    for S in F[:2] + F[4:6] + F[7:9]:
        print([int(A(c, k) == A(d, k)) for A, k in ((CuspForms, 5), (ModularSymbols, 3)) for c in DirichletGroup(5, R) if c.order() == 4 for d in DirichletGroup(5, S) if d.order() == 4], end=" ")
    print([ModularSymbols(c, 3, 1).hecke_polynomial(2) for c in DirichletGroup(5, R) if c.order() == 4])
# subfields of the complex numbers of higher degree
F = [E(t^4 - 10*t^2 + 1, 'b', 3.146), E(t^3 + t^2 - 2*t - 1, 'd', 1.247), E(t^3 + t^2 - 2*t - 1, 'd', -0.445), E(t^3 - 2, 'c', 1.26), E(t^3 - 2, 'c', CC(-0.63, 1.09)), E(t^6 - 2, 'g', 1.1225), E(t^2 - 2, 'q', AA(2).sqrt()), E(t^2 + 1, 'j', QQbar(-1).sqrt()), QuadraticField(3, 's'), QuadraticField(2, 's'), QQ, CyclotomicField(7), CyclotomicField(24), CyclotomicField(28)]
C = [quadratic(5, R) for R in F]
for a in C:
    print("".join(str(int(a == b)) for b in C), all(hash(a) == hash(b) for b in C if a == b))
# quadratic fields whose generator is a multiple of the root, and embeddings of QuadraticField
q = DirichletGroup(7, QQ).gen()
for D in (-4, -9, -12, -27, 8, 12):
    H = DirichletGroup(7, QuadraticField(D)) if D not in (-12, -27) else DirichletGroup(5, QuadraticField(D))
    p = DirichletGroup(H.modulus(), QQ).gen(); c = H.gen()
    print(D, len(set(H)), hash(c) == hash(p), c == p, p == c, c != p, {p: 1}[c], p in H, [[d(3) for d in o] for o in H.galois_orbits()], [d == c for d in DirichletGroup(H.modulus(), CyclotomicField(4)) if d.order() == 2])
    if D != -12 and D != -27:
        for A in (CuspForms, ModularForms, ModularSymbols):
            print(A(c, 3) == A(c, 3), A(c, 3) == A(p, 3), A(c, 3) != A(p, 3), hash(A(c, 3)) == hash(A(p, 3)))
c = DirichletGroup(5).gen()
for e in (True, False, None, CC(0, 1), CC(0, -1)):
    G = DirichletGroup(5, QuadraticField(-1, 'i', embedding=e))
    print(e, [d == c for d in G], [c == d for d in G], show(lambda: (c*G.gen())(2)), show(lambda: (G.gen()*c)(2)), show(lambda: DirichletGroup(5)(G.gen())(2)), show(lambda: G(c)(2)), c in G)
# from the group over ZZ
g = DirichletGroup(5,ZZ).gen()
for R in (CyclotomicField(8), QuadraticField(-1), QQ, QuadraticField(5), GF(5), NumberField(polygen(QQ)^2+1,"j"), ZZ):
    H = DirichletGroup(5,R); print(H(g)(2), g in H, H.gen() in DirichletGroup(5,ZZ), g == H.gen()); 
# groups with a given root of unity
Kp, Km, K8, C8 = E(t^2 + 1, 'j', CC(0, 1)), E(t^2 + 1, 'j', CC(0, -1)), E(t^4 + 1, 'u', CC(-0.707, 0.707)), CyclotomicField(8)
Gs = [DirichletGroup(5, R, z, o) for R, z, o in ((Kp, Kp.0, 4), (Kp, -Kp.0, 4), (Km, Km.0, 4), (K8, K8.0^2, 4), (K8, K8.0, 8), (C8, C8.0^2, 4), (C8, C8.0^3, 8))] + [DirichletGroup(5, R) for R in (Kp, Km, C8, CyclotomicField(4))]
for G in Gs:
    print([([[int(c == d) for d in H] for c in G].count([0]*4), show(lambda: [int(G.gen() == d) for d in H]), show(lambda: (G.gen()*H.gen())(2)), show(lambda: G(H.gen())(2)), H.gen() in G) for H in Gs])
# fields embedded in QQbar or AA: they have coercions with each other, not with fields embedded in CC or RR
def Q(D, name, R): return QuadraticField(D, name, embedding=R(D).sqrt())
F = [E(t^2 - 2, 'b', QQbar(2).sqrt()), E(t^2 - 2, 'b', -QQbar(2).sqrt()), Q(2, 's', QQbar), Q(2, 's', AA), E(t^2 - 2, 'q', 1.4), QuadraticField(2, 's'), Q(-1, 'i', QQbar), E(t^2 + 1, 'j', QQbar(-1).sqrt()), E(t^2 + 1, 'j', -QQbar(-1).sqrt()),
     Q(-3, 'w', QQbar), E(t^2 + t + 1, 'k', QQbar.zeta(3)), E(t^2 + 1, 'j', CC(0, 1)), QQ, CyclotomicField(4), CyclotomicField(3), CyclotomicField(24)]
for N in (5, 7, 12):
    C = [quadratic(N, R) for R in F] + [DirichletGroup(N, R)[0] for R in F]
    print(N, all(hash(a) == hash(b) for a in C for b in C if a == b), all((a != b) == (not a == b) for a in C for b in C))
    for a in C[:len(F)]:
        print("".join(str(int(a == b)) for b in C[:len(F)]), "".join(str(int(a in b.parent())) for b in C[:len(F)]), "".join(product(a, b) for b in C[:len(F)]))
    for a in C[len(F):]:
        print("".join(str(int(a == b)) for b in C[len(F):]))
