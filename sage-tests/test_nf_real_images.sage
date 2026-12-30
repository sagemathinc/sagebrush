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
    for n in (5,7,8,9,11,12):
        z = CyclotomicField(n).gen()
        r = z + z^(n-1)
        show(lambda: (AA(r),parent(AA(r))))
        show(lambda: (QQbar(r).imag()==0,parent(QQbar(r))))
        show(lambda: "I" in str(QQbar(z)))
    show(lambda: QQbar(w+w^4)==AA(w+w^4))
    show(lambda: AA(2*w+2*w^4+1))
    show(lambda: QQbar(w+w^4).imag()==0)
    show(lambda: AA(i))
    show(lambda: QQbar(i))
    show(lambda: QQbar(1+i/2^400).imag()!=0)
except Exception as err:
    print(type(err).__name__,str(err))
