# gcd and xgcd over Z/n, n composite: only in the default dense rings, except that the gcd with 1 is 1 everywhere;
# inverse_mod, // and % work in sparse and NTL rings too.
def s(n, f):
    try:
        v = f(); print(n, '|', v, '|', parent(v))
    except Exception as e: print(n, '|', type(e).__name__, '|', e)
for n, R in (('Z/12 sparse', PolynomialRing(Zmod(12), 'z', sparse=True)), ('Z/12 NTL', PolynomialRing(Zmod(12), 'z', implementation='NTL')), ('Z/12', Zmod(12)['z']), ('Z/9 sparse', PolynomialRing(Zmod(9), 'z', sparse=True)),
             ('Z/10^30 sparse', PolynomialRing(Zmod(10^30), 'z', sparse=True)), ('Z/7 sparse', PolynomialRing(Zmod(7), 'z', sparse=True)), ('GF(4) sparse', PolynomialRing(GF(4, 'a'), 'z', sparse=True))):
    z = R.gen(); n = n + ': '
    s(n + '(2*z + 3).gcd(0)', lambda: (2*z + 3).gcd(z - z))
    s(n + '0.gcd(z + 1)', lambda: (z - z).gcd(z + 1))
    s(n + '0.gcd(0)', lambda: (z - z).gcd(z - z))
    s(n + '(z^2 - 1).gcd(z + 1)', lambda: (z^2 - 1).gcd(z + 1))
    s(n + 'gcd(z^2 - 1, z + 1)', lambda: gcd(z^2 - 1, z + 1))
    s(n + '(z + 1).gcd(1)', lambda: (z + 1).gcd(1))
    s(n + '1.gcd(z + 1)', lambda: R(1).gcd(z + 1))
    s(n + '1.gcd(0)', lambda: R(1).gcd(R(0)))
    s(n + '(z + 1).gcd(5)', lambda: (z + 1).gcd(5))
    s(n + '(z + 1).xgcd(z)', lambda: (z + 1).xgcd(z))
    s(n + 'z.xgcd(0)', lambda: z.xgcd(z - z))
    s(n + '1.xgcd(z + 1)', lambda: R(1).xgcd(z + 1))
    s(n + '(z + 1).inverse_mod(z^2)', lambda: (z + 1).inverse_mod(z^2))
    s(n + '(z^2 - 1)//(z + 1)', lambda: (z^2 - 1)//(z + 1))
    s(n + '(z^2 - 1) % (z + 1)', lambda: (z^2 - 1) % (z + 1))
