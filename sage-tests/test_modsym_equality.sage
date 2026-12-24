# Sage 10.10. Equal characters need not define equal spaces.
def compare(A, B):
    return (A == B, B == A, A != B, B != A, len({A, B}))

h = DirichletGroup(35).decomposition()[1].gen()**2
d = DirichletGroup(7).gen()**2
a = DirichletGroup(5, CyclotomicField(4, 'i')).gen()
b = DirichletGroup(5, CyclotomicField(4, 'j')).gen()
for x, y, k in [(h, d, 4), (a, b, 3), (a, DirichletGroup(5, CyclotomicField(4, 'i')).gen(), 3)]:
    print(x == y, [compare(F(x, k), F(y, k)) for F in (ModularForms, CuspForms, ModularSymbols)])
    X, Y = ModularSymbols(x, k), ModularSymbols(y, k)
    print(compare(X.cuspidal_submodule(), Y.cuspidal_submodule()))

# Level one still refuses the ambient new subspace.
try:
    print(ModularForms(1, 12).new_subspace().dimension())
except NotImplementedError:
    print("NotImplementedError")
