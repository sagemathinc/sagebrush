# Modular forms contracts as Sage 10.10's: default q-expansion precision, the coefficient selector, rational
# coefficients, Hecke polynomials over the space's base ring (sparse coefficients, the variable in equality), equal
# spaces made apart, dimensions at every weight, and levels and weights validated.
# Not here: rows where Sagebrush differs from Sage 10.10 on purpose (Sage's answers beside ours in
# engine/py/test_modular_forms.py, check_deviations): coefficients at 7/3, 1/2 and [2.5].
def show(label, fn):
    try:
        r = fn(); print(label, '|', repr(r))
    except Exception as e:
        print(label, '| ERR', type(e).__name__, str(e)[:90])
f = Newforms(11, names='a')[0]
P = ModularSymbols(DirichletGroup(32)[12], 2, sign=-1).hecke_polynomial(2)
M = ModularSymbols(DirichletGroup(5).gen(), 3, sign=1)
rows = [
    ("f.q_expansion(None)", lambda: f.q_expansion(None)), ("f.q_expansion(prec=None).prec()", lambda: f.q_expansion(prec=None).prec()), ("f.q_expansion(0)", lambda: f.q_expansion(0)),
    ("f.coefficients(QQ(2))", lambda: f.coefficients(QQ(2))), ("f.coefficients(2)", lambda: f.coefficients(2)), ("f.coefficients(QQ(5))", lambda: f.coefficients(QQ(5))),
    ("f.coefficients(int(3))", lambda: f.coefficients(int(3))), ("f.coefficients(QQ(10))", lambda: f.coefficients(QQ(10))),
    ("f.coefficients(ZZ(0))", lambda: f.coefficients(ZZ(0))), ("f.coefficients(-1)", lambda: f.coefficients(-1)), ("f.coefficients(True)", lambda: f.coefficients(True)),
    ("f.coefficients([1,3])", lambda: f.coefficients([1, 3])), ("f.coefficients((2,3))", lambda: f.coefficients((2, 3))), ("f.coefficients(range(1,4))", lambda: f.coefficients(range(1, 4))),
    ("f.coefficients(QQ(-1))", lambda: f.coefficients(QQ(-1))),
    ("f.coefficients([0])", lambda: f.coefficients([0])), ("f.coefficients(None)", lambda: f.coefficients(None)),
    ("parent(f[2])", lambda: parent(f[2])), ("parent(f[0])", lambda: parent(f[0])), ("parent(f.coefficients(3)[0])", lambda: parent(f.coefficients(3)[0])),
    ("parent(f.coefficients([2])[0])", lambda: parent(f.coefficients([2])[0])), ("f[0]", lambda: f[0]), ("f[QQ(2)]", lambda: f[QQ(2)]), ("f[2.0]", lambda: f[2.0]), ("f[QQ(5)/2]", lambda: f[QQ(5)/2]),
    ("P", lambda: P), ("P.coefficients()", lambda: P.coefficients()), ("P.list()", lambda: P.list()), ("P.coefficients(sparse=False)", lambda: P.coefficients(sparse=False)),
    ("M.hecke_polynomial(2)", lambda: M.hecke_polynomial(2)), ("M.hecke_polynomial(2).coefficients()", lambda: M.hecke_polynomial(2).coefficients()),
    ("M T2 == M T2 y", lambda: M.hecke_polynomial(2) == M.hecke_polynomial(2, 'y')), ("M T2 == M T2", lambda: M.hecke_polynomial(2) == M.hecke_polynomial(2)),
    ("M T2 != M T2 y", lambda: M.hecke_polynomial(2) != M.hecke_polynomial(2, 'y')), ("M.hecke_polynomial(2).base_ring()", lambda: M.hecke_polynomial(2).base_ring()),
    ("P.coefficients()[0].parent()", lambda: P.coefficients()[0].parent()),
    ("MS(1,4) T2 == T2 y", lambda: ModularSymbols(1, 4).hecke_polynomial(2) == ModularSymbols(1, 4).hecke_polynomial(2, 'y')),
    ("MS(11,2) T2 == T2 y", lambda: ModularSymbols(11, 2).hecke_polynomial(2) == ModularSymbols(11, 2).hecke_polynomial(2, 'y')),
    ("MS(1,4) T2", lambda: ModularSymbols(1, 4).hecke_polynomial(2)), ("MS(1,4) T2 base_ring", lambda: ModularSymbols(1, 4).hecke_polynomial(2).base_ring()),
    ("MS(1,4) T2 parent", lambda: ModularSymbols(1, 4).hecke_polynomial(2).parent()), ("MS(11,2) T2 parent", lambda: ModularSymbols(11, 2).hecke_polynomial(2).parent()),
    ("parent(MS(1,4) T2 list[0])", lambda: parent(ModularSymbols(1, 4).hecke_polynomial(2).list()[0])),
    ("ModularSymbols(1).base_ring()(1)", lambda: ModularSymbols(1).base_ring()(1)), ("parent(ModularSymbols(1).base_ring()(1))", lambda: parent(ModularSymbols(1).base_ring()(1))),
    ("ModularSymbols(11).base_ring()(QQ(1)/2)", lambda: ModularSymbols(11).base_ring()(QQ(1)/2)), ("ModularSymbols(11).base_ring() == QQ", lambda: ModularSymbols(11).base_ring() == QQ),
    ("ModularForms(11,2).base_ring() == QQ", lambda: ModularForms(11, 2).base_ring() == QQ), ("M.base_ring()(1)", lambda: M.base_ring()(1)),
    ("DirichletGroup(5).gen()(1) - 1", lambda: DirichletGroup(5).gen()(1) - 1), ("hash(DirichletGroup(5).gen()(1) - 1)", lambda: hash(DirichletGroup(5).gen()(1) - 1)),
    ("MS(1,4) == MS(1,4)", lambda: ModularSymbols(1, 4) == ModularSymbols(1, 4)), ("MS(11,2) == MS(11,2,sign=1)", lambda: ModularSymbols(11, 2) == ModularSymbols(11, 2, sign=1)),
    ("MS(11,2) == MS(Gamma0(11),2)", lambda: ModularSymbols(11, 2) == ModularSymbols(Gamma0(11), 2)), ("MS(11,2) != MS(11,2)", lambda: ModularSymbols(11, 2) != ModularSymbols(11, 2)),
    ("hash MS(11,2)", lambda: hash(ModularSymbols(11, 2)) == hash(ModularSymbols(11, 2))), ("MS chi == MS chi", lambda: ModularSymbols(DirichletGroup(5).gen(), 3, sign=1) == ModularSymbols(DirichletGroup(5).gen(), 3, sign=1)),
    ("MS chi == MS chi^3", lambda: ModularSymbols(DirichletGroup(5).gen(), 3) == ModularSymbols(DirichletGroup(5).gen()^3, 3)), ("MS(11,2) == MS(11,2,base_ring=QQ)", lambda: ModularSymbols(11, 2) == ModularSymbols(11, 2, base_ring=QQ)),
    ("MF(11,2) == MF(11,2)", lambda: ModularForms(11, 2) == ModularForms(11, 2)), ("MF(11,2) == MF(11,4)", lambda: ModularForms(11, 2) == ModularForms(11, 4)), ("hash MF(11,2)", lambda: hash(ModularForms(11, 2)) == hash(ModularForms(11, 2))),
    ("MF chi^2 == MF chi^2", lambda: ModularForms(DirichletGroup(5).gen()^2, 2) == ModularForms(DirichletGroup(5).gen()^2, 2)), ("MF(11,2) == MF(11,2,base_ring=QQ)", lambda: ModularForms(11, 2) == ModularForms(11, 2, base_ring=QQ)),
    ("CF(11,2) == CF(11,2)", lambda: CuspForms(11, 2) == CuspForms(11, 2)), ("hash CF(11,2)", lambda: hash(CuspForms(11, 2)) == hash(CuspForms(11, 2))), ("CF(11,2) == MF(11,2).cuspidal_subspace()", lambda: CuspForms(11, 2) == ModularForms(11, 2).cuspidal_subspace()),
    ("MF(11,2) == CF(11,2)", lambda: ModularForms(11, 2) == CuspForms(11, 2)), ("CF(11,2) == CF(Gamma0(11),2)", lambda: CuspForms(11, 2) == CuspForms(Gamma0(11), 2)),
    ("E == E", lambda: ModularForms(11, 2).eisenstein_subspace() == ModularForms(11, 2).eisenstein_subspace()), ("new == new", lambda: CuspForms(11, 2).new_subspace() == CuspForms(11, 2).new_subspace()),
    ("MS(11,2) == MF(11,2)", lambda: ModularSymbols(11, 2) == ModularForms(11, 2)), ("MS(11,2) == 1", lambda: ModularSymbols(11, 2) == 1), ("MF(11,2) == 1", lambda: ModularForms(11, 2) == 1),
    ("Newforms(11)[0] == Newforms(11)[0]", lambda: Newforms(11, names='a')[0] == Newforms(11, names='a')[0]), ("Newforms(11,a)[0] == Newforms(11,b)[0]", lambda: Newforms(11, names='a')[0] == Newforms(11, names='b')[0]),
    ("Newforms(11) == Newforms(11)", lambda: Newforms(11, names='a') == Newforms(11, names='a')), ("Newforms(37)[0] == Newforms(37)[1]", lambda: Newforms(37, names='a')[0] == Newforms(37, names='a')[1]),
    ("Newforms(11)[0] == Newforms(Gamma0(11))[0]", lambda: Newforms(11, names='a')[0] == Newforms(Gamma0(11), 2, names='a')[0]), ("Newforms(11)[0] == 1", lambda: Newforms(11, names='a')[0] == 1),
    ("hash(f)", lambda: hash(f)),
    ("G0(49).dim_cusp(2^31-2)", lambda: Gamma0(49).dimension_cusp_forms(2147483646)), ("G0(1).dim_mf(0)", lambda: Gamma0(1).dimension_modular_forms(0)), ("G0(1).dim_mf(2^31)", lambda: Gamma0(1).dimension_modular_forms(2**31)),
    ("G0(1).dim_cusp(0)", lambda: Gamma0(1).dimension_cusp_forms(0)), ("G0(1).dim_mf(-2)", lambda: Gamma0(1).dimension_modular_forms(-2)), ("G0(1).dim_cusp(-2)", lambda: Gamma0(1).dimension_cusp_forms(-2)),
    ("G0(11).dim_mf(0)", lambda: Gamma0(11).dimension_modular_forms(0)), ("G0(11).dim_cusp(2^62)", lambda: Gamma0(11).dimension_cusp_forms(2**62)), ("G0(11).dim_mf(1)", lambda: Gamma0(11).dimension_modular_forms(1)),
    ("G0(11).dim_cusp(3)", lambda: Gamma0(11).dimension_cusp_forms(3)), ("G0(1).dim_eis(0)", lambda: Gamma0(1).dimension_eis(0)), ("G0(1).dim_eis(2^31)", lambda: Gamma0(1).dimension_eis(2**31)),
    ("G0(11).dim_new(0)", lambda: Gamma0(11).dimension_new_cusp_forms(0)), ("G0(11).dim_new(2^31)", lambda: Gamma0(11).dimension_new_cusp_forms(2**31)), ("G0(1).dim_mf(2.0)", lambda: Gamma0(1).dimension_modular_forms(2.0)),
    ("G0(1).dim_mf(3/2)", lambda: Gamma0(1).dimension_modular_forms(QQ(3)/2)), ("G0(1).dim_mf(-1)", lambda: Gamma0(1).dimension_modular_forms(-1)), ("G0(11).dim_eis(2^31)", lambda: Gamma0(11).dimension_eis(2**31)),
    ("G0(11).dim_mf(2^31)", lambda: Gamma0(11).dimension_modular_forms(2**31)), ("G0(49).dim_new(2^31+2)", lambda: Gamma0(49).dimension_new_cusp_forms(2**31 + 2)), ("G0(1).dim_mf(2^31+12)", lambda: Gamma0(1).dimension_modular_forms(2**31 + 12)),
    ("MF(11,1).dimension()", lambda: ModularForms(11, 1).dimension()), ("MF(11,2^31).dimension()", lambda: ModularForms(11, 2**31).dimension()),
    ("MF(chi^2,2^31).dimension()", lambda: ModularForms(DirichletGroup(5).gen()^2, 2**31).dimension()), ("MF(chi^2,2^31+1).dimension()", lambda: ModularForms(DirichletGroup(5).gen()^2, 2**31 + 1).dimension()),
    ("Gamma0(0)", lambda: Gamma0(0)), ("Gamma0(-11)", lambda: Gamma0(-11)), ("Gamma0(QQ(11))", lambda: Gamma0(QQ(11))), ("Gamma0(11.0)", lambda: Gamma0(11.0)), ("Gamma0(QQ(11)/2)", lambda: Gamma0(QQ(11)/2)),
    ("MF(1,4.5)", lambda: ModularForms(1, 4.5)), ("MF(1,4.0)", lambda: ModularForms(1, 4.0)), ("MF(1,QQ(4))", lambda: ModularForms(1, QQ(4))), ("MF(1,'4')", lambda: ModularForms(1, '4')), ("MF(1,-4)", lambda: ModularForms(1, -4)),
    ("MF(11,0)", lambda: ModularForms(11, 0)), ("MF(chi,0)", lambda: ModularForms(DirichletGroup(5).gen(), 0)), ("CF(11,0)", lambda: CuspForms(11, 0)), ("MF(0,4)", lambda: ModularForms(0, 4)), ("MF(-11,2)", lambda: ModularForms(-11, 2)),
    ("MS(1,4.5)", lambda: ModularSymbols(1, 4.5)), ("MS(1,4.0)", lambda: ModularSymbols(1, 4.0)), ("MS(0,2)", lambda: ModularSymbols(0, 2)), ("MS(-11,2)", lambda: ModularSymbols(-11, 2)), ("MS(11,1)", lambda: ModularSymbols(11, 1)),
    ("MS(11,0)", lambda: ModularSymbols(11, 0)), ("MS(11,-2)", lambda: ModularSymbols(11, -2)), ("MS(11,2,sign=2)", lambda: ModularSymbols(11, 2, sign=2)), ("CF(1,4.5)", lambda: CuspForms(1, 4.5)), ("CF(0,2)", lambda: CuspForms(0, 2)),
    ("MF(11,2.5)", lambda: ModularForms(11, 2.5)), ("Newforms(11,2.5)", lambda: Newforms(11, 2.5, names='a')), ("Newforms(0,2)", lambda: Newforms(0, 2, names='a')),
]
for label, fn in rows:
    show(label, fn)
