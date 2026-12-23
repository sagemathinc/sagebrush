# polynomials over ZZ and QQ in several variables beside K[x], K a number field, x one of the variables:
# they meet in K[x, y], for == as for +, -, *, // and %
import operator
K = QuadraticField(2, 'a'); L = QuadraticField(3, 'b'); a = K.gen()
x = QQ['x,y'].gen(0); u = K['x'].gen(); f = x^2 - 2; g = (u - a)*(u + a)
print(f == g, g == f, f != g, g != f, hash(f) == hash(g), QQ['x,y'](0) == K['x'](0))
def elements(R):
    x = R.gens()[0]
    r = [R(0), R(1), R(2), x, -x, x^2 - 2, 2*x + 1]
    return r + ([R.gens()[1], x*R.gens()[1], R.gens()[1]^2 - 2] if R.ngens() > 1 else [])
for A in (QQ['x,y'], ZZ['x,y'], QQ['y,x'], ZZ['x,y,z'], QQ['u,v'], K['x,y']):
    for B in (K['x'], L['x'], K['y'], K['t']):
        c = B.base_ring().gen(); z = B.gen()
        Q = elements(B) + [B(c), c*z, (z - c)*(z + c), c*z - c*z, B(c*c)]
        print(A.gens(), B.gen(), c, [(p, q) for p in elements(A) for q in Q if p == q],
              [(q, p) for p in elements(A) for q in Q if q == p], all((p != q) == (not p == q) for p in elements(A) for q in Q))
        for op in (operator.add, operator.sub, operator.mul, operator.floordiv, operator.mod):
            for p in elements(A)[3:6:2] + [A(2)]:
                for q in (z, B(2), c*z + 1):
                    for s, t in ((p, q), (q, p)):
                        try:
                            r = op(s, t); print(op.__name__, s, t, r, r.parent().base_ring() is B.base_ring(), r.parent().gens())
                        except Exception as e:
                            print(op.__name__, s, t, type(e).__name__)
# a quotient by a polynomial in one of the variables (it was a KeyError; Sage has its result in another field)
x, y = K['x,y'].gens()
print(x/K["y"].gen() == x/y, y/K["x"](a) == y/a, (x + y)/(K["y"].gen() + a) == (x + y)/(y + a))
