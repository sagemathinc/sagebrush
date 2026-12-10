# Sturm bounds and the default precision of q-expansion bases (audit B1357 P1 items 1-3), against Sage
def t(label, fn):
    try:
        print(label, "|", fn())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# 1: the bound of two spaces is not implemented (a max of the two was too small)
t("1 MF(3,2) with MF(4,2)", lambda: ModularForms(3,2).sturm_bound(ModularForms(4,2)))
t("1 MF(3,2) with itself", lambda: ModularForms(3,2).sturm_bound(ModularForms(3,2)))
t("1 CF(3,6) with MF(3,6)", lambda: CuspForms(3,6).sturm_bound(ModularForms(3,6)))
t("1 MF(3,2) alone", lambda: ModularForms(3,2).sturm_bound())
# 2: the default precision shows every basis row
t("2 CF(6,10) row 5 to O(q^7)", lambda: CuspForms(6,10).q_expansion_basis()[5].add_bigoh(7))
t("2 CF(6,10) default prec", lambda: [f.prec() for f in CuspForms(6,10).q_expansion_basis()])
t("2 CF(6,10) valuations", lambda: [f.valuation() for f in CuspForms(6,10).q_expansion_basis()])
for N, k in [(1,12), (11,2), (12,4), (5,8), (37,2), (30,2), (1,36), (23,2)]:
    t("2 CF(%s,%s) default prec" % (N, k), lambda: [f.prec() for f in CuspForms(N,k).q_expansion_basis()][:1])
t("2 CF(6,10) explicit 7", lambda: CuspForms(6,10).q_expansion_basis(7)[5])
# 3: weights that are not integers
for w in [QQ(9)/2, QQ(1)/2, QQ(3)/2, QQ(5)/2, 4, 2]:
    for G in [Gamma0(1), Gamma0(2), Gamma0(4), Gamma0(11), Gamma0(36)]:
        t("3 %s weight %s" % (G, w), lambda: G.sturm_bound(w))
