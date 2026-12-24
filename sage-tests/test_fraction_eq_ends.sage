# A fraction in several variables beside one over SR[x], or over a polynomial ring: == and != end, from either side.
def t(f):
    try: return f()
    except (TypeError, NotImplementedError) as e: return type(e).__name__
W = SR['x'].gen(); T = QQ['x']['y']; u = T.base_ring().gen(); v = T.gen()
several = []
for B in (ZZ, QQ, GF(5)):
    X, Y = B['x,y'].gens(); several += [1/X, X/Y, (X + 1)/(Y + 2), X/X]
for name, others in (('SR[x]', [1/W, W]), ('SR[y]', [1/SR['y'].gen()]), ('QQ[x][y]', [1/v, u/v, (u + 1)/(v + 2), v/v, v]), ('QQ[z]', [1/QQ['z'].gen()])):
    for b in others:
        print(name, b, [t(lambda: a == b) for a in several], [t(lambda: b == a) for a in several], [t(lambda: a != b) for a in several] == [not t(lambda: a == b) for a in several], b in several)
# Beside SR[x] and its fractions a fraction over ZZ or QQ is a constant: the answer is a relation where the coefficients don't decide.
a = SR.var('a'); X, Y = QQ['x,y'].gens(); Z, ZY = SR['x,y'].gens(); V = SR['y'].gen(); z = SR['z'].gen(); P = SR['x']; U = QQ['t']['x,y'].gen(0); i, j = GF(5)['x,y'].gens()
right = [1/W, W/W, W/(W + 1), 2*W/W, a*W/W, W, 1/V, (V + a)/V, 1/z, z/z, (W^2 + a*W)/(W^2 + W), (W*0)/W, sin(a)*W/W, P(2), P(a), P(1), P(0)]
for p in (1/X, X/Y, X/X, (2*X)/X, 1/(X + 1), (X*0)/X, 1/U, 1/Z, Z/ZY, Z/Z, i/j):
    print(p.parent())
    for q in right:
        print("  ", q, "|", t(lambda: p == q), "|", t(lambda: q == p), "|", t(lambda: p != q), "|", t(lambda: q != p), "|", p in [q], q in [p])
r = 1/X == W/(W + 1); print(bool(r.subs(x=1)), bool(r.subs(x=2)), (W/W)*(sin(a)^2 + cos(a)^2) == X/X)
