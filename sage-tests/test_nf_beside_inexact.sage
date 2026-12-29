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
    B = QuadraticField(3,'b')
    C = QuadraticField(-1,'c')
    b,c = B.gen(),C.gen()
    show(lambda: [(b+t).parent().precision() for t in (RR(1),RealField(90)(3/8),CC(1,2))])
    show(lambda: [c+CC(2,3),CC(2,3)-c,c*CC(1,2),CC(2,3)/c])
    show(lambda: [B(9)^(1/2),b^SR(4),B(9)^(3/2)])
    show(lambda: NumberField(x^2-3,'u').gen()+RR(1))
    show(lambda: float(QQbar(I)+3))
    show(lambda: float(AA(25).sqrt()/8))
    show(lambda: [AA(16)^RR(1/4),AA(4)^float(-0.5),QQbar(9)^RR(1/2)])
    show(lambda: [round(float(AA(3)^RR(0.1)),10),round(float(AA(7)^RealField(90)(3/8)),10)])
    show(lambda: [QQbar(b)^2 == 3,QQbar(c)^2 == -1,AA(b)>1])
except Exception as err:
    print(type(err).__name__,str(err))
import sys
sys.tracebacklimit = 0
try:
    x = PolynomialRing(QQ,'x').gen()
    B = QuadraticField(3,'b')
    L = B.extension(x^2-2,'l')
    F = L.extension(x^2-11,'t')
    for P in (AA, QQbar):
        try:
            h = L.hom([P(2).sqrt()],P)
            print(h(L.gen())==P(2).sqrt(),h(L.gen(1))==P(3).sqrt())
        except Exception as err:
            print(type(err).__name__,str(err))
    for S in (L,F):
        try:
            print(sorted(tuple(1 if h(t)==t else -1 if h(t)==-t else 0 for t in S.gens()) for h in S.embeddings(S)))
        except Exception as err:
            print(type(err).__name__,str(err))
except Exception as err:
    print(type(err).__name__,str(err))
