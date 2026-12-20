# Sage 10.10. Use lists for sequence entries so line wrapping is immaterial.
from sage.modular.dims import dimension_cusp_forms
from sage.databases.cremona import CremonaDatabase

def check(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, str(e))

def curves():
    table = CremonaDatabase()
    return table.curves(37), table.allcurves(37), table.allcurves(5077), table.curves(1)

check("models", curves)
check("rank", lambda: [(EllipticCurve(s).ainvs(), EllipticCurve(s).rank()) for s in ("5077a", "5077a1")])
check("j", lambda: [EllipticCurve_from_j(j) for j in (0, 1, 1728, 42)])
check("untwisted", lambda: EllipticCurve_from_j(1, minimal_twist=False))

def group_data(n):
    group = DirichletGroup(n)
    return group.unit_gens(), group.zeta(), group.zeta_order(), list(group.decomposition())

check("units", lambda: [group_data(n) for n in (1, 8, 21)])
check("roots", lambda: [(H.zeta(), H.zeta_order()) for H in DirichletGroup(35).decomposition()])
check("orbit", lambda: DirichletGroup(21).gen(1).galois_orbit())
check("conjugates", lambda: [c(2) for c in DirichletGroup(13).gen().galois_orbit()])
check("degrees", lambda: [ModularForms(Gamma0(n), 2).degree() for n in (1, 11, 37)])
check("dimensions", lambda: [dimension_cusp_forms(Gamma1(n), k) for n, k in [(4, 2), (11, 3), (15, 2), (389, 2)]])
check("level", lambda: Gamma1(0))

def gamma_symbols():
    space = ModularSymbols(Gamma1(11))
    poly = space.T(2).charpoly("t")
    return space, poly, poly.factor()

def cusps(n=11):
    return ModularSymbols(Gamma1(n)).cuspidal_submodule()

def with_character(power=2):
    return ModularSymbols(DirichletGroup(13).gen() ** power).cuspidal_submodule()

check("Gamma1", gamma_symbols)
check("signs", lambda: [ModularSymbols(Gamma1(11), 2, s).dimension() for s in (-1, 1)])
check("bad prime", lambda: ModularSymbols(Gamma1(8)).T(2).charpoly())
check("matrix", lambda: cusps().T(2).matrix())
check("basis", lambda: list(cusps().q_expansion_basis(10)))
check("short", lambda: [list(ModularSymbols(37).cuspidal_submodule().q_expansion_basis(i)) for i in (1, 2, 4)])
check("precision", lambda: cusps().q_expansion_basis(0))
check("empty", lambda: list(cusps(8).q_expansion_basis(7)))
check("empty signs", lambda: [list(ModularSymbols(Gamma1(8), 2, s).cuspidal_submodule().q_expansion_basis(7))
                              for s in (-1, 1)])
check("character", with_character)
check("factor", lambda: with_character().T(2).charpoly().factor())
check("character basis", lambda: list(with_character().q_expansion_basis(16)))
check("conjugate basis", lambda: list(with_character(10).q_expansion_basis()))
