# Hecke indices and constructor arguments of spaces of modular forms and modular symbols are validated as Sage
# 10.10's: a fraction is refused, not truncated to another operator or sign.
def show(label, fn):
    try:
        print(label, '|', fn())
    except Exception as e:
        print(label, '| ERR', type(e).__name__)
D = DirichletGroup
C = CuspForms
for X in (ModularForms(11), C(23), C(23).new_subspace(), ModularForms(11).eisenstein_subspace()):
    for n in (0, -1):
        show("matrix %s" % n, lambda: X.hecke_matrix(n))
        show("polynomial %s" % n, lambda: X.hecke_polynomial(n))
    for n in (QQ(5)/2, 2.5, 2.0, QQ(2), '2', None):
        show("T %s" % n, lambda: X.T(n))
    show("matrix QQ(3)", lambda: X.hecke_matrix(QQ(3)).list())
show("sign 1/2", lambda: ModularSymbols(11, 2, QQ(1)/2))
show("sign 1/2 with character", lambda: ModularSymbols(D(5).0^2, 2, QQ(1)/2))
show("sign 2.5", lambda: ModularSymbols(11, 2, 2.5))
show("sign None", lambda: ModularSymbols(11, 2, None).sign())
show("sign 1.0", lambda: ModularSymbols(11, 2, 1.0).sign())
for F in (ModularSymbols, ModularForms, CuspForms, Newforms):
    show("group None", lambda: F(None))
show("ring 5", lambda: ModularForms(11, 2, base_ring=5))
show("ring x", lambda: ModularForms(11, 2, base_ring='x'))
