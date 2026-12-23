# New subspaces (also with a character) and p-new subspaces, and when subspaces are equal, as Sage 10.10's. The
# deliberate differences are in engine/py/test_modular_forms.py, check_deviations.
def show(label, fn):
    try:
        print(label, '|', fn())
    except Exception as e:
        print(label, '| ERR', type(e).__name__)
D = DirichletGroup
# new subspaces with a character: dimensions of M^new, S^new, E^new, and what they contain
for chi, k in [(D(3).0, 3), (D(6).0, 3), (D(9).0^2, 2), (D(9).0, 5), (D(13).0^2, 2), (D(16).1, 3), (D(16).0, 3), (D(20).1, 3), (D(25).0^4, 2), (D(27).0^2, 4)]:
    M = ModularForms(chi, k); X = [M, M.cuspidal_subspace(), M.eisenstein_subspace()]
    print(chi, k, [S.new_subspace().dimension() for S in X], [(S.new_subspace().is_cuspidal(), S.new_subspace().is_eisenstein()) for S in X])

# p-new subspaces
for N, k in [(22, 2), (44, 2), (66, 2), (54, 4), (72, 2)]:
    print(N, k, [(p, CuspForms(N, k).new_subspace(p).dimension()) for p in prime_divisors(N)])
S = CuspForms(66)
P = S.new_subspace(2)
print(P); print(P.basis()); print(P.q_expansion_basis(9)); print(P.T(6).matrix()); print(P.hecke_polynomial(2), P.hecke_bound(), P.is_cuspidal())
for chi, k in [(D(12).0, 3), (D(20).1, 3), (D(21).0, 3), (D(18).0^2, 4)]:
    print(chi, k, [(p, CuspForms(chi, k).new_subspace(p).dimension()) for p in prime_divisors(chi.modulus())])
show("p off the level", lambda: S.new_subspace(5))
show("ambient p-new", lambda: ModularForms(22).new_subspace(11))

# subspaces are equal when they hold the same forms
C = CuspForms
print([C(11) == C(11).new_subspace(), C(11).new_subspace() == C(11), C(22) == C(22).new_subspace(), C(22).new_subspace(11) == C(22),
       C(33).new_subspace(3) == C(33).new_subspace(), P == S.new_subspace(3), P == S.new_subspace(2), C(44).new_subspace(2) == C(44)])
print([ModularForms(11) == ModularForms(11).new_subspace(), ModularForms(11) == C(11), ModularForms(9) == ModularForms(9).eisenstein_subspace()])
print(len({C(11), C(11).new_subspace()}), len({ModularForms(11), ModularForms(11).new_subspace()}))
