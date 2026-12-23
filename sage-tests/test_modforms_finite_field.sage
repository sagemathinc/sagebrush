# Dimensions and bounds of spaces of modular forms over a finite field, as Sage 10.10's.
def show(label, fn):
    try:
        print(label, '|', fn())
    except Exception as e:
        print(label, '| ERR', type(e).__name__)
for p in (2, 5, 11):
    M = ModularForms(11, base_ring=GF(p))
    print(M, M.dimension(), M.cuspidal_subspace(), M.eisenstein_subspace().dimension(), M.sturm_bound(), M.hecke_bound(), M.base_ring(), M.group())
M = ModularForms(11, base_ring=GF(5))
print([M == ModularForms(11), M == ModularForms(11, base_ring=GF(5)), M == ModularForms(11, base_ring=GF(7)), ModularForms(Gamma1(5), base_ring=GF(5)).dimension()])
show("newforms over GF(5)", lambda: Newforms(11, base_ring=GF(5)))
show("its newforms", lambda: M.newforms())
show("its new subspace", lambda: M.new_subspace())
