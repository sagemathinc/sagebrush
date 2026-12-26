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
    A = NumberField(x^2-7,'a')
    B = QuadraticField(7,'b')
    C = CyclotomicField(4,'c')
    L = A.extension(x^2-11,'l')
    M = L.extension(x^2-13,'m')
    for v in [False, -5/7, None, '3/7', [7,8], float(0.2), RealField(9)(2/7), CC(3), Zmod(11)(7), x^2-7, x.parent()(3/7), AA(7).sqrt(), QQbar(I), SR(7), B.gen()+1, A.gen()-1, L.gen()-1, M.gen()+1, M(2/3)]:
        show(lambda: [v in F for F in (A,B,C,L,M)])
except Exception as err:
    print(type(err).__name__,str(err))
