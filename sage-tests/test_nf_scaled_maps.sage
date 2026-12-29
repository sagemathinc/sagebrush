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
    for p in (2*x^2-3,2*x^2-5,2*x^2-7,3*x^2-11,2*x^2-10,3*x^3-7,-x^2+5):
        V = NumberField([p,x^2-2],'b,a')
        A = V.absolute_field('q')
        h,g = A.structure()
        u = V.absolute_generator()
        print(h(A.gen()) == u, g(u) == A.gen(), V.absolute_polynomial()(u) == 0,
              V.absolute_polynomial().degree() == V.absolute_degree())
        print([h(g(y)) == y for y in V.gens()], g(h(A.gen()+1)) == A.gen()+1)
except Exception as err:
    print(type(err).__name__, str(err))
