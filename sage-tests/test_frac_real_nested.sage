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
# the ring decides, not the variables and coefficients that an element happens to have
y = QQ['x,z']['y'].gen(); T = RR['z,w']['y']; Y = T.gen(); w = T('w')
for order in 'lex', 'deglex', 'degrevlex':
    v = PolynomialRing(QQ, 'x,z', order=order)['y'].gen()
    rows((order, 'w, 1/v'), w, 1/v); rows((order, 'one variable'), 1/v, RR['x']['y']('x'))
    V = PolynomialRing(RR, 'z,w', order='lex')['y']
    rows((order, 'and lex'), 1/v, V('w')); rows((order, 'two fractions'), 1/v, 1/V('w'))
show(('0.1*Y',), lambda: 3*((0.1*Y)*(1/y)) == 3*0.1); show(('0.1*Y, reversed',), lambda: 3*((1/y)*(0.1*Y)) == 3*0.1)
show(('ring',), lambda: (T('z')*(1/y)).parent()); show(('ring, reversed',), lambda: ((1/y)*T('z')).parent())
rows(('x of RR[x,w][y]',), 1/y, RR['x,w']['y']('x')); rows(('z of RR[w,z][y]',), 1/y, RR['w,z']['y']('z'))
t = ZZ['x']['y'].gen(); f = 1/RR['x'].gen() + 1/t; rows(('sum of two', 'y'), f, t); rows(('sum of two', 'x'), f, t.parent()('x'))
rows(('two fractions',), 1/y, 1/(Y + w)); rows(('fraction and sum',), 1/y, Y + w)
C = ComplexField(100); b = C['x,z']['y'].gen(); q = C(0, 1)*(1/y); show(('w*(I/y)',), lambda: w*q); show(('(I/y)*w',), lambda: q*w)
# a rounded number is never an exact one in the answer
Q.<x> = QQ[]; S.<y> = Q[]; Y = RR['y'].gen(); z = S.gen()
rows(('2*Y + 0.7',), 2*Y + 0.7, 1/y^2); rows(('2*Y + 0.7, 1/y',), 1/y, 2*Y + 0.7)
rows(('x*y, 1/Y',), x*y, 1/Y); rows(('x, 1/Y',), S(x), 1/Y)
rows(('0.5',), 0.5, 1/y); rows(('0.5*y, y',), 0.5*y, y); rows(('0.5, y',), 0.5, y); rows(('CC, y',), CC(1, 1), y)
rows(('RR[x][y]',), 1/y, 0.1*RR['x']['y'].gen()); rows(('Frac',), 1/y, 0.1*Frac(RR['x'])['y'].gen())
for R in RR['x,y'], RR['y,z'], CC['x,y'], RR['x']['y,z']:
    rows((R.variable_names(), R.base_ring()), 1/y, 0.1*R.gen(0)); rows((R.variable_names(), R.base_ring(), '+ 0.7'), 1/y, 0.1*R.gen(0) + 0.7)
# symbolic coefficients
y = QQ['x']['y'].gen(); w = SR['x,w']['y']('w'); X = SR['x'].gen()
rows(('SR[x,w][y]',), 1/y, w); rows(('SR[x]',), 1/y, X); rows(('SR[x,w]',), 1/y, SR['x,w'].gen(1))
