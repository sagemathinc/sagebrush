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
