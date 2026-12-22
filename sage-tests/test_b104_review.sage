# Sage 10.10 results for the review findings of #3109: periodic continued fractions, their comparison, real
# intervals, floor and ceil in QQbar, embeddings, polynomial_root, roots over AA, and exp of an interval.
import sys
sys.tracebacklimit = 0

def row(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__)

CF = continued_fraction
x = QQ["x"].gen()
row(1, lambda: (floor(QQbar(3/2)), ceil(QQbar(3/2)), floor(QQbar(-3/2)), ceil(QQbar(2).sqrt()), floor(QQbar(I))))
row(1, lambda: QQbar(3/2).floor())
row(1, lambda: round(QQbar(3/2)))
row(2, lambda: AA.polynomial_root((x-1)^2*(x-2), RIF(0,3), multiplicity=2))
row(2, lambda: (AA.polynomial_root((x-1)^2*(x-2), RIF(0,3/2), multiplicity=2) == 1,
                AA.polynomial_root((x-1)^2*(x-2), RIF(3/2,3)) == 2))
row(2, lambda: AA.polynomial_root(x^2-2, RIF(5,6)))
row(3, lambda: (CF(([],[2])) == CF(([2],[2,2])), CF(([1],[2,3])) == CF(([1,2],[3,2])),
                CF(([1],[2,3])) == CF(([1],[2,3,2,3])), CF(([1],[2,3])) == CF(([1],[3,2])),
                CF(([1],[2])) != CF(([1,2],[2]))))
row(3, lambda: (CF(sqrt(2)) == CF(sqrt(2)), CF(sqrt(2)) == CF(AA(2).sqrt()), CF(sqrt(2)) == CF(sqrt(3)),
                CF(sqrt(2)) == CF(([1],[2])), CF(pi) == CF(pi), CF(pi) == CF(e), CF(pi) == CF(22/7), CF(pi) == CF(sqrt(2)),
                CF(([1],[2])) == CF(3/2), CF(1/2) == 1/2, CF(([1],[2])) == None))
row(3, lambda: (CF(([1],[2])) < CF(3/2), CF(([1],[2])) < CF(([1],[3])), CF(3/2) < CF(([1],[2])), CF(1/2) < CF(2/3),
                CF(sqrt(2)) < CF(sqrt(3)), CF(1/2) > CF(2/3), CF(2/3) <= CF(2/3)))
row(3, lambda: hash(CF(1/2)))
row(4, lambda: (CF(([1,2],[])).value(), CF(([1,2],[])), CF(([1,2,1],[])), CF(([1],[])).value(), CF(([1,2],[])) == CF(3/2)))
row(4, lambda: CF(([],[])))
row(4, lambda: CF(([1,0],[])))
row(4, lambda: (CF(([],[2])), CF(([1,2],[3,2])).period(), CF(([1,2],[3,2])).preperiod(), CF(([-3],[2]))))
row(4, lambda: (bool(CF(([1,2],[2,2])).value() == sqrt(2)), bool(CF(([-3],[2])).value() == sqrt(2)-4),
                bool(CF(([],[1])).value() == (1+sqrt(5))/2)))
row(5, lambda: (RealField(3)(5/8).nearby_rational(max_denominator=3), RR(-5/8).nearby_rational(max_error=1/13),
                RR(3.2).nearby_rational(max_error=0) == RR(3.2).exact_rational(), RR(3.2).nearby_rational(max_error=-1/13)))
row(6, lambda: (float(AA(2)^1024), float(-AA(2)^1024*AA(2).sqrt()), RDF(AA(2)^2000), RDF(AA(2^-1075)), float(AA(3*2^-1075))))
for e in (10, 30):
    row(7, lambda: [(r.real()>1, r.imag()>0) for r,m in (((x-1)^2+1)*((x-1-2^-e)^2+1)).roots(QQbar)])
row(8, lambda: QQbar(QuadraticField(2,"a",embedding=None).gen()) > 0)
row(8, lambda: QQbar(QuadraticField(-2,"a",embedding=False).gen()))
row(8, lambda: QQbar(NumberField(x^2-2,"a").gen()))
row(8, lambda: QuadraticField(-2,"a",embedding=1.4))
row(8, lambda: [QuadraticField(D,"a",embedding=None) for D in (2,-2,-1)])
row(8, lambda: (QuadraticField(-1,"a",embedding=-I), QuadraticField(2,"a",embedding=-AA(2).sqrt()),
                QQbar(QuadraticField(2,"a",embedding=None)(3)), QQbar(QuadraticField(-1,"a",embedding=None).gen())))
row(9, lambda: [(r^2 == 2, m) for r,m in (AA["t"].gen()^2-2).roots()])
row(9, lambda: ((AA["t"].gen()^2+1).roots(), [(r^2 == -1, m) for r,m in (AA["t"].gen()^2+1).roots(QQbar)],
                (AA["t"].gen()^2-2).roots(multiplicities=False), (AA["t"].gen()-AA(2).sqrt()).roots()))
row(10, lambda: [CF(RIF(a,b)) for a,b in ((1/2,1/2),(3,3),(-7/3,-7/3),(1/3,1/2),(3.1,3.2))])
row(10, lambda: (CF(RIF(1/2)).value(), CF(RIF(1/3)), CF(RIF(pi)), CF(RIF(pi)).value()))
row(10, lambda: CF(RIF(1,2)))
row(11, lambda: (CF(SR(RealField(80)(13/32)))[:4], CF(SR(0.1)), CF(SR(RealField(80)(1/3))), CF(SR(RDF(0.25)))))
row(12, lambda: (exp(RIF(1/3)), exp(RIF(0,1)), RIF(-3).exp(), exp(RIF(0)), RIF(exp(2))))
row(13, lambda: (QQbar(I) == CC(0,1), CC(0,1) == QQbar(I), QQbar(I) == ComplexField(100)(0,1), QQbar(I) == CDF(0,1),
                 QQbar(1/2+I/4) == CC(1/2,1/4), QQbar(I) != CC(0,2), hash(CC(1,2)) == hash(CDF(1,2))))
row(14, lambda: (AA(5/2).round(), round(AA(5/2), 0), round(AA(2).sqrt(), 2)))
a, b = QuadraticField(2,"a",embedding=-1.4).gen(), QuadraticField(2,"a",embedding=None).gen()
row(15, lambda: (a == QQbar(a), QQbar(a) == a, a != QQbar(a), a == AA(2).sqrt(), a == -AA(2).sqrt(), b == QQbar(2).sqrt(), QQbar(2).sqrt() == b,
                 a.parent()(3) == QQbar(3), QQbar(QuadraticField(8,"a").gen()/3+1)))
row(15, lambda: (QQbar(CyclotomicField(7).gen()^3), QQbar(CyclotomicField(12).gen()+1/2).minpoly(), QQbar(QQ[sqrt(2)+sqrt(3)].gen()^2)))
