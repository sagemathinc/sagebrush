# Generators further out, the points a search finds as lower bounds, and what a proved rank uses
def regulators(curves):
    for a in curves:
        E = EllipticCurve(a)
        G = E.gens()
        print(a, len(G), E.rank(), RR(E.regulator_of_points(G)).n(40), all(P[0]^3 + a[0]*P[0] + a[1] == P[1]^2 for P in G))


regulators([[-1375, -21875], [-40, -256], [8, -256], [-297, -2673], [-270, -2430], [81, -972], [243, -486], [-52, -256]])
E = EllipticCurve([-1375, -21875])
print(E.rank_bounds(), E.rank(proof=True), E.analytic_rank())


# sagebrush only from here on: Sage has no descent_assumptions()
def tried(f, **kw):
    try:
        return f(**kw)
    except NotImplementedError as e:
        return "refused: " + str(e)[:75]


print(E.descent_assumptions(), E.analytic_rank(proof=True))
F = EllipticCurve([0, 1, 1, -3145717, -2148521298])
print(F.rank_bounds(), F.descent_assumptions(), F.rank(proof=True), F.descent_assumptions(), F.rank_bounds(), F.descent_assumptions())
print([(EllipticCurve(c).rank(), EllipticCurve(c).descent_assumptions()) for c in ['11a1', '37a1', '389a1']])
# the list is the last answer's, of one curve used again; a refusal leaves it alone
C = EllipticCurve('37a1')
print(C.rank_bounds(), C.descent_assumptions(), C.rank(), C.descent_assumptions())
C = EllipticCurve([-313^2, 0])
print(C.rank(proof=True), C.descent_assumptions(), tried(C.two_descent)[:7], C.descent_assumptions(), C.two_descent_by_two_isogeny(), C.descent_assumptions())
C = EllipticCurve('585f7')
print(tried(C.gens, proof=True)[:7], len(C.gens(proof=False)), C.descent_assumptions(), C.rank(), C.descent_assumptions())
# coefficients of more than 128 bits: x by x, as far as asked
C = EllipticCurve([-(10^36 + 1), 0])
print(C(-1, 10^18) in C.point_search(2), EllipticCurve([0, 0, 10^18, -10^24, 0])(0, 0) in EllipticCurve([0, 0, 10^18, -10^24, 0]).point_search(2))
print(tried(EllipticCurve([-36, 0]).gens, height_limit=0))
# exactly GRH and finite Sha are accepted: any other name refuses, however near
for name in ["GRH ", "grh", "finite Sha[2]", "GRH; finite Sha", "7 is prime (Baillie-PSW)"]:
    for curve in ([-1375, -21875], [0, 1, 1, -3145717, -2148521298]):
        E = EllipticCurve(curve)
        E.rank_bounds()
        E._two_descent["assumes"] = [name]
        print(name, "|", [tried(f, proof=p) for f in (E.rank, E.analytic_rank) for p in (True, False)], tried(E.rank))
# a search that finds too few points says so
E = EllipticCurve([-1375, -21875])
E._two_descent = dict(selmer=4, rank_bounds=(0, 2), points=[], assumes=[], uses=["GRH"], certified=True, algorithm="cubic")
print(tried(E.gens, height_limit=4), "|", tried(E.gens, height_limit=1))
E = EllipticCurve([-162, -1701])
E._two_descent = dict(selmer=2, rank_bounds=(0, 1), points=[], assumes=[], uses=["GRH"], certified=True, algorithm="cubic")
print(tried(E.gens, height_limit=5))
