# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    x = polygen(QQ)
    A = NumberField(x^2-2, 'r')
    r = A.gen()
    T = A.extension(polygen(A)^2-3, 't')
    t = T.gen()
    V = T.extension(polygen(T)^2-5, 'g')
    g = V.gen()
    for v in (0,1,-3,1/2,QQ(7),r,A(2),T(1),T(1/2),t,t/2,t^2,t*r,T(r),t+r,(t+r)/2,
              T(1/3)+t, 2*t-3*r+1, T(r)/2, V(2), V(t), V(r), g, (g+1)/2, g/2, g*V(r)):
        show(lambda: (v in T.maximal_order(), v in V.maximal_order()))
    U = A.extension(polygen(A)^2-r,'u')
    u = U.gen()
    for v in (u, u^2, u/2, U(r), U(r)/2, 1+u^3, (1+u)/2):
        show(lambda: v in U.maximal_order())
    B = NumberField(x^2-5,'b')
    L = B.extension(x^2-7,'w')
    for v in (L((1+B.gen())/2), L(B.gen()/2), (L.gen()+1)/2, L.gen()*L((1+B.gen())/2)):
        show(lambda: v in L.maximal_order())
except Exception as err:
    print(type(err).__name__, str(err))
