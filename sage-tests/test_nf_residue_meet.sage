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
    K = NumberField(x^3-2, 'a')
    a = K.gen()
    F = GF(5)
    m = F(2)
    Z = Zmod(6)
    u = GF(9, 'u').gen()
    y = F['y'].gen()
    C = CyclotomicField(3)
    T = K.extension(x^2-3, 't')
    for v in (m, F(0), Z(5), u, u^0, y, y+2, F['y'](2), F[['y']](2)):
        for op in (lambda: a*v, lambda: v+a, lambda: v-a, lambda: a/v, lambda: C.gen()*v,
                   lambda: K(2)==v, lambda: v==K(2), lambda: v in K):
            show(op)
    for B in (F, Z, u.parent(), F['y'], F[['y']], F['y'].fraction_field()):
        show(lambda: K.has_coerce_map_from(B))
        show(lambda: K.coerce(B(2)))
    for v in (m, F(0), Z(5), u, u^0, y, y+2, Z['x'].gen()+5):
        show(lambda: K(v))
    for v in (K(0), K(1), K(2), K(5), K(1/2), a, T(2)):
        show(lambda: [v in B for B in (GF(2), F, Z, u.parent(), F['t'], F['p,q'], F[['y']])])
    for R in (K[['y']], K['y'], K['y,z']):
        h = R.gen(0)
        for op in (lambda: h*m, lambda: m*(h+a), lambda: (h+a)/m):
            show(lambda: (op(), parent(op())))
        for op in (lambda: h+m, lambda: m+h, lambda: h*y, lambda: y+h, lambda: h*Z(2), lambda: h+F['y'](2)):
            show(op)
    for b in (matrix(K, [[a, 2]]), vector(K, [1]), vector(K, [a, 1/2])):
        for op in (lambda: b*m, lambda: m*b, lambda: b/m):
            show(lambda: (op(), parent(op())))
    for op in (lambda: matrix(K,[[1]])*matrix(F,[[2]]), lambda: vector(K,[1])*vector(F,[2]),
               lambda: K['y'].gen()*GF(7)(2), lambda: K['y']([1/5,1])*m,
               lambda: T['q'].gen()*m, lambda: T.gen()+m, lambda: F[['y']].gen()+a,
               lambda: F[['y']].gen()*K(1), lambda: F['y'](2)/K['y'].gen(),
               lambda: K['y'].fraction_field().gen()*m, lambda: F['y'].fraction_field().gen()+a,
               lambda: DirichletGroup(5).gen()(2)*m, lambda: DirichletGroup(5,F).gen()(2)*a,
               lambda: DirichletGroup(5).gen()*DirichletGroup(5,F).gen()):
        show(op)
    for b in (matrix(K, [[a, 2]]), vector(K, [a, 2])):
        for v in (y, F['y,z'].gen(), F[['y']].gen()):
            for op in (lambda: b*v, lambda: v*b, lambda: b/v):
                show(lambda: (op(), parent(op())))
    for op in (lambda: T[['y']].gen()+m, lambda: F[['y']].gen()+T(2),
               lambda: T[['y']](2)==F[['y']](2), lambda: T[['y']].gen()*y,
               lambda: T['y'].gen()==matrix(F, [[2]]), lambda: y==matrix(T, [[1]]),
               lambda: T['y'].gen()+matrix(F, [[2]]), lambda: T['y'].gen()/F(0)):
        show(op)
except Exception as err:
    print(type(err).__name__, str(err))
