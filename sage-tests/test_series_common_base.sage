# The common parent of two power or Laurent series over different coefficient rings, of a series and a
# number or a polynomial, equality across parents, and f(g) over different coefficient rings.  An operand
# used to be converted into the left operand's ring whenever a conversion existed (GF(7)[[x]] into ZZ[[x]]).
B = [('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('GF7', GF(7)), ('GF25', GF(25, 'g')), ('Z10', Zmod(10)), ('Z20', Zmod(20)), ('RR', RR),
     ('RDF', RDF), ('R100', RealField(100)), ('CC', CC), ('CDF', CDF), ('K2', QuadraticField(2, 'w')), ('Qp5', Qp(5, 8)), ('Zp5', Zp(5, 8)), ('ZZa', ZZ['a'])]
NAMES = {str(R): n for n, R in B}
def name(s):
    P = s.parent()
    b = str(P.base_ring())
    return NAMES.get(b, b[:12] + '..' + b[-12:]) + ('((x))' if 'Laurent' in str(P) else '')
def tryname(f):
    try:
        v = f()
    except (TypeError, ValueError):
        return '-'
    return name(v)
def skip(a, b):
    # (an embedded number field's elements do not convert to floating point here yet)
    return 'K2' in (a, b) and (a in ('RR', 'RDF', 'R100', 'CC', 'CDF') or b in ('RR', 'RDF', 'R100', 'CC', 'CDF', 'Qp5', 'Zp5') or a in ('Qp5', 'Zp5'))
def table(title, row, col):
    print(title)
    for a, A in B:
        r = []
        for b, C in B:
            if skip(a, b) or ('ZZa' in (a, b) and ('((' in title or '[y]' in title)):
                continue
            u, v = row(A), col(C)
            r.append(tryname(lambda: u + v))
        print('  %s:' % a, ' '.join(r))
P = lambda R: PowerSeriesRing(R, 'x', default_prec=4)([1, 2], 3)
L = lambda R: LaurentSeriesRing(R, 'x', default_prec=5)([1, 3])
table('R[[x]] + S[[x]]', P, lambda R: PowerSeriesRing(R, 'x', default_prec=5)([1, 3]))
table('R[[x]] + S((x))', P, L)
table('R((x)) + S[[x]]', L, P)
table('R((x)) + S((x))', L, lambda R: LaurentSeriesRing(R, 'x', default_prec=5)([1, 2]))
table('R[[x]] + S(3)', P, lambda R: R(3))
table('R[[x]] + S[x]', P, lambda R: PolynomialRing(R, 'x').gen() if R is not ZZ['a'] else R(3))
table('R[[x]] + S[y]', P, lambda R: PolynomialRing(R, 'y').gen())
def show(label, f):
    try:
        v = f()
        print(label, '|', v, '|', v.parent() if hasattr(v, 'parent') else '')
    except Exception as e:
        print(label, '|', type(e).__name__)
Z, Q, F5, F7 = [PowerSeriesRing(R, 'x', default_prec=8) for R in (ZZ, QQ, GF(5), GF(7))]
z, q, f5, f7 = [R.gen() for R in (Z, Q, F5, F7)]
show('z + f7', lambda: z + f7)
show('-1 over ZZ + 0 over GF(2)', lambda: Z(-1) + PowerSeriesRing(GF(2), 'x')(0))
show('f7 - z', lambda: F7(-1) - Z(6))
show('z/(3 + x)', lambda: z/(3 + f7) + O(z^3))
show('(1 + z)/x in GF(7)[x]', lambda: (1 + z)/GF(7)['x'].gen())
show('x/(1 + z)', lambda: GF(7)['x'].gen()/(1 + z + O(z^3)))
show('q*GF(5)(2)', lambda: Q([1/2, 5])*GF(5)(2))
show('GF(5)(2)*q', lambda: GF(5)(2)*Q([1/2, 5]))
show('q/GF(5)(2)', lambda: Q([1/2, 5])/GF(5)(2))
show('q*GF(5)(2), 1/5', lambda: Q([1/5, 5])*GF(5)(2))
show('q + GF(5)(2)', lambda: q + GF(5)(2))
show('f7 + 1/2', lambda: f7 + 1/2)
show('(1/2)/f7', lambda: (1/2)/(1 + f7 + O(f7^3)))
show('f7/GF(5)(2)', lambda: f7/GF(5)(2))
show('f7*q', lambda: f7*q)
show('f7 + f5', lambda: f7 + f5)
show('sum', lambda: sum([f7, ZZ['x'].gen(), 3, Zmod(21)(5)]))
show('Zmod(4), Zmod(6)', lambda: PowerSeriesRing(Zmod(4), 'x').gen() + PowerSeriesRing(Zmod(6), 'x').gen() + 3)
show('Zmod(4), Zmod(9)', lambda: PowerSeriesRing(Zmod(4), 'x').gen() + PowerSeriesRing(Zmod(9), 'x').gen())
show('Qp(5), Qp(7)', lambda: PowerSeriesRing(Qp(5), 'x').gen() + PowerSeriesRing(Qp(7), 'x').gen())
show('CC100 + RR', lambda: PowerSeriesRing(ComplexField(100), 'x').gen() + RR(2))
show('RR100 + CC200', lambda: PowerSeriesRing(RealField(100), 'x').gen() + ComplexField(200)(2))
show('float', lambda: q + float(1.5))
show('complex', lambda: q + complex(1, 2))
show('None', lambda: q + None)
show('str', lambda: q + '1')
show('SR', lambda: q + SR.var('x'))
show('QQbar', lambda: q + QQbar(2).sqrt())
show('1/(1 + x)', lambda: q + 1/(1 + QQ['x'].gen()))
show('1/(1 + y)', lambda: q + 1/(1 + QQ['y'].gen()))
show('QQ[a, y]', lambda: q + QQ['a, y'].gen(0))
show('default precisions', lambda: [(a + b).parent().default_prec() for a, b in ((PowerSeriesRing(QQ, 'x', default_prec=4).gen(), PowerSeriesRing(Zp(5, 8), 'x', default_prec=7).gen()), (q, PowerSeriesRing(ZZ, 'x', default_prec=11).gen()))])
# equality: in the common parent; no common parent, or another variable, is unequal
Y = PowerSeriesRing(QQ, 'y')
E = [Z(3) == GF(7)(3), F7(3) == Z(10), q == QQ['x'].gen(), q == QQ['y'].gen(), q == Y.gen(), Q(1) == Y(1), q == LaurentSeriesRing(QQ, 'x').gen(),
     Q(1) == PowerSeriesRing(QQbar, 'x')(1), Q(1) == GF(7)(1), F7(1) == F5(1), q == 'x', Q(0) == None, Q(1) == '1', Q(1/2) == F7(4),
     PowerSeriesRing(QuadraticField(2, 'w'), 'x')(3) == PowerSeriesRing(QuadraticField(3, 'v'), 'x')(3)]
print(E)
# f(g): over the common ring of the coefficients
print('f(g)')
for a, A in B[:-1]:
    r = []
    for b, C in B[:-1]:
        if not skip(a, b):
            y = PowerSeriesRing(C, 'y', default_prec=5).gen()
            r += [tryname(lambda: PowerSeriesRing(A, 'x', default_prec=4)([1, 2, 3])(y + y^2)), tryname(lambda: P(A)(y + y^2))]
    print('  %s:' % a, ' '.join(r))
show('f7(z)', lambda: F7([1, 9])(PowerSeriesRing(ZZ, 'y')([0, 3, 7])))
# A polynomial times a series is the series' operation, not the polynomial's
for B in [GF(9, 'c'), Zp(5, 6), Qp(5, 4), Zmod(6), GF(5)]:
    p = B['t'].gen() + B(1)
    for C in [ZZ, B]:
        s = C[['t']].gen()
        s = 1 + 2*s + s^2 + s.parent()(1).add_bigoh(4)
        show('p1', lambda: p*s)
        show('p2', lambda: str((p - s).parent()))
        show('p3', lambda: B['u'].gen()*s)
show('p4', lambda: Zmod(6)['t'].gen()*GF(9, 'c')[['t']].gen())
Kt = QuadraticField(2, 'a')[['t']].gen()
show('p5', lambda: [bool(2*Kt == RR[['t']](2*RR['t'].gen())), bool(RR[['t']].gen() == 3*Kt), bool(Kt == QQ[['t']].gen())])
show('p6', lambda: str(RR[['t']](0)(0).parent()))
