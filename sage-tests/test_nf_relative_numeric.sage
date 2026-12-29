# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    def show(f):
        try:
            print(f())
        except Exception as err:
            print(type(err).__name__)
    x = PolynomialRing(QQ, 'x').gen()
    A = NumberField(x^2-2, 'a', embedding=1.4)
    B = NumberField(x^2-2, 'b', embedding=-1.4)
    C = NumberField(x^3-2, 'c', embedding=1.26)
    D = NumberField(x^3-2, 'd', embedding=CC(-0.63,1.09))
    E = CyclotomicField(5,'w')
    F = QuadraticField(-1,'i')
    H = NumberField(x^2-2,'h')
    a,b,c,d,w,i,h = [K.gen() for K in (A,B,C,D,E,F,H)]
    T = A.extension(x^2-3,'t')
    t = T.gen()
    show(lambda: a+t)
    show(lambda: t+RR(1))
    show(lambda: RR(t))
    show(lambda: t==RR(1))
    show(lambda: T(1)+RR(1))
    show(lambda: t+CC(1,2))
    show(lambda: CC(t))
    show(lambda: t*RDF(2))
    show(lambda: CDF(2)*t)
    show(lambda: t==CC(2))
    show(lambda: T(1)==RR(1))
    show(lambda: T(a)+RR(2))
    show(lambda: RealField(40)(t))
    show(lambda: t+float(2))
    show(lambda: t*complex(1,2))
    show(lambda: (vector([t,1])*RR(2)).base_ring())
    show(lambda: matrix([[t,RR(1)]]).base_ring())
    show(lambda: Sequence([t,RR(1)]).universe())
    show(lambda: (T(2)*vector([RR(1)])).base_ring())
    show(lambda: (vector([T(1)])*RR(2)).base_ring())
except Exception as err:
    print(type(err).__name__,str(err))
