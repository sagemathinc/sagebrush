# Sage 10.10 results for continued fractions and algebraic constructors.
import sys
sys.tracebacklimit = 0

def row(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__)

row(11, lambda: (AA(-1).sqrt(all=True, extend=False), AA(0).sqrt(all=True),
                 AA(4).sqrt(all=True, extend=False)))
row(11, lambda: AA(-1).sqrt(extend=False))
row(12, lambda: AA(2).nth_root(3/2))
row(12, lambda: QQbar(2).nth_root(3/2, all=True))

def principal_sqrt(y):
    z = QQbar(1 + y*I)
    r = z.sqrt()
    return r.real() > 0, r.imag() > 0, r*r == z
row(13, lambda: (principal_sqrt(2^-30), principal_sqrt(-2^-30)))
row(14, lambda: (QQbar(-2^-560).sqrt().real(), QQbar(-2^-560).sqrt().imag() == 2^-280))
x = QQ['x'].gen()
def huge_roots():
    f = (x-2^512)^2+2^1024
    roots = f.roots(QQbar)
    return len(roots), [m for r,m in roots], [r.real() == 2^512 for r,m in roots]
row(15, huge_roots)
row(16, lambda: (continued_fraction(AA(2).sqrt()).convergent(4),
                 continued_fraction(AA(2/3)).value()))
row(17, lambda: [continued_fraction(sqrt(2)+1/512)[i] for i in [0, 1, 4, 42]])
row(18, lambda: [continued_fraction(exp(1/3))[i] for i in [0, 4, 14, 42]])
row(19, lambda: (continued_fraction(([1],[2])).convergent(4),
                 continued_fraction(([],[2])).convergent(4),
                 str(continued_fraction(([1,2],[2,2]))),
                 AA(continued_fraction(([1],[2])).value())^2 == 2))
row(20, lambda: list(continued_fraction([1,1,2])[:2]))
row(20, lambda: continued_fraction(1/2)[:0])
row(20, lambda: continued_fraction([1,1,2]).convergent(0))
row(21, lambda: (continued_fraction(1/2).quotient(2), continued_fraction(1/2).quotient(100)))
row(21, lambda: continued_fraction(1/2)[2])
row(22, lambda: (RR('0.1234').nearby_rational(max_denominator=5),
                 RR('-0.1234').nearby_rational(max_denominator=5),
                 RR('0.1234').nearby_rational(max_error=1/10),
                 RealField(100)(1/3).nearby_rational(max_denominator=5)))
row(23, lambda: [RIF(a,b).simplest_rational() for a,b in [(1/3,1/2),(-1/2,-1/3),(-2,1),(1/2,1/2)]])
row(24, lambda: x.parent()(0).roots(AA))
row(24, lambda: x.parent()(0).roots(QQbar))

def algebraic_ring(K):
    R = PolynomialRing(K, 't')
    t, a = R.gen(), K(2).sqrt()
    return repr(R), R.base_ring() is K, ((t+a)^2)(-a) == 0, (t+a).gcd((t+a)^2) == t+a
row(25, lambda: (algebraic_ring(AA), algebraic_ring(QQbar)))
row(26, lambda: (AA.polynomial_root(x^2-2, RIF(1,2)).minpoly(),
                 AA.polynomial_root(x^2-2, RIF(-2,-1)) < 0,
                 QQbar.polynomial_root(x^2-2, RIF(1,2)).parent() is QQbar))
row(26, lambda: AA.polynomial_root(x^2-2, RIF(-2,2)).minpoly())
row(26, lambda: AA.polynomial_root((x^2-2)^2, RIF(1,2), multiplicity=2).minpoly())
row(26, lambda: AA.polynomial_root((x^2-2)^2, RIF(1,2)).minpoly())
row(27, lambda: (QQbar.zeta(4), QQbar.zeta(8)^4 == -1, AA.zeta(2), QQbar.zeta()))
row(27, lambda: AA.zeta(3))
row(28, lambda: (QQbar(QuadraticField(2,'a').gen()).minpoly(),
                 QQbar(QuadraticField(2,'a').gen()) > 0,
                 QQbar(QuadraticField(2,'a',embedding=-1.4).gen()) < 0,
                 QQbar(QuadraticField(-1,'b').gen()) == I,
                 QQbar(QuadraticField(2,'a')(3/5))))
row(28, lambda: QQbar(QuadraticField(2,'a',embedding=False).gen()))
row(29, lambda: (QQbar(cos(pi/7)).minpoly(), QQbar(cos(2*pi/7)).minpoly(),
                 AA(sin(pi/7)) > 0))
row(30, lambda: (AA((-8)^(1/3)), AA((-8)^(2/3)), AA((-8)^(-1/3))))
row(31, lambda: QQbar(I).ceil())
row(31, lambda: (hasattr(QQbar(1), 'ceil'), AA(3/2).ceil()))
row(32, lambda: (QQ(AA(1/2)), QQ(QQbar(1/2))))
row(32, lambda: QQ(AA(2).sqrt()))
row(33, lambda: (continued_fraction(continued_fraction(sqrt(2))).convergent(4),
                 continued_fraction(continued_fraction(1/2)).value()))
row(34, lambda: (AA(0)^(-1/3), QQbar(0)^(-1/2)))
row(34, lambda: AA(0)^(-1))
