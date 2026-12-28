# Roots and fractional powers of series over Zq that are refused, and those that are answered; a conversion to Qp and Zp.
# The .out file is Sagebrush's; test_series_unramified_roots_own.deviations.md says where Sage answers otherwise.
def t(n, f):
    try: r = f(); print(n, '|', ' '.join(str(r).split()))
    except Exception as e: print(n, '|', type(e).__name__)
for q, N in ((9, 4), (25, 2), (4, 1)):
    K = Zq(q, N, names='a'); z = PowerSeriesRing(K, 'z').gen(); w = LaurentSeriesRing(K, 'w').gen()
    for n, f in (('1+z', 1 + z), ('L 1+w', 1 + w), ('1+a*z+O(z^8)', 1 + K.gen()*z + O(z^8)), ('z^2+z-z', z^2 + z - z)):
        for e in (1/2, -1/2, 1/3): t('Zq(%s,%s) (%s)^(%s)' % (q, N, n, e), lambda: f^e)
        for k in (2, 3): t('Zq(%s,%s) (%s).nth_root(%s)' % (q, N, n, k), lambda: f.nth_root(k))
K = Zq(9, 4, names='a'); z = PowerSeriesRing(K, 'z', default_prec=4).gen(); g = 1 + 3*z + O(z^3)
t('(g^3)^(1/3)', lambda: (g^3)^(1/3)); t('(1+81*z+O(z^3))^(1/9)', lambda: (1 + 81*z + O(z^3))^(1/9)); t('z^2', lambda: ((z^2)^(1/2), (1 + z + O(z^2))^(1/2), (1 + 3*z)^(1/2)))
t('integer powers', lambda: ((1 + z)^3, (1 + z)^-1, 1/(1 + z)))
z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); t('Qq(9,4) (1+z+O(z^5))^(1/2)', lambda: (1 + z + O(z^5))^(1/2))
for n, K, B in (('Qq -> Qp', Qq(9, 4, names='a'), Qp(3, 4)), ('Zq -> Zp', Zq(9, 4, names='a'), Zp(3, 4))):
    z = PowerSeriesRing(K, 'z').gen(); w = LaurentSeriesRing(K, 'z').gen(); P = PowerSeriesRing(B, 'z'); L = LaurentSeriesRing(B, 'z')
    for m, f in (('1+z-z+O(z^4)', 1 + z - z + O(z^4)), ('z^2-z^2+O(z^5)', z^2 - z^2 + O(z^5)), ('1+z^2+z-z+O(z^6)', 1 + z^2 + z - z + O(z^6))):
        t(n + ' ' + m, lambda: (P(f), P(f).prec(), P(f)[1])); t(n + ' ' + m + ', 3', lambda: (P(f, 3), P(f, 3).prec())); t(n + ' ' + m + ', 9', lambda: (P(f, 9), P(f, 9).prec()))
    t(n + ' L', lambda: (L(1 + w - w + O(w^4)), L(1/w + w - w + O(w^4)).prec()))
z = LaurentSeriesRing(Zq(9, 3, names='a'), 'z', default_prec=6).gen(); f = 1 + z; F = PowerSeriesRing(Zp(3, 3), 'z')
t('Zq L -> Zp P f-f+O(z^4)', lambda: (F(f - f + O(z^4)), F(f - f + O(z^4)).prec()))
for n, K, B in (('Qq -> Qp', Qq(9, 4, names='a'), Qp(3, 4)), ('Zq -> Zp', Zq(9, 4, names='a'), Zp(3, 4))):
    z = PowerSeriesRing(K, 'z').gen(); w = LaurentSeriesRing(K, 'z').gen(); L = LaurentSeriesRing(B, 'z'); P = PowerSeriesRing(B, 'z')
    t(n + ' z^2-z^2', lambda: [(P(z^2 - z^2)[i], L(w^2 - w^2)[i]) for i in range(3)]); t(n + ' 1/w+w-1/w', lambda: (P(1/w + w - 1/w), L(1/w + w - 1/w)))
z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); K = z.base_ring(); t('latex', lambda: (K(0).add_bigoh(1)/(3 + O(z^3)), latex(K(0).add_bigoh(1)/(3 + O(z^3)))))
