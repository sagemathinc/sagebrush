# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    def show(f):
        try:
            print(f())
        except Exception as err:
            print(type(err).__name__)
    x = PolynomialRing(QQ,'x').gen()
    K = NumberField(3*x^2-2,'u')
    B = QuadraticField(3,'b')
    C = CyclotomicField(12,'c')
    show(lambda: [K(t) for t in (None,False,7/11,float(0.2),RealField(9)(2/7),RDF(0.6))])
    show(lambda: [K(t) for t in ([2,5],(1/3,-4),vector(QQ,[7,-2]),x^3+x+2)])
    show(lambda: K('(u+1)^2/3'))
    show(lambda: K(Zmod(11)(-3)))
    show(lambda: [B(t) for t in (sqrt(12), AA(3).sqrt()+1, QQbar(3).sqrt()-1, SR(3/7))])
    show(lambda: [C(t) for t in (CyclotomicField(6).gen(),I,[1,2,3,4,5],(7,5))])
    show(lambda: CyclotomicField(5)(CyclotomicField(10).gen()^3))
    for t in ([1,2,3], float('inf'), CC(2,3), 'other', '', '2/0', SR.var('w'), K['y'].gen()):
        show(lambda: K(t))
except Exception as err:
    print(type(err).__name__,str(err))
