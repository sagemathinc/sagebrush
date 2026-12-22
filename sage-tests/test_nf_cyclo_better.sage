# cyclotomic fields where Sagebrush is right and Sage 10.10 refuses or is inconsistent: every line is a
# recorded deviation (test_nf_cyclo_better.deviations.md)
def t(label, fn):
    try:
        print(label, "|", fn())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
C = CyclotomicField
z3, z4, z6, z9, z12 = [C(n).gen() for n in (3, 4, 6, 9, 12)]
v = vector(QQ, [1, 2]); z = C(5, 'z').gen()
t("D1 v*z", lambda: (v*z, (v*z).base_ring()))
t("D2 z*v", lambda: z*v)
t("D3 v/z", lambda: v/z)
t("D4 vZZ*z", lambda: vector(ZZ, [1, 2])*z)
t("D5 v*0", lambda: v*C(5, 'z')(0))
t("D6 matrix", lambda: matrix(QQ, 1, 2, [1, 2])*z)
t("D7 set", lambda: (len({z9^3, z3, z12^4, z6 - 1}), len({z4, z12^3})))
t("D8 hashes", lambda: (hash(z9^3) == hash(z3), hash(z12^3 + 1/2) == hash(z4 + 1/2)))
t("D9 conv 12->9", lambda: C(9)(z12^4))
t("D10 conv 18->12", lambda: C(12)(C(18).gen()^3))
t("D11 conv rational", lambda: C(5)(C(7)(3)))
