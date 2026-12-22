# Sage 10.10. Keep the selected sign and the new primes through restriction.
M = ModularSymbols(14).cuspidal_submodule()
print(sorted((D.sign(), D.new_submodule().sign(), D.old_submodule().sign())
             for D in M.simple_factors()))
for s in (-1, 0, 1):
    M = ModularSymbols(66, 2, s)
    A = M.cuspidal_submodule().new_submodule(3)
    B = M.new_submodule(3).cuspidal_submodule()
    print(s, A == B, len({A, B}), list(A.q_expansion_basis(6)), list(B.q_expansion_basis(6)))
G = ModularSymbols(Gamma1(11))
M = ModularSymbols(11)
print(G == M, G is M, len({M, M.star_involution().image()}))
