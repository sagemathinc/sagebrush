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
    K = NumberField([x^2-5,x^2-2],names='b,a')
    L = K.extension(x^2-7,'c')
    for F in (K,L):
        show(lambda: F.absolute_generator())
        show(lambda: F.absolute_polynomial())
        A = F.absolute_field('s')
        back,forward = A.structure()
        show(lambda: [back(A.gen()) == F.absolute_generator(),forward(F.absolute_generator()) == A.gen()])
        show(lambda: [back(forward(t)) == t for t in F.gens()])
        show(lambda: [list(h.im_gens()) for h in F.automorphisms()])
        show(lambda: len(set(tuple(h.im_gens()) for h in F.embeddings(F))))
        show(lambda: list(F.hom([-F.gen()],F).im_gens()))
        show(lambda: F.hom([F(0)],F))
        show(lambda: F.extension(x^2-5,'r'))
    y = K['y'].gen()
    T = K.extension(y^2-K.gen(),'d')
    show(lambda: T.gen()^2 == T(K.gen()))
    show(lambda: T.absolute_polynomial().degree())
    show(lambda: K.extension(y^2-K.gen()^2,'r'))
except Exception as err:
    print(type(err).__name__,str(err))
