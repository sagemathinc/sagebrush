# rewritten from public sources: Sage 10.10 printed answers
import sys
from pickle import loads, dumps
sys.tracebacklimit = 0
def check(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

def cases():
    x = polygen(QQ, 'x')
    def F(**kw):
        return NumberField(x^2-2, 'a', **kw)
    U = F()
    P = F(embedding=1.4)
    V = F(maximize_at_primes=[2])
    W = F(assume_disc_small=True)
    check(lambda: V == F(maximize_at_primes=(2,)))
    check(lambda: F(maximize_at_primes=[2,3]) == F(maximize_at_primes=[3,2]))
    check(lambda: W == U)
    check(lambda: W.has_coerce_map_from(U))
    check(lambda: V(U.gen()))
    check(lambda: V.gen()+U.gen())
    check(lambda: V.gen()==U.gen())
    check(lambda: V.hom([U.gen()]))
    L = NumberField(x^2-20,'a',maximize_at_primes=[5])
    check(lambda: L.maximal_order().basis())
    check(lambda: L.discriminant())
    check(lambda: NumberField(x^2-20,'a').discriminant())
    check(lambda: len({V,U,P}))
    check(lambda: F(structure=None) is U)
    check(lambda: V == U)
    check(lambda: W is U)
    check(lambda: F(latex_name=None) is U)
    check(lambda: F(assume_disc_small=False) is U)
    check(lambda: F(assume_disc_small=None) is U)
    check(lambda: F(maximize_at_primes=[]) is U)
    check(lambda: F(maximize_at_primes=None) is U)
    check(lambda: F(maximize_at_primes=[2,2]) is V)
    check(lambda: F(maximize_at_primes=2))
    check(lambda: V(2) == U(2))
    check(lambda: F(maximize_at_primes=[2],assume_disc_small=True) == V)
    check(lambda: F(embedding=1.4,maximize_at_primes=[2]).gen() == P.gen())
    check(lambda: QuadraticField(2,assume_disc_small=True) == QuadraticField(2))
    check(lambda: QuadraticField(3,maximize_at_primes=[3]) == QuadraticField(3))
    check(lambda: NumberField(x^3-3,'s',maximize_at_primes=[5,7]) is NumberField(x^3-3,'s',maximize_at_primes=(5,7)))
    check(lambda: loads(dumps(V)) is V)
    check(lambda: loads(dumps(W)) is W)
    check(lambda: len({U,V,W,F(maximize_at_primes=[])}))
    check(lambda: V.gen()<x)
    check(lambda: x>W.gen())
    check(lambda: F(embedding=QQbar(2).sqrt())==F(embedding=CC(1.4)))
    check(lambda: F(embedding=AA(2).sqrt())==F(embedding=1.4))
    X,Y = SR.var('x'), SR.var('y')
    R = QuadraticField(5,'s',maximize_at_primes=[2])['x,y']
    check(lambda: X in R)
    check(lambda: X+Y in R)
    check(lambda: sqrt(5)*X in R)
    check(lambda: I*X in R)

check(cases)
