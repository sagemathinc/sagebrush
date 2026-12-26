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
print('equality, parents, names of variables')
for M in (CuspForms(11), CuspForms(23), ModularSymbols(11), CuspForms(1, 2), ModularForms(11), CuspForms(33).new_subspace()):
    print([(m, n) for m in (1..12) for n in (1..m) if M.T(m) == M.T(n)], [(m, c) for m in (1..12) for c in (-2..12) if M.T(m) == c], [m for m in (1..12) if M.T(m) != 1])
    print(M.T(2).parent() == M.T(3).parent(), M.T(2).parent() is M.T(2).parent(), len({M.T(2).parent(), M.T(3).parent()}), M.T(2) == None, M.T(2) == 1/2)
    M.T(2); print(M.T(2.0) is M.T(2), M.T(4/2) is M.T(2))
    for v in (('u',), ['u'], '2x', ''): show(lambda: M.hecke_polynomial(1, v))
    for n in (2, 4):
        try: print(M.hecke_polynomial(n, ('u', 'v')))
        except (AttributeError, TypeError): print('one variable only')
print(CuspForms(11).T(2) == ModularForms(11).T(2), CuspForms(11).T(2) == CuspForms(Gamma0(11), 2).T(9), CuspForms(11).T(2).parent() == ModularForms(11).T(2).parent())
C = ModularSymbols(DirichletGroup(13).0^2, 2); print(C.T(2) == C.T(3), C.T(1) == 1, C.T(1) == 2, C.T(1) == C.T(2), C.T(2) == C.T(2), C.T(2) == 1, C.T(2).parent() is C.T(3).parent())
try: print(ModularSymbols(17).hecke_polynomial(1, ('u', 'v')))
except (AttributeError, TypeError): print('one variable only')
# the character of a space: a trivial one has rational values, whatever group it comes from, and equals the one given
for n in (1, 3, 7, 8, 13):
    for G in (DirichletGroup(n), DirichletGroup(n, CyclotomicField(4)), DirichletGroup(n, QQ)):
        print(n, G.base_ring(), [(c == G[0], c.parent().base_ring(), c == f(n, 4).character(), f(G[0], 4) == f(n, 4)) for f in (ModularForms, CuspForms, ModularSymbols) for c in [f(G[0], 4).character()]])
