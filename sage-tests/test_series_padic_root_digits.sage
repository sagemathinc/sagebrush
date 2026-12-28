# Series over Qp, Zp, Qq, Zq: the digits of roots whose order p divides, of roots with a constant known to few digits, and of roots
# written without O(z^n), at small default precisions too; conversions from Qq to Zq; the values of a series whose terms cancelled.
# The .out file is Sagebrush's; test_series_padic_root_digits.deviations.md says where Sage answers otherwise.
def t(n, f):
    try: r = f(); print(n, '|', ' '.join(str(r).split()))
    except Exception as e: print(n, '|', type(e).__name__)
def c(f, n): return [f[i] for i in range(n)]
for n, K in (('Qp(3,4)', Qp(3, 4)), ('Zp(3,4)', Zp(3, 4)), ('Qq(9,4)', Qq(9, 4, names='a')), ('Zq(9,4)', Zq(9, 4, names='a'))):
    z = PowerSeriesRing(K, 'z').gen(); w = LaurentSeriesRing(K, 'w').gen(); f = 1 + 9*z + O(z^3)
    for e in (1/3, 2/3, -1/3): t('%s (1+9*z+O(z^3))^(%s)' % (n, e), lambda: c(f^e, 3))
    t(n + ' (1+9*z+O(z^3)).nth_root(3)', lambda: c(f.nth_root(3), 3))
    t(n + ' (1+81*z+O(z^3))^(1/9)', lambda: c((1 + 81*z + O(z^3))^(1/9), 2))
    t(n + ' (1+9*w+O(w^3))^(1/3)', lambda: c((1 + 9*w + O(w^3))^(1/3), 3)); t(n + ' (w^3+9*w^4+O(w^6))^(1/3)', lambda: c((w^3 + 9*w^4 + O(w^6))^(1/3), 4))
    t(n + ' (z^6)^(1/3)', lambda: (z^6)^(1/3)); t(n + ' (z^6)^(1/2)', lambda: (z^6)^(1/2))
for n, K in (('Qp(3,2)', Qp(3, 2)), ('Qq(9,2)', Qq(9, 2, names='a')), ('Qp(3,1)', Qp(3, 1))):
    z = PowerSeriesRing(K, 'z').gen(); t(n + ' (z^6)^(1/3)', lambda: (z^6)^(1/3)); t(n + ' (1+9*z+O(z^3))^(1/3)', lambda: c((1 + 9*z + O(z^3))^(1/3), 2))
for n, K in (('Qp(2,6)', Qp(2, 6)), ('Qq(4,6)', Qq(4, 6, names='a'))):
    z = PowerSeriesRing(K, 'z').gen(); t(n + ' (1+8*z+O(z^3))^(1/2)', lambda: c((1 + 8*z + O(z^3))^(1/2), 3)); t(n + ' (1+16*z+O(z^2))^(1/4)', lambda: c((1 + 16*z + O(z^2))^(1/4), 2))
for n, K in (('Qp(3,4)', Qp(3, 4)), ('Qq(9,4)', Qq(9, 4, names='a'))):
    z = PowerSeriesRing(K, 'z').gen(); f = K(1).add_bigoh(2) + z + O(z^3); g = K(1).add_bigoh(2) + 9*z + O(z^3); h = K(1).add_bigoh(0) + z + O(z^3)
    t(n + ' (1+O(3^2)+z+O(z^3))^(1/2)', lambda: c(f^(1/2), 3)); t(n + ' (1+O(3^2)+9*z+O(z^3))^(1/3)', lambda: c(g^(1/3), 2)); t(n + ' (O(3^0)+z+O(z^3))^(1/2)', lambda: h^(1/2))
K = Qq(25, 2, names='a'); z = PowerSeriesRing(K, 'z', default_prec=14).gen(); f = 1 + K(0).add_bigoh(2)*z^2
t('Qq(25,2) (1+O(5^2)*z^2)^(1/3)', lambda: (f^(1/3)).prec()); t('Qq(25,2) its coefficients', lambda: [(f^(1/3))[i] for i in (0, 1, 2, 12)])
z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); t('Qq(9,4) (1+z-z)^(1/2)', lambda: (1 + z - z)^(1/2)); t('Qq(9,4) (1+z-z).nth_root(1)', lambda: (1 + z - z).nth_root(1))
K = Qq(9, 4, names='a'); f = PowerSeriesRing(K, 'z')([1, K(0).add_bigoh(0), K(0).add_bigoh(-1)], 3)
t('Qq -> Zq [1,O(3^0),O(3^-1)]', lambda: c(PowerSeriesRing(Zq(9, 4, names='a'), 'z')(f), 2))
z = LaurentSeriesRing(Qq(4, 1, names='a'), 'z', default_prec=6).gen(); f = (4/z + 1) - (4/z + 1)
t('Qq(4,1) f', lambda: [f[i] for i in (-1, 0, 1)]); t('Qq(4,1) f(z)', lambda: [f(z)[i] for i in (-1, 0, 1)]); t('Qq(4,1) f(z+z^2)', lambda: [f(z + z^2)[i] for i in (-1, 0, 1)])
z = PowerSeriesRing(Qq(9, 4, names='a'), 'z').gen(); t('Qq(9,4) (z^2-z^2)(z)', lambda: c((z^2 - z^2)(z), 4))
def g(f, l): return [f[i] if i < f.prec() else 'unknown' for i in l]
for n, K in (('Qp(3,4)', Qp(3, 4)), ('Qq(9,4)', Qq(9, 4, names='a'))):
    for m, S in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        z = S(K, 'z', default_prec=4).gen(); f = z^6*(1 + K(0).add_bigoh(2)*z); t('%s %s (z^6*(1+O(3^2)*z))^(1/2)' % (n, m), lambda: ((f^(1/2)).prec(), g(f^(1/2), (3, 4, 7))))
        z = S(K, 'z', default_prec=2).gen(); f = 1 + z + K(0).add_bigoh(1)*z^2; t('%s %s (1+z+O(3)*z^2).nth_root(2,4)' % (n, m), lambda: g(f.nth_root(2, 4), range(5)))
        f = 1 + K(0).add_bigoh(2)*z; t('%s %s (1+O(3^2)*z)^(1/2)' % (n, m), lambda: (f^(1/2)).prec())
K = Qq(9, 4, names='a'); B = Zq(9, 4, names='a'); z = LaurentSeriesRing(K, 'z').gen(); f = z/81 - z/81 + z^2/243 - z^2/243 + O(z^3)
for m, S in (('P', PowerSeriesRing(B, 'z')), ('L', LaurentSeriesRing(B, 'z'))): t('Qq L -> Zq %s O(3^0)*z+O(3^-1)*z^2+O(z^3)' % m, lambda: (S(f), S(f).prec(), S(f)[1], S(f)[1].parent() is B))
