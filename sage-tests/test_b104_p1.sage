# Sage 10.10 results for rounded reals, algebraic arithmetic, and root order.
import sys
sys.tracebacklimit = 0

def row(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__, str(e))

row(1, lambda: (continued_fraction(RealField(3)(7/128)).value(),
                list(continued_fraction(RR('1e-13'))),
                continued_fraction(RealField(3, rnd='RNDU')(5/12)).value(),
                continued_fraction(1e-20).value() == (1e-20).exact_rational()))
row(2, lambda: (divmod(1/1, 1e-20), divmod(1/1, RR('1e-20')), divmod(1/1, -1e-20)))
row(3, lambda: (AA(1) == RR(1), RR(1) == AA(1), QQbar(I) == CC(0,1), CC(0,1) == QQbar(I),
                ComplexField(100)(0,1) == QQbar(I), QQbar(I) != CC(0,2),
                AA(1/10) == RDF('0.1'), AA(1) != RR('NaN')))
row(3, lambda: (AA(1/3) == RealField(3)(1/3), AA(1/3) == RealField(3)(3/8),
                AA(1/3) == RealField(3, rnd='RNDD')(1/3), AA(2).sqrt() == RR(2).sqrt(),
                AA(1/3) == RDF(1/3), CDF(1/3,1/3) == QQbar(1/3+I/3),
                AA(1/3) == RealField(3)(AA(1/3)), QQbar(1/3+I/3) == CC(QQbar(1/3+I/3))))
row(4, lambda: ((AA(-1)*1).parent() is AA, (AA(-1)*1).nth_root(3) == -1,
                (1*AA(-1)).parent() is AA, (AA(-1)*QQbar(1)).parent() is QQbar))
row(5, lambda: [round(AA(q)) for q in [1/2, 3/2, 5/2, -1/2, -3/2, -5/2,
                                       1/2+2^-100, 1/2-2^-100]])
row(6, lambda: (AA(-1).nth_root(-2) == -I, AA(4).nth_root(-2), AA(0).nth_root(-3)))
row(7, lambda: (AA(-1).is_square(), AA(0).is_square(), AA(2).is_square(), QQbar(-1).is_square()))

def cube_roots():
    roots = QQbar(1).nth_root(3, all=True)
    return (len(roots), roots[0] == 1, [r^3 == 1 for r in roots],
            [int(r.imag() > 0) - int(r.imag() < 0) for r in roots])
row(8, cube_roots)
x = QQ['x'].gen()
row(9, lambda: [r < 1 for r,m in ((x-1)^2-2^-108).roots(AA)])
row(9, lambda: [r < 1 for r,m in ((x-1)^2-2*2^-108).roots(AA)])
c = continued_fraction(1/2)
row(10, lambda: (c == (0,2), (0,2) == c, c != (0,2), (0,2) != c,
                 c == continued_fraction([0,2]), c == continued_fraction(2/3)))
