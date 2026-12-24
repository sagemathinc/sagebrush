# Over SR, the x of SR is no variable of the ring: derivatives, substitution and coefficients by it, and the order.
import operator as op
x, y, z = var('x y z'); S = SR['x,y']; X, Y = S.gens()
def T(n, f):
    try: r = repr(f())
    except Exception as e: r = type(e).__name__
    print(n, r)
P = [S(0), S(1), S(2), S(-1), S(x), S(y), S(x*y), S(pi), S(sqrt(2)), S(-x), X, Y, 2*X, 3*X, x*X, y*X, -X, pi*X, X*Y, X*Y+x, X*Y+1, X*Y+y, X+Y, X+2*Y, x*X+Y, x*X+2*Y, X^2, S(1.5)]
for i, a in enumerate(P):
    for j, b in enumerate(P): T((i, j), lambda: [int(o(a, b)) for o in (op.lt, op.le, op.gt, op.ge, op.eq)])
T("max", lambda: max(S(x), S(y))); T("sorted", lambda: sorted(P[:4] + P[10:20]))
for i, f in enumerate([Y, X*Y, x*X^2+Y, x*X, S(x), S(sin(x)*y), y*X+x*Y+x*y, Y^2+1, S(0)]):
    for v in [x, y, z, 'x', X, Y, QQ['x'].gen(), ZZ['t'].gen(), x + 1, x^2, sin(x), pi, SR(2)]:
        T((i, v, "derivative"), lambda: f.derivative(v)); T((i, v, "second"), lambda: f.derivative(v, 2)); T((i, v, "diff"), lambda: diff(f, v))
        if not isinstance(v, str): T((i, v, "subs"), lambda: f.subs({v: 2})); T((i, v, "coefficient"), lambda: f.coefficient({v: 1}))
    T((i, "mixed"), lambda: (f.derivative(X, x), f.derivative(x, y), f.derivative(x, 0), f.gradient()))
T("jacobian", lambda: jacobian([X*Y, x*X], [x, y])); T("jacobian", lambda: jacobian([X*Y, x*X], [X, Y]))
# whole decimals have a value over Z/n, others none
for n in (6, 9):
    for i, e in enumerate([4*(x+1/2)*(x-1/2)+1.0*y, 4*(x+1/2)*(x-1/2)+2.0, x == 4*(y+1/2)*(y-1/2)+2.0, 9*(x+1/3)*(x-1/3)+1.0*y, x == 1.2*y, 4*(x+1/2)*(x-1/2)+1.5*y, 1.0*x, 2.0*x+y, x == 2.0*y, 4*(x+1/2)*(x-1/2)+0.5, 4*(x+1/2)*(x-1/2)+1e-3*y, (x+0.5)^2, (x+1.0)^2]): T((n, i), lambda: Zmod(n)['x,y'](e))
# a comment ends at a carriage return too, where Sage refuses the next line
for B in (QQ, ZZ, GF(5), Zmod(6)):
    for s in ('x # c\r+ y', 'x^2 # c\r- 1', 'x # c\n+ y', '(x # c\r+ y)', '(x # c\n+ y)', 'x # c\r\n', 'x # c\r', 'x\r', 'x\r+y', '(x\r+y)', 'x # c\f+ y', 'x # c # d', '# c', '#', '(x # c)'): T((B, s), lambda: B['x,y'](s))
# a number names a variable by its place in subs: over SR one equal to 0 or 1, and other keys are ignored
for i, F in enumerate([X+2*Y, X*Y^2+3*X+1, X*Y, S(5)]):
    for k in (0, 1, 2, -1, -2, int(0), int(1), QQ(0), True, False, 1.0, GF(5)(1), Mod(1, 2), SR(0), SR(1), x, y, X, Y): T((i, k, "place"), lambda: (F.subs({k: 3}), F.coefficient({k: 1})))
    T((i, "places"), lambda: (F.subs({0: 3, 1: 4}), F.subs({0: Y, 1: X}), F.subs({X: 3, 1: 4}), F.subs({0: 3}, y=5), F.subs({1: x}), F.subs({0: 3, x: 7, 5: 2})))
for B in (QQ, ZZ, GF(5)):
    U, W = B['x,y'].gens(); T((B, "places"), lambda: [(U+2*W).subs({0: 3, 1: 4}), (U*W).subs({0: W, 1: U}), (U+W).subs({1: 2})])
