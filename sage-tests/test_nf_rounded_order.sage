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
    for z in (a,b,c,A(1/3),B(-3/7)):
        show(lambda: (z==RR(z),z==RDF(z),z==RealField(100)(z)))
        show(lambda: (z in [float(z)],z in [complex(z)]))
    show(lambda: (w==CC(w),w==CDF(w)))
    show(lambda: (d==CC(d),d==CDF(d)))
    show(lambda: a<1.5)
    show(lambda: b<0.0)
    show(lambda: [a<RR(1),RR(2)>a,RR(1)<a,RR(-2)<b])
    show(lambda: [h==RR(1),H(2)==RR(2)])
    show(lambda: sorted([a,1.5,RR(1),b]))
    show(lambda: (a==RR(a),a<RR(a),a>RR(a)))
    show(lambda: RR(2).sqrt().exact_rational()^2>2)
    show(lambda: (i==CC(0,1),1+2*i==CDF(1,2)))
    for z in (a,i,d,w):
        show(lambda: (vector([z])==vector([CC(z)]),matrix([[z]])==matrix([[CC(z)]])))
        show(lambda: (vector([z])==vector([CC(z)+CC(1/2^30)]),matrix([[z]])==matrix([[CC(z)+CC(1/2^30)]])))
except Exception as err:
    print(type(err).__name__,str(err))
