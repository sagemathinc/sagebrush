# + - * / of a fraction over a real or complex field and a fraction or polynomial of a nested ring, both operand orders
def show(key, f):
    try: print(*key, '|', f())
    except TypeError: print(*key, '| refused')
def rows(key, a, b):
    show(key + ('a+b',), lambda: a + b); show(key + ('b+a',), lambda: b + a)
    show(key + ('a-b',), lambda: a - b); show(key + ('b-a',), lambda: b - a)
    show(key + ('a*b',), lambda: a*b); show(key + ('b*a',), lambda: b*a)
    show(key + ('a/b',), lambda: a/b); show(key + ('b/a',), lambda: b/a)
y = ZZ['x']['y'].gen(); s = y.parent()('x'); Y = QQ['x,z']['y'].gen(); X = Y.parent()('x')
F = (('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('R100', RealField(100)))
for n, K in F:
    for v in 'xy':
        a = 1/K[v].gen()
        rows((n, v, '1/y'), a, 1/y); rows((n, v, '1/(y+x)'), a, 1/(y + s)); rows((n, v, '1/Y'), a, 1/Y)
for n, K in F:
    for names in ('z,w', 'x,w'):
        w = K[names]['y']('w')
        rows((n, names, 'w, 1/Y'), w, 1/Y); rows((n, names, 'w, x/Y'), w, X/Y)
p = RR['x'].gen()
print((1/p + 1/y).parent(), (1/p + 1/y)*p*y - y == p)
Q = RR['z,w']['y']; w = Q('w'); u = Q.gen()
print(u/u, u/u == 1, w*u/(u*u), u^2/u == u)
f = 1/(u + 0.1*w) + 1/(w*u + 0.3)
for k in range(3):
    f = f*(w + 0.7*u)/(u + 0.1*w + k) + w/(u*w - 0.3)
print(f.numerator().degree(), f.denominator().degree())
