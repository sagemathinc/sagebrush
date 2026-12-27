# Sage 10.10: embedded duals of proper Hecke submodules, the boundary map, the star involution on basis vectors, and
# modular symbols as elements. In Sage's basis, as the matrices depend on it.
options = {"sagemath_basis": True} if hasattr(ModularSymbols, "_key") else {}

def show(label, f):
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "->", type(e).__name__)

def rows(A):
    return [list(r) for r in A.rows()]

for N, k, s in [(22, 2, 0), (22, 2, 1), (33, 2, 1), (14, 4, 1), (14, 4, -1), (12, 4, 0), (28, 2, 1)]:
    M = ModularSymbols(N, k, s, **options)
    C = M.cuspidal_submodule()
    old = C.old_submodule()
    show((N, k, s, "old"), lambda: (old == C, [rows(old.dual_hecke_matrix(n)) for n in (2, 3)]))
    show((N, k, s, "old series"), lambda: old.q_expansion_cuspforms(5)(0, 0))
    if (N, k) == (14, 4):
        new = C.new_submodule()
        show((N, k, s, "new"), lambda: ([rows(new.dual_hecke_matrix(n)) for n in (2, 3)], new.q_expansion_cuspforms(6)(1, 0)))
    if (N, k, s) != (14, 4, -1):  # (zero there: a deviation)
        show((N, k, s, "Eisenstein"), lambda: rows(M.eisenstein_submodule().dual_hecke_matrix(3)))
for N, k in [(26, 2), (33, 2), (11, 4)]:
    for D in sorted(ModularSymbols(N, k, 1, **options).decomposition(), key=lambda D: (D.dimension(), str(D.hecke_matrix(3).charpoly()))):
        show((N, k, "factor", D.dimension()), lambda: rows(D.dual_hecke_matrix(2)))

for N, k, s in [(11, 2, 0), (11, 2, 1), (11, 2, -1), (12, 2, 0), (25, 2, -1), (9, 2, 1), (4, 4, 0), (12, 4, 1), (1, 12, 0)]:
    M = ModularSymbols(N, k, s, **options)
    d = M.boundary_map()
    show((N, k, s, "boundary"), lambda: (rows(d.matrix()), d.matrix().ncols(), d.matrix().rank()))
    show((N, k, s, "kernel"), lambda: (d.kernel().dimension(), d.kernel() == M.cuspidal_submodule()))
    show((N, k, s, "images"), lambda: [(x, d(x), M.star_involution()(x)) for x in M.basis()[:4]])
M = ModularSymbols(11, **options)
print(M.boundary_map())
print(M.cuspidal_submodule().boundary_map())
print(ModularSymbols(1, 12, **options).boundary_map())

x, z = M.basis()[0], M.modular_symbol([0, 0])
show("basis vector", lambda: (x == M.modular_symbol([Infinity, 0]), x.parent() == M, list(x.element()), x == M.manin_symbols_basis()[0]))
show("zero", lambda: (z.is_zero(), bool(z), z == 0, bool(x), x == 0, bool(x - x)))
e = M.modular_symbol([0, Infinity])
show("arithmetic", lambda: (e + e, e - e, 2*e, -e, e/2, x + e))
show("hash", lambda: hash(x))

# images under the boundary map, maps on subspaces, and factors with a sign in a space without
for N, k, s in [(11, 2, 0), (22, 2, 0), (1, 12, 0), (12, 4, 1), (4, 4, -1)]:
    M = ModularSymbols(N, k, s, **options)
    d = M.boundary_map(); C = M.cuspidal_submodule(); dC = C.boundary_map(); E = M.eisenstein_submodule().boundary_map()
    print(N, k, s, d.matrix().dimensions(), dC.matrix().dimensions(), d(0), dC(0), d(0).parent() == d.codomain() == dC(0).parent())
    for x in M.basis():
        y = d(x)
        print(x, y, bool(y), y.is_zero(), y == 0, y.parent() == d.codomain(), y == x, d(2*x) == 2*y, bool(y - y), x - 0, 0 - x, x + 0, (x - x) == 0, (x - x) == QQ(0), bool(0*x))
        for D in (dC, E, C.star_involution()):
            try:
                print(D(x))
            except TypeError:
                print("not in the domain")
for N, k in [(11, 2), (23, 2), (37, 2), (14, 2), (22, 2), (5, 4), (11, 4), (1, 12)]:
    M = ModularSymbols(N, k, **options)
    for D in M.cuspidal_submodule().simple_factors():
        print(N, k, D.level(), D.sign(), [D.dual_hecke_matrix(n).list() for n in (2, 3, 4, 6)], [D.q_expansion_cuspforms(6)(i, 0) for i in range(D.dimension())])
