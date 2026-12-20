# Codex final round on #19824: spaces of equal characters over different coefficient fields are distinct (outputs from Sage 10.10)
h = DirichletGroup(35).decomposition()[1].gen()**2
d = DirichletGroup(7).gen()**2
A, B = ModularSymbols(h,4), ModularSymbols(d,4)
print((h == d, A.base_ring() == B.base_ring(), A == B, len({A,B})))
print((A.cuspidal_submodule() == B.cuspidal_submodule(), len({A.cuspidal_submodule(), B.cuspidal_submodule()})))
print((ModularForms(h,4) == ModularForms(d,4), CuspForms(h,4) == CuspForms(d,4)))
C = ModularSymbols(d,4)
print((B == C, len({B, C}), B.cuspidal_submodule() == C.cuspidal_submodule(), ModularForms(d,4) == ModularForms(d,4)))
