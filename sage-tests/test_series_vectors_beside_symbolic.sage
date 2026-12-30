# Vectors over ZZ[['q']] beside vectors over SR[['q']]: they meet in the ring where one series of each is added.
def t(n, f):
    try:
        r = f(); print(n, "|", r, "|", parent(r))
    except Exception as e: print(n, "|", type(e).__name__)
Q = SR[['q']].gen(); k = vector([0, 1 + Q]); k1 = vector(SR[['q']], [1, 2])
for A in (ZZ[['q']], QQ[['q']], LaurentSeriesRing(ZZ, 'q')):
    s = vector(A, [2, 3])
    print(A)
    t("s + k", lambda: s + k); t("k + s", lambda: k + s); t("s - k", lambda: s - k); t("k - s", lambda: k - s)
    t("s*k", lambda: s*k); t("k*s", lambda: k*s)
    t("s*(1+Q)", lambda: s*(1 + Q)); t("(1+Q)*s", lambda: (1 + Q)*s); t("s/(1+Q)", lambda: s/(1 + Q))
    s = vector(A, [1, 2])
    t("s == k1", lambda: s == k1); t("k1 == s", lambda: k1 == s); t("s != k1", lambda: bool(s != k1)); t("s == 2*k1", lambda: s == 2*k1)
s = vector(ZZ[['q']], [2, 3])
t("lengths", lambda: s + vector(SR[['q']], [1, 2, 3])); t("names", lambda: vector(ZZ[['r']], [1, 2]) + k)
