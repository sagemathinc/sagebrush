# Hecke operators on modular symbols and modular forms: composite indices, the operator object, refused arguments
def show(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
print('characteristic polynomials of composite and bad indices')
for N, k, s in ((11, 2, 0), (11, 4, 0), (30, 2, 1), (37, 2, -1), (1, 12, 0), (12, 4, 1), (49, 2, 1)):
    M = ModularSymbols(N, k, s)
    for n in (1, 4, 6, 8, 9, 12, 25, 49, 60): print(N, k, s, n, M.hecke_polynomial(n))
for e in (DirichletGroup(13).0^2, DirichletGroup(5).0^2, DirichletGroup(7).0^2): print(ModularSymbols(e, 2).hecke_polynomial(1), ModularSymbols(e, 2).hecke_polynomial(3, 't'))
print('matrices on cusp forms and on all modular forms')
for N, k in ((11, 2), (33, 2), (11, 4), (1, 24), (20, 4)):
    for n in (1, 4, 6, 9, 12, 25, 33): print(N, k, n, CuspForms(N, k).hecke_matrix(n).list(), ModularForms(N, k).hecke_matrix(n).list())
print(CuspForms(33).new_subspace().hecke_matrix(12), CuspForms(66).new_subspace().hecke_polynomial(6), ModularForms(37).hecke_polynomial(6, 't'))
print('the operator')
for M in (ModularSymbols(23), CuspForms(23), ModularForms(23), CuspForms(33).new_subspace()):
    T = M.T(6); print(T, T.index(), T.parent(), T.charpoly('t'), T == M.hecke_operator(6), T is M.T(6), T == M.T(2), M.T(True) == M.T(1))
    show(lambda: hash(T))
    for n in (10/3, 5.0, '7', None): show(lambda: M.T(n))
    for n in (0, -1): show(lambda: M.hecke_polynomial(n)); show(lambda: M.hecke_matrix(n)); show(lambda: M.T(n).charpoly()); show(lambda: M.T(n).matrix())
print(CuspForms(11).hecke_matrix(2.0), CuspForms(11).hecke_matrix(2).is_immutable(), ModularForms(11).T(4).matrix().is_immutable())
print('arguments of the spaces')
c = DirichletGroup(5).0
for a in ((11, 1), (11, 1, 7), (11, 2, 2), (11, 5/2), (11, 2, 5/2), (0, 2), (0, 1), (-3, 2), (5/2, 2), (11.0, 2), ('11', 2), (None, 2), (11, 2.0, 1.0), (Gamma0(11), 2), (Gamma1(1), 4), (Gamma1(2), 2), (DirichletGroup(11)[0], 2), (c, 3), (c^2, 2, 0, QQ), (c, 3, 0, QQ), (c, 3, 0, CyclotomicField(4)), (11, 2, 0, QQ), (11, 2, 0, ZZ), (11, 2, 0, Integers(6)), (11, 2, 0, 3), (11, 2, 0, 'x'), (Gamma1(5), 2, 0, ZZ)):
    show(lambda: ModularSymbols(*a))
show(lambda: ModularForms(c, 3, QQ)); show(lambda: CuspForms(c, 3, QQ)); show(lambda: ModularForms(c, 3))
