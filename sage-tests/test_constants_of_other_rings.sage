# A constant polynomial, a fraction, a residue or a p-adic number converts into ZZ or QQ, but a function of integers
# doesn't take it for the integer; lists with residues; exponents that are nearly integers.
def t(label, f):
    try:
        v = f()
        print(label, '->', v)
    except Exception as e:
        print(label, '->', type(e).__name__)

P.<u> = GF(7)[]
Z.<x> = ZZ[]
Q.<q> = QQ[]
A.<a> = GF(49)
M = QQ['s,t']
F2 = M.fraction_field()
F7 = P.fraction_field()

# exponents
for n in (SR(RR(1/10^14)), SR(RR('2.0000000000001')), SR(RR('1000000000000.125')), SR(RR(2)), SR(2), '0x2'):
    t('u^%s' % n, lambda: u^n)
    t('a^%s' % n, lambda: a^n)
    t('matrix^%s' % n, lambda: (matrix(GF(7), [[3]])^n).list())
g = Zmod(35).unit_group().gen(0)
for n in (None, '2', '0x2', SR(2)):
    t('unit group %s' % n, lambda: g^n)
w = WeylGroup(['A', 2]).simple_reflection(1)
t('Weyl group None', lambda: w^None)
t('Weyl group 0x2', lambda: w^'0x2')
t('GF(7)(3)^None', lambda: GF(7)(3)^None)
t('u^None', lambda: u^None)

# lists
for L in ([x, x + 7, GF(7)(0)], [x, GF(7)(0), x + 7], [GF(7)(0), x, x + 7], [6, 10, GF(7)(0)], [2, 3, GF(7)(3)], [u + 1, u, GF(7)(3)],
          [x + 1, x + 1, GF(7)(2)]):
    t('gcd %s' % L, lambda: gcd(L))
    t('lcm %s' % L, lambda: lcm(L))
    t('xgcd %s' % L, lambda: xgcd(L))
    t('gcd parent %s' % L, lambda: gcd(L).parent())

# fractional powers of constants
for R in (Z, Q):
    for c in (4, 8, 1, 0, -8):
        for e in (-1/2, -3/2, -1/3, 2/3):
            t('%s(%s)^(%s)' % (R.base_ring(), c, e), lambda: (R(c)^e, (R(c)^e).parent() is R))
t('(x^2)^(-1/2)', lambda: (x^2)^(-1/2))

# conversions
for c in (F7(3), F7(0), F7(3)/F7(2), A['x'].fraction_field()(3), GF(7)['s,t'].fraction_field()(3), Zmod(5)['x'].fraction_field()(3)):
    t('ZZ(%s)' % c, lambda: ZZ(c))
    t('ZZ[x](%s)' % c, lambda: Z(c))
for c in (F2(1/2), F2(3)/2, F2(2), F2.gen(0)/F2.gen(0), F2.gen(0)):
    for R in (ZZ, QQ, Z, Q):
        t('%s(%s)' % (R, c), lambda: R(c))
t('QQ[x](GF(49)(3))', lambda: Q(A(3)))
for K in (CyclotomicField(3), CyclotomicField(8), QuadraticField(-1), NumberField(q^3 - 2, 'c', embedding=1.26)):
    for c in (RR(1.5), RR('1.125'), RR(0.1), RR(2)):
        t('%s(%s)' % (K, c), lambda: K(SR(c)))
        t('%s in' % c, lambda: SR(c) in K)
for n in (5, 7, 8, 12, 23):
    K = CyclotomicField(n)
    t('zeta%d' % n, lambda: K(exp(2*I*pi/n)))
    t('cos %d' % n, lambda: K(cos(2*pi/n)))

# functions of integers, gcd and lcm beside another ring
t('gcd(1/2, 6)', lambda: (gcd(1/2, M(6)), gcd(1/2, M(6)).parent() is M))
t('lcm(1/2, 6)', lambda: (lcm(1/2, M(6)), lcm(1/2, M(6)).parent() is M))
t('radical(Mod(0, 6))', lambda: radical(Mod(0, 6)))
t('radical(Mod(0, 7))', lambda: radical(Mod(0, 7)))
t('euler_phi(GF(7)(3))', lambda: euler_phi(GF(7)(3)))
t('euler_phi(GF(7)(0))', lambda: euler_phi(GF(7)(0)))
t('lcm(Mod(3, 7), u + 1)', lambda: lcm(Mod(3, 7), u + 1))
t('lcm(Mod(3, 7), None)', lambda: lcm(Mod(3, 7), None))
t('xgcd(Mod(2, 6), x + 1)', lambda: xgcd(Mod(2, 6), x + 1))
