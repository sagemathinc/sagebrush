# A fraction over the symbolic ring beside polynomials and fractions in several variables: Frac(SR[x]) where the
# other ring maps to SR, the ring in both rings' variables over SR, else Sage's TypeError.  Output of Sage 10.10.
F = 1/SR['x'].gen(); G = Frac(SR['x']).gen()
OPS = [lambda a, b: a + b, lambda a, b: b + a, lambda a, b: a - b, lambda a, b: b - a, lambda a, b: a*b, lambda a, b: a/b]

def show(name, f):
    try:
        r = f()
        print(name, r, '|', r.parent())
    except (TypeError, ZeroDivisionError) as e:
        print(name, type(e).__name__, e)

for K in (QQ, ZZ, AA, QQbar, QuadraticField(2, 's')):
    u, v = K['x,y'].gens()
    print(K, F - u*v, '|', G - u*v, '|', F*(u*v + 2), '|', u/v + F)
    for a in (u, v, u/v):
        for g in (F, G):
            show(a, lambda: [op(a, g) for op in OPS][0])
            print([op(a, g) for op in OPS])
            print([op(a, g).parent() is G.parent() or op(a, g).parent() == G.parent() for op in OPS])
            print([bool(a == g), bool(g == a), bool(a != g)])
    show('zero', lambda: F/(u - u))

# inexact rings: the values
for K in (RR, RDF, CC):
    u, v = K['x,y'].gens()
    print(K, [op(u, F).parent() == G.parent() for op in OPS], bool((u + F) - u == F), bool(F - u*v + u*v == F))

# over SR, x is the x of SR[x, y]
u, v = SR['x,y'].gens()
for a in (u, v, u*v + 2):
    show(a, lambda: a + F)
    show(a, lambda: F + a)
    print((a - F).parent() == (a + F).parent(), bool(a - F + F == a))
    show(a, lambda: F - a)
    show(a, lambda: a + G)
    show(a, lambda: a/F)
    print((a*F).parent() == (a + F).parent(), bool(a*F/F == a), bool(F*a == a*F))
    print(bool(a == G), bool(G == a), bool(a == F), bool(a != F))
w = v + F
show('w', lambda: w + u)
show('w', lambda: u - w)
show('w', lambda: v*w)
show('w', lambda: F + w)
show('w', lambda: F*(w - F))
show('w', lambda: G - w)
show('w', lambda: u/v + w)
show('w', lambda: w/v)
print(bool(w == v), bool(v == w - F), bool(1/w + u == u + 1/w), bool(1/w - u + u == 1/w))
show('u/v', lambda: u/v + F)
show('u/v', lambda: F + u/v)
show('u/v', lambda: u/v + u)
show('u/v', lambda: u + u/v)
show('u/v', lambda: u/v/F)
show('u/v', lambda: Frac(SR['x,y'])(u)/v)
print(bool(u/v == F), bool(F == u/v))
x, y, z = SR['x,y,z'].gens()
show('three', lambda: y*z + F)
show('three', lambda: (y*z + x)/F)
print('three', (F/(y*z + x)).parent())
y, x = SR['y,x'].gens()
show('y,x', lambda: x*y + F)
show('y,x', lambda: (x*y + 1)*F)

# no common parent
for a in (SR['y,z'].gen(0), SR['a,b'].gen(0), SR['y,z'].gen(0)/SR['y,z'].gen(1), GF(7)['x,y'].gen(0), Zmod(6)['x,y'].gen(0)):
    for op in OPS:
        show(a, lambda: op(a, F))
    print(bool(a == F), bool(F == a), bool(a != F))

# a symbol, a number: coefficients
p = SR.var('p')
for c in (p, SR.var('x'), p^2 + 1, 2, 1/3, sqrt(2)):
    for f in (lambda: F + c, lambda: c + F, lambda: c - G, lambda: F*c, lambda: c*G, lambda: (F + c) - c == F, lambda: w + c, lambda: c*w, lambda: (u + F)*c, lambda: 1/w + c == c + 1/w, lambda: w == c, lambda: u + F - c == u + (F - c)):
        r = f()
        print(r if isinstance(r, bool) else (r, r.parent()))
