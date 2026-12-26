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
    for f in (2*x^2-3, -3*x^2-1, 2*x^2-4, -x^2+2, 4*x^2-6, 3*x^3-2, 2*x^2+x-2, x^2-3/2):
        for p in (x^2-5, x^2-7):
            V = NumberField([p,f], 'b,a')
            A = V.absolute_field('q')
            h,g = A.structure()
            u = V.absolute_generator()
            print(u, V.absolute_polynomial(), h(A.gen()), g(u))
            print([h(g(y)) == y for y in V.gens()], g(h(A.gen())) == A.gen())
    D = NumberField(2*x^2-3,'d')
    y = D['y'].gen()
    for p in (y^2-D.gen(),y^2-D.gen()*y-1,y^2-3):
        L = D.extension(p,'e')
        B = L.absolute_field('t')
        h,g = B.structure()
        print(L.absolute_generator(),L.absolute_polynomial(),h(B.gen()),g(L.absolute_generator()))
except Exception as err:
    print(type(err).__name__, str(err))
