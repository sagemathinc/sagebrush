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
    J = NumberField(x^2+3,'j')
    L = NumberField(x^3-2,'l')
    for K in (A,H,E,D,F,J,L):
        show(lambda: RIF(K(3)))
    show(lambda: RIF(i))
    show(lambda: RIF(1-2*i))
    show(lambda: RIF(J.gen()))
    show(lambda: RIF(d))
    show(lambda: RIF(w))
    show(lambda: RIF(h))
    show(lambda: RIF(a))
    show(lambda: RIF(b))
    show(lambda: RIF(c))
    show(lambda: RIF(H(0)))
    show(lambda: RIF(H(-7)))
    show(lambda: RIF(B(1/3)))
    show(lambda: RIF(L.gen()))
    show(lambda: RIF(w+w^4))
    for K in (A,H,C,D,E,F):
        show(lambda: (K(2) in RIF, K(1/2) in RIF, K(1/3) in RIF, K.gen() in RIF))
    show(lambda: [RIF.has_coerce_map_from(K) for K in (A,B,C,D,E,F,H,J,L)])
    show(lambda: RealIntervalField(127)(H(1/8)) == 1/8)
    show(lambda: RealIntervalField(20)(A(2^30+1)).lower()==RealIntervalField(20)(A(2^30+1)).upper())
    for K in (J,L,CyclotomicField(1),CyclotomicField(2),CyclotomicField(3)):
        show(lambda: (K(3) in RIF,K(1/4) in RIF))
    show(lambda: RIF(A(3),5))
    show(lambda: RIF(h,5))
    show(lambda: RIF([b,5]))
    show(lambda: RIF((a,5)))
    show(lambda: RIF(0,i))
    show(lambda: RIF.coerce(h))
    show(lambda: RIF.coerce(F(1)))
except Exception as err:
    print(type(err).__name__,str(err))
