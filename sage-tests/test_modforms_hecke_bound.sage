# hecke_bound of spaces of modular forms (the nine spaces of issue 2271 first), and the default precision of a new
# space's basis, as Sage 10.10's.
D = DirichletGroup
C = CuspForms
def bound(*a):
    M = ModularForms(*a)
    return [S.hecke_bound() for S in (M, M.cuspidal_subspace(), M.eisenstein_subspace())]

for chi, k in [(D(4).0, 3), (D(4).0, 5), (D(5).0^2, 2), (D(12).1, 3), (D(20).0*D(20).1, 2), (D(3).0, 3), (D(8).1, 3),
               (D(7).0, 2), (D(25).0, 2), (D(13).0^2, 4), (D(9).0^2, 2), (D(21).1^2, 3)]:
    print(chi, k, bound(chi, k))
for a in [(1, 2), (1, 12), (11,), (11, 3), (17, 4), (49,), (72, 2), (Gamma1(4), 3), (Gamma1(13), 2), (22, 1)]:
    print(a, bound(*a))

# the default precision of a new space's basis
print([ModularForms(N, k).q_expansion_basis()[0].prec() for N, k in [(1, 4), (3, 12), (4, 6), (9, 4), (12, 6), (15, 8)]],
      [C(N, k).q_expansion_basis()[0].prec() for N, k in [(5, 8), (13, 12), (37, 4)]], C(36).q_expansion_basis(None)[0].prec())
