# Sage Tutorial, Dirichlet characters. List order and orbit order differ.
G = DirichletGroup(21)
print([(chi(8), chi(10)) for chi in G.list()])
print(G[2].galois_orbit())
chars = G.list()
orbits = G.galois_orbits()
print([len(o) for o in orbits])
print([[chars.index(chi) for chi in o] for o in orbits])
print(G.decomposition())
print(DirichletGroup(20).decomposition())
# The field can restrict the orders of the images of the unit generators.
for K in [QQ, CyclotomicField(4), CyclotomicField(8, 'b')]:
    G = DirichletGroup(20, K)
    print(G)
    print(G.order(), G.gens())
    print(G.unit_gens(), G.zeta(), G.zeta_order())
    print([chi.order() for chi in G.list()])
G = DirichletGroup(20)
print(G.unit_gens(), G.zeta(), G.zeta_order())
# Specify a primitive eighth root. A generator mod 5 has order four.
x = polygen(QQ, 'x')
K = NumberField(x**4 + 1, 'a')
a = K.gen()
G = DirichletGroup(5, K, a)
print(G)
print(G.zeta(), G.zeta_order(), G.order())
chi = G.gen()
print(chi)
print(chi.values())
print([chi(j) for j in range(5)])
print(chi(2) == a**2, chi(3) == -a**2)
print(DirichletGroup(5, K, -a**2).gen())
print(DirichletGroup(20, K).gens())
K = CyclotomicField(8, 'a')
print(DirichletGroup(5, K, K.gen()).gen().values())

# Sage 10.10. Compare both the group traversal and the individual orbit.
def check(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, str(e))

D = DirichletGroup
def indices(n):
    G = D(n)
    L = G.list()
    return [[L.index(c) for c in o] for o in G.galois_orbits()], [L.index(c) for c in G.gen().galois_orbit()]

for n in (11, 13, 25, 35, 45):
    check(n, lambda: indices(n))

K = CyclotomicField(4)
i = K.gen()
G, H = D(5), D(5, K)
A, B = D(5, K, i), D(5, K, -i)
a, b = A.gen(), B.gen()
check("product", lambda: ((a*b)(2), a(2)*b(2)))
check("negative root", lambda: ModularSymbols(b, 3, sign=1).hecke_polynomial(2))
check("groups", lambda: (G == H, H == A, G.decomposition() == [G], A == B))
check("characters", lambda: (G.gen() == H.gen(), a == ~b, a == b))
check("reuse", lambda: (D(5, K, G.zeta()).gen()(2), G.zeta() == i, G.zeta().multiplicative_order()))
x = polygen(QQ, 'x')
for N in (NumberField(x**2 + 3, 'a'), QuadraticField(-3, 'a')):
    check("sixth root", lambda: (D(7, N).zeta(), D(7, N).gen()(3)))
check("negative", lambda: len(D(-5)))
check("zero", lambda: D(0).order())
check("fraction", lambda: D(QQ(7)/2).order())

def coefficients():
    c = G.gen()
    f = ModularSymbols(c, 3).T(2).charpoly()
    return f.base_ring() == c(2).parent(), f.list()[0]*c(2) == -17, f(1 + 4*c(2)) == 0

check("coefficients", coefficients)
T = ModularSymbols(D(7)[2], 2, sign=-1).T(2)
check("variables", lambda: (T.charpoly("x") == T.charpoly("y"), T.charpoly().factor()))
F = ModularForms(Gamma1(7), 3)
check("classification", lambda: (F.is_cuspidal(), F.is_eisenstein(), F.cuspidal_subspace().dimension(), F.eisenstein_subspace().dimension()))
check("weight", lambda: Gamma1(11).dimension_cusp_forms(QQ(7)/2))
for group in (11, Gamma1(11), D(13)[2]):
    M = ModularSymbols(group, sign=-1)
    S = M.cuspidal_submodule()
    check("subspace", lambda: (M == S, S == M))
check("zero precision", lambda: len(ModularSymbols(Gamma1(13)).cuspidal_submodule().q_expansion_basis(0)))
check("index", lambda: ModularSymbols(11, sign=-1).cuspidal_submodule().hecke_polynomial(QQ(7)/2))

# Value fields, restricted images and the other sign.
check("unit powers", lambda: [chi(2**j) for j in range(4)])
check("roots", lambda: [D(5, K, z).gen()(2) for z in (1, -1, i, -i)])
check("non-root", lambda: D(5, QQ, 2).zeta_order())
check("non-root order", lambda: D(5, QQ, 2).order())
check("coercion", lambda: ModularSymbols(G.gen(), 3).base_ring()(G.gen()(2)))
check("reps", lambda: [D(21).list().index(c) for c in D(21).galois_orbits(reps_only=True)])
N = NumberField(x**2 + 3, "a")
check("field", lambda: ModularSymbols(D(7, N).gen(), 3, sign=1).hecke_polynomial(2))
check("zeta3", lambda: ModularSymbols(D(7, CyclotomicField(3)).gen(), 3, sign=1).hecke_polynomial(2))
check("orbit images", lambda: [c(3) for c in D(7, N).gen().galois_orbit()])
check("character forms", lambda: (ModularForms(D(13)[2], 2).group(), ModularForms(D(13)[2], 2).is_eisenstein()))
check("series field", lambda: CuspForms(11).q_expansion_basis(8)[0].base_ring())
check("cusp field", lambda: ModularForms(Gamma1(13), 2).cuspidal_subspace().base_ring())
check("low weight", lambda: (Gamma1(11).dimension_cusp_forms(1), ModularForms(Gamma1(11), 1).dimension()))
check("short", lambda: [list(ModularSymbols(Gamma1(13)).cuspidal_submodule().q_expansion_basis(p)) for p in (1, 2, 3)])
check("cusp signs", lambda: [ModularSymbols(Gamma1(13), sign=s).cuspidal_submodule().T(2).charpoly() for s in (-1, 1)])
check("parents", lambda: (G.base_ring() == K, G.gen()(0).parent() == K, B.base_ring() == K))
