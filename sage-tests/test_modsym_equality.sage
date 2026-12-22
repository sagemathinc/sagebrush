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

# Not here: a row where Sagebrush differs from Sage 10.10 on purpose (Sage's answers beside ours in
# engine/py/test_modular_forms.py, check_deviations): the new
# subspace at level one, which Sage refuses.
# The cache and structural comparisons must use the same field key.
M = ModularSymbols(a, 3)
for c in (a, b):
    U = ModularSymbols(c, 3, use_cache=False)
    print(M is U, compare(M, U), compare(M.cuspidal_submodule(), U.cuspidal_submodule()))

M, U = ModularSymbols(22), ModularSymbols(22, use_cache=False)
print(M is U, compare(M, U), M.boundary_space() == U.boundary_space())
print(compare(M, U.star_involution().image()))
print(compare(U.cuspidal_submodule() + U.eisenstein_submodule(), M))
print([compare(f(), g()) for f, g in [(M.cuspidal_submodule, U.cuspidal_submodule),
                                     (M.new_submodule, U.new_submodule),
                                     (M.old_submodule, U.old_submodule)]])

# Identical zero bases still require the same sign and ambient space.
D, H = ModularSymbols(14).cuspidal_submodule().simple_factors()
print(compare(D.old_submodule(), H.old_submodule()))
print(compare(ModularSymbols(11).old_submodule(), ModularSymbols(13).old_submodule()))

# Validate the requested ring even when a compatible parent is cached.
print(ModularSymbols(a, 3))
try:
    print(ModularSymbols(a, 3, base_ring=QQ))
except TypeError:
    print("TypeError")
