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
    def parts(z):
        t = complex(z)
        return (parent(z),round(t.real,11),round(t.imag,11))
    show(lambda: (a^RDF(1/2),parent(a^RDF(1/2))))
    show(lambda: parts(d^RDF(1/2)))
    show(lambda: b^RDF(1/2))
    show(lambda: parts(b^float(0.5)))
    show(lambda: parts(a^float(0.5)))
    show(lambda: parts(d^float(0.5)))
    show(lambda: parts(b^CDF(1/2)))
    show(lambda: parts(c^CDF(-1/2)))
    show(lambda: parts(i^CDF(1,1)))
    show(lambda: parts(w^CDF(2)))
    show(lambda: parts(E(2)^RDF(1/2)))
    show(lambda: parts(A(16)^RDF(3/4)))
    show(lambda: parts(A(0)^RDF(1/2)))
    show(lambda: parts((1+a)^RDF(-1/2)))
    show(lambda: parts((1+i)^complex(0.5)))
    show(lambda: parts((a+1)^CDF(0.25)))
    show(lambda: a^RDF(2))
    show(lambda: (h^RDF(0)) == H(1))
    show(lambda: h^RDF(1/2))
    show(lambda: H(3)^CDF(1/2))
    show(lambda: A(-3)^RDF(3/2))
    show(lambda: A(0)^RDF(-1/2))
    show(lambda: parts(a^CDF(0)))
    show(lambda: parts(A(0)^CDF(1,1)))
    show(lambda: parts(A(0)^CDF(0)))
except Exception as err:
    print(type(err).__name__,str(err))
