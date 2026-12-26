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
    for v in (t, T(r), T(1), T(r+1), T(2*r-3), T(t^2), T(1/3), V(t), V(r), V(g^2), V(3),
              V(1/3), V(r+1), V(t-r), V(t*r), g, g+V(r), r, r+1, 1, 0, 1/2):
        for F in (A, T, V):
            show(lambda: v in F)
    O = A.maximal_order()
    for v in (O(0), O(1), O(r)):
        show(lambda: (v in T, v in V, v in T.maximal_order()))
    for op in (lambda: T(1) in QQ, lambda: T(t^2) in ZZ, lambda: V(3) in QQ,
               lambda: A(T(r)), lambda: A(t), lambda: A(V(t)), lambda: A(V(2)),
               lambda: QQ(T(2)), lambda: T(6*r+5)):
        show(op)
except Exception as err:
    print(type(err).__name__, str(err))
