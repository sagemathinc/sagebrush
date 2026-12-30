# Where Sage 10.10 is provably wrong or fails (test_modforms_corrected.deviations.md
# has its output); each line ends with a check of the value printed.
from sage.modular.etaproducts import eta_poly_relations
f = CuspForms(11, 2).0; g = Newforms(11, names='a')[0]
for F in (f, g):
    print(F.coefficients(iter([3, 1, 2])), F.coefficients(iter([3, 1, 2])) == F.coefficients([3, 1, 2]))
for k, prec in [(0, 4), (12, 1), (24, 1), (24, 2), (36, 2)]:
    B = victor_miller_basis(k, prec, cusp_only=True)
    print(k, prec, list(B), len(B) == (CuspForms(1, k).dimension() if k else 0))
h = EtaProduct(4, {2: -24, 4: 24})
u = EtaProduct(8, {2: 24, 4: -24}); v = EtaProduct(8, {1: 8, 4: -8})
a = EtaProduct(10, {1: 3, 2: -1, 5: 1, 10: -3}); b = EtaProduct(10, {1: -2, 5: -6, 10: 8})
print(eta_poly_relations([h, h], 2), h.qexp(60) - h.qexp(60))
print(eta_poly_relations([h, h^2], 3), h.qexp(60)^2 - (h^2).qexp(60))
print(eta_poly_relations([u, v], 3), v.qexp(60)^2 - u.qexp(60) + 16*v.qexp(60))
print(eta_poly_relations([a, b], 4), a.qexp(60)^2*b.qexp(60) + 4*a.qexp(60)*b.qexp(60) - 1)
