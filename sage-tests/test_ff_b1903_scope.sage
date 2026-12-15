# Finite-field membership, constructors and scalars stay as Sage's (Codex and ENGINE review of #12094, round 1)
def t(label, fn):
    try:
        print(label, "|", fn())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
K = GF(4, 'a'); a = K.gen()
t("None in K", lambda: None in K)
t("'0x3' in K", lambda: '0x3' in K)
t("GF(2^16)(None)", lambda: GF(2**16, 'a')(None))
t("GF(3^11)('0x3')", lambda: GF(3**11, 'a')('0x3'))
t("GF(2)[x]('x+0x3')", lambda: PolynomialRing(GF(2), 'x')('x+0x3'))
t("matrix(K, a)", lambda: matrix(K, a))
t("vector(K, a)", lambda: vector(K, a))
t("over(gen='zz')", lambda: K.over(GF(2), gen='zz', names='v'))
