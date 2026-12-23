# Univariate polynomial APIs of the B37 audit's remaining P3 findings,
# against Sage: pseudo_quo_rem (F6); the valuation at a polynomial and
# newton_slopes (F8), with the p-adic valuation, newton_polygon and
# newton_slopes; lagrange_polynomial of the polynomial rings (F9); and
# roots(ring=...) into finite fields, ZZ, QQ, QQbar and AA (F12), over ZZ,
# QQ, GF(5), GF(9), Q(sqrt 2), and Qp(5), Zp(5), Qp(3).
# Each row: label | value | parent (a refusal: label | error type | message).
#
# Left out: parents that are known gaps of the parent model (B22): ints for
# Integers, the Infinity Ring of +Infinity (shown as infinity), the
# fraction-field quotient Sage gives a zero polynomial's pseudo-division by
# a constant (its value is shown); Python ints as arguments (an Integer in
# Sagebrush); newton_slopes(p, lengths=True) over finite fields (Sage's
# answers mix +Infinity and 0.0 by implementation accident); arguments
# Sage hands to PARI as they are (p a polynomial or a field element); and
# number-field roots in GF(p^k) (Sage's error names an implementation
# class), Zmod(5) (a field to Sagebrush, not to Sage), and AA's rational
# roots (printed as intervals by Sage).  QQbar roots are rows whose roots are
# rational or simple.
t = polygen(QQ, 't')

def show(label, fn, R=None, parent_known=True):
    try:
        v = fn()
    except Exception as e:
        print(label, '|', type(e).__name__, '|', e)
        return
    if str(v) == '+Infinity':
        p = 'infinity'
    elif isinstance(v, bool):
        p = 'bool'
    elif isinstance(v, tuple):
        p = 'tuple, all in R: %s' % all(parent(c) == R for c in v) if parent_known else 'tuple'
    elif isinstance(v, list):
        p = 'list'
    else:
        p = parent(v)
    print(label, '|', v, '|', p)

K = NumberField(t^2 - 2, 'a')
rings = [('ZZ', ZZ), ('QQ', QQ), ('GF(5)', GF(5)), ('GF(9)', GF(9, 'c')), ('Q(sqrt2)', K)]
for name, B in rings:
    R = PolynomialRing(B, 'x'); x = R.gen()
    Q = R.change_ring(QQ) if B is ZZ else R
    print('--', name)
    f = 2 + 4*x + 6*x^2
    # F6: pseudo-division
    show('f.pseudo_quo_rem(2*x+1)', lambda: f.pseudo_quo_rem(2*x + 1), R)
    show('(x^3+1).pseudo_quo_rem(2*x+1)', lambda: (x^3 + 1).pseudo_quo_rem(2*x + 1), R)
    show('(x^4+x^3).pseudo_quo_rem(3*x^2+1)', lambda: (x^4 + x^3).pseudo_quo_rem(3*x^2 + 1), R)
    show('(x^5-3*x+7).pseudo_quo_rem(5*x^2-2*x+3)', lambda: (x^5 - 3*x + 7).pseudo_quo_rem(5*x^2 - 2*x + 3), R)
    show('(2*x+1).pseudo_quo_rem(f)', lambda: (2*x + 1).pseudo_quo_rem(f), R)
    show('x.pseudo_quo_rem(2*x^3+1)', lambda: x.pseudo_quo_rem(2*x^3 + 1), Q)
    show('(x+3).pseudo_quo_rem(3*x^4+1)', lambda: (x + 3).pseudo_quo_rem(3*x^4 + 1), Q)
    show('R(0).pseudo_quo_rem(2*x+1)', lambda: R(0).pseudo_quo_rem(2*x + 1), Q)
    show('R(3).pseudo_quo_rem(2*x+1)', lambda: R(3).pseudo_quo_rem(2*x + 1), R)
    show('R(6).pseudo_quo_rem(R(4))', lambda: R(6).pseudo_quo_rem(R(4)), R, name != 'GF(9)')
    show('R(0).pseudo_quo_rem(R(2))', lambda: R(0).pseudo_quo_rem(R(2)), R, False)
    show('(3*x^3+x).pseudo_quo_rem(R(4))', lambda: (3*x^3 + x).pseudo_quo_rem(R(4)), R)
    show('(3*x^2+1).pseudo_quo_rem(2*x^2+x)', lambda: (3*x^2 + 1).pseudo_quo_rem(2*x^2 + x), R)
    show('(3*x^2+1).pseudo_quo_rem(2)', lambda: (3*x^2 + 1).pseudo_quo_rem(2), R)
    show('f.pseudo_quo_rem(R(0))', lambda: f.pseudo_quo_rem(R(0)), R)
    show('f.pseudo_quo_rem(0)', lambda: f.pseudo_quo_rem(0), R)
    if B is K:
        a = K.gen()
        show('(x^2+1).pseudo_quo_rem(a*x)', lambda: (x^2 + 1).pseudo_quo_rem(a*x), R)
        show('(a*x^3+x+1).pseudo_quo_rem((a+1)*x^2+3)', lambda: (a*x^3 + x + 1).pseudo_quo_rem((a + 1)*x^2 + 3), R)
    if B is QQ:
        show('(x^3+1).pseudo_quo_rem(x/2+1)', lambda: (x^3 + 1).pseudo_quo_rem(x/2 + 1), R)
    # F8: valuations at a polynomial
    show('((x+1)^3).valuation(x+1)', lambda: ((x + 1)^3).valuation(x + 1))
    show('((x+1)^3*x^2).valuation()', lambda: ((x + 1)^3*x^2).valuation())
    show('((x+1)^3*x^2).valuation(x)', lambda: ((x + 1)^3*x^2).valuation(x))
    show('((x+1)^3).valuation(p=x+1)', lambda: ((x + 1)^3).valuation(p=x + 1))
    show('(x^2+1).valuation(None)', lambda: (x^2 + 1).valuation(None))
    show('R(0).valuation()', lambda: R(0).valuation())
    show('R(0).valuation(x+1)', lambda: R(0).valuation(x + 1))
    show('R(0).valuation(R(0))', lambda: R(0).valuation(R(0)))
    show('R(0).valuation(R(1))', lambda: R(0).valuation(R(1)))
    show('R(6).valuation()', lambda: R(6).valuation())
    show('R(6).valuation(x)', lambda: R(6).valuation(x))
    show('R(12).valuation(R(2))', lambda: R(12).valuation(R(2)))
    show('(x+1).valuation(R(3))', lambda: (x + 1).valuation(R(3)))
    show('((x+1)^3).valuation(5)', lambda: ((x + 1)^3).valuation(5))
    show('((x+1)^3).valuation(R(5))', lambda: ((x + 1)^3).valuation(R(5)))
    show('((x+1)^3).valuation(R(1))', lambda: ((x + 1)^3).valuation(R(1)))
    show('((x+1)^3).valuation(R(-1))', lambda: ((x + 1)^3).valuation(R(-1)))
    show('((x+1)^3).valuation(R(0))', lambda: ((x + 1)^3).valuation(R(0)))
    show('((x^2+1)^2*(x+1)).valuation(x^2+1)', lambda: ((x^2 + 1)^2*(x + 1)).valuation(x^2 + 1))
    show('((2*x+2)^3).valuation(2*x+2)', lambda: ((2*x + 2)^3).valuation(2*x + 2))
    show('((x+1)^3).valuation(2*x+2)', lambda: ((x + 1)^3).valuation(2*x + 2))
    show('(4*x^2+4).valuation(2*x)', lambda: (4*x^2 + 4).valuation(2*x))
    show('(x^2+1).valuation(x+1)', lambda: (x^2 + 1).valuation(x + 1))
    show('((x-2)^5*(x+3)).valuation(x-2)', lambda: ((x - 2)^5*(x + 3)).valuation(x - 2))
    show('valuation(ZZ[x] poly)', lambda: ((x + 1)^3).valuation(polygen(ZZ, 'x') + 1))
    show('valuation(QQ[x] poly)', lambda: ((x + 1)^3).valuation(polygen(QQ, 'x') + 1))
    show('valuation(B[z] poly)', lambda: ((x + 1)^3).valuation(polygen(B, 'z') + 1))
    # F8: newton_slopes
    show('(25+5*x+x^2).newton_slopes(5)', lambda: (25 + 5*x + x^2).newton_slopes(5))
    show('(2+x^3).newton_slopes(2)', lambda: (2 + x^3).newton_slopes(2))
    show('(x^2).newton_slopes(5)', lambda: (x^2).newton_slopes(5))
    show('R(0).newton_slopes(5)', lambda: R(0).newton_slopes(5))
    show('R(7).newton_slopes(5)', lambda: R(7).newton_slopes(5))
    show('(x^4+10*x^2+25*x+3).newton_slopes(5)', lambda: (x^4 + 10*x^2 + 25*x + 3).newton_slopes(5))
    show('(25+5*x+x^2).newton_slopes(4)', lambda: (25 + 5*x + x^2).newton_slopes(4))
    show('(x^2-6*x+5).newton_slopes(5)', lambda: (x^2 - 6*x + 5).newton_slopes(5))
    show('(125+5*x^2+x^5).newton_slopes(5)', lambda: (125 + 5*x^2 + x^5).newton_slopes(5))
    show('(1+5*x^2+125*x^5).newton_slopes(5)', lambda: (1 + 5*x^2 + 125*x^5).newton_slopes(5))
    show('(x^3+5*x^2+25).newton_slopes(5)', lambda: (x^3 + 5*x^2 + 25).newton_slopes(5))
    show('(x^3+5*x).newton_slopes(5)', lambda: (x^3 + 5*x).newton_slopes(5))
    show('(x+25).newton_slopes(5)', lambda: (x + 25).newton_slopes(5))
    show('(x^4+125).newton_slopes(5)', lambda: (x^4 + 125).newton_slopes(5))
    show('(x^2+36*x+6).newton_slopes(6)', lambda: (x^2 + 36*x + 6).newton_slopes(6))
    for p in [-5, -1, 0, 1, 1/2, 2, 3]:
        show('(x^2+5).newton_slopes(%s)' % p, lambda: (x^2 + 5).newton_slopes(p))
    if name != 'GF(5)' and name != 'GF(9)':
        show('(x^2/5+1).newton_slopes(5)', lambda: (x^2/5 + 1).newton_slopes(5))
        show('(x^2/4+x/2+3).newton_slopes(2)', lambda: (x^2/4 + x/2 + 3).newton_slopes(2))
        for g in [125 + 5*x^2 + x^5, 1 + 5*x^2 + 125*x^5, x + 25, x + 1, x^3 + 5*x, x^3 + 5*x^2, x^4 + 125]:
            show('(%s).newton_slopes(5, lengths=True)' % g, lambda: g.newton_slopes(5, lengths=True))
    if B is K:
        a = K.gen()
        show('(x^2+a).newton_slopes(2)', lambda: (x^2 + a).newton_slopes(2))
        show('(x^2+3*a+3).newton_slopes(3)', lambda: (x^2 + 3*a + 3).newton_slopes(3))
        show('(x^2+3*a*x+a+5).newton_slopes(3)', lambda: (x^2 + 3*a*x + a + 5).newton_slopes(3))
        show('(x^2+5*a/3*x+a/25).newton_slopes(3)', lambda: (x^2 + 5*a/3*x + a/25).newton_slopes(3))
        show('(x^2+5*a/3*x+a/25).newton_slopes(5)', lambda: (x^2 + 5*a/3*x + a/25).newton_slopes(5))
        y = K['y'].gen()
        show('(y^2+3*a*y+a+6).newton_slopes(3)', lambda: (y^2 + 3*a*y + a + 6).newton_slopes(3))
        show('(y^2+3).newton_slopes(3, lengths=True)', lambda: (y^2 + 3).newton_slopes(3, lengths=True))
    # F9: interpolation
    show('lagrange([(0,1),(1,2)])', lambda: R.lagrange_polynomial([(0, 1), (1, 2)]))
    show('lagrange([])', lambda: R.lagrange_polynomial([]))
    show('lagrange([(2,3)])', lambda: R.lagrange_polynomial([(2, 3)]))
    show('lagrange([(0,1),(1,2),(2,7)])', lambda: R.lagrange_polynomial([(0, 1), (1, 2), (2, 7)]))
    show('lagrange([(1,2),(3,4)])', lambda: R.lagrange_polynomial([(1, 2), (3, 4)]))
    show('lagrange([(1,5),(2,-1),(4,3),(7,0)])', lambda: R.lagrange_polynomial([(1, 5), (2, -1), (4, 3), (7, 0)]))
    show('lagrange([[0,1],[1,2]])', lambda: R.lagrange_polynomial([[0, 1], [1, 2]]))
    show('lagrange(generator)', lambda: R.lagrange_polynomial(((i, i^2) for i in range(3))))
    show('lagrange(points=...)', lambda: R.lagrange_polynomial(points=[(0, 1), (1, 2)]))
    show('lagrange([(0,1,2)])', lambda: R.lagrange_polynomial([(0, 1, 2)]))
    show('lagrange([(0,)])', lambda: R.lagrange_polynomial([(0,)]))
    show('lagrange([(0,1),(0,2)])', lambda: R.lagrange_polynomial([(0, 1), (0, 2)]))
    show('lagrange([(0,1),(0,1)])', lambda: R.lagrange_polynomial([(0, 1), (0, 1)]))
    show('lagrange([(0,1),(1,2),(0,1)])', lambda: R.lagrange_polynomial([(0, 1), (1, 2), (0, 1)]))
    show('lagrange([(0,1),(3,2)])', lambda: R.lagrange_polynomial([(0, 1), (3, 2)]))
    for alg in ['divided_difference', 'neville', 'pari', 'foo']:
        show('lagrange(3 points, %s)' % alg, lambda: R.lagrange_polynomial([(0, 1), (1, 2), (2, 7)], algorithm=alg))
        show('lagrange([], %s)' % alg, lambda: R.lagrange_polynomial([], algorithm=alg))
        show('lagrange([(0,1)], %s)' % alg, lambda: R.lagrange_polynomial([(0, 1)], algorithm=alg))
        show('lagrange([(0,1),(0,2)], %s)' % alg, lambda: R.lagrange_polynomial([(0, 1), (0, 2)], algorithm=alg))
    show('lagrange(neville, positional)', lambda: R.lagrange_polynomial([(0, 1), (1, 2)], 'neville'))
    show('lagrange(neville, previous_row=[R(5)])', lambda: R.lagrange_polynomial([(0, 1), (1, 2)], algorithm='neville', previous_row=[R(5)]))
    show('lagrange(neville, previous_row long)', lambda: R.lagrange_polynomial([(0, 1)], algorithm='neville', previous_row=[1, 2, 3]))
    show('lagrange(previous_row, divided_difference)', lambda: R.lagrange_polynomial([(0, 1), (1, 2)], previous_row=[1]))
    if B is QQ or B is K:
        show('lagrange([(1/2,1),(3,1/3)])', lambda: R.lagrange_polynomial([(1/2, 1), (3, 1/3)]))
    if B is K:
        a = K.gen()
        show('lagrange([(a,1),(1,2)])', lambda: R.lagrange_polynomial([(a, 1), (1, 2)]))
        show('lagrange([(a,1),(-a,a),(0,2)])', lambda: R.lagrange_polynomial([(a, 1), (-a, a), (0, 2)]))
    if name == 'GF(9)':
        c = B.gen()
        show('lagrange([(c,1),(c+1,c),(0,2)])', lambda: R.lagrange_polynomial([(c, 1), (c + 1, c), (0, 2)]))
    # F12: roots in another ring
    if B is ZZ or B is QQ or B is K:
        h = (x - 1)^2*(2*x + 1)*(x + 3)*(x^2 - 2)
        for T in [ZZ, QQ, GF(5), GF(7), GF(2), GF(9, 'c'), GF(25, 'd'), GF(8, 'g')]:
            if B is K and T in [GF(9, 'c'), GF(25, 'd'), GF(8, 'g')]:
                continue
            show('(x^2-1).roots(ring=%s)' % T, lambda: (x^2 - 1).roots(ring=T))
            show('(x^2-1).roots(ring=%s, multiplicities=False)' % T, lambda: (x^2 - 1).roots(ring=T, multiplicities=False))
            show('(x^2+1).roots(%s)' % T, lambda: (x^2 + 1).roots(T))
            show('(x^3+x+1).roots(%s)' % T, lambda: (x^3 + x + 1).roots(T))
            show('h.roots(ring=%s)' % T, lambda: h.roots(ring=T))
            show('((x-1)^3*(x+2)).roots(ring=%s)' % T, lambda: ((x - 1)^3*(x + 2)).roots(ring=T))
            show('(x^5-x).roots(ring=%s)' % T, lambda: (x^5 - x).roots(ring=T))
            show('R(0).roots(ring=%s)' % T, lambda: R(0).roots(ring=T))
            show('R(3).roots(ring=%s)' % T, lambda: R(3).roots(ring=T))
            show('(5*x^2+5).roots(ring=%s)' % T, lambda: (5*x^2 + 5).roots(ring=T))
            if B is not ZZ:
                show('(x^2-1/5).roots(ring=%s)' % T, lambda: (x^2 - 1/5).roots(ring=T))
                show('(x^2-1/3).roots(ring=%s)' % T, lambda: (x^2 - 1/3).roots(ring=T))
        for T in [QQbar, AA]:
            if T is QQbar:
                show('(x^2-1).roots(ring=%s)' % T, lambda: (x^2 - 1).roots(ring=T))
                show('(x^2-1).roots(ring=%s, multiplicities=False)' % T, lambda: (x^2 - 1).roots(ring=T, multiplicities=False))
            show('(x^2-2).roots(ring=%s)' % T, lambda: (x^2 - 2).roots(ring=T))
            show('R(0).roots(ring=%s)' % T, lambda: R(0).roots(ring=T))
            show('R(3).roots(ring=%s)' % T, lambda: R(3).roots(ring=T))
        show('R(0).roots()', lambda: R(0).roots())
        show('R(0).roots(multiplicities=False)', lambda: R(0).roots(multiplicities=False))
        show('R(0).roots(ring=K)', lambda: R(0).roots(ring=K))
        show('h.roots()', lambda: h.roots())
        show('h.roots(ring=RR)', lambda: h.roots(ring=RR))
    if B is K:
        a = K.gen()
        for T in [ZZ, QQ, QQbar, AA, GF(5), GF(7), RR, CC, K]:
            show('(x^2+a*x+a+1).roots(ring=%s)' % T, lambda: (x^2 + a*x + a + 1).roots(ring=T))
            show('((x-a)*(x-1)).roots(ring=%s)' % T, lambda: ((x - a)*(x - 1)).roots(ring=T))
            show('(x^2-a).roots(ring=%s)' % T, lambda: (x^2 - a).roots(ring=T))
    if name == 'GF(5)':
        show('(x^2-2).roots(ring=GF(25))', lambda: (x^2 - 2).roots(ring=GF(25, 'd')))
        show('(x^2-1).roots(ring=GF(5))', lambda: (x^2 - 1).roots(ring=GF(5)))
        show('R(0).roots()', lambda: R(0).roots())
        show('R(0).roots(ring=GF(25))', lambda: R(0).roots(ring=GF(25, 'd')))
        show('R(0).factor()', lambda: R(0).factor())
    if name == 'GF(9)':
        show('R(0).roots()', lambda: R(0).roots())

# F8: p-adic polynomials
for B in [Qp(5), Zp(5), Qp(5, 10), Qp(3)]:
    P = B['y']; y = P.gen()
    print('--', B)
    f = 25 + 5*y + y^2
    h = 125 + 5*y^2 + y^5
    show('f.newton_polygon()', lambda: f.newton_polygon())
    show('f.newton_polygon().vertices()', lambda: f.newton_polygon().vertices())
    show('f.newton_slopes()', lambda: f.newton_slopes())
    show('f.newton_slopes(repetition=False)', lambda: f.newton_slopes(repetition=False))
    show('f.valuation()', lambda: f.valuation())
    for v in [5, 1, 1/2, 1/3, -1, 0]:
        show('f.valuation(%s)' % v, lambda: f.valuation(v))
    show('P(0).valuation()', lambda: P(0).valuation())
    show('P(0).valuation(5)', lambda: P(0).valuation(5))
    show('(y^3+5*y).valuation()', lambda: (y^3 + 5*y).valuation())
    show('(25*y+125).valuation()', lambda: (25*y + 125).valuation())
    show('(25*y+125).valuation(1)', lambda: (25*y + 125).valuation(1))
    show('(y^2*(y+5)).valuation()', lambda: (y^2*(y + 5)).valuation())
    show('(y-y).valuation()', lambda: (y - y).valuation())
    show('(y-y).valuation(1)', lambda: (y - y).valuation(1))
    g = y^4 + 10*y^2 + 25*y + 3
    show('g.newton_polygon()', lambda: g.newton_polygon())
    show('g.newton_slopes()', lambda: g.newton_slopes())
    show('h.newton_polygon()', lambda: h.newton_polygon())
    show('h.newton_polygon().slopes()', lambda: h.newton_polygon().slopes())
    show('h.newton_polygon().slopes(repetition=False)', lambda: h.newton_polygon().slopes(repetition=False))
    show('h.newton_polygon().vertices()', lambda: h.newton_polygon().vertices())
    show('h.newton_polygon().last_slope()', lambda: h.newton_polygon().last_slope())
    show('h.newton_polygon() == h.newton_polygon()', lambda: h.newton_polygon() == (125 + 5*y^2 + y^5).newton_polygon())
    show('h.newton_polygon() == f.newton_polygon()', lambda: h.newton_polygon() == f.newton_polygon())
    show('h.newton_polygon().parent()', lambda: repr(h.newton_polygon().parent()))
    show('h.newton_slopes()', lambda: h.newton_slopes())
    show('h.newton_slopes(False)', lambda: h.newton_slopes(False))
    show('(y^2+5*y).newton_polygon()', lambda: (y^2 + 5*y).newton_polygon())
    show('(y^2+5*y).newton_slopes()', lambda: (y^2 + 5*y).newton_slopes())
    show('y.newton_polygon()', lambda: y.newton_polygon())
    show('y.newton_slopes()', lambda: y.newton_slopes())
    show('P(5).newton_polygon()', lambda: P(5).newton_polygon())
    show('P(5).newton_slopes()', lambda: P(5).newton_slopes())
    show('P(25).newton_polygon().vertices()', lambda: P(25).newton_polygon().vertices())
    show('P(0).newton_polygon()', lambda: P(0).newton_polygon())
    show('P(0).newton_slopes()', lambda: P(0).newton_slopes())
    show('(y-y).newton_polygon()', lambda: (y - y).newton_polygon())
    show('(y^2/5+1).newton_polygon()', lambda: (y^2/5 + 1).newton_polygon())
    show('(y^2/5+1).newton_slopes()', lambda: (y^2/5 + 1).newton_slopes())
    show('(y^3+5*y^2/25+5).newton_polygon()', lambda: (y^3 + 5*y^2/25 + 5).newton_polygon())
    show('(y^3+5*y^2/25+5).newton_slopes()', lambda: (y^3 + 5*y^2/25 + 5).newton_slopes())
    show('P([25,0,1]).newton_polygon()', lambda: P([25, 0, 1]).newton_polygon())
    show('P([B(0),5,1]).valuation(1)', lambda: P([B(0), 5, 1]).valuation(1))
    show('P([B(0),1]).newton_polygon()', lambda: P([B(0), 1]).newton_polygon())
    if B.prime() == 5:
        for c in [[1, O(5^3), 1], [1, 5, O(5^3)], [O(5^3), 1], [25, O(5), 1], [125, O(5^2), 1], [125, O(5), 1],
                  [5, O(5^2), O(5^3), 1], [1, 1, O(5)], [O(5^3), 1, 1], [625, O(5^2), O(5), 1], [625, 0, O(5^3), 1],
                  [O(5^2), 1, O(5)]]:
            show('P(%s).newton_polygon()' % c, lambda: P(c).newton_polygon())
            show('P(%s).newton_slopes()' % c, lambda: P(c).newton_slopes())
            show('P(%s).valuation()' % c, lambda: P(c).valuation())
            show('P(%s).valuation(1)' % c, lambda: P(c).valuation(1))
