# Sage 10.10: the parent of a map's image is the map's codomain. For the star involution on a subspace that is the
# subspace, so its dimension and Hecke matrices are the subspace's; sums and multiples stay in it.
from itertools import product
options = {"sagemath_basis": True} if hasattr(ModularSymbols, "_key") else {}

def symbols(M, U):
    """Symbols of M in the subspace U, from the basis of M."""
    d = U.star_involution()
    found = []
    B = list(M.basis())
    combos = [[int(i == j) - int(i == l) for i in range(len(B))] for j in range(len(B)) for l in range(-1, len(B))]
    if len(B) <= 5:
        combos += list(product(range(-1, 2), repeat=len(B)))
    for c in combos:
        x = sum(int(a)*b for a, b in zip(c, B))
        try:
            d(x)
        except TypeError:
            continue
        if x != 0:
            found.append(x)
        if len(found) == 3:
            break
    return found

for N, k, s in [(11, 2, 0), (11, 2, 1), (11, 2, -1), (37, 2, 0), (22, 2, 0), (23, 2, 0), (11, 4, 0), (14, 4, 1), (1, 12, 0), (9, 2, 0)]:
    M = ModularSymbols(N, k, s, **options)
    C = M.cuspidal_submodule(); E = M.eisenstein_submodule()
    spaces = [M, C, E, C.new_submodule(), C.old_submodule()] + sorted(C.decomposition(), key=lambda D: (D.dimension(), str(D.hecke_matrix(3).charpoly())))
    for U in spaces:
        T = U.star_involution(); d = U.boundary_map()
        xs = symbols(M, U)
        print(N, k, s, U, len(xs))
        for x in xs + [0]:
            y = T(x); P = y.parent()
            print(y, P == U, P == T.codomain(), P.dimension(), P.hecke_matrix(2).trace(), y.ambient_module() == M,
                  [z.parent() == U for z in (y + y, y - y, 2*y, -y, y/2, 0*y, T(y))], T(y) == x,
                  d(y).parent() == d.codomain() == d(x).parent(), d(T(y)) == d(x))
M = ModularSymbols(37, **options)
A, B = [D for D in M.cuspidal_submodule().decomposition()]
a, b = [D.star_involution()(symbols(M, D)[0]) for D in (A, B)]
print([z.parent() == M for z in (M.star_involution()(a), M.basis()[0] + a, a + M.basis()[0])], a.parent() == b.parent())
print([(z.parent() == D, z.parent().dimension()) for z, D in ((a, A), (b, B))])
