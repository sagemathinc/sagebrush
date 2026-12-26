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
    for h in (T.hom([-t]), T.hom([-t],base_map=A.hom([-r])), T.hom([t]), T.hom([t],base_map=A.hom([-r]))):
        show(lambda: h)
        show(lambda: parent(h))
        show(lambda: h(t+2*r))
    for h in T.automorphisms():
        show(lambda: (h,h(t),h(T(r))))
    for h in T.embeddings(T):
        show(lambda: h)
    for h in A.embeddings(T):
        show(lambda: h)
    for h in (V.hom([-g]), V.hom([-g],base_map=T.hom([-t])), V.hom([g],base_map=T.hom([t],base_map=A.hom([-r])))):
        show(lambda: h)
        show(lambda: h(g+V(t)+V(r)))
    for d,e in ((3,2),(5,-2),(-7,2),(-1,3),(3,5)):
        B = NumberField(x^2-d,'b')
        L = B.extension(x^2-e,'c')
        for h in L.embeddings(L):
            show(lambda: h)
except Exception as err:
    print(type(err).__name__, str(err))
