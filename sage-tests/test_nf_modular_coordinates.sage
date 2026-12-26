# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def result(f):
    try:
        return str(f())
    except Exception as err:
        return type(err).__name__

try:
    x = polygen(QQ, 'x')
    G = GF(7)
    Z = Zmod(6)
    K = NumberField(x^2+5,'a')
    L = K.extension(x^2-3,'b')
    for F in (K, QuadraticField(5,'s'), NumberField(3*x^2-2,'c'), NumberField(x^3-2,'d'), L):
        for v in (vector(G,[5,6]), [G(5),G(6)], (G(5),1), vector(Z,[1,2]),
                  [Z(5),G(4)], (1,Z(-1)), [G(0),Z(0)], vector(G,[-1,0]),
                  [G(3)], [Z(1),G(4),G(2)], vector(G,[3,4,6]), (Z(3),0,G(6)),
                  vector(Z,[1,2,3,4]), G(5), Z(-2)):
            print(result(lambda: F(v)), result(lambda: v in F))
        for v in (G(5), Z(2), G(0)):
            u = F(5)
            print([result(f) for f in (lambda:u+v, lambda:v+u, lambda:u*v, lambda:v*u, lambda:u==v)])
    for v in ((G(3),G(2)), (1,Z(2)), [G(5),G(6)], [G(2)], vector(G,[3,4])):
        print(result(lambda: CyclotomicField(3)(v)))
except Exception as err:
    print(type(err).__name__, str(err))
