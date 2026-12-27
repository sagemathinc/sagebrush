# Elements of an order and of a number field beside quotient rings, equal fields under two names, and symbolic rings.
def t(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
K = QuadraticField(2, 'a'); a = K.gen(); u = K.maximal_order()(a)
R = QQ['x']; x = R.gen(); w = R.quotient(x^2 - 2, 'w').gen()
print('1', w == u, u == w, w == a, a == w)
print('2', t(lambda: w - u), t(lambda: u - w), t(lambda: w + u), t(lambda: w*u))
L = QuadraticField(2, 'b'); b = L.gen()
print('3', u == b, b == u, a == b, b == a, u in L, b in K)
M.<X,Y> = QQ[]; p = M.quotient([X^2 - 2, Y]).gen(0)
print('4', p == u, u == p, p == a, a == p)
print('5', t(lambda: (p + u) - p == u), t(lambda: u == (p + u) - p))
S.<X,Y> = QQ[]; p = S.quotient([X*Y - 1], 'p,r').gen(0)
print('5b', t(lambda: (p + u) - p == u), t(lambda: u == (p + u) - p), t(lambda: (p + a) - p == a), t(lambda: a == (p + a) - p))
# conversions
print('6', K(QQ['t']['x'](2)), K(ZZ['s,t']['x'](1)))
print('7', t(lambda: SR['x,y'](GF(7)['x,y'].gen(0))), t(lambda: SR['x,y'](GF(7)['x,y'](3))))
z = polygen(K, 'z'); E = K.extension(z^2 - 3, 'e')
print('8', t(lambda: E(AA['x,y'].gen(0))), t(lambda: K(QQ['t']['x'](QQ['t'].gen()))))
print('9', SR['x'].characteristic(), SR.var('x') == PowerSeriesRing(SR, 'x').gen())
